(() => {
  'use strict';
  const host = parent.wandouWorkspace, folders = parent.WandouFolders;
  const $ = s => document.querySelector(s);
  const grid = $('#folder-grid'), search = $('#folder-search'), sort = $('#folder-sort');
  const modal = $('#new-folder-modal'), name = $('#new-folder-name'), quick = $('#quick-project-input');
  const activeKey = 'aiCanvasActiveProjectV1', selectedKey = 'aiCanvasProjectHubSelected';
  const active = () => localStorage.getItem(activeKey);
  const remember = (k,v) => {try { localStorage.setItem(k,v); } catch { host.notify('本地记录未写入，下次请重新选择项目'); }};
  let selected = localStorage.getItem(selectedKey) || active(), items = [], details = new Map();
  let density = 'md', favorites = false, opening, writing = false, revision = 0, snapshotRevision = 0, modalTrigger;
  const fail = e => host.notify(e?.message || '本地项目读取失败，请重新打开项目文件夹');
  const get = id => items.find(x => x.id === id);
  const cards = new Map();
  const count = item => details.get(item.id)?.count ?? item.nodeCount ?? 0;
  const updated = item => Math.max(+item.updatedAt || 0, +item.lastOpenedAt || 0, +details.get(item.id)?.time || 0);
  const gridClasses = {
    sm:'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3',
    md:'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4',
    lg:'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
  };
  function summary(){
    const chosen = get(selected);
    $('#folder-summary').textContent = '共 '+grid.childElementCount+' 个项目'+(chosen ? ' · 已选中「'+chosen.name+'」' : '');
  }
  function highlight(card) {
    const on = card.dataset.project === selected;
    card.setAttribute('aria-current', String(on));
    for (const cls of ['border-light-primary','bg-light-surface-container-high']) card.classList.toggle(cls,on);
    for (const cls of ['border-light-outline-variant','bg-light-surface-container-low','hover:bg-light-surface-container-high','hover:border-light-outline']) card.classList.toggle(cls,!on);
    card.querySelector('h3')?.classList.toggle('text-light-secondary',on);
  }
  function select(item) {
    if (selected === item.id) {
      if (localStorage.getItem(selectedKey) !== selected) remember(selectedKey,selected);
      return;
    }
    const previous = cards.get(selected);
    selected = item.id;
    remember(selectedKey,selected);
    if (previous) highlight(previous);
    const next = cards.get(selected);
    if (next) highlight(next);
    summary();
  }
  function open(item) {
    if(!get(item.id)) return;
    select(item);
    remember(activeKey,item.id);
    host.open('./ai-node-canvas-v2.html?project='+encodeURIComponent(item.id),item.name);
  }
  function edit(item,title) {
    const input = document.createElement('input');
    input.value = item.name;
    input.maxLength = 80;
    input.setAttribute('aria-label','重命名项目');
    input.className = 'w-full h-6 px-1.5 rounded-sm bg-light-surface-container-lowest border border-light-primary text-title-md text-light-on-surface focus:outline-none';
    let done = false;
    const finish = save => {
      if(done) return;
      done = true;
      const value = input.value.trim();
      input.replaceWith(title);
      if(save && value && value !== item.name) void mutate('rename',{id:item.id,name:value});
    };
    input.onblur = () => finish(true);
    input.onkeydown = e => {
      if(e.isComposing || !['Escape','Enter'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation(); finish(e.key === 'Enter');
    };
    title.replaceWith(input); input.focus(); input.select();
  }
  const thumbnails = new IntersectionObserver(entries => {
    for(const {target,isIntersecting} of entries) if(isIntersecting) {
      thumbnails.unobserve(target);
      const id = target.closest('article')?.dataset.project;
      const refs = details.get(id)?.thumbs || [get(id)?.thumbnail];
      target.querySelectorAll('img').forEach(async (img,index) => {
        let src = refs[index] || '';
        if (src.startsWith('indexed-media:')) {
          try { src = await parent.WandouAssetImport.source(src); } catch { return; }
        }
        if(!img.isConnected || (details.get(id)?.thumbs || [get(id)?.thumbnail])[index] !== refs[index]
          || !src || !/^(?:data:image\/(?:png|jpeg|webp|gif|avif);base64,|wandou-media:\/\/)/i.test(src)) return;
        img.onerror = () => {img.hidden=true;};
        img.src = src; img.hidden=false;
      });
    }
  },{rootMargin:'300px'});
  function cardFor(item){
    const card = $('#folder-card').content.firstElementChild.cloneNode(true);
    cards.set(item.id,card);
    card.dataset.project = item.id;
    card.setAttribute('aria-label',item.name);
    const cover = card.firstElementChild;
    cover.classList.add(density === 'sm'?'aspect-[16/10]':'aspect-[4/3]');
    thumbnails.observe(cover);
    const title = card.querySelector('h3');
    title.textContent = item.name;
    highlight(card);
    const star = card.querySelector('[aria-label="收藏"]'), fav = !!item.favorite;
    star.setAttribute('aria-pressed',String(fav));
    star.classList.add(fav?'text-light-secondary':'text-light-on-surface-variant');
    star.firstElementChild.classList.toggle('fill-icon',fav);
    const [nodes,status] = card.lastElementChild.children;
    nodes.textContent = count(item)+' 个节点';
    status.textContent = fav ? '已收藏' : '未收藏';
    status.className = fav?'text-light-secondary':'text-light-on-surface-variant';
    card.addEventListener('click',e=>{
      const button = e.target.closest('button');
      if(button === star) return void mutate('favorite',{id:item.id,value:!fav});
      if(button) {
        if(items.length <= 1) return host.notify('请至少保留一个项目文件夹');
        if(confirm('确认从项目列表移除「'+item.name+'」？')) void mutate('delete',{id:item.id});
      } else if(!e.target.closest('input')) select(item);
    });
    card.ondblclick = e => {
      if(e.target.closest('input,button')) return;
      if(e.target === title) edit(item,title);
      else open(item);
    };
    card.onkeydown = e => {
      if(e.target !== card) return;
      if(e.key === 'Enter') open(item);
      if(e.key === 'F2') edit(item,title);
    };
    return card;
  }
  function ordered() {
    const query = search.value.trim().toLocaleLowerCase();
    const score = sort.value === 'nodes' ? count : sort.value === 'created' ? x=>+x.createdAt : updated;
    const list = items.filter(x=>(!favorites || x.favorite) && x.name.toLocaleLowerCase().includes(query));
    return list.sort((a,b)=>score(b)-score(a) || b.number-a.number);
  }
  function render() {
    clearTimeout(reorderTimer);
    reorderPending = false;
    const list = ordered();
    grid.className = gridClasses[density];
    thumbnails.disconnect();
    cards.clear();
    grid.replaceChildren(...list.map(cardFor));
    summary();
  }
  // Snapshot I/O can finish between pointerdown and dblclick. Do not destroy
  // click targets or move the next project under the pointer during that gap.
  let pointerDown = false, lastRelease = -Infinity, reorderPending = false, reorderTimer;
  function reorder() {
    clearTimeout(reorderTimer);
    if (!reorderPending || pointerDown || grid.querySelector('input')) return;
    reorderPending = false;
    const active = document.activeElement;
    let next = grid.firstElementChild;
    for (const item of ordered()) {
      const card = cards.get(item.id);
      if (card && card === next) next = next.nextElementSibling;
      else if (card) grid.insertBefore(card,next);
    }
    if (active?.isConnected && active.matches('article[data-project],article[data-project] button')
      && active !== document.activeElement) active.focus({preventScroll:true});
  }
  function later() {
    clearTimeout(reorderTimer);
    if (!reorderPending || pointerDown) return;
    // Only defer a changed order during an actual gesture.
    const remaining = lastRelease + 600 - performance.now();
    if (remaining > 0) reorderTimer = setTimeout(reorder,remaining);
    else reorder();
  }
  grid.addEventListener('pointerdown',()=>{pointerDown=true; clearTimeout(reorderTimer);});
  function release() { if (pointerDown) {pointerDown=false; lastRelease=performance.now(); later();} }
  window.addEventListener('pointerup',release,true);
  window.addEventListener('pointercancel',release,true);
  window.addEventListener('blur',release);
  grid.addEventListener('focusout',()=>{if (reorderPending) queueMicrotask(later)});
  function refreshDetails(info) {
    const old = details;
    details = info;
    for (const item of items) {
      const card = cards.get(item.id);
      if (!card) continue;
      const label = card.lastElementChild.firstElementChild, text = count(item)+' 个节点';
      if (label.textContent !== text) label.textContent = text;
      const before = old.get(item.id)?.thumbs || [item.thumbnail];
      const after = info.get(item.id)?.thumbs || [item.thumbnail];
      if (before.length === after.length && before.every((src,i)=>src===after[i])) continue;
      const cover = card.firstElementChild;
      for (const img of cover.querySelectorAll('img[src]')) { img.hidden=true; img.removeAttribute('src'); }
      thumbnails.unobserve(cover); thumbnails.observe(cover);
    }
    reorderPending = true;
    later();
  }
  function filter(on) {
    favorites = on;
    const btn = $('#fav-filter-btn');
    btn.classList.toggle('border-light-primary',on);
    btn.classList.toggle('text-light-secondary',on);
    btn.setAttribute('aria-pressed',String(on));
    $('#fav-filter-icon').classList.toggle('fill-icon',on);
  }
  async function reload(){
    if(writing) return;
    const version = ++revision;
    try {
      const result = folders ? await folders.open(active()) : {projects: JSON.parse(localStorage.getItem('aiCanvasProjectsV1')||'[]')};
      if(version !== revision) return;
      items = result.projects;
      if(!get(selected)) selected = items[0]?.id || '';
      render();
      void snapshots(items,++snapshotRevision);
    } catch(e) {
      if(!items.length) $('#folder-summary').textContent = '项目读取未完成，请重新打开项目文件夹';
      fail(e);
    }
  }
  async function snapshots(list,version) {
    if(!parent.WandouAssetStates) return;
    try {
      const rows = await parent.WandouAssetStates.read(list,{current:()=>version===snapshotRevision});
      if(version!==snapshotRevision) return;
      const owners = new Map(list.map(x=>[(x.folderId || x.id)+':'+(x.projectId || x.id),x.id]));
      const info = new Map();
      for(const {state} of rows) {
        const id = owners.get(state.folderId+':'+state.projectId);
        if(!id) continue;
        const thumbs = [];
        for(let i = state.nodes.length-1; i >= 0 && thumbs.length<4; i--) {
          const n = state.nodes[i];
          if(!n.pending && n.mediaType !== 'video'){
            const src = [n.previewUrl,n.mediaUrl,n.fullUrl].find(v=>typeof v === 'string' && /^(indexed-media:|data:image\/|wandou-media:)/i.test(v));
            if(src && !thumbs.includes(src)) thumbs.push(src);
          }
        }
        info.set(id,{count:state.nodes.length,time:state.savedAt,thumbs});
      }
      refreshDetails(info);
    } catch { host.notify('项目预览读取未完成，可以双击封面打开画布'); }
  }
  async function mutate(op,data,source){
    if(writing) return;
    if(!folders) return host.notify('请在豌豆工作站内管理本地项目');
    writing = true;
    try {
      await opening;
      ++revision;
      const result = await folders.call(op,data);
      items = result.projects;
      if(op === 'create') {
        selected = result.id;
        remember(activeKey,selected); remember(selectedKey,selected);
        search.value = ''; filter(false); source.value = '';
        if(source === name) dismiss();
      }
      if(!get(selected)) {selected = items[0]?.id || ''; remember(selectedKey,selected);}
      if(!get(active())) remember(activeKey,selected);
      render();
      host.refreshProjects?.();
      if(op === 'create' && source === quick) open(get(result.id));
    } catch(e){ fail(e); }
    finally { writing = false; }
  }
  function dismiss(){
    $('main').parentElement.inert=false;
    modal.classList.add('hidden'); modal.classList.remove('flex');
    modalTrigger?.focus();
  }
  window.openNewFolderModal = () => {
    modalTrigger = document.activeElement;
    $('main').parentElement.inert=true;
    modal.classList.remove('hidden'); modal.classList.add('flex'); name.focus(); name.select();
  };
  const create = source => mutate('create',{name:source.value.trim() || (source===quick?'新建画布项目 ':'新建项目 ')+(items.length+1)},source);
  for(const btn of document.querySelectorAll('[data-project-op]')){
    btn.onclick = {new:window.openNewFolderModal,cancel:dismiss,create:()=>create(name)}[btn.dataset.projectOp];
  }
  modal.addEventListener('click',e=>{if(e.target===modal) dismiss();});
  modal.onkeydown = e => {
    if(e.isComposing) return;
    if(e.key==='Escape') {e.stopPropagation();dismiss();}
    if(e.key==='Enter' && e.target===name) void create(name);
    if(e.key==='Tab'){
      const controls=[...modal.querySelectorAll('button,input')];
      if(e.shiftKey && e.target===controls[0]){e.preventDefault();controls.at(-1).focus();}
      else if(!e.shiftKey && e.target===controls.at(-1)){e.preventDefault();controls[0].focus();}
    }
  };
  quick.form.onsubmit = e => {e.preventDefault(); void create(quick);};
  search.oninput=render; sort.onchange=render;
  $('#fav-filter-btn').onclick=()=>{filter(!favorites); render();};
  const buttons = [...document.querySelectorAll('.density-btn')];
  const [inactive,activeClass] = buttons.map(b=>b.className);
  for(const b of buttons) b.onclick = ()=>{
    density=b.dataset.density;
    for(const btn of buttons){
      btn.className = btn===b ? activeClass : inactive;
      btn.setAttribute('aria-pressed',String(btn===b));
    }
    render();
  };
  const refresh = () => { opening=reload(); };
  // The host dispatches this event on returning from a canvas tab. Native focus
  // also fires for the first click in this iframe and must not replace that card.
  window.addEventListener('focus',e=>{if(!e.isTrusted)refresh();});
  folders?.events?.addEventListener('message',refresh);
  window.addEventListener('pagehide',()=>{++revision; ++snapshotRevision; folders?.events?.removeEventListener('message',refresh); thumbnails.disconnect();});
  refresh();
})();
