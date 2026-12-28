const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('setup',{
 send:(op,value)=>ipcRenderer.invoke('setup:action',op,value),
 status:fn=>ipcRenderer.on('setup:progress',(_,data)=>fn(data))
});