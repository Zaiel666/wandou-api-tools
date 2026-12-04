(function (global) {
  'use strict';
  // Display copies only. Node URLs, downloads, exports and editing retain originals.
  const records = new WeakMap(), cache = new Map(), pending = new Map(), inflight = new Map();
  const CACHE_BUDGET = 24 * 1024 * 1024;
  const CACHE_ENTRY_LIMIT = 1024;
  // A decode queue alone does not bound memory: completed remote downloads
  // would retain every full-size Blob while waiting for that single decoder.
  const REMOTE_WORK_LIMIT = 3, remoteWaiters = [];
  let remoteActive = 0, remoteBufferedBytes = 0, peakRemoteBufferedBytes = 0;
  let cacheBytes = 0, queuedDecodes = 0, completedDecodes = 0;
  let worker, workerUrl, nextId = 0, observer;
  const workerCode = `
    async function preserveAnimation(blob) {
      const header = new Uint8Array(await blob.slice(0,32).arrayBuffer());
      const text = (bytes, start, length) => String.fromCharCode(...bytes.slice(start,start+length));
      if (text(header,0,3)==='GIF') return true;
      if (text(header,0,4)==='RIFF' && text(header,8,8)==='WEBPVP8X') return !!(header[20]&2);
      // APNG declares animation before the first image-data chunk. Skip payloads
      // without copying a large PNG into another buffer just to inspect headers.
      if (header[0]===137 && text(header,1,3)==='PNG') {
        let offset=8;
        while(offset+12<=blob.size) {
          const chunk=new Uint8Array(await blob.slice(offset,offset+8).arrayBuffer());
          const kind=text(chunk,4,4);
          if(kind==='acTL') return true;
          if(kind==='IDAT' || kind==='IEND') break;
          offset+=new DataView(chunk.buffer).getUint32(0)+12;
        }
      }
      return false;
    }
    self.onmessage = async ({data:{id,source,blob,overview}}) => {
      let bitmap;
      try {
        if (!blob) {
          const response = await fetch(source);
          if (!response.ok) throw Error('HTTP '+response.status);
          blob = await response.blob();
        }
        bitmap = await createImageBitmap(blob);
        const width=bitmap.width, height=bitmap.height;
        // Bound both edge length and decoded area, especially for tall detail sheets.
        const scale=Math.min(1,(overview?320:1536)/Math.max(width,height),Math.sqrt(786432/(width*height)));
        if(!overview && (scale===1 || await preserveAnimation(blob))) { self.postMessage({id,blob,width,height}); return; }
        const surface=new OffscreenCanvas(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
        surface.getContext('2d').drawImage(bitmap,0,0,surface.width,surface.height);
        const preview=await surface.convertToBlob({type:'image/webp',quality:.88});
        self.postMessage({id,blob:preview,width,height});
      } catch(error) { self.postMessage({id,error:String(error)}); }
      finally { bitmap?.close(); }
    };`;
  function getWorker() {
    if (worker) return worker;
    workerUrl = URL.createObjectURL(new Blob([workerCode], {type:'text/javascript'}));
    worker = new Worker(workerUrl);
    worker.onmessage = ({data}) => {
      const task=pending.get(data.id);if(!task)return;
      pending.delete(data.id);clearTimeout(task.timer);
      task.resolve(data.blob ? {blob:data.blob,width:data.width,height:data.height} : null);
    };
    worker.onerror = () => {
      for (const task of pending.values()) { clearTimeout(task.timer);task.resolve(null); }
      pending.clear();worker.terminate();worker=null;URL.revokeObjectURL(workerUrl);
    };
    return worker;
  }
  let queue = Promise.resolve();
  function imageHeaderSize(bytes) {
    const length=bytes.length;
    const word=(offset,count)=>String.fromCharCode(...bytes.subarray(offset,offset+count));
    const u16=offset=>bytes[offset]+bytes[offset+1]*256;
    const u24=offset=>bytes[offset]+bytes[offset+1]*256+bytes[offset+2]*65536;
    if(length>=24 && bytes[0]===137 && word(1,3)==='PNG' && word(12,4)==='IHDR') {
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
      return {width:view.getUint32(16),height:view.getUint32(20)};
    }
    if(length>=10 && (word(0,6)==='GIF87a' || word(0,6)==='GIF89a'))return {width:u16(6),height:u16(8)};
    if(length>=30 && word(0,4)==='RIFF' && word(8,4)==='WEBP') {
      const kind=word(12,4);
      if(kind==='VP8X')return {width:1+u24(24),height:1+u24(27)};
      if(kind==='VP8 ' && bytes[23]===157 && bytes[24]===1 && bytes[25]===42)return {width:u16(26)&16383,height:u16(28)&16383};
      if(kind==='VP8L' && bytes[20]===47) {
        const bits=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(21,true);
        return {width:(bits&16383)+1,height:((bits>>>14)&16383)+1};
      }
    }
    if(length>=4 && bytes[0]===255 && bytes[1]===216) {
      let offset=2;
      while(offset+4<=length) {
        if(bytes[offset++]!==255)break;
        while(offset<length && bytes[offset]===255)offset++;
        const marker=bytes[offset++];
        if(marker===217 || marker===218)break;
        if(marker===1 || (marker>=208 && marker<=216))continue;
        if(offset+2>length)break;
        const size=bytes[offset]*256+bytes[offset+1];
        if(size<2 || offset+size>length)break;
        if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker) && size>=7)
          return {width:bytes[offset+5]*256+bytes[offset+6],height:bytes[offset+3]*256+bytes[offset+4]};
        offset+=size;
      }
    }
    return null;
  }
  function boundedSize(size) {
    return size?.width>0 && size?.height>0 && Math.max(size.width,size.height)<=1536 && size.width*size.height<=786432;
  }
  function inlineImageSize(source) {
    if(!/^data:image\//i.test(source))return null;
    const comma=source.indexOf(',');
    if(comma<0 || !/;base64$/i.test(source.slice(0,comma)))return null;
    try {
      // Headers only: never decode an original's entire base64 string on the UI thread.
      const encoded=source.slice(comma+1,comma+1+32768);
      const header=atob(encoded.slice(0,encoded.length-encoded.length%4));
      return imageHeaderSize(Uint8Array.from(header,char=>char.charCodeAt(0)));
    } catch (_) { return null; }
  }
  function smallStaticPreview(source) {
    if(typeof source!=='string'||source.length>400000||!/^data:image\/(?:png|jpeg);base64,/i.test(source))return '';
    try {
      const comma=source.indexOf(','),encoded=source.slice(comma+1,comma+1+32768);
      const bytes=Uint8Array.from(atob(encoded.slice(0,encoded.length-encoded.length%4)),char=>char.charCodeAt(0));
      const png=/^data:image\/png;/i.test(source),isPng=bytes[0]===137&&String.fromCharCode(...bytes.subarray(1,8))==='PNG\r\n\x1a\n';
      if(png?!isPng:bytes[0]!==255||bytes[1]!==216)return '';
      const size=imageHeaderSize(bytes);if(!size?.width||!size?.height||Math.max(size.width,size.height)>640||size.width*size.height>409600)return '';
      if(!png)return source;
      // An APNG animation-control chunk must precede the first image-data chunk.
      // Unknown/oversized metadata remains a plain shell; never decode it here.
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let offset=8;
      while(offset+8<=bytes.length){const kind=String.fromCharCode(...bytes.subarray(offset+4,offset+8));if(kind==='acTL')return '';if(kind==='IDAT')return source;const length=view.getUint32(offset);offset+=length+12;}
    }catch(_error){/* Invalid headers are never used for an overview image. */}
    return '';
  }
  async function sourceCacheKey(source) {
    if(source.startsWith('data:') && global.crypto?.subtle) {
      try {
        const bytes=await global.crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
        return 'data-sha256:'+Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');
      } catch (_) { /* Keep the full-key accounting fallback in restricted contexts. */ }
    }
    return source;
  }
  async function download(source, entry) {
    const controller = new AbortController();
    entry.controller = controller;
    const streamRemote = /^https?:/i.test(source) && typeof fetchMediaWithTimeout === 'function';
    // A remote transfer can take several seconds even when bytes are still arriving.
    const timer = streamRemote ? null : setTimeout(() => controller.abort(), source.startsWith('wandou-media:') ? 60000 : 8000);
    try {
      const response = streamRemote ? await fetchMediaWithTimeout(source, {signal:controller.signal}, 8000)
        : await fetch(source, {signal:controller.signal});
      if (!response.ok) return null;
      return await response.blob();
    } catch (_) { return null; }
    finally { clearTimeout(timer); entry.controller = null; }
  }
  function dropCached(key) {
    const entry=cache.get(key);
    if(entry){cacheBytes-=entry.bytes;cache.delete(key);}
  }
  function cacheResult(key,result) {
    if(!result?.blob)return;
    // Digest keys avoid retaining original base64 images. Keep byte and entry
    // bounds, including bookkeeping, without evicting at only 64 thumbnails.
    const bytes=key.length*2+result.blob.size+256;
    if(bytes>CACHE_BUDGET)return;
    dropCached(key);cache.set(key,{result,bytes});cacheBytes+=bytes;
    while(cache.size>CACHE_ENTRY_LIMIT || cacheBytes>CACHE_BUDGET)dropCached(cache.keys().next().value);
  }
  function hasConsumers(entry) {
    return !entry.cancelled && [...entry.consumers].some(record=>record.active && record.source===entry.source && record.image.isConnected);
  }
  function drainRemoteQueue() {
    while(remoteActive < REMOTE_WORK_LIMIT && remoteWaiters.length) {
      const ticket=remoteWaiters.shift(),entry=ticket.entry;
      entry.remoteTicket=null;
      if(!hasConsumers(entry)){ticket.resolve(null);continue;}
      remoteActive++;
      let released=false;
      ticket.resolve(()=>{
        if(released)return;released=true;
        remoteActive--;remoteBufferedBytes-=entry.bufferedBytes||0;entry.bufferedBytes=0;
        drainRemoteQueue();
      });
    }
  }
  function acquireRemoteWork(entry) {
    return new Promise(resolve=>{
      const ticket={entry,resolve};entry.remoteTicket=ticket;
      const index=entry.thumbnail?remoteWaiters.findIndex(t=>!t.entry.thumbnail):-1;
      if(index<0)remoteWaiters.push(ticket);else remoteWaiters.splice(index,0,ticket);
      drainRemoteQueue();
    });
  }
  function cancelRemoteWait(entry) {
    const ticket=entry.remoteTicket;if(!ticket)return;
    entry.remoteTicket=null;
    const index=remoteWaiters.indexOf(ticket);if(index>=0)remoteWaiters.splice(index,1);
    ticket.resolve(null);
  }
  function detachRequest(record) {
    const entry=record.request;
    record.request=null;
    if(!entry)return;
    entry.consumers.delete(record);
    if(!entry.settled && !hasConsumers(entry)){
      entry.cancelled=true;entry.controller?.abort();
      cancelRemoteWait(entry);
      if(inflight.get(entry.requestKey)===entry)inflight.delete(entry.requestKey);
    }
  }
  function preview(source,record) {
    const overview=Boolean(record.overview),requestKey=overview?'overview:'+source:source;
    const inlineSize=overview?null:inlineImageSize(source);
    // A verified small preview can be decoded by its img immediately, without
    // waiting behind large references. Its original bytes and animation remain intact.
    if(boundedSize(inlineSize))return Promise.resolve({...inlineSize,passthrough:true});
    const existing=inflight.get(requestKey);
    if(existing && !existing.cancelled){existing.consumers.add(record);record.request=existing;return existing.task;}
    const entry={source,requestKey,thumbnail:record.thumbnail===source,consumers:new Set([record]),cancelled:false,settled:false};
    record.request=entry;inflight.set(requestKey,entry);
    // Remote slots cover download AND decode, so at most three original Blobs
    // wait in memory. Local/small previews still bypass the remote queue.
    const task=Promise.resolve().then(async()=>{
      let releaseRemote;
      try {
      if(overview && source.startsWith('data:')){
        releaseRemote=await acquireRemoteWork(entry);
        if(!releaseRemote || !hasConsumers(entry))return null;
      }
      const sourceKey=await sourceCacheKey(source),key=overview?'overview:'+sourceKey:sourceKey;
      entry.cacheKey=key;
      if(!hasConsumers(entry))return null;
      const cached=cache.get(key);
      if(cached){cache.delete(key);cache.set(key,cached);return cached.result;}
      const normal=overview && cache.get(sourceKey)?.result;
      if(normal?.smallStill)return normal;
      if(overview && !releaseRemote){
        releaseRemote=await acquireRemoteWork(entry);
        if(!releaseRemote || !hasConsumers(entry))return null;
      }
      let readable=source;
      const stored=source.startsWith('indexed-media:') ? source : global.WandouMediaUrls?.storedReference(source);
      if(!normal?.blob && stored && typeof getLocalMedia==='function')readable=await getLocalMedia(stored);
      if(!normal?.blob && (!readable || readable.startsWith('indexed-media:')))return null;
      if(!hasConsumers(entry))return null;
      const remote = /^(https?:|wandou-media:)/i.test(readable);
      if(remote && !releaseRemote) {
        releaseRemote=await acquireRemoteWork(entry);
        if(!releaseRemote || !hasConsumers(entry))return null;
      }
      const blob=normal?.blob || (remote ? await download(readable,entry) : null);
      if (!hasConsumers(entry)) return null;
      if(remote && !blob)return overview?null:{displaySource:readable}; // Native img may still load a non-CORS URL.
      if(blob) {
        entry.bufferedBytes=blob.size;remoteBufferedBytes+=blob.size;
        peakRemoteBufferedBytes=Math.max(peakRemoteBufferedBytes,remoteBufferedBytes);
        const header=new Uint8Array(await blob.slice(0,24576).arrayBuffer()),size=imageHeaderSize(header);
        if(!hasConsumers(entry))return null;
        const smallStill=boundedSize(size)&&Math.max(size.width,size.height)<=640&&blob.size<=400000&&
          (header[0]===255&&header[1]===216 || String.fromCharCode(...header.subarray(8,12))==='WEBP' &&
            (String.fromCharCode(...header.subarray(12,16))!=='VP8X'||!(header[20]&2)));
        if(smallStill||!overview && boundedSize(size))return {...size,blob,smallStill};
      }
      queuedDecodes++;
      const decoded=queue.catch(()=>{}).then(()=>{
        queuedDecodes--;
        // A fast pan can enqueue many thumbnails then leave them off-screen.
        // Skip those jobs before allocating an original-size bitmap.
        if(!hasConsumers(entry))return null;
        return new Promise(resolve=>{
        try {
          const decoder=getWorker(),id=++nextId;
          const timer=setTimeout(()=>{pending.delete(id);resolve(null);decoder.terminate();if(worker===decoder)worker=null;URL.revokeObjectURL(workerUrl);},10000);
          pending.set(id,{resolve,timer});decoder.postMessage({id,source:readable,blob,overview});
          completedDecodes++;
        } catch (_) { resolve(null); }
        });
      });
      queue=decoded;return await decoded || (overview?null:{displaySource:readable});
      } finally {releaseRemote?.();}
    }).then(result=>{
      if(!entry.noCache && hasConsumers(entry))cacheResult(entry.cacheKey,result);
      return result;
    }).catch(()=>null).finally(()=>{
      entry.settled=true;
      if(inflight.get(requestKey)===entry)inflight.delete(requestKey);
      for(const consumer of entry.consumers)if(consumer.request===entry)consumer.request=null;
      entry.consumers.clear();
    });
    entry.task=task;
    return task;
  }
  function deferForGesture(record) {
    if(document.body.classList.contains('desktop-tab-inactive'))return true;
    if(record.overview || !document.querySelector('.canvas-wrap:is(.is-panning,.is-zooming)'))return false;
    if(record.checkedSource!==record.source){
      record.checkedSource=record.source;
      record.canPaintMoving=Boolean(smallStaticPreview(record.source)) ||
        (record.thumbnail===record.source && /^(indexed-media:|wandou-media:)/.test(record.source));
    }
    return !record.canPaintMoving;
  }
  function clearRecord(image,record) {
    record.active=false;record.generation=(record.generation||0)+1;detachRequest(record);
    clearTimeout(record.timer);clearTimeout(record.loadTimer);
    image.removeEventListener('load',record.onLoad);
    image.removeEventListener('error',record.onError);
    record.retry?.remove();
    if(record.objectUrl)URL.revokeObjectURL(record.objectUrl);
    record.objectUrl=null;record.result=null;
  }
  function suspend(image,record) {
    record.active=false;record.generation=(record.generation||0)+1;detachRequest(record);
    clearTimeout(record.timer);clearTimeout(record.loadTimer);
    record.retry?.remove();record.retry=null;
    if(record.objectUrl)URL.revokeObjectURL(record.objectUrl);
    record.objectUrl=null;record.result=null;record.started=false;record.finished=false;
    image.removeAttribute('src');
  }
  function showRetry(image,record) {
    if(record.retry || !image.isConnected)return;
    if(!document.getElementById('canvas-media-retry-style')){
      const style=document.createElement('style');style.id='canvas-media-retry-style';
      style.textContent='.preview:has(> .canvas-media-retry),.thumb:has(> .canvas-media-retry){position:relative}.canvas-media-retry{position:absolute;inset:0;z-index:6;width:100%;height:100%;min-height:60px;border:0;border-radius:inherit;background:rgba(28,28,28,.94);color:#ddd;font:inherit;font-size:13px;line-height:1.6;cursor:pointer;white-space:pre-line;padding:12px}.canvas-media-retry:hover{background:#333}.canvas-media-retry:focus-visible{outline:2px solid #c5ed79;outline-offset:-3px}';
      document.head.append(style);
    }
    const button=document.createElement('button');button.type='button';button.className='canvas-media-retry';
    button.textContent='图片未能加载\n点击重试';button.title='重新加载图片，不会重新生成或扣费';
    button.addEventListener('pointerdown',event=>event.stopPropagation());
    button.addEventListener('dblclick',event=>event.stopPropagation());
    button.addEventListener('click',async event=>{
      event.preventDefault();event.stopPropagation();
      if(records.get(image)!==record)return;
      await Promise.all(record.sources.map(async source=>dropCached((record.overview?'overview:':'')+await sourceCacheKey(source))));
      if(records.get(image)!==record || !image.isConnected)return;
      button.remove();record.retry=null;record.index=0;record.source=record.sources[0];
      record.autoRetries=0;record.failed=false;record.started=false;record.finished=false;activate(image,record);
    });
    record.retry=button;image.after(button);
  }
  function makeRecord(image,sources,active) {
    const record={image,sources,index:0,source:sources[0]||'',active,started:false,generation:0};
    record.onLoad=()=>{
      if(records.get(image)!==record)return;
      record.autoRetries=0;
      clearTimeout(record.loadTimer);record.retry?.remove();record.retry=null;
    };
    record.onError=()=>{
      if(records.get(image)!==record || !record.active || record.failed || !record.source)return;
      record.generation++;detachRequest(record);
      const failedSource=record.source;sourceCacheKey(failedSource).then(key=>dropCached((record.overview?'overview:':'')+key)).catch(()=>{});
      clearTimeout(record.loadTimer);clearTimeout(record.timer);
      if(record.objectUrl){URL.revokeObjectURL(record.objectUrl);record.objectUrl=null;}
      image.removeAttribute('src');record.started=false;record.finished=false;
      record.width=record.height=undefined;
      if(++record.index<record.sources.length){record.source=record.sources[record.index];activate(image,record);}
      else if((record.autoRetries||0)<2){
        record.autoRetries=(record.autoRetries||0)+1;
        record.index=0;record.source=record.sources[0];
        record.timer=setTimeout(()=>activate(image,record),record.autoRetries*500);
      }else {record.failed=true;showRetry(image,record);}
    };
    image.addEventListener('load',record.onLoad);image.addEventListener('error',record.onError);
    records.set(image,record);return record;
  }
  function assign(image,record,result) {
    if(records.get(image)!==record || !image.isConnected || !record.active)return;
    if(deferForGesture(record)){clearTimeout(record.timer);record.timer=setTimeout(()=>assign(image,record,result),180);return;}
    if(record.overview && !result?.blob){record.onError();return;}
    record.width=result?.width;record.height=result?.height;
    if(record.objectUrl)URL.revokeObjectURL(record.objectUrl);
    record.objectUrl=result?.blob ? URL.createObjectURL(result.blob) : null;
    // Visibility is already managed by our observer; native lazy loading can
    // otherwise leave a freshly replaced result waiting indefinitely.
    image.loading='eager';image.decoding='async';
    const displaySource=record.objectUrl || result?.displaySource || record.source;
    if(displaySource.startsWith('indexed-media:')){record.onError();return;}
    clearTimeout(record.loadTimer);record.loadTimer=setTimeout(record.onError,/^(wandou-media:|indexed-media:)/.test(record.source)?60000:12000);
    image.src=displaySource;
  }
  function activate(image,record) {
    if(records.get(image)!==record || !record.source || !record.active || record.failed)return;
    if(record.finished){if(!image.hasAttribute('src'))assign(image,record,record.result);return;}
    if(record.started)return;
    if(deferForGesture(record)){clearTimeout(record.timer);record.timer=setTimeout(()=>activate(image,record),180);return;}
    record.started=true;
    const source=record.source,generation=record.generation;
    preview(source,record).then(result=>{
      if(records.get(image)!==record || record.source!==source || record.generation!==generation || !record.active)return;
      record.finished=true;record.result=result;assign(image,record,result);
    });
  }
  function setSource(image,source,fallbacks=[],thumbnail='') {
    if(image.tagName!=='IMG') {if(source)image.src=source;else image.removeAttribute('src');return;}
    const sources=source ? [...new Set([source,...fallbacks].filter(value=>typeof value==='string' && value))] : [];
    const previous=records.get(image);
    if(previous && previous.sources.length===sources.length && sources.every((value,index)=>value===previous.sources[index])){previous.active=true;activate(image,previous);return;}
    if(previous)clearRecord(image,previous);
    image.removeAttribute('src');
    const record=makeRecord(image,sources,true);
    record.thumbnail=thumbnail;
    if(source)activate(image,record);
  }
  function prepare(root, owner, referencesOnly=false) {
    if(!observer && typeof IntersectionObserver==='function')observer=new IntersectionObserver(entries=>{
      for(const entry of entries){const record=records.get(entry.target);if(!record)continue;
        if(entry.isIntersecting){record.active=true;if(record.failed)showRetry(entry.target,record);else activate(entry.target,record);}
        else suspend(entry.target,record);
      }
    },{root:document.querySelector('.canvas-wrap'),rootMargin:'300px'});
    let generatorRefs, linkedRefs, upstreamPreviews;
    const selector = referencesOnly ? 'img[data-display-ref], img[data-photo-ref], img[src^="indexed-media:"]'
      : '.preview img:not(.ui-icon), .thumb img:not(.ui-icon), img[src^="indexed-media:"]';
    for(const image of root.querySelectorAll(selector)){
      let candidates;
      if (image.hasAttribute('data-photo-ref') || image.hasAttribute('data-display-ref')) {
        const id=root.dataset?.id || image.closest('.node')?.dataset.id;
        owner ||= typeof activeCanvasRenderIndex !== 'undefined' && activeCanvasRenderIndex?.nodeById.get(id) || nodes.find(node => node.id === id);
        const kind=image.dataset.displayRef;
        if (owner) {
          const refs = kind === 'generator' ? (generatorRefs ||= generatorReferenceItems(owner))
            : kind === 'linked' ? (linkedRefs ||= getInputMediaList(owner.id).flatMap(node => normalizeReferences(node))) : owner.references;
          let ref=refs?.[Number(image.dataset.photoRef ?? image.dataset.displayIndex)];
          if(ref?.url && !ref.previewUrl && (kind==='generator'||kind==='linked')){
            upstreamPreviews ||= new Map(getInputMediaList(owner.id).filter(n=>n.type==='result' && n.previewUrl)
              .map(n=>[n.fullUrl || n.mediaUrl || n.references?.[0]?.url,n.previewUrl]));
            if(upstreamPreviews.has(ref.url)) ref={...ref,previewUrl:upstreamPreviews.get(ref.url)};
          }
          candidates=global.WandouMediaUrls.displaySources(ref);
        }
      }
      const source=candidates?.[0] || image.getAttribute('src');
      if(!source || !/^(data:image|blob:|https?:|wandou-media:|indexed-media:)/i.test(source))continue;
      image.removeAttribute('src');image.decoding='async';
      const previous=records.get(image);if(previous)clearRecord(image,previous);
      const record=makeRecord(image,candidates?.length ? candidates : [source],!observer);
      if(candidates?.length>1)record.thumbnail=source;
      if(observer)observer.observe(image);else queueMicrotask(()=>activate(image,record));
    }
  }
  function release(root) {
    for(const image of root.querySelectorAll('img')){observer?.unobserve(image);const record=records.get(image);if(record)clearRecord(image,record);records.delete(image);}
  }
  function releaseSource(source) {
    for(const key of [source,'overview:'+source]){
      const entry=inflight.get(key);
      if(entry)entry.noCache=true;
      if(entry && !hasConsumers(entry)){entry.cancelled=true;entry.controller?.abort();cancelRemoteWait(entry);inflight.delete(key);}
    }
    sourceCacheKey(source).then(key=>{dropCached(key);dropCached('overview:'+key);}).catch(()=>{});
  }
  function setOverview(image,candidates,thumbnail){
    const sources=[...new Set(candidates.filter(source=>typeof source==='string'&&source))];
    if(!sources.length)return;
    const record=makeRecord(image,sources,true);
    record.overview=true;record.thumbnail=thumbnail;activate(image,record);
  }
  global.WandouCanvasPreview={prepare,setSource,setOverview,release,releaseSource,smallStaticPreview,dimensions:image=>records.get(image),stats:()=>({cacheEntries:cache.size,cacheBytes,cacheBudget:CACHE_BUDGET,cacheEntryLimit:CACHE_ENTRY_LIMIT,inflight:inflight.size,queuedDecodes,completedDecodes,remoteActive,remoteQueued:remoteWaiters.length,remoteWorkLimit:REMOTE_WORK_LIMIT,remoteBufferedBytes,peakRemoteBufferedBytes})};
})(window);
