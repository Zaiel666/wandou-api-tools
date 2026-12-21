(() => {
  'use strict';
  const host=parent.wandouWorkspace;
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
  const main=$('#assets'), files=$('#asset-files'), importer=$('#asset-import');
  const search=$('#asset-search'), batch=$('[aria-label="批量管理"]');
  const categories=all('.src-tab'), kinds=all('.type-tab'), filters=all('[data-asset-filter] select');
  // Text for existing labels only. Never rename a file or translate a prompt online.
  const typeNames=['图片','视频','三维模型','音频','文档'];
  const formatsZh={
    png:'图片，支持透明背景', jpg:'压缩图片', jpeg:'压缩图片', webp:'网页图片', gif:'图片，支持动图',
    avif:'压缩图片', bmp:'位图', svg:'矢量图', mp4:'视频', webm:'网页视频', mov:'视频', m4v:'视频',
    obj:'三维模型', stl:'三维模型，可用于三维打印', glb:'单文件三维模型', gltf:'三维场景或模型', fbx:'三维模型或动画',
    wav:'波形音频', mp3:'压缩音频', ogg:'音频', m4a:'音频', flac:'无损音频',
    txt:'纯文本文档', md:'标记文本文档', pdf:'版式文档', doc:'文字文档', docx:'文字文档', psd:'图像文档，支持分层'
  };
  const words={
    image:'图片',img:'图片',photo:'照片',picture:'图片',picturebox:'图片框',product:'产品',poster:'海报',cover:'封面',
    ad:'广告',banner:'横幅',design:'设计',mockup:'样机',model:'模型',scene:'场景',brand:'品牌',logo:'标志',icon:'图标',
    material:'材质',texture:'纹理',asset:'素材',background:'背景',bg:'背景',transparent:'透明',cutout:'抠图',
    original:'原图',preview:'预览',thumbnail:'缩略图',thumb:'缩略图',reference:'参考图',ref:'参考图',
    sketch:'草图',portrait:'人像',landscape:'风景',style:'风格',vector:'矢量图',illustration:'插画',
    character:'角色',drawing:'绘图',art:'艺术',generated:'生成',result:'结果',output:'输出',render:'渲染',
    edited:'编辑后',export:'导出',draft:'草稿',final:'终稿',copy:'副本',screenshot:'屏幕截图',sample:'示例',
    canvas:'画布',project:'项目',grid:'网格',text:'文字',motion:'动态',video:'视频',clip:'片段',animation:'动画',
    frame:'帧',audio:'音频',voice:'人声',recording:'录音',music:'音乐',sound:'声音',effect:'效果',
    document:'文档',note:'笔记',notes:'笔记',description:'说明',readme:'使用说明',prompt:'提示词',prompts:'提示词'
  };
  kinds[2].textContent='3D 模型';
  kinds[2].title='三维模型';
  const sourceNames=categories.map(el=>el.textContent.trim());
  const metadata=new WeakMap();
  function displayInfo(item){
    if(metadata.has(item))return metadata.get(item);
    const name=String(item.name||'').trim();
    const ext=name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    const format=item.local?ext:item.format;
    const type=Object.hasOwn(formatsZh,format)?format.toUpperCase()+' '+formatsZh[format]:typeNames[item.type];
    const stem=item.local&&ext?name.slice(0,-ext.length-1):name;
    const tokens=stem.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[-_ .]+/).filter(Boolean);
    // Avoid partial guesses for names, technical IDs and custom descriptions.
    const caption=tokens.length<=8&&tokens.every(t=>Object.hasOwn(words,t)||/^\d+$/.test(t))
      ?tokens.map(t=>words[t]||t).join(''):'';
    const where=item.local?['本地',item.category&&sourceNames[item.category]].filter(Boolean).join(' · '):'画布生成';
    const label=[caption&&caption!==stem?caption:'',name,type,where,item.project,
      item.width&&item.height?item.width+'×'+item.height:''].filter(Boolean).join(' · ');
    const result={label,fallback:[caption||type,name].filter(Boolean).join(' · '),
      search:[label,typeNames[item.type],item.local?'本地导入':'生成结果',...(item.sources||[]).map(i=>sourceNames[i])].join(' ').toLocaleLowerCase()};
    metadata.set(item,result);
    return result;
  }
  const {stored,formats,source}=parent.WandouAssetImport;
  const selections = new Set(), mediaURLs = new Map();
  let category=0, kind=0, multi=false, saving=false, local=[], generated=[], revision=0, released=false;
  const active=()=>!released && main.isConnected && (window===parent || window.frameElement?.isConnected);
  const message = e=>{if(active())host.notify(e?.message || '本地素材读取失败，请重新打开资产库');};
  const clone = id=>$(id).content.firstElementChild.cloneNode(true);
  async function importFiles(input) {
    if(importer.disabled || !input.length) return;
    importer.disabled=true;
    const owner=category;
    let added=0, duplicate=0, failed=0, first, reason='';
    try {
      for(const file of input){
        const result=await parent.WandouAssetImport.save(file,file.name,categories[owner].textContent.trim());
        if(!result.success) {failed++;reason ||= result.error;continue;}
        if(result.duplicate) {duplicate++;continue;}
        added++; first??=result.item;
      }
      local=await stored('items');
      if(first) {
        category=owner; kind=first.type; search.value='';
        for(const select of filters) { select.selectedIndex=0; showFilter(select); }
      }
      render();
      if(active()) host.notify('已导入 '+added+' 项'+(duplicate?'，重复 '+duplicate+' 项已跳过':'')+(failed?'，'+failed+' 项失败，'+reason:''));
    } catch(e){message(e);}
    finally {importer.disabled=false; files.value='';}
  }
  files.accept=formats.flat().map(x=>'.'+x).join(',');
  importer.onclick=()=>files.click();
  files.onchange=()=>void importFiles([...files.files]);
  main.ondragover=e=>e.preventDefault();
  main.ondrop=e=>{e.preventDefault();void importFiles([...e.dataTransfer.files]);};
  async function original(item) {
    let value;
    if(item.local) value=await stored('files',item.id);
    else {
      const src=await source(item.original);
      if(src){
        const response=await fetch(src,{redirect:'error'});
        if(response.ok) value=await response.blob();
      }
    }
    if(!value?.size) throw Error('本地原件不可用，请从原项目恢复后重试');
    return value;
  }
  async function exportFiles(list) {
    if(!list.length || saving) return;
    if(!parent.WandouImageExport) return host.notify('请在豌豆工作站中另存为');
    saving=true;
    let count=0;
    try {
      for(const item of list) {
        const blob=await original(item);
        const result=await parent.WandouImageExport.save({blob,filename:item.name,mimeType:blob.type});
        if(result.canceled) break;
        if(!result.success) throw Error(result.error || '无法保存文件');
        count++;
      }
      host.notify('已另存为 '+count+' / '+list.length+' 项');
    } catch(e) {message(e);}
    finally {saving=false;}
  }
  window.wandouHasActiveTasks=()=>saving || importer.disabled;
  let previewId=0;
  async function preview(item) {
    const action=++previewId;
    const blob=await original(item);
    if(action!==previewId || !document.body.isConnected) return;
    const dialog=document.createElement('dialog');
    dialog.id='asset-preview'; dialog.className='rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-4 text-light-on-surface';
    const header=document.createElement('div'), title=document.createElement('strong');
    title.textContent=displayInfo(item).label; title.className='text-title-md'; title.id='asset-title';
    header.className='flex items-center justify-between gap-4 mb-3 text-label-sm'; header.append(title);
    dialog.setAttribute('aria-labelledby',title.id);
    function button(label,fn) {
      const btn=document.createElement('button'); btn.className='text-light-on-surface-variant hover:text-light-on-surface';
      btn.textContent=label; btn.onclick=fn; header.append(btn); return btn;
    }
    if(item.type===0 && host.sendImage){
      const send=button('发送到画布',async()=>{
        send.disabled=true;
        try {
          const data=await new Promise((resolve,reject)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error);
            reader.readAsDataURL(blob);
          });
          if(await host.sendImage(data)) dialog.close();
          else host.notify('未能发送到画布，原图保留在本地');
        } catch(e){message(e);}
        finally{send.disabled=false;}
      });
    }
    button('另存为',()=>void exportFiles([item]));
    button('关闭',()=>dialog.close()); dialog.append(header);
    const tag=['img','video','','audio',''][item.type];
    const src=URL.createObjectURL(blob);
    if(tag) {
      const el=document.createElement(tag); el.controls=true; el.alt=displayInfo(item).label;
      el.onerror=()=>host.notify('此文件无法预览，原件仍可另存为');
      el.src=src; dialog.append(el);
    }
    document.body.append(dialog);
    dialog.onclose=()=>{URL.revokeObjectURL(src);dialog.remove();};
    dialog.onclick=e=>{if(e.target===dialog) dialog.close();};
    dialog.showModal();
  }
  const visible=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries) {
      const item=target._item;
      if(!item) continue;
      const img=target.querySelector('img');
      if(!isIntersecting) {
        if(mediaURLs.has(img)){ URL.revokeObjectURL(mediaURLs.get(img)); mediaURLs.delete(img); }
        img.removeAttribute('src'); target._load=null;
        continue;
      }
      const token=target._load={};
      (async()=>{
        let value;
        if(item.local) value=await stored('thumbs',item.id);
        else if(item.preview) value=await source(item.preview);
        if(!target.isConnected || target._load!==token) return;
        if(!value) {target.dataset.fallback=displayInfo(item).fallback;return;}
        if(item.local) {value=URL.createObjectURL(value);mediaURLs.set(img,value);}
        img.onerror=()=>{img.removeAttribute('src');target.dataset.fallback=displayInfo(item).fallback;};
        img.onload=()=>{delete target.dataset.fallback;};
        img.src=value;
      })().catch(()=>{if(target.isConnected)target.dataset.fallback=displayInfo(item).fallback;});
    }
  },{root:main,rootMargin:'280px'});
  function disconnect(){
    visible.disconnect();
    for(const url of mediaURLs.values()) URL.revokeObjectURL(url);
    mediaURLs.clear();
  }
  function assetCard(item,suffix) {
    const card=clone('#asset-item'+suffix);
    card._item=item;
    card.title=displayInfo(item).label;
    card.setAttribute('aria-label',card.title);
    if(multi) card.setAttribute('aria-pressed',String(selections.has(item)));
    card.onclick=()=>{
      if(!multi) return void preview(item).catch(message);
      if(selections.has(item)) selections.delete(item); else selections.add(item);
      card.setAttribute('aria-pressed',String(selections.has(item)));
      batch.title='已选 '+selections.size+' 项，再次点击批量另存为';
    };
    if(item.type>1) card.dataset.fallback=displayInfo(item).fallback;
    else visible.observe(card);
    return card;
  }
  const style = list=>[list[0].className,list[1].className];
  const categoryClass=style(categories), typeClass=style(kinds);
  function activate(buttons,classes,index) {
    buttons.forEach((btn,i)=>{btn.className=classes[+(i!==index)];btn.setAttribute('aria-pressed',String(i===index));});
  }
  const choices=[['筛选','横图','竖图','方图','仅本地导入','仅生成结果'],['时间','今天','近 7 天','近 30 天'],['排序','最早优先','最新优先']];
  function showFilter(select){select.parentElement.firstElementChild.textContent=select.selectedOptions[0].text;}
  filters.forEach((select,i)=>{
    choices[i].forEach((text,index)=>select.add(new Option(text,index)));
    select.onchange=()=>{showFilter(select);render();};
  });
  const dayFormat=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric'});
  function render(){
    if(!active())return;
    disconnect(); ++previewId;
    main.replaceChildren(); main.scrollTop=0;
    activate(categories,categoryClass,category); activate(kinds,typeClass,kind);
    const [ratio,period,sort]=filters.map(el=>el.selectedIndex);
    const since=new Date(); since.setHours(0,0,0,0);
    since.setDate(since.getDate()-[0,0,6,29][period]);
    const q=search.value.trim().toLocaleLowerCase();
    const list=local.concat(generated).filter(x=>{
      if(x.type!==kind || (category && x.category!==category && !x.sources?.includes(category))) return false;
      if(q && !displayInfo(x).search.includes(q)) return false;
      if(period && x.created<since.getTime()) return false;
      if(ratio===4 || ratio===5) return Boolean(x.local)===(ratio===4);
      if(!ratio) return true;
      if(!x.width || !x.height) return false;
      return ratio===1?x.width>x.height:ratio===2?x.width<x.height:x.width===x.height;
    });
    list.sort((a,b)=>sort===1?a.created-b.created:b.created-a.created);
    if(selections.size) {
      const shown=new Set(list);
      for(const x of selections) if(!shown.has(x)) selections.delete(x);
    }
    if(!list.length){
      const empty=document.createElement('p'); empty.className='text-body-sm text-light-on-surface-variant';
      empty.textContent=q||period||ratio?'没有符合条件的素材':'暂无'+kinds[kind].textContent+'资产';
      main.append(empty); return;
    }
    let previous='', grid, suffix='';
    const year=new Date().getFullYear(), fragment=document.createDocumentFragment();
    for(const item of list){
      const date=new Date(item.created);
      const key=item.created ? (date.getFullYear()===year?'':date.getFullYear()+'年')+dayFormat.format(date) : '日期未知';
      if(previous!==key) {
        suffix=previous?'-older':'';
        const group=clone('#asset-group'+suffix);
        group.querySelector('h2').textContent=key;
        grid=group.querySelector('.grid'); fragment.append(group); previous=key;
      }
      grid.append(assetCard(item,suffix));
    }
    main.append(fragment);
  }
  async function refresh(){
    const rev=++revision;
    try {
      const list=await parent.WandouAssetImport.canvasAssets({current:()=>rev===revision && active()});
      if(rev!==revision)return;
      generated=list;
      render();
    } catch(e){message(e);}
  }
  categories.forEach((b,i)=>b.onclick=()=>{category=i;render();});
  kinds.forEach((b,i)=>b.onclick=()=>{kind=i;render();});
  batch.onclick=()=>{
    if(saving) return;
    const list=[...selections];
    multi=!multi;
    batch.setAttribute('aria-pressed',String(multi));
    batch.title=multi?'选择后再次点击批量另存为':'批量管理';
    selections.clear(); render();
    if(multi) host.notify('点击选择多项，再次点击批量管理可逐项另存为，按 Esc 取消');
    else if(list.length) void exportFiles(list);
  };
  const searchButton=$('[aria-label="搜索资产"]');
  searchButton.onclick=()=>{
    search.hidden=!search.hidden;
    searchButton.setAttribute('aria-expanded',String(!search.hidden));
    if(!search.hidden) search.focus();
    else {search.value='';render();}
  };
  search.oninput=render;
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || $('dialog[open]')) return;
    if(!search.hidden){ e.stopPropagation(); searchButton.click(); }
    else if(multi) { e.stopPropagation(); selections.clear();batch.click(); }
  });
  window.addEventListener('focus',e=>{if(!e.isTrusted) void refresh();});
  parent.WandouFolders?.events.addEventListener('message',refresh);
  window.addEventListener('pagehide',()=>{
    released=true; revision++; previewId++; disconnect();
    parent.WandouFolders?.events.removeEventListener('message',refresh);
  });
  stored('items').then(rows=>{local=rows;render();}).catch(message);
  void refresh();
})();
