(() => {
  'use strict';
  const tokenPattern = /^#take-[0-9a-f-]{36}$/i;
  const transferTimeout = 90000;
  const messageChannel = token => new BroadcastChannel('wandou-point-image:' + token.slice(1));
  const studio = new URLSearchParams(location.search).get('studio') === 'ps' ? (window.WandouPsTransfer ??= {}) : null;
  if (studio) {
    const waiting = new Set();
    function receive(token) {
      if (!tokenPattern.test(token)) return;
      if (!studio.receiveFile) { waiting.add(token); return; }
      if (location.hash === token) { const clean=new URL(location.href);clean.hash='';try{history.replaceState(history.state,'',clean.href)}catch{} }
      const channel = messageChannel(token);
      const timer = setTimeout(() => channel.close(), transferTimeout);
      channel.onmessage = async ({data}) => {
        if (data?.type !== 'image') return;
        channel.onmessage = null;
        clearTimeout(timer);
        let ok = false;
        try {
          if (data.file instanceof File) ok = await studio.receiveFile(data.file);
        } catch (error) { console.warn('画布图片导入失败', error); }
        if (!ok) showToast('未能保存这张原图，请检查画布任务和存储状态。','error');
        channel.postMessage({type:'saved',ok});
        channel.close();
      };
      channel.postMessage({type:'ready'});
    }
    window.addEventListener('wandou-point-ready', () => { for (const token of waiting) receive(token); waiting.clear(); });
    window.addEventListener('wandou-point-transfer', event => receive(event.detail));
    window.addEventListener('hashchange', () => receive(location.hash));
    receive(location.hash);
    return;
  }

  async function currentImageFile(view) {
    const node = nodes.find(n => n.id === view.nodeId) || view.mediaNode;
    const ref = node?.references?.[view.refIndex];
    const src = view.downloadSrc || view.src;
    let blob = await sourceToBlob(src,'image/png');
    if (!blob || !blob.size) throw Error('当前图片的原文件无法读取');
    if (!['image/jpeg','image/webp','image/png'].includes(blob.type)) {
      const bitmap = await createImageBitmap(blob);
      try {
        const copy=document.createElement('canvas');
        copy.width=bitmap.width; copy.height=bitmap.height;
        copy.getContext('2d').drawImage(bitmap,0,0);
        blob=await new Promise((resolve,reject)=>copy.toBlob(result=>result?resolve(result):reject(Error('无法转换图片')),'image/png'));
      } finally { bitmap.close(); }
    }
    const name = (ref?.name || node?.title || '画布图片').replace(/\.(png|jpe?g|webp|gif|svg)$/i,'');
    const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
    return new File([blob],name+'.'+extension,{type:blob.type});
  }

  function send(view) {
    const token = '#take-' + crypto.randomUUID();
    const url = new URL('./ai-node-canvas-test.html?studio=ps',location.href);
    url.hash=token;
    const channel=messageChannel(token);
    return new Promise((resolve,reject)=>{
      let sent=false,finished=false;
      function finish(error) {
        if(finished)return;
        finished=true; clearTimeout(timer);channel.close();
        if(error)reject(error);else resolve();
      }
      const timer=setTimeout(()=>finish(Error(sent?'未收到保存回执，请先查看指哪改哪里的原图。':'指哪改哪未就绪，请检查页面是否打开。')),transferTimeout);
      channel.onmessage=async ({data})=>{
        if(data?.type==='ready'&&!sent){
          sent=true;
          try {
            const file=await currentImageFile(view);
            if(!finished)channel.postMessage({type:'image',file});
          } catch(error){finish(error)}
        } else if(data?.type==='saved') finish(data.ok?null:Error('目标画布未能保存，请查看指哪改哪内的提示。'));
      };
      try {
        if(window.wandouDesktopTabs?.open) window.wandouDesktopTabs.open(url.href,'指哪改哪（PS版）');
        else if(!window.open(url.href,'wandou-point-edit')) finish(Error('请允许打开指哪改哪页面'));
      }catch(error){finish(error)}
    });
  }

  async function createCopy(view) {
    const project=activeProjectId, folder=currentFolderId;
    const original=nodes.find(n=>n.id===view.nodeId);
    const file=await currentImageFile(view);
    const ref=await imageFileToReference(file,true);
    if(project!==activeProjectId||folder!==currentFolderId||(typeof canvasProjectTransition !== 'undefined' && canvasProjectTransition)||canvasRecoveryBlocked)throw Error('画布已切换，请在目标画布重新选择图片');
    const at=screenToWorld(window.innerWidth/2,window.innerHeight/2);
    const copy=createNode('image',original?original.x+nodeWidth(original)+90:at.x,original?original.y:at.y,{
      title:'参考图',mediaType:'image',mediaUrl:ref.url,width:ref.width,height:ref.height,references:[ref]
    });
    centerOnNode(copy.id);
    scheduleCanvasSave();
  }
  const pending = new Set();
  async function runAction(type, view, button) {
    const key = JSON.stringify([type, currentFolderId, activeProjectId, view.nodeId, view.nodeId ? view.refIndex : view.src]);
    if (!view.src || pending.has(key)) return;
    pending.add(key);
    button.disabled = true;
    try {
      if (type === 'reference') {
        await createCopy(view);
        showToast('已在当前画布新建参考图节点','success');
      } else {
        await send(view);
        showToast('已在指哪改哪保存为原图','success');
      }
    } catch (error) {
      showToast(error.message || '图片操作失败','error',4800);
    } finally {
      pending.delete(key);
      button.disabled = false;
    }
  }
  for (const [id,type] of [['sendToPointEdit','studio'],['copyAsReference','reference']]) {
    const button = document.getElementById(id);
    button.onclick = () => {
      if (['image','paint'].includes(activeLightbox.mode)) void runAction(type, activeLightbox, button);
    };
  }
  canvas.addEventListener('click', event => {
    const button = event.target.closest('[data-image-action]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const nodeId = button.closest('.node[data-id]')?.dataset.id;
    const node = nodes.find(item => item.id === nodeId);
    if (!node || node.type !== 'result' || node.mediaType !== 'image' || node.pending) return;
    const src = favoriteMediaUrl(node);
    void runAction(button.dataset.imageAction, {nodeId,src}, button);
  }, true);
})();