(() => {
  'use strict';
  const host = window.parent.wandouWorkspace;
  const $ = id => document.getElementById(id);
  const modal = $('prompt-modal'), grid = $('gallery-grid'), search = $('style-search');
  const input = $('modal-prompt'), image = $('modal-img'), apply = $('style-apply');
  const template=$('meigen-card').content.querySelector('.prompt-card');
  const presets = 'aiCanvasCustomKeywordPresets'; // Shared with the production-mode canvas in the isolated 3.0 profile.
  const filters = {model:'all', style:'all', sort:'all'};
  const notify = message => host.notify(message);
  const urls = new Map();
  let current, opener, db, draft, saving = false;
  const shell = parent.wandouShell;
  const track=document.querySelector('.ticker-track');
  const live=parent.document.querySelector('#workbench .ticker-track');
  if(live)track.replaceChildren(...Array.from(live.children,child=>child.cloneNode(true)));
  const ticker=track.parentElement.parentElement;
  ticker.dataset.route='d07';
  ticker.tabIndex=0;
  ticker.setAttribute('role','button');
  ticker.addEventListener('keydown',e=>{
    if(['Enter',' '].includes(e.key)){e.preventDefault();ticker.click()}
  });
  const next = document.createElement('button');
  next.id='meigen-next';
  next.type='button';
  next.hidden=true;
  next.className=document.querySelector('.model-tab').className;
  next.classList.remove('model-tab');
  grid.after(next);
  const credit=document.createElement('div');
  credit.id='meigen-credit';
  credit.hidden=true;
  input.before(credit);
  const catalog='https://github.com/jau123/nanobanana-trending-prompts';
  const license='https://creativecommons.org/licenses/by/4.0/';
  const categoryMap={'UI & Graphic':'海报排版','Product & Brand':'广告与产品','Poster Design':'海报排版',
    'Illustration & 3D':'插画绘本'};
  // Keep source categories separate from inferred subjects. A negative
  // prompt saying "no logo" or a pen described as architectural isn't a match.
  const subjects=[
    ['品牌与 Logo',/\b(logo design|brand identity|design a logo|logo for|brand guidelines|visual identity|brand system|brand design|brand kit)\b|品牌标志|品牌视觉|标志设计|品牌系统/i],
    ['3D 渲染',/\b3d\b|三维/i],
    ['电影质感',/cinematic|电影/i],
    ['商业建筑',/\b(architectural (?:visualization|render|photography|design|model|project|concept)|building fac[ae]de|office building|exterior design|showroom|building complex|floor plan|commercial building|interior design|commercial interior)\b|建筑设计|门头|建筑摄影|商业建筑|建筑效果图|建筑立面|建筑模型|写字楼|楼宇/i],
    ['拼贴艺术',/collage|拼贴/i],
    ['视频提示词',/video prompt|视频提示词|视频生成|video generation/i]
  ];
  let remote=[], stamp=0, loading=false;
  const main=grid.closest('main');
  let pending=[], cursor=0, appendTimer, previousOffset=0;
  // No page-wide image fetching. A user scrolling the gallery only needs
  // the cards that remain visible when the scroll settles.
  let previewTimer, previewAfter=0;
  const visible=new Set(), inFlight=new Map();
  const retryTimers=new Map(), retried=new WeakSet();
  function release(img){
    clearTimeout(retryTimers.get(img));
    retryTimers.delete(img);
    img.onload=img.onerror=null;
    clearTimeout(inFlight.get(img));
    inFlight.delete(img);
    if(img.getAttribute('src')===img.dataset.preview){
      img.removeAttribute('src');
      delete img.dataset.loaded;
    }
  }
  const viewport=new IntersectionObserver(records=>{
    for(const {target,intersectionRatio} of records){
      const img=target.querySelector('img');
      if(!img.dataset.preview||!target.isConnected)continue;
      if(intersectionRatio>=.05)visible.add(img);
      else{visible.delete(img);release(img)}
    }
    scheduleThumbnails();
  },{root:main,threshold:.05});
  function resetThumbnails(){
    clearTimeout(previewTimer);
    previewTimer=null;
    viewport.disconnect();
    for(const img of visible)release(img);
    visible.clear();
  }
  function scheduleThumbnails(){
    clearTimeout(previewTimer);
    previewTimer=setTimeout(()=>{previewTimer=null;loadVisible()},Math.max(110,previewAfter-Date.now()));
  }
  function previewFailed(img){
    const url=img.dataset.preview;
    const remote=img.getAttribute('src')===url;
    release(img);
    if(remote&&visible.has(img)&&img.isConnected){
      // Only a public preview GET can retry. Wait outside the two active slots
      // and re-enter the same queue so a personal cover or scrolling wins.
      if(!retried.has(img)&&/^https:\/\/images\.meigen\.ai\/tweets\/\d+\/\d{1,3}\.(?:jpg|png|jpeg|webp)$/.test(url)){
        retried.add(img);
        retryTimers.set(img,setTimeout(()=>{
          retryTimers.delete(img);
          loadVisible();
        },1500));
      }else img.dataset.unavailable='1';
    }
    loadVisible();
  }
  function loadVisible(){
    if(previewTimer||document.hidden||!modal.classList.contains('hidden'))return;
    for(const img of visible){
      if(inFlight.size>=2)break;
      if(img.hasAttribute('src')||img.dataset.unavailable||retryTimers.has(img)||!img.isConnected)continue;
      inFlight.set(img,setTimeout(()=>previewFailed(img),12000));
      img.onload=img.onerror=event=>{
        if(event.type==='error'||!img.naturalWidth)return previewFailed(img);
        img.onload=img.onerror=null;
        clearTimeout(inFlight.get(img));
        inFlight.delete(img);
        retried.delete(img);
        img.dataset.loaded='1';
        loadVisible();
      };
      img.referrerPolicy='no-referrer';
      img.src=img.dataset.preview;
    }
  }
  window.addEventListener('online',()=>{
    for(const img of visible)delete img.dataset.unavailable;
    scheduleThumbnails();
  });
  function link(text,url,id){
    const el=document.createElement('button');
    el.type='button';el.textContent=text;el.id=id;
    el.onclick=async()=>{
      try{if(!await shell.openExternal(url))throw Error()}
      catch{notify('无法打开来源，请检查网络或默认浏览器')}
    };
    return el;
  }
  function rights(item){
    credit.hidden=!item;
    credit.replaceChildren();
    if(!item)return;
    credit.append(link('@'+item.author,item.source_url,'meigen-source'),' · '+item.date+' · ',
      link('MeiGen.ai 精选库',catalog,'meigen-repository'),' · ',link('CC BY 4.0',license,'meigen-license'),
      ' · 按模型和风格整理，提示词可编辑');
    if(item.image)credit.append(' · ',link('查看原图',item.image,'meigen-image'));
  }
  function remoteCard(row){
    const item=row.item;
    const card=template.cloneNode(true);
    const coverKey='meigen-'+item.id;
    const style=filters.style==='all'?row.style:filters.style;
    const title=style+' · @'+item.author;
    Object.assign(card.dataset,{meigenId:item.id,date:item.date,model:row.model,style,prompt:item.prompt,
      hot:item.likes,latest:Date.parse(item.date),coverKey});
    card.setAttribute('aria-label','MeiGen · '+item.date+' · '+title);
    const img=card.querySelector('img');
    img.removeAttribute('src');img.alt=title;
    if(item.image)img.dataset.preview=item.image;
    img.parentElement.dataset.caption=style;
    const body=card.querySelector('p');
    body.textContent=item.prompt.slice(0,180);
    const origin=document.createElement('div');
    origin.className='meigen-byline';
    origin.textContent='MeiGen · '+item.date+'\n@'+item.author;
    body.before(origin);
    const tags=card.querySelectorAll('div:nth-child(2)>span');
    tags[0].textContent=row.model;tags[1].textContent='MeiGen';
    setPicture(img,coverKey);
    return card;
  }
  const modelNames=new Map([['nanobanana','banana'],['gptimage','GPT'],['midjourney','Midjourney'],['seedance','Seedance']]);
  function describe(item){
    const model=modelNames.get(item.model.toLowerCase())||item.model;
    const types=new Set(item.categories.map(c=>categoryMap[c]).filter(Boolean));
    if(item.categories.includes('Food & Drink')&&/\b(advertis\w*|packaging|product|branding)\b|产品|包装|广告/i.test(item.prompt))
      types.add('广告与产品');
    if(item.categories.includes('Photography')&&/\b(portrait|model|woman|man|girl|boy|selfie|person|face|people|couple|female|male)\b|人像|人物|写真|女孩|男子|女子|模特|肖像/i.test(item.prompt))
      types.add('人物写真');
    for(const [style,rx] of subjects)if(rx.test(item.prompt))types.add(style);
    const style=types.values().next().value||'精选';
    return {item,model,types,style,hot:item.likes,latest:Date.parse(item.date),
      text:['MeiGen',item.id,'@'+item.author,item.author_name,item.date,model,item.model,...types,...item.categories,item.prompt].join(' ').toLowerCase()};
  }
  async function updateFeed(){
    if(!shell?.meigenCatalog||loading||document.hidden||!modal.classList.contains('hidden'))return;
    loading=true;
    try{
      const data=await shell.meigenCatalog(stamp);
      if(!data?.entries?.length||!modal.classList.contains('hidden'))return;
      const rows=data.entries.map(describe);
      remote=rows;stamp=data.syncedAt;
      render(cursor);
    }catch{ /* Keep the last usable public feed. */ }
    finally{loading=false}
  }

  function readPresets() {
    const items = JSON.parse(parent.localStorage.getItem(presets) || '[]');
    if (!Array.isArray(items)) throw Error('Invalid preset list');
    return items;
  }
  function setPicture(img, key) {
    const src = urls.get(key);
    if (src) img.src = src;
    else img.removeAttribute('src');
  }
  function displayPicture(key, file) {
    if (urls.has(key)) URL.revokeObjectURL(urls.get(key));
    urls.set(key, URL.createObjectURL(file));
    for (const card of grid.querySelectorAll('[data-meigen-id]')) if(card.dataset.coverKey===key) setPicture(card.querySelector('img'),key);
    if (current?.dataset.coverKey === key) setPicture(image,key);
  }
  function coverStore() {
    if (!db) db = new Promise((resolve,reject)=>{
      const request = indexedDB.open('wandou-style-covers-v3',1);
      request.onupgradeneeded = () => request.result.createObjectStore('covers');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    return db;
  }
  async function storePicture(key,file) {
    const storage = await coverStore();
    await new Promise((resolve,reject)=>{
      const tx = storage.transaction('covers','readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore('covers').put(file,key);
    });
    displayPicture(key,file);
  }
  // Restore custom covers before considering a remote fallback. One read
  // transaction per batch, including when the user visits the last page.
  async function restorePictures(batch) {
    let store;
    try{
      const storage=await coverStore();
      store=storage.transaction('covers').objectStore('covers');
    }catch{/* Fall back to the original preview without modifying local data. */}
    for (const card of batch) {
      const key = card.dataset.coverKey;
      const online=!!card.dataset.meigenId;
      if (!key || urls.has(key) || (online&&!card.isConnected)) continue;
      const fallback=()=>{if(online&&card.isConnected)viewport.observe(card)};
      if(!store){fallback();continue}
      const req = store.get(key);
      req.onerror=fallback;
      req.onsuccess=()=>{
        if(online&&!card.isConnected)return;
        if(req.result&&!urls.has(key))displayPicture(key,req.result);
        if(online&&urls.has(key))setPicture(card.querySelector('img'),key);
        else fallback();
      };
    }
  }
  function render(keep=0) {
    const terms=search.value.trim().toLowerCase().split(/\s+/);
    const key=filters.sort==='hot'?'hot':'latest';
    const rows=remote.filter(row=>(filters.model==='all'||row.model===filters.model)
      &&(filters.style==='all'||row.types.has(filters.style))&&terms.every(term=>row.text.includes(term)));
    resetThumbnails();
    cursor=0;
    pending=rows.sort((a,b)=>b[key]-a[key]);
    grid.replaceChildren();
    appendBatch();
    while(cursor<Math.min(keep,pending.length))appendBatch();
  }
  // Separate columns for each batch. Appending results must not rebalance
  // the columns already being read or reset keyboard focus.
  function appendBatch(){
    clearTimeout(appendTimer);
    if(cursor<pending.length){
      const page=document.createElement('div');
      page.className=grid.className+' meigen-batch';
      const batch=pending.slice(cursor,cursor+25);
      for(const row of batch)page.append(remoteCard(row));
      grid.append(page);
      const sources=page.querySelectorAll('[data-meigen-id]');
      if(sources.length)void restorePictures(sources);
      cursor+=batch.length;
    }
    next.hidden=cursor>=pending.length;
    next.textContent='更多提示词';
    if(!pending.length&&!grid.childElementCount){
      const empty=document.createElement('p');
      empty.className='gallery-empty';
      empty.textContent=!remote.length?'暂未读取到 MeiGen.ai 精选，联网后自动重试。':
        filters.model!=='all'&&!remote.some(row=>row.model===filters.model)?'MeiGen 当前公开数据中暂无 '+filters.model+' 作品，可切换至全部模型。':
        '没有匹配的提示词，试试清空搜索或选择全部风格。';
      grid.append(empty);
    }
  }
  next.onclick=appendBatch;
  main.addEventListener('scroll',()=>{
    const down=main.scrollTop>previousOffset;
    previousOffset=main.scrollTop;
    if(down&&!next.hidden&&main.scrollHeight-main.scrollTop-main.clientHeight<240){
      clearTimeout(appendTimer);
      appendTimer=setTimeout(()=>{
        if(main.scrollHeight-main.scrollTop-main.clientHeight<240&&modal.classList.contains('hidden'))appendBatch();
      },90);
    }
    scheduleThumbnails();
  },{passive:true});
  function order(interactive=false) {
    previewAfter=interactive?Date.now()+210:0;
    main.scrollTop=previousOffset=0;
    render();
  }
  const groups = {};
  for (const key of ['model','style','sort']) {
    const buttons = [...document.querySelectorAll('.'+key+'-tab')];
    const [active,inactive] = buttons.map(btn=>btn.className);
    groups[key] = value => {
      filters[key] = value;
      for (const button of buttons) {
        const checked = button.dataset[key] === value;
        button.className = checked ? active : inactive;
        button.setAttribute(button.getAttribute('role')==='tab'?'aria-selected':'aria-pressed',String(checked));
        button.tabIndex = checked ? 0 : -1;
      }
    };
    buttons.forEach((button,i)=>{
      button.onclick = () => { groups[key](button.dataset[key]); order(true); };
      button.onkeydown = event => {
        const next = {ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:buttons.length-1}[event.key];
        if (next===undefined) return;
        event.preventDefault();
        const target = buttons[(next+buttons.length)%buttons.length];
        target.click();
        target.focus();
      };
    });
    groups[key]('all');
  }
  search.oninput = ()=>order(true);
  document.addEventListener('keydown', e=>{
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='k' && modal.classList.contains('hidden')) {
      e.preventDefault();
      search.focus();
      search.select();
    }
  });
  async function copy(text) {
    if (!text.trim()) return notify('请先填写提示词');
    try { await navigator.clipboard.writeText(text); notify('提示词已复制'); }
    catch { notify('复制失败，请在详情中选中文字手动复制'); }
  }
  function show(card) {
    current = card;
    const entry=card?.dataset.meigenId && remote.find(x=>x.item.id===card.dataset.meigenId)?.item;
    rights(entry);
    opener = card || $('save-style');
    const origin=entry?'MeiGen 公开精选':'新建收藏';
    modal.querySelector('label[for="modal-prompt"]').textContent=origin+' · 提示词模板（可直接修改主体、风格或参数）';
    input.value = card?.dataset.prompt || '';
    $('modal-model').textContent = card?.dataset.model || (filters.model==='all'?'通用':filters.model);
    $('modal-style').textContent = card?.dataset.style || (filters.style==='all'?'自定义':filters.style);
    $('style-cover').dataset.caption = '点击选择本地风格图';
    $('style-cover').tabIndex = card && !card.dataset.coverKey ? -1 : 0;
    $('style-cover').hidden = !!card && !card.dataset.coverKey;
    setPicture(image,card?.dataset.coverKey);
    if(entry) {
      $('style-cover').dataset.caption='@'+entry.author+' · 可选择本地封面';
      // A detail view can request one image even if the list preview failed.
      if(entry.image&&!urls.has(card.dataset.coverKey)){
        image.referrerPolicy='no-referrer';
        image.alt='@'+entry.author;
        image.onerror=()=>{
          if(current===card&&image.getAttribute('src')===entry.image)image.removeAttribute('src');
        };
        image.src=entry.image;
      }
    }
    apply.textContent = card ? '应用到画布' : '收藏提示词';
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    modal.parentElement.querySelector(':scope > .flex-1')?.setAttribute('inert','');
    input.setSelectionRange(0,0);
    input.focus({preventScroll:true});
    input.scrollTop=0;
    modal.firstElementChild.scrollTop=0;
  }
  function close() {
    if (saving) return;
    image.onerror=null;
    image.removeAttribute('src');
    modal.classList.add('hidden');
    modal.style.display = '';
    modal.parentElement.querySelector(':scope > .flex-1')?.removeAttribute('inert');
    if (draft) URL.revokeObjectURL(draft.url);
    draft = current = null;
    opener?.focus({preventScroll:true});
    scheduleThumbnails();
  }
  grid.onclick = event => {
    const card = event.target.closest('.prompt-card');
    if (card) event.target.closest('button') ? copy(card.dataset.prompt) : show(card);
  };
  grid.onkeydown = e => {
    if (e.target.matches('.prompt-card') && ['Enter',' '].includes(e.key)) { e.preventDefault(); show(e.target); }
  };
  $('save-style').onclick = () => show(null);
  $('style-close').onclick = close;
  $('style-copy').onclick = () => copy(input.value);
  modal.onclick = e => { if (e.target===modal) close(); };
  modal.onkeydown = e => {
    if (e.key==='Escape') { e.stopPropagation(); close(); }
    if (e.key!=='Tab') return;
    const first = $('style-cover').hidden ? $('style-close') : $('style-cover');
    if (e.shiftKey && e.target===first) { e.preventDefault(); apply.focus(); }
    if (!e.shiftKey && e.target===apply) { e.preventDefault(); first.focus(); }
  };
  $('style-cover').onclick = e => { if (e.target!==$('cover-file') && !saving) $('cover-file').click(); };
  $('style-cover').onkeydown = e => { if (['Enter',' '].includes(e.key)) { e.preventDefault(); $('style-cover').click(); } };
  $('cover-file').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || saving) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size>24*1024*1024) return notify('请选择 24 MB 以内的 PNG、JPEG 或 WebP 图片');
    saving = true;
    try {
      const probe = await createImageBitmap(file,{resizeWidth:1,resizeHeight:1});
      probe.close();
      if (current) {
        await storePicture(current.dataset.coverKey,file);
        setPicture(current.querySelector('img'),current.dataset.coverKey);
        notify('风格图已保存在本机');
      } else {
        if (draft) URL.revokeObjectURL(draft.url);
        draft = {file,url:URL.createObjectURL(file)};
        image.src = draft.url;
      }
    } catch { notify('图片无法读取或保存，原图未改动'); }
    finally { saving = false; }
  };
  apply.onclick = async () => {
    if (saving) return;
    const text = input.value.trim();
    if (!text) { input.focus(); return notify('请先填写提示词'); }
    saving = apply.disabled = true;
    try {
      if (current) {
        if (!await host.sendPrompt(text)) return notify('画布尚未接收提示词，编辑内容已保留');
      } else {
        const items = readPresets();
        if (items.some(row=>row?.text?.trim()===text)) return notify('该提示词已收藏');
        const coverKey = crypto.randomUUID();
        const item = {name:text.split(/[，。\n]/)[0].slice(0,24)||text.slice(0,16),text,tag:$('modal-style').textContent,
          model:$('modal-model').textContent,coverKey,savedAt:Date.now()};
        parent.localStorage.setItem(presets,JSON.stringify([...items,item]));
        if (draft) {
          try { await storePicture(coverKey,draft.file); notify('提示词和风格图已收藏'); }
          catch { notify('提示词已收藏，封面保存失败，可重新选择'); }
        } else notify('提示词已收藏');
      }
    } catch { return notify('操作未完成，编辑内容已保留'); }
    finally { saving = apply.disabled = false; }
    close();
  };
  window.addEventListener('pagehide',()=>{
    clearTimeout(appendTimer);
    resetThumbnails();
    for(const url of urls.values()) URL.revokeObjectURL(url);
  });
  // Personal presets remain in the canvas library, separate from the public feed.
  order();
  if(shell?.meigenCatalog){
    void updateFeed();
    const check=setInterval(updateFeed,60000);
    document.addEventListener('visibilitychange',()=>{
      void updateFeed();
      if(!document.hidden)scheduleThumbnails();
    });
    window.addEventListener('pagehide',()=>clearInterval(check),{once:true});
  }
})();
