'use strict';
async function prompt(event,states){
  const {BrowserWindow,dialog}=require('electron');
  const owner=BrowserWindow.fromWebContents(event.sender);
  if(!owner||owner.isDestroyed())return states.length;
  const button=(state,name)=>state.ready?'使用'+name:'下载'+name+'（'+Math.ceil((state.totalBytes-state.received)/1048576)+' MiB）';
  const {response}=await dialog.showMessageBox(owner,{
    type:'question',title:'本地转写',message:'选择本地语音模型',
    detail:'中文快版适合普通话，停止录音后可自动转写。轻量版和增强版支持多种语言，增强版需要更多内存。仅在本机识别，保留已装模型。',
    buttons:[...states.map((s,i)=>button(s,['轻量版','增强版','中文快版'][i])),'取消'],defaultId:states.length,cancelId:states.length
  });
  return response;
}
// A renderer can ask for a fixed model, never pass a path, URL, audio or text.
module.exports=function speechBridge({handleDesktop,trusted,model,files,select=prompt}){
  const baseURL='wandou-speech://local/';
  const routes=new Map(files.map(f=>[baseURL+f.path.slice(1),{path:f.path,pack:model}]));
  const packs=new Map([['tiny',model],['small',model.small],['zh',model.zh]].filter(([,pack])=>pack));
  for(const pack of packs.values())for(const f of pack.files||[]){
    const url=baseURL+f.path.slice(1);
    if(!routes.has(url))routes.set(url,{path:f.path,pack});
  }
  const state=(key,data)=>({...data,key,choices:!!model.small,baseURL});
  let picking=false;
  handleDesktop('desktop:speech-model',async(event,action)=>{
    if(!trusted(event))return null;
    if(action==='cancel'){model.cancel();return {cancelled:true}}
    if(action==='choose'&&model.small&&!picking){
      picking=true;
      try{
        const states=await Promise.all([...packs.values()].map(pack=>pack.status()));
        if(!trusted(event)||states.some(s=>s.downloading))return null;
        const choice=await select(event,states);
        if(!trusted(event)||!Number.isInteger(choice)||!states[choice])return null;
        return state([...packs.keys()][choice],states[choice]);
      }finally{picking=false}
    }
    if(typeof action!=='string'||!/^(status|install)(-(small|zh))?$/.test(action))return null;
    const key=action.split('-')[1]||'tiny';
    const pack=packs.get(key);
    if(!pack)return null;
    if(action.startsWith('status'))return state(key,await pack.status());
    const onProgress=data=>{
      try{if(!event.sender.isDestroyed()&&trusted(event))event.sender.send('desktop:speech-progress',data)}catch{/* tab closed */}
    };
    try{return state(key,await pack.install({onProgress}))}
    catch{return {ready:false,error:'未完成下载或校验，请重试。'}}
  });
  return async function handle(request){
    const route=routes.get(request.url);
    const origin=request.headers?.get('origin');
    if(origin&&!['null','file://','wandou-speech://local'].includes(origin))return new Response(null,{status:403});
    if(request.method!=='GET'||!route)return new Response(null,{status:404});
    try{
      const {data,mime}=await route.pack.read(route.path);
      return new Response(data,{headers:{'Content-Type':mime,'Content-Length':String(data.length),
        'Access-Control-Allow-Origin':origin||'null','Cross-Origin-Resource-Policy':'cross-origin',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }catch{return new Response(null,{status:404})}
  };
};
