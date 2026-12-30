// This private studio host shares the shipped image tools, never the user's node graph.
async function bootPsStudio(){
  document.title='指哪改哪（PS版） · 豌豆工作站';
  canvasRecoveryBlocked=true;
  applyGlobalTheme('dark');
  const frame=document.createElement('iframe');
  frame.title='指哪改哪（PS版）';
  frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;background:#131316;z-index:990';
  document.body.append(frame);
  const doc=frame.contentDocument;
  doc.open();doc.write('<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="ps-studio.css"><div id="root"></div></html>');doc.close();
  document.body.dataset.ps='true';
  const theme=document.createElement('style');theme.textContent='body[data-ps] .outpaint-editor-overlay{color-scheme:dark;--outpaint-panel:#1b1b1e;--outpaint-bg:#131316}body[data-ps] .outpaint-editor-panel{background:#1b1b1e;color:#e4e1e6;border-radius:16px}body[data-ps] [data-outpaint-close]{background:#adc6ff;color:#002e69;border-radius:999px}body[data-ps].settings-modal-open iframe{z-index:1}body[data-ps].settings-modal-open .settings-popover{z-index:99999}';document.head.append(theme);
  // Move the native settings controls outside the node canvas stacking context.
  for(const id of ['settingsBackdrop','settingsPopover'])document.body.append(document.getElementById(id));
  const pricing=window.WandouCanvasPricing;
  const ready=Promise.resolve(pricing.refresh());
  const models=()=>pricing.models('image').filter(model=>model!=='seedream-5.5'&&pricing.availability(model,'image','')[0]==='已上架');
  window.PsEngine={
    frame,ready,models,name:m=>WandouImageCapabilities.displayName(m),settings:()=>setSettingsOpen(true),
    async recognize(crop,model,signal){
      await ready;signal?.throwIfAborted();
      if(!pricing.isMember())await pricing.refresh();
      signal?.throwIfAborted();
      const text=await pricing.callText({prompt:'用简短中文名词指认裁剪区域中心主体。无法确定只返回未知。',references:[crop],signal});
      signal?.throwIfAborted();
      return String(text||'').trim().slice(0,30);
    },
    async generate({model,mode,prompt,refs,resolution,insets}){await ready;
      if(!pricing.isMember()||!models().includes(model))await pricing.refresh();
      if(!model||!models().includes(model))throw Error(pricing.availability(model,'image',resolution)[1]);
      const ref=refs[0],out=mode==='expand',node={id:crypto.randomUUID(),type:out?'outpaint':'generator',model,prompt,references:refs,_directReferencesOnly:true,imageOutputFormat:'png',resolution,ratio:'Auto自适应',count:1,transparentBackground:mode==='cut'||mode==='background'||mode==='hd-alpha',outpaintCustomInsets:insets,outpaintDirection:'horizontal',outpaintAmount:50};
      if(out){const f=outpaintTargetFrame(ref,'horizontal',50,insets);node._targetSize=f.targetWidth+'x'+f.targetHeight}
      const quote=pricing.memberOrder(node);
      if(!quote)throw Error('当前型号或规格暂不可用，未提交。');
      const signal=AbortSignal.timeout(20*60*1000),r=await pricing.generate(quote,node,signal);
      let url=r.urls?.[0]||r.url;if(!url||r.fromApi===false)throw Error('渠道未返回图像');
      if(out)url=await composeOutpaintImage(url,ref,node._targetSize,'horizontal',50,insets);
      return await sourceToBlob(url);
    },
    async range(ref,old){const n={id:crypto.randomUUID(),type:'outpaint',references:[ref],outpaintDirection:'horizontal',outpaintAmount:50,outpaintCustomInsets:old};nodes.push(n);
      try{await openOutpaintEditor(n.id);const dialog=document.querySelector('.outpaint-editor-overlay[open]');if(!dialog)throw Error('扩图范围未打开');
        const ok=await new Promise(resolve=>{let done=false;dialog.querySelector('[data-outpaint-close]').addEventListener('click',()=>done=true,true);dialog.addEventListener('close',()=>resolve(done),{once:true})});return ok?outpaintInsets('horizontal',50,n.outpaintCustomInsets):null;
      }finally{nodes=nodes.filter(x=>x!==n)}},
    zip:makeLayerZip,vector:vectorPixelPathSvg,psd:ensurePsdWriter,
    async save(blob,name){if(window.wandouShell?.saveFileAs){const r=await window.wandouShell.saveFileAs(name,new Uint8Array(await blob.arrayBuffer()),blob.type);if(!r?.success&&!r?.canceled)throw Error(r?.error||'保存失败');return !r?.canceled}
      const a=doc.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return true}
  };
  // The studio persists pictures in its own IndexedDB, independent of the node graph.
  const flushPictures = watchStudioSaves(doc, window.PsEngine);
  window.wandouHasActiveTasks=()=>!!(apiConfigBusy||window.PsEngine.processing?.());
  window.wandouPrepareTabSuspend=async()=>({safe:false,reason:'active-studio'});
  window.wandouSaveBeforeClose=async()=>{
    const studio=window.PsEngine;
    const blocked=()=>({supported:true,success:false,busy:true,error:'图片正在处理、导出或保存设置，请完成后重试。'});
    if(window.wandouHasActiveTasks())return blocked();
    if(!studio.flush)return {supported:true,success:!!studio.startFailed,error:'图片库正在打开，请稍后重试。'};
    try{
      studio.cancelSuggestions?.();
      await flushPictures();
      return window.wandouHasActiveTasks()?blocked():{supported:true,success:true,savedAt:Date.now()};
    }catch(error){return {supported:true,success:false,error:'图片库未保存：'+(error?.message||'写入未完成')};}
  };
  const script=document.createElement('script');script.src='./ps-studio.js';document.body.append(script);
}

function watchStudioSaves(doc, studio) {
  // PS already commits each edit. Its existing flush only touches the map of
  // outstanding pictures, so a successful edit won't be rewritten on a timer.
  let pending;
  function flush() {
    if (pending) return pending;
    if (!studio.flush) return false;
    const version = checkpoint.begin();
    pending = Promise.resolve().then(() => studio.flush())
      .catch(error => { checkpoint.failed(version); throw error; })
      .finally(() => { pending = null; });
    return pending;
  }
  const checkpoint = window.WandouSavePipeline.createCheckpoint(flush);
  for (const type of ['input', 'change', 'drop', 'pointerup', 'keydown']) {
    doc.addEventListener(type, checkpoint.mark, true);
  }
  return flush;
}


