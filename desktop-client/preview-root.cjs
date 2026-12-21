'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const name='豌豆工作站3.0';
function writable(dir){
  fs.mkdirSync(dir,{recursive:true});
  const probe=path.join(dir,'.write-'+crypto.randomUUID());
  fs.closeSync(fs.openSync(probe,'wx'));
  fs.unlinkSync(probe);
}
// Remember only which default was chosen. Custom libraries still follow project-storage.json.
module.exports=function previewRoot({appData,drive=process.platform==='win32'?'D:\\':null}){
  const local=path.join(appData,name),primary=drive&&path.join(drive,'AI','Data',name);
  const marker=path.join(appData,'.wandou-studio-root-v3');
  let mode;
  try{mode=fs.readFileSync(marker,'utf8')}catch(e){if(e.code!=='ENOENT')throw e}
  if(mode==='D'){
    if(!primary||!fs.statSync(primary,{throwIfNoEntry:false})?.isDirectory())throw Error('原来的 D 盘项目目录暂不可用，请恢复连接后重试，未创建空白库。');
    return primary;
  }
  if(mode==='local')return local;
  if(mode!==undefined)throw Error('保存位置设置损坏，请保留原项目目录并检查设置。');
  if(primary&&fs.existsSync(primary)&&fs.statSync(primary).isDirectory()){
    // Never select an empty replacement when a real library is inaccessible.
    if(fs.readdirSync(primary).length){writable(primary);mode='D'}
    else {try{writable(primary);mode='D'}catch{mode='local'}}
  }
  else if(fs.existsSync(local)||!drive||!fs.existsSync(drive))mode='local';
  else{
    try{writable(primary);mode='D'}catch{mode='local'}
  }
  if(mode==='local')writable(local);
  fs.mkdirSync(appData,{recursive:true});
  try{fs.writeFileSync(marker,mode,{flag:'wx'})}
  catch(e){if(e.code!=='EEXIST')throw e;return previewRoot({appData,drive})}
  return mode==='D'?primary:local;
};
