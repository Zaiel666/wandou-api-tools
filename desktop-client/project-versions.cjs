'use strict';
// Manual versions live alongside a registered folder. Existing automatic and
// legacy snapshots are read-only here. No path is accepted from a renderer.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const reader = require('./canvas-backup-reader.cjs');
const { fingerprint } = require('./canvas-backup-guard.cjs');
const { validId } = require('./canvas-media-files.cjs');
const limit = 5;
const format = 'wandou-project-version-v3';
const sha = value => createHash('sha256').update(value).digest('hex');
const equal = (a,b) => process.platform === 'win32' ? a.toLowerCase()===b.toLowerCase() : a===b;
const stale = () => Error('项目或版本已变化，请刷新后重试。');

async function ordinary(file, directory = false) {
  const stat = await fs.lstat(file);
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
      || !equal(await fs.realpath(file),path.resolve(file))) throw Error('备份路径被重定向，已停止操作。');
}
async function ensureDir(dir) {
  await fs.mkdir(dir).catch(e=>{ if(e.code!=='EEXIST') throw e; });
  await ordinary(dir,true);
}
async function publish(file, data, check) {
  const tmp = path.join(path.dirname(file),'.'+randomUUID()+'.tmp');
  const handle = await fs.open(tmp,'wx');
  try {
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    if (sha(await fs.readFile(tmp))!==sha(data)) throw Error('备份写入校验未通过，请检查磁盘。');
    await ordinary(path.dirname(file),true);
    await check();
    await fs.rename(tmp,file);
  } catch (error) {
    await fs.unlink(tmp).catch(()=>{}); // only the temporary file we opened exclusively
    throw error;
  }
}
async function unused(file) {
  try { await fs.lstat(file); } catch (e) { if(e.code==='ENOENT') return; throw e; }
  throw stale();
}
function mediaRefs(state) {
  const refs = new Set();
  function visit(value) {
    if (typeof value === 'string') {
      const match = /^(?:indexed-media:|wandou-media:\/\/[a-f0-9]{64}\/)([\w-]{1,100})$/.exec(value);
      if (match && validId(match[1])) refs.add(match[1]);
    } else if(value && typeof value==='object') Object.values(value).forEach(visit);
  }
  visit(state.nodes);
  return [...refs];
}
function checkImage(id, value, digest) {
  if (typeof value!=='string'||!value.startsWith('data:')||sha(value)!==digest||
      (id.startsWith('sha256-') && id!=='sha256-'+digest)) throw Error('本地素材校验失败，请核对原图。');
}
async function readImage(directory,id,digest) {
  if(!/^[a-f0-9]{64}$/.test(digest)) throw stale();
  const file = path.join(directory,digest+'.data');
  await ordinary(directory,true); await ordinary(file);
  const value = await fs.readFile(file,'utf8');
  checkImage(id,value,digest);
  return value;
}
const slotPath = (dir,slot)=>path.join(dir,'wandou-v3-'+slot+'.json');
async function readSlot(dir,slot,row) {
  const file=slotPath(dir,slot);
  await ordinary(file);
  const {payload,digest} = JSON.parse(await fs.readFile(file,'utf8'));
  if(payload?.format!==format || payload.id!==row.id || payload.slot!==slot ||
     !Number.isSafeInteger(payload.at) || payload.at<1 || sha(JSON.stringify(payload))!==digest) throw stale();
  const {state}=reader.validateEnvelope(payload.snapshot,row,'1-0.json');
  const ids=mediaRefs(state);
  if(!Array.isArray(payload.media)||payload.media.length!==ids.length||
     !ids.every((id,n)=>payload.media[n].id===id&&/^[a-f0-9]{64}$/.test(payload.media[n].digest))) throw stale();
  return {kind:'manual',slot,token:digest,at:payload.at,key:fingerprint(state),media:payload.media,state};
}
function summary(item) {
  return {kind:item.kind,token:item.token,at:item.at,nodes:item.state.nodes.length};
}
module.exports = function projectVersions({folders,legacy,readMedia,writeMedia}) {
  // Images are copied once per project, one at a time. Shared copies are never
  // pruned as a side effect of rotating a snapshot.
  async function archive(dir,state) {
    const media=[];
    for(const id of mediaRefs(state)) {
      const live=await readMedia({id});
      if(!live?.success) throw Error('原图尚未保存到本机，未创建备份。');
      const digest=sha(live.value);
      checkImage(id,live.value,digest);
      const file=path.join(dir,digest+'.data');
      try { await readImage(dir,id,digest); }
      catch(e) {
        if(e.code!=='ENOENT') throw e;
        await publish(file,live.value,()=>unused(file));
      }
      media.push({id,digest});
    }
    return media;
  }
  async function recover(dir,item) {
    const missing=[];
    for(const {id,digest} of (item.media || mediaRefs(item.state).map(id=>({id})))) {
      if(digest) await readImage(dir,id,digest);
      const live=await readMedia({id});
      if(live.success) checkImage(id,live.value,digest || sha(live.value));
      else if(digest && live.missing) missing.push({id,digest});
      else throw Error('快照引用的本机素材缺失或损坏，已保留原项目。');
    }
    for(const {id,digest} of missing) {
      const value=await readImage(dir,id,digest);
      const result=await writeMedia({id,value});
      if(!result?.success) throw Error('素材恢复失败，原项目未更改。');
    }
  }
  async function inspect(row,op,token) {
    const source=await folders.resolve(row.folderId,row.projectId);
    if(!source) throw stale();
    const dir=path.join(path.resolve(source,'../../..'),'备份与恢复');
    const images=path.join(dir,'媒体');
    const slots=[];
    let damaged=false;
    try {
      await ordinary(dir,true);
      for(let i=1;i<=limit;i++) {
        try { slots.push(await readSlot(dir,i,row)); }
        catch(e) { if(e.code!=='ENOENT') damaged=true; }
      }
    } catch(e) { if(e.code!=='ENOENT')throw e; }
    slots.sort((a,b)=>b.at-a.at);
    let auto;
    try {
      auto=await reader.readDirectory(source,limit);
      if(!auto.candidateCount&&!auto.blocked) auto=await reader.readDirectory(legacy(row.folderId,row.projectId),limit);
    } catch { auto={records:[],blocked:true}; }
    let unchanged=false;
    if(op==='create') {
      if(damaged) throw Error('发现异常备份文件，已停止轮换并保留现有文件。');
      if(auto.blocked||auto.issues?.length) throw Error('项目快照异常，已保留原件，请先检查存储。');
      const state=auto.records[0]?.state;
      if(!state) throw Error('这个项目还没有保存记录，请先打开画布并保存。');
      const key=fingerprint(state);
      unchanged=slots[0]?.key===key;
      await ensureDir(dir); await ensureDir(images);
      const media=await archive(images,state);
      if(!unchanged) {
        const replacing=slots.length===limit ? slots.at(-1) : null;
        let slot=replacing?.slot || 1;
        if(!replacing) while(slots.some(s=>s.slot===slot)) slot++;
        const at=Math.max(Date.now(),(slots[0]?.at||0)+1);
        const snapshot={format:'wandou-canvas-backup',version:1,folderId:row.folderId,projectId:row.projectId,state};
        const payload={format,id:row.id,slot,at,snapshot,media};
        const digest=sha(JSON.stringify(payload));
        const file=slotPath(dir,slot);
        await publish(file,JSON.stringify({payload,digest}),async()=>{
          if(!replacing) return unused(file);
          if((await readSlot(dir,slot,row)).token!==replacing.token) throw stale();
        });
        slots.unshift(await readSlot(dir,slot,row));
      }
    }
    const items=slots.slice(0,limit);
    for(const {savedAt:at,state} of auto.records) {
      if(items.length===limit) break;
      const key=fingerprint(state);
      if(!items.some(item=>item.key===key)) items.push({kind:'auto',at,key,state,
        token:sha(JSON.stringify([row.id,at,key]))});
    }
    if(op==='restore') {
      const item=items.find(v=>v.token===token);
      if(!item) throw stale();
      await recover(images,item);
      return {canvas:{...item.state,links:item.state.links || []}};
    }
    const warning=damaged?'个别备份异常，已保留原文件并暂停轮换。':
      auto.blocked||auto.issues?.length?'部分自动保存无法读取，已保留原文件。':'';
    return {versions:items.map(summary),unchanged,warning};
  }
  return async function request({id,op,token}) {
    if(!['list','create','restore'].includes(op)) throw Error('未知备份操作');
    const {projects}=await folders.action({op:'list'});
    const row=projects.find(p=>p.id===id);
    if(!row) throw stale();
    const result=await folders.run(()=>inspect(row,op,token));
    if(op!=='restore')return {success:true,...result};
    // Reuse the regular import path: new IDs, new folder, atomic publication.
    const copy=await folders.action({op:'import',name:row.name.slice(0,65)+' · 恢复副本',
      payload:{format:'wandou-node-project',canvas:result.canvas}});
    const restored=copy.projects.find(p=>p.id===copy.id);
    if(!restored) throw stale();
    return {success:true,restored:{id:restored.id,name:restored.name}};
  };
};
