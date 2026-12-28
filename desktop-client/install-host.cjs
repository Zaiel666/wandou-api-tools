'use strict';
const {app,dialog,shell}=require('electron'),fs=require('original-fs'),f=fs.promises,crypto=require('crypto'),p=require('path'),cp=require('child_process');
const source=p.dirname(process.execPath);
const privatePath=fs.mkdtempSync(p.join(app.getPath('temp'),'wd-setup-session-'));
app.setPath('userData',privatePath);
app.on('quit',()=>{
 try{
   if(p.dirname(privatePath)===app.getPath('temp')&&p.basename(privatePath).startsWith('wd-setup-session-')&&fs.realpathSync(privatePath)===privatePath)
     fs.rmSync(privatePath,{recursive:true,force:true});
 }catch{/* Some Chromium processes retain cache handles during exit. */}
});
const work=p.dirname(source);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function fileHash(file){const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex')}
const eq=(x,y)=>p.resolve(x).toLowerCase()===p.resolve(y).toLowerCase();
async function checkAncestors(value){
 if(!/^[a-z]:\\/i.test(value)||value.length>150||p.parse(value).root===value)throw Error('请选择本机独立文件夹。');
 for(let dir=value;;dir=p.dirname(dir)){
   try{const st=await f.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||!eq(await f.realpath(dir),dir))throw Error('目录包含文件或链接，请选择其他本地文件夹。');}
   catch(e){if(e.code!=='ENOENT')throw e}
   if(p.dirname(dir)===dir)break;
 }
}
const test=process.env.WANDOU_TEST_USER_DATA_DIR;
const testing=test&&p.dirname(test).toLowerCase().startsWith(p.join(app.getPath('temp'),'wd-install-test-').toLowerCase());
const roaming=app.getPath('appData');
const base=testing?test:(process.env.LOCALAPPDATA||roaming);
const defaultInstall=p.join(base,testing?'Apps':'Programs','豌豆工作站');
const defaultOutput=p.join(testing?p.join(base,'Data'):roaming,'豌豆工作站3.0');
let marker='';
if(!testing){
 try{marker=fs.readFileSync(p.join(roaming,'.wandou-studio-root-v3'),'utf8').trim()}catch{}
}
// An old drive marker is a discovery hint only. Do not create a fresh library
// there simply because the volume exists.
const markedVolume=/^[a-z]$/i.test(marker)?marker.toUpperCase()+':\\':'';
function legacyDirectory(volume,category,name) {
 return p.join(volume,'AI',category,name);
}
function detectExistingInstall(){
 if(testing)return null;
 const candidates=[];
 try{
   for(const name of ['豌豆工作站.lnk','豌豆工作站 3.0.lnk']){
     const lnk=p.join(app.getPath('desktop'),name);
     if(fs.existsSync(lnk)){
       const t=shell.readShortcutLink(lnk)?.target;
       if(t&&p.basename(t)==='豌豆工作站.exe')candidates.push(p.dirname(t));
     }
   }
 }catch{}
 candidates.push(defaultInstall);
 for(const root of new Set([markedVolume,p.parse(source).root,p.parse(base).root])){
   if(/^[a-z]:\\$/i.test(root))candidates.push(legacyDirectory(root,'Apps','豌豆工作站'));
 }
 for(const dir of candidates){
   if(dir&&fs.existsSync(p.join(dir,'豌豆工作站.exe'))&&fs.existsSync(p.join(dir,'resources','app.asar')))return dir;
 }
 return null;
}
const detectedInstall=detectExistingInstall();
function existingOutput(dir){
 if(testing)return defaultOutput;
 if(dir){
   try{
     const cfg=JSON.parse(fs.readFileSync(p.join(dir,'工作站数据位置.json'),'utf8'));
     if(typeof cfg?.root==='string'&&/^[a-z]:[\\/]./i.test(cfg.root))return cfg.root;
   }catch{}
 }
 if(marker==='local')return defaultOutput;
 const root=markedVolume||(dir&&p.parse(dir).root);
 if(root&&/^[a-z]:\\$/i.test(root)){
   const data=legacyDirectory(root,'Data','豌豆工作站3.0');
   if(fs.existsSync(p.join(data,'偏好设置','project-storage.json')))return data;
 }
 return defaultOutput;
}
let install=detectedInstall||defaultInstall;
let output=existingOutput(detectedInstall);
const suggested=output;
let busy=false,done=false;
const pkgVersion=(()=>{try{return require('./package.json').version||'3.0.8'}catch{return '3.0.8'}})();
function isExistingWorkstation(dir){
 return fs.existsSync(dir)&&fs.existsSync(p.join(dir,'豌豆工作站.exe'))&&fs.existsSync(p.join(dir,'resources','app.asar'));
}
function config(){
 let space='请检查磁盘';
 try{const v=fs.statfsSync(p.parse(output).root);space='可用 '+(v.bavail*v.bsize/1073741824).toFixed(1)+' GB'}catch{}
 const existing=isExistingWorkstation(install);
 return {version:pkgVersion,install,output,space,existing,hint:existing?'检测到已有工作站（将自动关闭旧版并原位覆盖升级）':'独立程序目录'}
}
async function installFiles(links,update){
 await checkAncestors(install);await checkAncestors(output);
 const nested=(a,b)=>eq(a,b)||a.toLowerCase().startsWith(b.toLowerCase()+'\\');
 if(nested(install,output)||nested(output,install)||nested(install,work)||nested(output,work))throw Error('请分开选择程序和数据目录。');
 const nonEmpty=fs.existsSync(install)&&(await f.readdir(install)).length>0;
 const upgradingExisting=nonEmpty&&isExistingWorkstation(install);
 if(nonEmpty&&!upgradingExisting)throw Error('该文件夹包含其他文件，请选择空文件夹或原豌豆工作站目录。');
 if(fs.existsSync(output)&&(await f.readdir(output)).length&&!eq(output,suggested)&&!upgradingExisting)throw Error('新数据目录需为空，现有文件不会被覆盖。');
 const manifest=await f.readFile(p.join(work,'hashes.txt'));
 if(hash(manifest)!==process.argv.find(x=>x.startsWith('--check-list='))?.slice(13))throw Error('安装清单校验失败。');
 const list=manifest.toString().trim().split(/\r?\n/).map(line=>[line.slice(66),line.slice(0,64)]);
 const parent=p.dirname(install);await f.mkdir(parent,{recursive:true});
 const stage=await f.mkdtemp(p.join(parent,'.wandou-new-'));
 let bytes=0,total=0;
 try{
   for(const [n] of list){
     if(p.isAbsolute(n)||n.split(/[\\/]/).includes('..')||!n)throw Error('安装路径无效');
     total+=(await f.stat(p.join(source,n))).size;
   }
   const v=await f.statfs(parent);if(v.bavail*v.bsize<total+16777216)throw Error('程序安装盘剩余空间不足。');
   await f.mkdir(output,{recursive:true});const probe=p.join(output,'.write-'+crypto.randomUUID());await f.writeFile(probe,'',{flag:'wx'});await f.unlink(probe);
   let last=-1;
   for(const [n,expected] of list){
     const target=p.join(stage,n);await f.mkdir(p.dirname(target),{recursive:true});
     await f.copyFile(p.join(source,n),target,fs.constants.COPYFILE_EXCL);
     if(await fileHash(target)!==expected)throw Error('安装文件校验失败，请重新下载。');
     bytes+=(await f.stat(target)).size;const pct=Math.floor(bytes*98/total);
     if(pct!==last){last=pct;update({pct,message:'正在写入并校验 '+p.basename(n).slice(0,36)})}
   }
   await f.writeFile(p.join(stage,'工作站数据位置.json'),JSON.stringify({root:output}),{flag:'wx'});
   await checkAncestors(install);
   let backupPath='';
   const backupRoot=install+'-更新备份';
   if(upgradingExisting){
     // Gracefully close any running instance inside the target install folder before swapping
     try{
       const targetExe=p.join(install,'豌豆工作站.exe').replace(/'/g,"''");
       cp.execFileSync('powershell.exe',['-NoProfile','-Command',
         "Get-Process -Name '豌豆工作站' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '" + targetExe + "' } | ForEach-Object { $_.CloseMainWindow() | Out-Null }; Start-Sleep -Milliseconds 1200; Get-Process -Name '豌豆工作站' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '" + targetExe + "' } | Stop-Process -Force -ErrorAction SilentlyContinue"
       ],{windowsHide:true,timeout:8000});
     }catch{}
     const stamp=new Date().toISOString().replace(/[-:T]/g,'').slice(0,14)+'-'+crypto.randomBytes(3).toString('hex');
     await f.mkdir(backupRoot,{recursive:true});
     backupPath=p.join(backupRoot,'upgrade-'+stamp);
     let renamed=false;
     for(let attempt=0;attempt<5;attempt++){
       try{await f.rename(install,backupPath);renamed=true;break;}
       catch{await new Promise(r=>setTimeout(r,600));}
     }
     if(!renamed)throw Error('原工作站正在运行或文件被占用，请先保存并退出豌豆工作站后再试。');
   }else if(fs.existsSync(install)){
     await f.rmdir(install);
   }
   try{
     await f.rename(stage,install);done=true;
     // Remove temporary swap backup once atomic upgrade succeeds so no duplicate old versions pile up
     if(backupPath&&fs.existsSync(backupPath)){
       try{await f.rm(backupPath,{recursive:true,force:true});}catch{}
       try{if(fs.existsSync(backupRoot)&&(await f.readdir(backupRoot)).length===0)await f.rmdir(backupRoot);}catch{}
     }
   }
   catch(err){
     if(backupPath&&fs.existsSync(backupPath)&&!fs.existsSync(install)){try{await f.rename(backupPath,install)}catch{}}
     throw err;
   }
 }finally{
   if(!done&&eq(p.dirname(stage),parent)&&p.basename(stage).startsWith('.wandou-new-')&&eq(await f.realpath(stage),stage))await f.rm(stage,{recursive:true,force:true});
 }
 const warnings=[];
 if(links)for(const folder of (testing?[p.join(base,'Desktop'),p.join(base,'Start')]:[app.getPath('desktop'),p.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs')])){
   try{
     await f.mkdir(folder,{recursive:true});const target=p.join(install,'豌豆工作站.exe');
     const file=p.join(folder,'豌豆工作站.lnk');
     if(!shell.writeShortcutLink(file,{target,cwd:install,icon:target,iconIndex:0,description:'豌豆工作站'}))throw Error();
     for(const oldName of ['豌豆工作站 3.0.lnk','豌豆工作站 3.0.3.lnk']){
       const legacyLnk=p.join(folder,oldName);
       if(fs.existsSync(legacyLnk))try{await f.unlink(legacyLnk);}catch{}
     }
   }catch{warnings.push('快捷方式更新失败，请从安装位置打开。')}
 }
 update({pct:100,message:'安装完成'});return {output,warning:warnings[0]}
}
app.whenReady().then(async()=>{
 const wizard=require('./setup-window.cjs');
 await wizard({busy:()=>busy,async call(op,value,win,update){
   if(op==='config')return config();
   if(busy)throw Error('正在安装。');
   if(op==='launch'&&done){
     const env={...process.env};if(testing)env.WANDOU_TEST_USER_DATA_DIR=output;
     const child=cp.spawn(p.join(install,'豌豆工作站.exe'),[],{cwd:install,env,detached:true,stdio:'ignore'});
     await new Promise((resolve,reject)=>child.once('spawn',resolve).once('error',reject));
     child.unref();win.close();return
   }
   if(done)throw Error('安装已经完成');
   if(op==='pick'&&['install','output'].includes(value)){
     const r=await dialog.showOpenDialog(win,{title:value==='install'?'选择软件安装位置':'选择数据位置',defaultPath:value==='install'?install:output,properties:['openDirectory','createDirectory']});
     if(!r.canceled){const dir=r.filePaths[0];await checkAncestors(dir);if(value==='install')install=dir;else output=dir}
     return config()
   }
   if(op==='install'&&value?.confirm===true){
     busy=true;try{return await installFiles(value.links===true,update)}finally{busy=false}
   }
   throw Error('请先确认软件和数据存储位置')
 }});
}).catch(e=>{dialog.showErrorBox('安装程序启动失败',e.message);app.quit()});
app.on('window-all-closed',()=>app.quit());
