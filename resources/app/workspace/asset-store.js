(() => {
  'use strict';
  const formats=[
    ['png','jpg','jpeg','webp','gif','avif','bmp','svg'],
    ['mp4','webm','mov','m4v'], ['obj','stl','glb','gltf','fbx'],
    ['wav','mp3','ogg','m4a','flac'], ['txt','md','pdf','doc','docx','psd']
  ];
  // Store local originals independently of the existing canvas database.
  // Only metadata is loaded when browsing; a failed write cannot leave a partial item.
  let dbReady;
  function open() {
    if (!dbReady) dbReady = new Promise((resolve,reject)=>{
      const request=indexedDB.open('wandou-workspace-assets-v3',1);
      request.onupgradeneeded=()=>['items','files','thumbs'].forEach(s=>request.result.createObjectStore(s));
      request.onsuccess=()=>{
        request.result.onversionchange = () => { request.result.close(); dbReady=undefined; };
        resolve(request.result);
      };
      request.onerror=()=>{ dbReady=undefined; reject(request.error); };
    });
    return dbReady;
  }
  const read=request=>new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  async function stored(store,id) {
    const db=await open();
    const req=db.transaction(store).objectStore(store);
    return read(id ? req.get(id) : req.getAll());
  }
  async function saveFile(item,blob,thumb) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['items','files','thumbs'],'readwrite');
      tx.oncomplete=()=>resolve(true);
      tx.onabort=()=>tx.error?.name==='ConstraintError'?resolve(false):reject(tx.error);
      try {
        tx.objectStore('items').add(item,item.id);
        tx.objectStore('files').add(blob,item.id);
        if(thumb) tx.objectStore('thumbs').add(thumb,item.id);
      } catch(e) {tx.abort(); reject(e);}
    });
  }
  async function addSource(id,category) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('items','readwrite');
      const store=tx.objectStore('items');
      const request=store.get(id);
      request.onsuccess=()=>{
        const item=request.result;
        if(!item || !category || item.category===category || item.sources?.includes(category)) return;
        item.sources=[...(item.sources||[]),category];
        store.put(item,id);
      };
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  // Hash fixed-size chunks sequentially, keeping large videos out of the JS heap.
  async function identity(file) {
    const step=4*1024*1024, digest=new Uint8Array(Math.ceil(file.size/step)*32);
    for(let start=0;start<file.size;start+=step){
      const bytes=await file.slice(start,start+step).arrayBuffer();
      digest.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),start/step*32);
    }
    const result=new Uint8Array(await crypto.subtle.digest('SHA-256',digest));
    return Array.from(result,n=>n.toString(16).padStart(2,'0')).join('');
  }
  async function thumbnail(file,type) {
    if(type!==0 && type!==1 && type!==3) return {};
    const el=document.createElement(type===0?'img':type===1?'video':'audio');
    const url=URL.createObjectURL(file);
    let timer;
    try {
      await new Promise((resolve,reject)=>{
        timer=setTimeout(reject,15000);
        el.onerror=reject;
        if(type===0) el.onload=resolve;
        else if(type===1) {el.preload='auto'; el.muted=true; el.onloadeddata=resolve;}
        else {el.preload='metadata';el.onloadedmetadata=resolve;}
        el.src=url;
      });
      if(type===3) return {};
      const width=el.naturalWidth||el.videoWidth, height=el.naturalHeight||el.videoHeight;
      if(!width || !height) throw Error('无有效尺寸');
      const scale=Math.min(1,320/Math.max(width,height)), canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(width*scale)); canvas.height=Math.max(1,Math.round(height*scale));
      canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);
      const thumb=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.83));
      return {width,height,thumb};
    } finally {
      clearTimeout(timer); el.removeAttribute('src'); if(type!==0) el.load(); URL.revokeObjectURL(url);
    }
  }
  const sources=['生成历史','画布','网格海报','文字动态','图片工具','主体'];
  async function save(blob,name,source='生成历史') {
    try {
      const category=sources.indexOf(source);
      const type=formats.findIndex(group=>group.includes(String(name).split('.').pop().toLowerCase()));
      if(!blob?.size || !name || type<0 || category<0) return {success:false,error:'素材格式或来源无效'};
      const id=await identity(blob);
      const existing=await stored('items',id);
      if(existing) return {success:true,duplicate:true,item:await addSource(id,category)};
      const {thumb,width,height}=await thumbnail(blob,type);
      const item={id,name:String(name),type,category,created:Date.now(),width,height,local:true};
      const saved=await saveFile(item,blob,thumb);
      return {success:true,duplicate:!saved,item:saved?item:await addSource(id,category)};
    } catch(error) {
      return {success:false,error:error?.name==='QuotaExceededError'?'本地存储空间不足':'素材损坏或无法写入本地资产库',reason:error?.name || error?.type || 'invalid'};
    }
  }
  async function removeLocal(id) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['items','files','thumbs'],'readwrite');
      tx.oncomplete=()=>resolve(true);
      tx.onabort=()=>reject(tx.error);
      try {
        tx.objectStore('items').delete(id);
        tx.objectStore('files').delete(id);
        tx.objectStore('thumbs').delete(id);
      } catch(e){tx.abort();reject(e);}
    });
  }
  const HIDDEN_KEY='wandou-hidden-assets-v1';
  function hiddenIds() {
    try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY)||'[]')); }
    catch { return new Set(); }
  }
  function hideRecord(id) {
    if(!id) return;
    const set=hiddenIds();
    set.add(String(id));
    try { localStorage.setItem(HIDDEN_KEY,JSON.stringify([...set])); } catch {}
  }
  const onDisk = url=>typeof url === 'string' && /^(?:indexed-media:[\w-]+$|wandou-media:\/\/[a-f0-9]{64}\/[\w-]+$|data:(?:image|video|audio)\/)/i.test(url);
  async function source(ref) {
    if(!onDisk(ref)) return '';
    if(!ref.startsWith('indexed-media:')) return ref;
    const id=ref.slice('indexed-media:'.length);
    const runtime=await window.WandouMediaUrls?.resolve(id);
    if(runtime) return runtime;
    try {
      const result=await window.wandouShell?.readCanvasMedia?.({id});
      if(result?.success && onDisk(result.value)) return result.value;
    } catch {}
    const dbName='ai-node-canvas-media-v1';
    if(!(await indexedDB.databases()).some(db=>db.name===dbName)) return '';
    const request=indexedDB.open(dbName);
    request.onupgradeneeded=()=>request.transaction.abort();
    const db=await read(request);
    try {
      if(!db.objectStoreNames.contains('media')) return '';
      const data=await read(db.transaction('media').objectStore('media').get(id));
      return onDisk(data?.value) ? data.value : '';
    } finally { db.close(); }
  }
  // Share the canonical canvas reader between D09 and the member popover.
  // Late results from a closed frame or a different user are never applied.
  async function canvasAssets({recent=false, current=()=>true}={}) {
    const saved=await window.wandouShell?.readProjectHubState?.();
    if(!current()) return [];
    const folders=saved?.state?.folderCatalog?saved.state.projects:JSON.parse(localStorage.getItem('aiCanvasProjectsV1')||'[]');
    const states=await window.WandouAssetStates.read(folders,{recent,current});
    if(!current()) return [];
    const owners=new Map(folders.map(x=>[(x.folderId||x.id)+':'+(x.projectId||x.id),x]));
    const byId=new Map(folders.map(x=>[x.id,x]));
    const list=new Map();
    for(const {state} of states) {
      const owner=owners.get(state.folderId+':'+state.projectId) || (!saved?.state?.folderCatalog&&byId.get(state.folderId));
      if((saved?.state?.folderCatalog || recent) && !owner) continue;
      for(const node of state.nodes){
        if(node.pending || node.type!=='result' || !['image','video'].includes(node.mediaType)) continue;
        const type=Number(node.mediaType==='video');
        if(recent && type) continue;
        const original=(node.transparent && !['gif','svg'].includes(node.imageOutputFormat||node.outputFormat)
          ? [node.mediaUrl,node.fullUrl] : [node.fullUrl,node.sourceUrl,node.mediaUrl]).find(onDisk);
        const preview=[node.previewUrl,!type&&node.mediaUrl,!type&&node.fullUrl].find(onDisk);
        if((!original && !preview) || (recent && !preview)) continue;
        const id=original||preview;
        const created=+node.createdAt || +state.savedAt || 0;
        if(list.has(id) && list.get(id).created>=created) continue;
        const name=node.title || node.prompt?.slice(0,36) || (type?'视频资产':'图片资产');
        const prompt=String(node.prompt || '').trim();
        const model=String(node.model || '').trim();
        const format=(original?.slice(0,64).match(/^data:(?:image|video)\/([a-z0-9]+)(?:\+xml)?[;,]/i)?.[1]||'').toLowerCase();
        list.set(id,{id,name,prompt,model,category:1,type,format,original,preview,project:owner?.name || state.projectName,projectId:owner?.id,
          created,width:+node.originalWidth||+node.width,height:+node.originalHeight||+node.height});
      }
    }
    const hidden=hiddenIds();
    const records=[...list.values()].filter(x=>!hidden.has(String(x.id)));
    return recent ? records.sort((a,b)=>b.created-a.created).slice(0,3) : records;
  }
  window.WandouAssetImport=Object.freeze({save,stored,removeLocal,hideRecord,hiddenIds,formats,source,canvasAssets});
  window.addEventListener('pagehide',()=>{dbReady?.then(db=>db.close()).catch(()=>{});dbReady=undefined;});
})();
