import {matchSubject,placeImage} from './placement';
export type Asset={id:string,url:string,w:number,h:number};
export type Layer={id:string,name:string,asset:string,visible:boolean,kind:string,variants:string[],sourceAsset?:string};
export type Mark={id:string,n:number,shape:string,x:number,y:number,x2:number,y2:number,op:string,text:string,refs:string[],subject:string,tier:number};
export type Pic={recentRefs?:string[],renders?:Record<string,string[]>,id:string,name:string,used:number,original:string,layers:Layer[],history:{id:string,name:string,time:number,asset:string,snapshot?:Layer}[],undo:{layer:Layer,at:number}[],marks:Mark[],command:string,model:string,insets:any};
export const pics=new Map<string,Pic>(),assets=new Map<string,Asset>(),engine=(window as any).PsEngine,doc=engine.frame.contentDocument as Document;
export const uid=()=>crypto.randomUUID();
let db:IDBDatabase;
const read=(s:string)=>new Promise<any[]>((ok,no)=>{const r=db.transaction(s).objectStore(s).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
async function write(s:string,v:any){await new Promise<void>((ok,no)=>{const t=db.transaction(s,'readwrite');t.oncomplete=()=>ok();t.onabort=()=>no(t.error||new Error('图片写入事务已中断'));t.objectStore(s).put(v)})}
export async function start(){db=await new Promise<IDBDatabase>((ok,no)=>{const r=indexedDB.open('wandou-ps-stitch-v1',1);r.onupgradeneeded=()=>{for(const s of ['assets','pictures'])r.result.createObjectStore(s,{keyPath:'id'})};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});for(const a of await read('assets'))assets.set(a.id,{id:a.id,w:a.w,h:a.h,url:URL.createObjectURL(a.blob)});for(const p of await read('pictures'))pics.set(p.id,p)}
const unsaved=new Map<string,{pic:Pic}>();
export async function persist(p:Pic){
 const change={pic:p};unsaved.set(p.id,change);
 await write('pictures',p);
 if(unsaved.get(p.id)===change)unsaved.delete(p.id);
}
export async function flushPictures(){
 while(unsaved.size)await Promise.all([...unsaved.values()].map(change=>persist(change.pic)));
}
export async function asset(blob:Blob){const bitmap=await createImageBitmap(blob);const a={id:uid(),w:bitmap.width,h:bitmap.height};bitmap.close();await write('assets',{...a,blob});assets.set(a.id,{...a,url:URL.createObjectURL(blob)});return a.id}
export function get(id:string){const a=assets.get(id);if(!a)throw Error('本地图片资源缺失');return a}
export function layer(name:string,id:string,kind:string):Layer{return {id:uid(),name,asset:id,visible:true,kind,variants:[id]}}
export async function add(file:File){const id=await asset(file),p:Pic={id:uid(),used:Date.now(),name:file.name,original:id,layers:[layer('原图背景',id,'base')],history:[],undo:[],marks:[],command:'',model:'',insets:null};await persist(p);pics.set(p.id,p);return p}
export function canvas(w:number,h:number){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
export async function bitmap(id:string){return await createImageBitmap(await (await fetch(get(id).url)).blob())}
export async function draw(id:string,w?:number,h?:number){const im=await bitmap(id);try{const c=canvas(w||im.width,h||im.height);c.getContext('2d')!.drawImage(im,0,0,c.width,c.height);return c}finally{im.close()}}
export async function blend(p:Pic,ls=p.layers.filter(l=>l.visible),size?:[number,number]){const a=get(ls.at(-1)?.asset||p.original);const c=canvas(size?.[0]||a.w,size?.[1]||a.h);for(const l of ls){const im=await bitmap(l.asset);c.getContext('2d')!.drawImage(im,0,0,c.width,c.height);im.close()}return c}
export function png(c:HTMLCanvasElement){return new Promise<Blob>((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('PNG 编码失败')),'image/png'))}
export function tier(id:string){const a=get(id),edge=Math.max(a.w,a.h);return edge>=7680?8:edge>=3840?4:edge>=1920?2:edge>=960?1:0}
export function exact(l:Layer,t:number){return [...l.variants].reverse().find(id=>tier(id)===t)}
export function savedVersion(p:Pic,id:string):Layer|undefined{
 const active=p.layers.find(l=>l.id===id);if(active)return active;
 const h=p.history.find(entry=>entry.id===id);if(!h)return;
 const linked=p.layers.find(l=>l.asset===h.asset)||p.undo.find(item=>item.layer.asset===h.asset)?.layer;
 if(linked)return linked;
 if(!h.snapshot){
   const kind=h.name.includes('抠图')?'cut':h.name.includes('去背景')?'background':'history';
   h.snapshot=layer(h.name,h.asset,kind);
 }
 return h.snapshot;
}
export function available(ids:string[],t:number){
 const existing=[...ids].reverse().filter(id=>assets.has(id));
 return existing.find(id=>tier(id)===t)||existing.filter(id=>tier(id)>t).sort((a,b)=>tier(a)-tier(b))[0];
}
export function singleVariants(g:Pic,l:Layer){
 return [...l.variants,...g.renders?.[l.id+':'+l.asset]||[]];
}
export async function sizedPng(id:string,t?:number){
 const a=get(id);
 if(!t||tier(id)<=t)return png(await draw(id));
 const scale=t*1024/Math.max(a.w,a.h);
 return png(await draw(id,Math.max(1,Math.round(a.w*scale)),Math.max(1,Math.round(a.h*scale))));
}
export async function region(id:string,m:Mark){const im=await bitmap(id);try{const box=m.shape==='box',x=box?Math.min(m.x,m.x2):m.x2-.12,y=box?Math.min(m.y,m.y2):m.y2-.12,l=Math.max(0,x),t=Math.max(0,y),r=Math.min(1,box?Math.max(m.x,m.x2):m.x2+.12),b=Math.min(1,box?Math.max(m.y,m.y2):m.y2+.12);const w=Math.max(1,(r-l)*im.width),h=Math.max(1,(b-t)*im.height),scale=Math.min(1,640/Math.max(w,h));const c=canvas(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));c.getContext('2d')!.drawImage(im,l*im.width,t*im.height,w,h,0,0,c.width,c.height);return c.toDataURL('image/png')}finally{im.close()}}
export async function runEdit(p:Pic,mode:string,marks:Mark[],resolution:number,source?:string){
 const c=source?await draw(source):await blend(p),base=c.toDataURL('image/png'),refs=[{url:base,width:c.width,height:c.height,mediaType:'image'}];
  const detail:string[]=[];
 if(marks.length){
   const scale=Math.min(1,1600/Math.max(c.width,c.height));
   const guide=canvas(Math.max(1,Math.round(c.width*scale)),Math.max(1,Math.round(c.height*scale)));
   const ctx=guide.getContext('2d')!;ctx.drawImage(c,0,0,guide.width,guide.height);
   const length=Math.max(12,guide.width/70);
   for(const m of marks){
     const x=m.x*guide.width,y=m.y*guide.height,tx=m.x2*guide.width,ty=m.y2*guide.height;
     ctx.strokeStyle=m.shape==='box'?'#adc6ff':'#fc902e';ctx.lineWidth=Math.max(3,length/4);
     if(m.shape==='box')ctx.strokeRect(x,y,tx-x,ty-y);
     else {const a=Math.atan2(ty-y,tx-x);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(tx,ty);ctx.lineTo(tx-length*Math.cos(a-.48),ty-length*Math.sin(a-.48));ctx.moveTo(tx,ty);ctx.lineTo(tx-length*Math.cos(a+.48),ty-length*Math.sin(a+.48));ctx.stroke()}
     ctx.font='bold '+Math.round(length*1.3)+'px sans-serif';ctx.strokeStyle='#131316';ctx.fillStyle='#fff';ctx.strokeText('#'+m.n,x+3,y-3);ctx.fillText('#'+m.n,x+3,y-3);
   }
   refs.push({url:guide.toDataURL('image/png'),width:guide.width,height:guide.height,mediaType:'image'});
   detail.push('图1是要编辑的原图，图2是同一张图的编号定位示意。箭头尖端或方框内是修改位置，输出中不要绘制标记及编号。');
 }
const urls=new Map<string,string>();for(const m of marks){const pos=m.shape==='box'?'框选范围':'箭头起点到目标';let text='#'+m.n+' '+pos+'（归一化坐标）：'+[m.x,m.y,m.x2,m.y2].map(v=>v.toFixed(3)).join(', ')+'。'+(m.subject||'')+' '+m.text;
 for(const ref of m.refs){const a=get(ref);let url=urls.get(ref);if(!url){url=(await draw(ref)).toDataURL("image/png");urls.set(ref,url)}let ri=refs.findIndex(r=>r.url===url);if(ri<0){ri=refs.length;refs.push({url,width:a.w,height:a.h,mediaType:'image'})}text+=' 参考输入图'+(ri+1)+'仅对应本批注。'}detail.push(text)}
 const action:Record<string,string>={edit:'按编号修改原图，保留未标记部分。',cut:'只抠取指定位置的一个主体，保留原画布位置、画幅与透明背景。',background:'去掉整图背景，保留所有前景主体及透明通道。',delete:'移除指定物体并自然补全背景。','hd-alpha':'放大此透明素材，保留已有透明背景和主体位置。',hd:'仅提高原图清晰度，保留构图、透明区域、比例与细节。',expand:'只向外扩展边界，按原图风格自然延续。'};
 let blob=await engine.generate({mode,resolution:resolution+'K',model:p.model,refs,insets:p.insets,prompt:[action[mode],...detail,...(mode==='edit'?[p.command]:[])].join('\n')});
 if(mode==='cut'||mode==='background'||mode==='hd-alpha'){
   let im=await createImageBitmap(blob);
   try{
     const cc=canvas(Math.min(256,im.width),Math.min(256,im.height)),ctx=cc.getContext('2d')!;
     ctx.drawImage(im,0,0,cc.width,cc.height);
     const bytes=ctx.getImageData(0,0,cc.width,cc.height).data;
     let clear=false,solid=false;
     for(let i=3;i<bytes.length;i+=4){clear ||= bytes[i]<245;solid ||= bytes[i]>10}
     if(!clear||!solid)throw Error('渠道未返回有效透明主体，请检查所选模型。');
     if(mode==='cut'||(mode==='hd-alpha'&&source)){
       const pixelScale=Math.max(im.width,im.height)/Math.max(c.width,c.height);
       const w=Math.max(1,Math.round(c.width*pixelScale)),h=Math.max(1,Math.round(c.height*pixelScale));
       if(w!==im.width||h!==im.height){
         const frame=canvas(w,h),fit=Math.min(w/im.width,h/im.height),fw=im.width*fit,fh=im.height*fit;
         frame.getContext('2d')!.drawImage(im,(w-fw)/2,(h-fh)/2,fw,fh);
         blob=await png(frame);im.close();im=await createImageBitmap(blob);
       }
       const position=matchSubject(c,im,marks[0]);
       if(position)blob=await png(placeImage(im,position));
     }
   }finally{im.close()}
 }
 return await asset(blob)
}
function editableMask(source:HTMLCanvasElement){
 const ctx=source.getContext('2d')!, pixels=ctx.getImageData(0,0,source.width,source.height);
 let transparent=false;for(let i=3;i<pixels.data.length;i+=4){if(pixels.data[i]!==255){transparent=true;break}}
 if(!transparent)return undefined;
 const mask=canvas(source.width,source.height),mc=mask.getContext('2d')!,data=mc.createImageData(mask.width,mask.height);
 for(let i=0;i<data.data.length;i+=4){const a=pixels.data[i+3];data.data[i]=a;data.data[i+1]=a;data.data[i+2]=a;data.data[i+3]=255;pixels.data[i+3]=255}
 ctx.putImageData(pixels,0,0);mc.putImageData(data,0,0);
 return {canvas:mask,top:0,left:0,bottom:source.height,right:source.width,defaultColor:0};
}
export async function encode(p:Pic,format:string,size?:[number,number]){const c=await blend(p,undefined,size);if(format==='png'||format==='direct')return png(c);if(format==='svg')return new Blob([engine.vector(c)],{type:'image/svg+xml'});const parts=[];for(const l of p.layers){const image=await draw(l.asset,c.width,c.height);parts.push({name:l.name,hidden:!l.visible,canvas:image,...(format==='psd'?{mask:editableMask(image)}:{})})}
 if(format==='psd'){const lib=await engine.psd();return new Blob([lib.writePsd({width:c.width,height:c.height,canvas:c,children:parts},{generateThumbnail:false})],{type:'image/vnd.adobe.photoshop'})}
 return engine.zip(await Promise.all(parts.map(async(l,i)=>({name:(i+1)+'-'+l.name+'.png',blob:await png(l.canvas)}))))}




