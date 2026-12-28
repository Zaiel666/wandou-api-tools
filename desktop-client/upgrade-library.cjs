'use strict';
// A 2.x installation is never used as a writable 3.x library. Commit a
// verified recovery copy first and atomically publish a distinct working copy.
const fs=require('node:fs'),f=fs.promises,p=require('node:path'),crypto=require('node:crypto');
const project='project-storage.json',browser='browser-session-storage.json',ready='升级记录.json';
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const abs=x=>p.resolve(x).toLowerCase(),inside=(x,y)=>abs(x)===abs(y)||abs(x).startsWith(abs(y)+p.sep);
const fail=msg=>{throw new Error(msg)};
async function exists(file){try{await f.lstat(file);return true}catch(e){if(e.code==='ENOENT')return false;throw e}}
async function ordinary(file,dir){
 const st=await f.lstat(file);
 if(st.isSymbolicLink()||!(dir?st.isDirectory():st.isFile())||abs(await f.realpath(file))!==abs(file))fail('项目中存在重定向或特殊文件，已停止迁移。');
 return st;
}
async function load(file){await ordinary(file,false);return JSON.parse((await f.readFile(file,'utf8')).replace(/^\uFEFF/,''))}
async function write(file,v){
 const t=file+'.'+crypto.randomUUID()+'.part';const fd=await f.open(t,'wx');
 try{await fd.writeFile(JSON.stringify(v,null,2));await fd.sync()}finally{await fd.close()}
 if(await exists(file))fail('目标配置已存在，未覆盖。');await f.rename(t,file)
}
async function sha(file){
 const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex')
}
async function inventory(dir){
 const list=[];await ordinary(dir,true);
 async function walk(rel){
   for(const ent of (await f.readdir(p.join(dir,rel),{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:1)){
     const name=p.join(rel,ent.name),file=p.join(dir,name);
     if(ent.isSymbolicLink())fail('检测到目录联接，未跟随链接。');
     if(ent.isDirectory()){await walk(name);continue}
     if(!ent.isFile())fail('存在非普通文件。');
     const stat=await f.lstat(file);if(stat.isSymbolicLink()||!stat.isFile())fail('文件已改变。');
     list.push({name,size:stat.size,time:stat.mtimeMs})
   }
 }
 await walk('');return list
}
function plan({app,exe,base,testRoot}){
 const dir=p.dirname(exe),bridge=p.basename(dir)==='程序文件'&&p.basename(exe)==='豌豆AI工具.exe';
 const legacy=testRoot||p.join(app.getPath('appData'),'豌豆AI');
 const installed=testRoot?testRoot+'-portable-program':p.dirname(dir);
 const standalone=testRoot||base;
 // Independent installs leave a previously used 3.x profile alone. Never merge
 // a pair of live IndexedDB databases or silently substitute either one.
 const fresh=!fs.existsSync(p.join(standalone,'偏好设置',project));
 const prior=p.join(legacy,project);
 const resume=fs.existsSync(p.join(standalone,'偏好设置','升级事务.json'));
 const active=bridge||(!testRoot&&(resume||fresh&&fs.existsSync(prior)));
 if(!active)return {root:standalone};
 const root=bridge?p.join(installed,'豌豆工作站3.0'):standalone;
 return {root,legacy,installed:bridge?installed:null,bridge};
}
async function migrate({root,legacy,installed,bridge},{progress=()=>{},fault=async()=>{},link,space=async d=>{const s=await f.statfs(d);return s.bavail*s.bsize}}={}){
 if(!legacy)return;
 const profile=p.join(root,'偏好设置'),route=p.join(profile,project),note=p.join(profile,ready);
 await ordinary(profile,true);
 if(await exists(note)){
   const r=await load(note);if(r.complete!==true||!await exists(route)||!await exists(p.join(profile,browser)))fail('升级记录不完整，未创建空项目。');
   return r;
 }
 const c=await load(p.join(legacy,project)),b=await load(p.join(legacy,browser));
 const active=c.active;
 if(c.version!==1||!active||!idPattern.test(active.id)||!p.isAbsolute(active.directory||'')||c.pending&&c.pending.status!=='failed'||!['portable','custom',undefined].includes(active.mode))fail('旧版存储配置尚未就绪，请先完成旧版保存或迁移。');
 if(abs(active.directory)===abs(p.parse(active.directory).root))fail('项目库不能是整块磁盘。');
 const from=active.mode==='portable'&&installed?p.join(installed,'豌豆AI数据'):active.directory;
 await ordinary(from,true);
 const mark=await load(p.join(from,'.wandou-project-storage.json')),session=await load(p.join(from,'browser-session','.wandou-browser-session.json'));
 if(mark.version!==1||session.version!==1||session.ready!==true||!p.isAbsolute(b.target||'')||abs(b.target)!==abs(p.join(active.directory,'browser-session'))||mark.format!=='wandou-project-storage'||mark.id!==active.id||b.status!=='active'||b.format!=='wandou-browser-session-route'||b.version!==1||abs(b.legacyProfileRoot)!==abs(legacy)||!idPattern.test(b.id)||session.format!=='wandou-browser-session'||b.id!==session.id)fail('原项目与浏览器存储标记不一致，未打开空项目。');
 const scope=crypto.createHash('sha256').update(abs(root)).digest('hex').slice(0,12);
 const dest=!bridge||active.mode==='portable'?p.join(root,'豌豆AI数据'):p.join(p.dirname(from),'豌豆工作站3.0-'+scope,'豌豆AI数据');
 const backup=p.join(p.dirname(from),'豌豆升级备份-2.0-'+active.id+'-'+scope);
 if(inside(dest,from)||inside(from,dest)||inside(backup,from)||inside(from,backup)||inside(backup,dest)||inside(dest,backup))fail('备份与项目目录重叠。');
 if(await exists(route)&&!await exists(p.join(profile,'升级事务.json')))fail('已存在其他项目库，已保留两边数据。');
 await f.mkdir(p.dirname(dest),{recursive:true});await ordinary(p.dirname(dest),true);
 const journal=p.join(profile,'升级事务.json'),token={source:from,id:active.id,session:b.id,dest,backup};
 if(await exists(journal)){
   if(JSON.stringify(await load(journal))!==JSON.stringify(token))fail('升级途中项目路径发生变化。');
 }else{
   if(await exists(dest)||await exists(p.join(profile,browser)))fail('目标项目库已有数据，未合并或覆盖。');
   await write(journal,token)
 }
 progress('正在核对 2.0 项目和素材…');
 const list=await inventory(from),bytes=list.reduce((t,a)=>t+a.size,0);
 const reserved=64*1024*1024;
 const jobs=[backup,dest].filter(d=>!fs.existsSync(d)),cost=new Map();
 for(const path of jobs){const disk=p.parse(path).root.toLowerCase();cost.set(disk,(cost.get(disk)||0)+bytes)}
 for(const [disk,size] of cost)if(await space(disk)<size+reserved)fail('空间不足，请为项目备份和工作副本预留 '+Math.ceil((size+reserved)/1048576)+' MB。旧项目未更改。');
 // Link-free copy, bounded memory and resumable private staging. No hard links
 // to mutable media or LevelDB. Hash source and copies before publication.
 const records=[];
 async function snapshot(src,target,label,initial){
   const complete=await exists(target),stage=complete?target:target+'.partial-'+active.id;
   if(!complete&&!await exists(stage))await f.mkdir(stage);
   await ordinary(stage,true);
   const expected=new Set(list.map(x=>x.name));
   const suffix='.wd-copy-'+active.id;
   for(const item of await inventory(stage)){
     if(expected.has(item.name))continue;
     if(!complete&&item.name.endsWith(suffix)&&expected.has(item.name.slice(0,-suffix.length))){
       const partial=p.join(stage,item.name);
       await ordinary(partial,false);
       await f.unlink(partial);continue
     }
     fail('目标中发现未知文件，未覆盖。')
   }
   for(const [i,x] of list.entries()){
     if(i%25===0||i===list.length-1)progress(label+' '+(i+1)+' / '+list.length);
     const a=p.join(src,x.name),z=p.join(stage,x.name);
     const hash=initial?await sha(a):records[i].sha256;
     if(initial)records.push({name:x.name,bytes:x.size,sha256:hash});
     if(!await exists(z)){
       if(complete)fail('已完成的备份或副本缺少文件。');
       await f.mkdir(p.dirname(z),{recursive:true});
       await ordinary(p.dirname(z),true);
       const tmp=z+suffix;
       if(expected.has(x.name+suffix))fail('项目文件重名，未覆盖。');
       await f.copyFile(a,tmp,fs.constants.COPYFILE_EXCL);
       await fault('copied',i);
       if((await ordinary(tmp,false)).size!==x.size||await sha(tmp)!==hash)fail('新文件写入不完整，请重试。');
       if(await exists(z))fail('目标发生变化。');
       await f.rename(tmp,z);
     }else if((await ordinary(z,false)).size!==x.size||await sha(z)!==hash)fail('文件校验失败，未替换旧项目。');
     await fault('file',i)
   }
   if(initial&&JSON.stringify(list)!==JSON.stringify(await inventory(from)))fail('旧项目仍在写入，请先关闭旧版再重试。');
   if(!complete)await f.rename(stage,target);
 }
 await snapshot(from,backup,'正在备份旧项目',true);
 const receipt=backup+'.json';
 const summary={...token,files:records,bytes,active:{directory:active.directory,id:active.id,mode:active.mode},browser:{id:b.id,target:b.target,legacyProfileRoot:b.legacyProfileRoot}};
 if(!await exists(receipt))await write(receipt,summary);
 else if(JSON.stringify(await load(receipt))!==JSON.stringify(summary))fail('已有备份属于其他版本，未覆盖。');
 await fault('backed-up');
 await snapshot(backup,dest,'正在恢复到 3.0',false);
 if(JSON.stringify(list)!==JSON.stringify(await inventory(from)))fail('旧项目在复制期间发生变化。');
 const config={version:1,active:{...active,directory:dest,mode:abs(dest)===abs(p.join(root,'豌豆AI数据'))?'portable':'custom'},pending:null};
 const sessionConfig={format:b.format,version:1,id:b.id,status:'active',legacyProfileRoot:profile,target:p.join(dest,'browser-session')};
 for(const [file,obj] of [[p.join(profile,browser),sessionConfig],[route,config]]){
   if(!await exists(file))await write(file,obj);
   else if(JSON.stringify(await load(file))!==JSON.stringify(obj))fail('新版本已有不同数据配置，未覆盖。');
 }
 await fault('routes');
 const result={...token,files:list.length,bytes,complete:true,at:Date.now()};
 await write(note,result);
 // Repoint only the copies of shortcuts generated by the original app.
 if(link)for(const row of records){
   if(p.basename(p.dirname(row.name))!=='原图快捷方式'||!/^原图-[a-f0-9]{20}\.lnk$/i.test(p.basename(row.name)))continue;
   const shortcut=p.join(dest,row.name);
   try{
     const {target}=link.readShortcutLink(shortcut);
     if(inside(target,p.join(from,'canvas-media'))){
       const local=p.join(dest,p.relative(from,target));if(await exists(local))link.writeShortcutLink(shortcut,'update',{target:local});
     }
   }catch{/* Never modify the original shortcut or backup. */}
 }
 return result;
}
module.exports={plan,migrate};
