'use strict';
// Only retire a proven empty, unusable LevelDB envelope before Chromium opens it.
// Existing tables/unknown files never authorize rebuilding. Originals are moved,
// not deleted; a durable journal blocks startup until every move is verified.
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const database='file__0.indexeddb.leveldb',blobs='file__0.indexeddb.blob',inflight=new Map();
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const norm=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
function fail(message){throw Object.assign(Error('画布缓存恢复未完成，原数据已保留。'+message),{code:'INDEXEDDB_RECOVERY_BLOCKED'});}
async function exists(p){try{await fsp.lstat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function ordinary(p,directory){const s=await fsp.lstat(p);if(s.isSymbolicLink()||s.isDirectory()!==directory||(!directory&&!s.isFile())||norm(await fsp.realpath(p))!==norm(p))fail('目录包含链接或重定向，请恢复原路径后重试。');return s;}
async function snapshot(root){
 await ordinary(root,true);const files={},directories=[];
 async function walk(dir){for(const entry of await fsp.readdir(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name),relative=path.relative(root,file).replaceAll('\\','/'),before=await ordinary(file,entry.isDirectory());
  if(entry.isDirectory()){directories.push(relative);await walk(file);}else{
   const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);
   const after=await ordinary(file,false);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ino!==after.ino)fail('缓存文件仍在变化，请完全退出软件后重试。');
   files[relative]={bytes:after.size,sha256:h.digest('hex')};
  }
 }}await walk(root);return {directories:directories.sort(),files:Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b)))};
}
async function verify(root,expected){if(JSON.stringify(await snapshot(root))!==JSON.stringify(expected))fail('缓存文件与恢复记录不一致，未覆盖任何文件。');}
async function readJson(file){const s=await ordinary(file,false);if(s.size>8*1024*1024)fail('恢复记录过大。');try{return JSON.parse(await fsp.readFile(file,'utf8'));}catch{fail('恢复记录无法读取。');}}
async function writeNewJson(file,value){
 if(await exists(file))fail('恢复记录位置已被占用。');
 const temp=file+'.'+crypto.randomUUID()+'.tmp',h=await fsp.open(temp,'wx');
 try{await h.writeFile(JSON.stringify(value,null,2),'utf8');await h.sync();}finally{await h.close();}
 if(await exists(file))fail('恢复记录位置发生变化。');await fsp.rename(temp,file);
}
async function recover({sessionPath,assertInactive,fault=async()=>{}}){
 if(typeof assertInactive!=='function')throw TypeError('A native inactive-session guard is required');
 sessionPath=path.resolve(sessionPath);const key=norm(sessionPath);
 if(inflight.has(key))return inflight.get(key);
 const task=(async()=>{
  const index=path.join(sessionPath,'IndexedDB'),recoveryRoot=path.join(sessionPath,'indexeddb-recovery'),pending=path.join(recoveryRoot,'pending.json');
  async function guard(){if(await assertInactive()!==true)fail('工作台仍在使用缓存，请退出后重试。');await ordinary(sessionPath,true);}
  await guard();
  if(await exists(recoveryRoot))await ordinary(recoveryRoot,true);
  let plan=await exists(pending)?await readJson(pending):null;
  if(!await exists(index)){if(plan)fail('待完成的恢复事务找不到原缓存目录，请恢复目录后重试。');return {recovered:false,status:'absent'};}
  await ordinary(index,true);
  if(!plan){
   const db=path.join(index,database);if(!await exists(db))return {recovered:false,status:'absent'};await ordinary(db,true);
   const current=path.join(db,'CURRENT');if(!await exists(current))return {recovered:false,status:'not-proven-empty'};
   if((await ordinary(current,false)).size>128)return {recovered:false,status:'not-proven-empty'};
   const target=(await fsp.readFile(current,'utf8')).trim();if(!/^MANIFEST-\d+$/.test(target))return {recovered:false,status:'not-proven-empty'};
   if(await exists(path.join(db,target)))return {recovered:false,status:'manifest-present'};
   const names=(await fsp.readdir(db)).sort();if(JSON.stringify(names)!==JSON.stringify(['CURRENT','LOCK','LOG','LOG.old'].sort()))return {recovered:false,status:'not-proven-empty'};
   for(const name of ['LOCK','LOG','LOG.old'])if((await ordinary(path.join(db,name),false)).size!==0)return {recovered:false,status:'not-proven-empty'};
   const blob=path.join(index,blobs),id=crypto.randomUUID();
   plan={format:'wandou-indexeddb-recovery',version:1,id,createdAt:Date.now(),reason:'missing-manifest-with-no-tables',snapshots:{[database]:await snapshot(db),[blobs]:await exists(blob)?await snapshot(blob):null}};
   await guard();await fsp.mkdir(recoveryRoot,{recursive:true});await ordinary(recoveryRoot,true);await fsp.mkdir(path.join(recoveryRoot,id));
   await writeNewJson(pending,plan);await fault('after-journal');
  }
  if(plan.format!=='wandou-indexeddb-recovery'||plan.version!==1||!uuid.test(plan.id||'')||plan.reason!=='missing-manifest-with-no-tables'||!plan.snapshots||!plan.snapshots[database]||!Object.hasOwn(plan.snapshots,blobs))fail('恢复记录不匹配。');
  const backup=path.join(recoveryRoot,plan.id);await ordinary(backup,true);
  // Validate the complete set before the first move, including crash resumes.
  for(const name of [blobs,database]){
   const source=path.join(index,name),preserved=path.join(backup,name),hasSource=await exists(source),hasPreserved=await exists(preserved),expected=plan.snapshots[name];
   if(expected===null){if(hasSource||hasPreserved)fail('恢复期间出现了新的缓存文件。');continue;}
   if(hasSource===hasPreserved)fail('恢复源与备份位置冲突或文件缺失。');await verify(hasSource?source:preserved,expected);
  }
  for(const name of [blobs,database]){
   if(plan.snapshots[name]===null)continue;const source=path.join(index,name),preserved=path.join(backup,name);
   if(await exists(preserved))continue;
   await guard();await ordinary(index,true);await ordinary(backup,true);await verify(source,plan.snapshots[name]);await fault('before-move-'+name);
   await fsp.rename(source,preserved);await verify(preserved,plan.snapshots[name]);await fault('after-move-'+name);
  }
  await guard();const receipt=path.join(backup,'receipt.json');
  if(!await exists(receipt))await writeNewJson(receipt,{...plan,completedAt:Date.now(),success:true});
  else {const saved=await readJson(receipt);if(saved.id!==plan.id||saved.success!==true||JSON.stringify(saved.snapshots)!==JSON.stringify(plan.snapshots))fail('恢复收据不匹配。');}
  await fault('before-complete');if(await exists(path.join(backup,'transaction.json')))fail('恢复事务归档位置冲突。');
  await fsp.rename(pending,path.join(backup,'transaction.json'));
  return {recovered:true,status:'recovered',backupDirectory:backup};
 })();inflight.set(key,task);try{return await task;}finally{if(inflight.get(key)===task)inflight.delete(key);}
}
module.exports={recover,snapshot};
