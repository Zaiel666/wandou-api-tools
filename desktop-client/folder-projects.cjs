'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID, createHash} = require('node:crypto');
const backups = require('./canvas-backup-reader.cjs');

const marker = '.wandou-folder.json';
const safeId = id => typeof id === 'string' && /^[\w-]{1,100}$/.test(id);
const key = (folder, project) => folder + ':' + project;
function safeName(value) {
  let name = String(value || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 80).replace(/[. ]+$/, '');
  if (!name || name.startsWith('.') || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = '_' + name;
  return name;
}
async function atomic(file, data) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(data), {flag:'wx'});
  try { await fs.rename(tmp, file); } finally { await fs.rm(tmp, {force:true}); }
}
async function ordinary(dir) {
  if ((await fs.realpath(dir)).toLowerCase() !== path.resolve(dir).toLowerCase()) throw Error('项目目录指向了其他位置');
}
module.exports = function folderProjects(root, readOldHub, importBackup) {
  const base = () => path.join(root(), 'export-artifacts', '项目');
  let pending = Promise.resolve(), rows = [], loadedRoot = '', readyRoot = '', highWater = 0;
  const retired = new Set();
  const run = fn => { const result = pending.then(fn); pending = result.catch(() => {}); return result; };
  async function scan() {
    const dir = base();
    await fs.mkdir(dir, {recursive:true}); await ordinary(dir);
    const found = [];
    for (const entry of await fs.readdir(dir, {withFileTypes:true})) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const absolute = path.join(dir, entry.name);
      await ordinary(absolute);
      let data;
      try { const file = path.join(absolute, marker); await ordinary(file); data = JSON.parse(await fs.readFile(file,'utf8')); }
      catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      if (![data.id,data.folderId,data.projectId].every(safeId) || !Number.isSafeInteger(data.number)) throw Error('项目文件夹索引损坏：' + entry.name);
      if (found.some(r => r.id === data.id || key(r.folderId,r.projectId) === key(data.folderId,data.projectId))) throw Error('项目文件夹身份重复：' + entry.name);
      found.push({...data,name:entry.name});
    }
    if(loadedRoot!==dir) retired.clear();
    rows = found.sort((a,b) => a.number-b.number); loadedRoot = dir;
    highWater = rows.at(-1)?.number || 0;
    try { highWater=Math.max(highWater,JSON.parse(await fs.readFile(path.join(dir,'.sequence.json'),'utf8')).number); }
    catch(e) { if(e.code!=='ENOENT') throw e; }
    if(!Number.isSafeInteger(highWater)) throw Error('项目序号记录无效');
  }
  function nextNumber() { return highWater+1; }
  async function add(fields, proposed, canvas) {
    const now = Date.now(), number = fields.number || nextNumber();
    const row = {createdAt:now, updatedAt:now, favorite:false, color:'#76b900', ...fields, number};
    const stem = safeName(proposed || ('文件夹'+String(number).padStart(2,'0')));
    const temp = await fs.mkdtemp(path.join(base(),'.new-'));
    let published = false;
    try {
      await atomic(path.join(temp,marker), row);
      if (canvas) await importBackup(temp,row,canvas);
      await atomic(path.join(base(),'.sequence.json'),{number}); highWater=number;
      for (let i=1;;i++) {
        const name = i===1 ? stem : stem+' ('+i+')', destination = path.join(base(),name);
        try { await fs.lstat(destination); continue; } catch (e) { if(e.code!=='ENOENT') throw e; }
        await fs.rename(temp,destination);
        published = true; row.name=name; rows.push(row); return row;
      }
    } finally { if (!published) await fs.rm(temp,{recursive:true,force:true}); }
  }
  async function init(a) {
    if(readyRoot===base()) return;
    await scan();
    const ready = path.join(base(),'.catalog-v1.json');
    try { await fs.access(ready); readyRoot=base(); return; } catch(e) { if(e.code!=='ENOENT') throw e; }
    const old = await readOldHub();
    if (!old.success) throw Error(old.error);
    const list = new Map();
    for (const folder of [...(a.folders||[]),...(old.state?.projects||[])]) if(safeId(folder.id)) list.set(folder.id, folder);
    for(const id of Object.keys(a.collections||{})) if(/^(?:project-[\w-]+|default)$/.test(id) && !list.has(id) && a.collections[id].items?.length) list.set(id,{id,name:'恢复项目 '+id});
    let directories=[];
    try { directories=await fs.readdir(path.join(root(),'canvas-backups'),{withFileTypes:true}); }
    catch(e) { if(e.code!=='ENOENT') throw e; }
    for(const dir of directories) if(dir.isDirectory() && /^project-[\w-]+$/.test(dir.name) && !list.has(dir.name)) list.set(dir.name,{id:dir.name,name:'恢复项目 '+dir.name});
    if (!list.size) { const id = safeId(a.requested) ? a.requested : 'default'; list.set(id,{id,name:'文件夹01'}); }
    const extra = [];
    for(const folder of list.values()) {
      const source = a.collections?.[folder.id] || {};
      const inner = new Map((source.items||[]).filter(r=>safeId(r.id)).map(r=>[r.id,r]));
      const legacy = path.join(root(),'canvas-backups',folder.id);
      const catalog = await backups.readCatalog(legacy);
      if(catalog.issues?.length) throw Error('旧项目目录读取不完整：'+folder.name);
      for(const entry of catalog.projects) if(!inner.has(entry.projectId)) {
        const record = await backups.latest(path.join(legacy,entry.projectId));
        inner.set(entry.projectId,{id:entry.projectId,name:record?.state?.projectName});
      }
      if(!inner.size) inner.set(folder.id,{id:folder.id});
      const first = inner.keys().next().value;
      const primary = inner.has(source.active) ? source.active : first;
      for(const child of inner.values()) {
        const main = child.id === primary;
        const id = main ? folder.id : 'legacy-'+createHash('sha256').update(key(folder.id,child.id)).digest('hex').slice(0,32);
        const fields = {id, folderId:folder.id, projectId:child.id, legacyFirst:child.id===first, color:folder.color||'#76b900',
          favorite:!!folder.favorite,createdAt:folder.createdAt||Date.now(),updatedAt:folder.updatedAt||folder.createdAt||Date.now()};
        const name = main ? folder.name : folder.name+' · '+(child.name || child.id);
        if (rows.some(r=>r.id===id)) continue;
        if(main) await add(fields,name); else extra.push([fields,name]);
      }
    }
    for(const [fields,name] of extra) await add(fields,name);
    await atomic(ready,{version:1});
    readyRoot=base();
  }
  async function resolve(folderId,projectId) {
    if(loadedRoot!==base()) return null;
    if(retired.has(key(folderId,projectId))) throw Error('项目已被移除，请切换到其他文件夹');
    const lookup=()=>rows.find(r=>r.folderId===folderId && r.projectId===projectId);
    let row=lookup();
    if(!row) return null;
    async function matches(record) {
      const file=path.join(base(),record.name,marker);
      try { await ordinary(file); return JSON.parse(await fs.readFile(file,'utf8')).id===record.id; }
      catch(e) { if(e.code==='ENOENT')return false;throw e; }
    }
    if(!await matches(row)) {
      await scan(); row=lookup();
      if(!row || !await matches(row)) {retired.add(key(folderId,projectId));throw Error('项目目录已移走，请重新打开项目列表');}
    }
    return path.join(base(),row.name,'画布',folderId,projectId);
  }
  async function action(a) {
    if(a.op==='init') await init(a);
    else if(readyRoot!==base()) throw Error('项目文件夹正在读取，请稍后重试');
    if(a.op==='list') await scan();
    let row = rows.find(r=>r.id===a.id), file;
    if(a.op==='create' || a.op==='import') {
      if(a.op==='import' && (a.payload?.format!=='wandou-node-project' || !Array.isArray(a.payload.canvas?.nodes) || !Array.isArray(a.payload.canvas?.links))) throw Error('项目文件格式无效');
      const id='project-'+randomUUID();
      row=await add({id,folderId:id,projectId:id},a.name,a.op==='import'?a.payload:null);
    } else if(!['init','list'].includes(a.op)) {
      if(!row) throw Error('项目文件夹已不存在');
      const dir=path.join(base(),row.name); await ordinary(dir);
      if(a.op==='rename') {
        const name=safeName(a.name);
        if(name!==row.name) {
          const destination=path.join(base(),name);
          try { await fs.lstat(destination); throw Error('已有同名文件夹'); } catch(e) { if(e.code!=='ENOENT') throw e; }
          await fs.rename(dir,destination); row.name=name;
        }
      } else if(a.op==='favorite') {
        const updated={...row,favorite:!!a.value}; await atomic(path.join(dir,marker),updated); Object.assign(row,updated);
      } else if(a.op==='delete') {
        if(rows.length<2) throw Error('请至少保留一个项目文件夹');
        await fs.rename(dir,path.join(base(),'.removed-'+randomUUID())); rows=rows.filter(r=>r!==row);
        retired.add(key(row.folderId,row.projectId));
      } else if(a.op==='export') {
        if(a.payload?.format!=='wandou-node-project' || !Array.isArray(a.payload.canvas?.nodes)) throw Error('导出内容无效');
        file=path.join(dir,row.name+'-'+Date.now()+'-'+randomUUID().slice(0,8)+'.wandou-project.json'); await atomic(file,a.payload);
      } else throw Error('未知项目操作');
    }
    return {success:true, projects:rows, id:row?.id, file};
  }
  async function existing() {
    if(readyRoot!==base()) {
      try { await fs.access(path.join(base(),'.catalog-v1.json')); }
      catch(e){if(e.code==='ENOENT')return null;throw e;}
      await init({});
    }
    return {success:true,state:{folderCatalog:true,projects:rows,savedAt:Date.now()}};
  }
  return {run,resolve,existing:()=>run(existing),action:a=>run(()=>action(a))};
};
