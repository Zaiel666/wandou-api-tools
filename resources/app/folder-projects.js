(() => {
  const bridge = window.wandouShell?.folderProject;
  if (!bridge) return;
  const events = new BroadcastChannel('wandou-folder-projects');
  async function call(op, data = {}) {
    const result = await bridge({op,...data});
    if (!result?.success) throw Error(result?.error || '项目文件夹操作失败');
    if (['init','create','import','rename','favorite','delete'].includes(op)) {
      try {
        const value=JSON.stringify(result.projects);
        if(localStorage.getItem('aiCanvasProjectsV1')!==value) localStorage.setItem('aiCanvasProjectsV1',value);
      } catch (_) { /* The on-disk folder index is authoritative. */ }
    }
    if (!['init','list','export'].includes(op)) events.postMessage('changed');
    return result;
  }
  function read(key, fallback) {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  }
  async function legacyKeys() {
    const keys=Object.keys(localStorage);
    if(!(await indexedDB.databases()).some(db=>db.name==='ai-node-canvas-media-v1')) return keys;
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('ai-node-canvas-media-v1');
      request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
    });
    try {
      if(db.objectStoreNames.contains('canvas-state')) {
        const records=await new Promise((resolve,reject)=>{
          const request=db.transaction('canvas-state').objectStore('canvas-state').getAllKeys();
          request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
        });
        for(const id of records) keys.push(String(id));
      }
    } finally { db.close(); }
    return keys;
  }
  async function open(requested) {
    const disk = await window.wandouShell.readProjectHubState();
    if (!disk.success) throw Error(disk.error);
    if (disk.state?.folderCatalog) return call('list');
    const folders = read('aiCanvasProjectsV1', []);
    const collections = {};
    const ids = new Set([requested, 'default', ...folders.map(p=>p.id), ...(disk.state?.projects || []).map(p=>p.id)]);
    for (let i=0;i<localStorage.length;i++) {
      const k=localStorage.key(i), prefix='aiCanvasStateV1:project-collection:';
      if(k?.startsWith(prefix)) ids.add(k.slice(prefix.length));
    }
    for (const id of ids) if(id && /^[\w-]{1,100}$/.test(id)) collections[id] = {
      items:read('aiCanvasStateV1:project-collection:'+id,[]),
      active:localStorage.getItem('aiCanvasStateV1:active-project-collection:'+id)
    };
    for(const storageKey of await legacyKeys()) {
      const match=/^aiCanvasStateV1:(project-[\w-]+|default):([\w-]+)(?::session-[\w-]+)?$/.exec(storageKey);
      if(!match || match[1]==='project-collection' || match[2].startsWith('session-'))continue;
      const [,folder,id]=match, collection=collections[folder] ||= {items:[]};
      if(!collection.items.some(p=>p.id===id)) collection.items.push({id});
    }
    return call('init',{folders,collections,requested});
  }
  function ask(title, initial, placeholder='') {
    const dialog = document.createElement('dialog'), form=document.createElement('form');
    dialog.style.cssText='padding:20px;border:1px solid #888;border-radius:12px;background:Canvas;color:CanvasText';
    form.method='dialog';
    const label=document.createElement('label'), input=document.createElement('input');
    label.textContent=title; input.value=initial; input.placeholder=placeholder; input.maxLength=80;
    input.style.cssText='display:block;margin:12px 0;padding:8px;min-width:220px';
    label.append(input); form.append(label);
    for (const [value,text] of [['ok','确定'],['cancel','取消']]) {
      const button=document.createElement('button'); button.value=value; button.textContent=text; form.append(button);
    }
    dialog.append(form); document.body.append(dialog); dialog.showModal(); input.focus(); input.select();
    return new Promise(resolve=>dialog.addEventListener('close',()=>{
      resolve(dialog.returnValue==='ok'?input.value.trim():null); dialog.remove();
    },{once:true}));
  }
  window.WandouFolders={call,open,ask,events};
})();
