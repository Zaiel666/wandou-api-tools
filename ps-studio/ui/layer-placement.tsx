import React,{useRef,useState} from 'react';
import {Layer,bitmap,get,png} from './data';
import {placeImage,Placement} from './placement';

export function LayerPlacement({item,source,close,apply,onSaving}:{
 item:Layer,source:string,close:()=>void,apply:(blob:Blob)=>Promise<void>,onSaving:(active:boolean)=>void
}){
 const [pose,setPose]=useState<Placement>({scale:1,x:0,y:0});
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const drag=useRef<{id:number,x:number,y:number,start:Placement}|null>(null),pending=useRef(false);
 const ref=get(source),cut=get(item.asset);
 function changeScale(scale:number){
   setPose(prev=>({scale,x:.5-(.5-prev.x)*scale/prev.scale,y:.5-(.5-prev.y)*scale/prev.scale}));
 }
 async function save(){
   if(pending.current)return;pending.current=true;onSaving(true);setSaving(true);setError('');
   try{const im=await bitmap(item.asset);try{await apply(await png(placeImage(im,pose)))}finally{im.close()}}
   catch(e){setError(String(e))}
   finally{pending.current=false;onSaving(false);setSaving(false)}
 }
 return <div className="shade" onKeyDownCapture={e=>{if(saving){e.preventDefault();e.stopPropagation()}}}>
 <section className="modal align-modal" role="dialog" aria-label="调整主体">
 <div className="line"><h3>调整主体</h3><button onClick={close} disabled={saving}>取消</button></div>
 <div className="align-stage" style={{width:'min(100%, '+(48*cut.w/cut.h)+'vh)',aspectRatio:cut.w+'/'+cut.h}}
 onPointerDown={e=>{if(saving||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,start:pose}}}
 onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;const r=e.currentTarget.getBoundingClientRect();setPose({...d.start,x:d.start.x+(e.clientX-d.x)/r.width,y:d.start.y+(e.clientY-d.y)/r.height})}}
 onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null} onLostPointerCapture={()=>drag.current=null}>
 <img src={ref.url} alt="对齐底图" style={{opacity:.43}}/><img src={cut.url} alt="透明主体" style={{transformOrigin:'0 0',transform:'translate('+pose.x*100+'%,'+pose.y*100+'%) scale('+pose.scale+')'}}/></div>
 <label className="line">主体大小 <input type="range" aria-label="主体大小" min="10" max="300" step="1" disabled={saving} value={Math.round(pose.scale*100)} onChange={e=>changeScale(Number(e.target.value)/100)}/>{Math.round(pose.scale*100)}%</label>
 <small>拖动主体对齐底图，滑动调节大小。应用后另存为图层。</small>
 {error&&<div role="alert">{error}</div>}
 <div className="line"><button disabled={saving} onClick={()=>setPose({scale:1,x:0,y:0})}>复位</button><button disabled={saving} className="primary" onClick={save}>{saving?'保存中…':'应用调整'}</button></div>
 </section></div>
}

