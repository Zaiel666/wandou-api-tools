'use strict';
const {BrowserWindow,ipcMain,screen}=require('electron');
const path=require('path');
const page=path.join(process.resourcesPath,'app','workspace','setup.html');
module.exports=async function wizard(actions){
 const area=screen.getPrimaryDisplay().workAreaSize;
 const win=new BrowserWindow({width:Math.min(area.width,860),height:Math.min(area.height,622),frame:false,show:false,resizable:false,maximizable:false,backgroundColor:'#F0F2F7',
   icon:path.join(process.resourcesPath,'app','logo.ico'),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'install-preload.cjs'),partition:'setup-wizard'}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 const update=data=>{if(!win.isDestroyed())win.webContents.send('setup:progress',data)};
 win.on('close',e=>{if(actions.busy())e.preventDefault()});
 win.on('closed',()=>ipcMain.removeHandler('setup:action'));
 ipcMain.handle('setup:action',async(event,op,value)=>{
   try{
     if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)throw Error('无效安装请求');
     if(op==='size'&&Number.isFinite(value)){
       const work=screen.getDisplayMatching(win.getBounds()).workAreaSize;
       const height=Math.max(290,Math.min(950,value)),zoom=Math.min(1,(work.width-12)/860,(work.height-12)/height);
       win.webContents.setZoomFactor(zoom);win.setContentSize(Math.ceil(860*zoom),Math.ceil(height*zoom));win.center();win.show();return;
     }
     if(op==='min'){win.minimize();return}
     if(op==='close'){win.close();return}
     return await actions.call(op,value,win,update)
   }catch(e){return {error:String(e.message).slice(0,250)}}
 });
 await win.loadFile(page);
 return {win,update}
}