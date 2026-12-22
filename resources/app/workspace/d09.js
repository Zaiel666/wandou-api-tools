(() => {
  'use strict';
  const host=parent.wandouWorkspace;
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
  const main=$('#assets'), files=$('#asset-files'), importer=$('#asset-import');
  const search=$('#asset-search'), batch=$('[aria-label="批量管理"]');
  const categories=all('.src-tab'), kinds=all('.type-tab');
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
    const caption=tokens.length<=8&&tokens.every(t=>Object.hasOwn(words,t)||/^\d+$/.test(t))
      ?tokens.map(t=>words[t]||t).join(''):'';
    const where=item.local?['本地',item.category&&sourceNames[item.category]].filter(Boolean).join(' · '):'画布生成';
    const label=[caption&&caption!==stem?caption:'',name,type,where,item.project,
      item.width&&item.height?item.width+'×'+item.height:''].filter(Boolean).join(' · ');
    const result={label,shortTitle:item.project||caption||name||typeNames[item.type],fallback:[caption||type,name].filter(Boolean).join(' · '),
      search:[label,item.prompt||'',typeNames[item.type],item.local?'本地导入':'生成结果',...(item.sources||[]).map(i=>sourceNames[i])].join(' ').toLocaleLowerCase()};
    metadata.set(item,result);
    return result;
  }
  const {stored,removeLocal,hideRecord,formats,source}=parent.WandouAssetImport;
  const selections = new Set(), mediaURLs = new Map();
  let category=0, kind=0, multi=false, saving=false, local=[], generated=[], currentList=[], revision=0, released=false;
  const filterState={project:'',0:0,1:0,2:0};
  const choices={
    0:['筛选','横图','竖图','方图','仅本地导入','仅生成结果'],
    1:['时间','今天','近 7 天','近 30 天'],
    2:['排序','最早优先','最新优先']
  };
  const active=()=>!released && main.isConnected && (window===parent || window.frameElement?.isConnected);
  const message = e=>{if(active())host.notify(e?.message || '本地素材读取失败，请重新打开资产库');};
  const clone = id=>$(id).content.firstElementChild.cloneNode(true);

  // Custom theme-integrated dropdown menu (replaces ugly native white <select>)
  let activeMenu=null, activeTrigger=null;
  function closeMenu(){
    if(activeMenu){activeMenu.remove();activeMenu=null;}
    if(activeTrigger){activeTrigger.setAttribute('aria-expanded','false');activeTrigger=null;}
  }
  function projectOptions(){
    const counts=new Map();
    for(const item of local.concat(generated)){
      if(item.type!==kind) continue;
      const p=String(item.project||'').trim() || (item.local?'本地导入素材':'未分类项目');
      counts.set(p,(counts.get(p)||0)+1);
    }
    const opts=[{value:'',label:'全部项目',meta:String([...counts.values()].reduce((a,b)=>a+b,0))}];
    for(const [name,cnt] of [...counts.entries()].sort((a,b)=>b[1]-a[1])){
      opts.push({value:name,label:name,meta:String(cnt)});
    }
    return opts;
  }
  function updateFilterTriggers(){
    for(const box of all('.wd-dd')){
      const key=box.dataset.assetFilter;
      const btn=box.querySelector('.wd-dd-trigger');
      const lbl=box.querySelector('.wd-dd-label');
      if(key==='project'){
        lbl.textContent=filterState.project || '按项目';
        btn.classList.toggle('is-filtered',Boolean(filterState.project));
      }else{
        const idx=Number(filterState[key]||0);
        lbl.textContent=choices[key][idx];
        btn.classList.toggle('is-filtered',idx>0);
      }
    }
  }
  function openMenu(box){
    const key=box.dataset.assetFilter;
    const btn=box.querySelector('.wd-dd-trigger');
    if(activeTrigger===btn){closeMenu();return;}
    closeMenu();
    const opts=key==='project'
      ? projectOptions()
      : choices[key].map((label,idx)=>({value:idx,label,meta:''}));
    const menu=document.createElement('div');
    menu.className='wd-dd-menu';
    menu.setAttribute('role','listbox');
    for(const opt of opts){
      const el=document.createElement('button');
      el.type='button';
      el.className='wd-dd-opt';
      el.setAttribute('role','option');
      const selected=key==='project'?filterState.project===opt.value:Number(filterState[key])===opt.value;
      el.setAttribute('aria-selected',String(selected));
      const t=document.createElement('span');t.className='wd-dd-opt-text';t.textContent=opt.label;
      el.append(t);
      if(opt.meta){const m=document.createElement('span');m.className='wd-dd-opt-meta';m.textContent=opt.meta;el.append(m);}
      el.onclick=()=>{
        if(key==='project') filterState.project=String(opt.value);
        else filterState[key]=Number(opt.value);
        updateFilterTriggers();
        closeMenu();
        render();
      };
      menu.append(el);
    }
    document.body.append(menu);
    const rect=btn.getBoundingClientRect();
    const mw=menu.offsetWidth||168, mh=menu.offsetHeight||200;
    const left=Math.max(8,Math.min(rect.left,window.innerWidth-mw-8));
    const top=(rect.bottom+mh+10>window.innerHeight && rect.top-mh-6>8)?rect.top-mh-6:rect.bottom+6;
    menu.style.left=left+'px';
    menu.style.top=top+'px';
    btn.setAttribute('aria-expanded','true');
    activeMenu=menu; activeTrigger=btn;
  }
  for(const box of all('.wd-dd')){
    box.querySelector('.wd-dd-trigger').onclick=e=>{e.stopPropagation();openMenu(box);};
  }
  document.addEventListener('click',e=>{if(activeMenu && !activeMenu.contains(e.target)) closeMenu();});
  window.addEventListener('resize',closeMenu);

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
        filterState.project=''; filterState[0]=0; filterState[1]=0; filterState[2]=0;
        updateFilterTriggers();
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
      if(count) host.notify('已下载保存 '+count+' / '+list.length+' 项');
    } catch(e) {message(e);}
    finally {saving=false;}
  }
  async function copyBlobToClipboard(blob){
    if(parent.wandouShell?.copyImage){
      const bytes=new Uint8Array(await blob.arrayBuffer());
      const res=await parent.wandouShell.copyImage(bytes);
      if(res?.success!==false){host.notify('已复制图片到剪贴板');return;}
    }
    if(navigator.clipboard?.write && window.ClipboardItem){
      await navigator.clipboard.write([new ClipboardItem({[blob.type||'image/png']:blob})]);
      host.notify('已复制图片到剪贴板');return;
    }
    throw Error('当前环境不支持复制图片');
  }
  async function copyText(text,msg='已复制提示词'){
    try{await navigator.clipboard.writeText(text);}
    catch{const ta=document.createElement('textarea');ta.value=text;document.body.append(ta);ta.select();document.execCommand('copy');ta.remove();}
    host.notify(msg);
  }
  const timeFmt=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});

  window.wandouHasActiveTasks=()=>saving || importer.disabled;
  let previewId=0;
  async function preview(item) {
    closeMenu();
    const action=++previewId;
    const blob=await original(item);
    if(action!==previewId || !document.body.isConnected) return;
    $('#asset-preview')?.close();
    const dialog=document.createElement('dialog');
    dialog.id='asset-preview';
    const info=displayInfo(item);
    const idx=currentList.indexOf(item);
    const src=URL.createObjectURL(blob);

    const shell=document.createElement('div'); shell.className='wd-pv-shell';

    // Left Stage: large media viewer + prev/next navigation
    const stage=document.createElement('div'); stage.className='wd-pv-stage';
    const tag=['img','video','','audio',''][item.type];
    if(tag){
      const el=document.createElement(tag);
      if(tag!=='img') el.controls=true;
      el.alt=info.label;
      el.onerror=()=>host.notify('此文件无法预览，原件仍可下载');
      el.src=src;
      stage.append(el);
    }
    if(currentList.length>1 && idx>=0){
      const prevBtn=document.createElement('button');
      prevBtn.type='button'; prevBtn.className='wd-pv-nav wd-pv-prev'; prevBtn.title='上一张';
      prevBtn.innerHTML='<span class="material-symbols-rounded">chevron_left</span>';
      prevBtn.disabled=idx<=0;
      prevBtn.onclick=()=>{if(idx>0) void preview(currentList[idx-1]).catch(message);};
      const nextBtn=document.createElement('button');
      nextBtn.type='button'; nextBtn.className='wd-pv-nav wd-pv-next'; nextBtn.title='下一张';
      nextBtn.innerHTML='<span class="material-symbols-rounded">chevron_right</span>';
      nextBtn.disabled=idx>=currentList.length-1;
      nextBtn.onclick=()=>{if(idx<currentList.length-1) void preview(currentList[idx+1]).catch(message);};
      stage.append(prevBtn,nextBtn);
    }

    // Right Panel: Reference-4-style detail & action sidebar
    const side=document.createElement('aside'); side.className='wd-pv-side';

    // Top bar: title text on the left, action buttons right of the text
    const head=document.createElement('div'); head.className='wd-pv-head';
    const titleEl=document.createElement('div');
    titleEl.className='wd-pv-head-title';
    titleEl.id='asset-title';
    titleEl.textContent=info.shortTitle;
    titleEl.title=info.label;
    dialog.setAttribute('aria-labelledby',titleEl.id);

    const actions=document.createElement('div'); actions.className='wd-pv-actions';
    function iconBtn(icon,title,fn,{danger=false,text=''}={}){
      const b=document.createElement('button');
      b.type='button';
      b.className='wd-pv-icon-btn'+(danger?' is-danger':'')+(text?'':' is-icon-only');
      b.title=title; b.setAttribute('aria-label',title);
      b.innerHTML='<span class="material-symbols-rounded">'+icon+'</span>'+(text?'<span>'+text+'</span>':'');
      b.onclick=fn;
      actions.append(b);
      return b;
    }

    // 1. 文件夹位置
    iconBtn('folder_open','打开文件夹位置',async()=>{
      const ref=item.original||item.preview;
      if(!ref || !parent.wandouShell?.showCanvasMediaInFolder){
        host.notify(item.local?'本地导入素材保存在浏览器资产库中，可点击下载另存到本地目录':'当前环境暂不支持打开文件夹');
        return;
      }
      const res=await parent.wandouShell.showCanvasMediaInFolder(ref);
      if(!res?.success) host.notify(res?.error||'未找到本地原图文件');
    });
    // 2. 复制图片
    iconBtn('content_copy','复制图片',()=>void copyBlobToClipboard(blob).catch(message));
    // 3. 下载
    iconBtn('download','下载原图',()=>void exportFiles([item]));
    // 4. 删除（展开双选项确认）
    const deleteBox=document.createElement('div');
    deleteBox.className='wd-pv-delete-box';
    deleteBox.hidden=true;
    iconBtn('delete','删除',()=>{deleteBox.hidden=!deleteBox.hidden;},{danger:true});
    // 5. 关闭
    iconBtn('close','关闭',()=>dialog.close());

    head.append(titleEl,actions);

    // Body: delete confirmation box + Prompt section + Metadata chips
    const body=document.createElement('div'); body.className='wd-pv-body';

    const delText=document.createElement('p');
    delText.textContent='请选择删除方式：可仅从资产列表移除记录，或连同本地文件一起删除。';
    const delBtns=document.createElement('div'); delBtns.className='wd-pv-delete-btns';
    const delRecordOnly=document.createElement('button');
    delRecordOnly.type='button'; delRecordOnly.textContent='仅删除记录';
    delRecordOnly.onclick=async()=>{
      try{
        if(item.local){await removeLocal(item.id);local=local.filter(x=>x.id!==item.id);}
        else{hideRecord(item.id);generated=generated.filter(x=>x.id!==item.id);}
        dialog.close(); render();
        host.notify('已删除资产记录（保留本地原文件）');
      }catch(e){message(e);}
    };
    const delWithFile=document.createElement('button');
    delWithFile.type='button'; delWithFile.className='danger-solid'; delWithFile.textContent='同时删除本地文件';
    delWithFile.onclick=async()=>{
      try{
        if(item.local){
          await removeLocal(item.id);
          local=local.filter(x=>x.id!==item.id);
        }else{
          const ref=item.original||item.preview;
          if(ref && parent.wandouShell?.deleteCanvasMedia){
            const r=await parent.wandouShell.deleteCanvasMedia(ref);
            if(!r?.success) host.notify('记录已移除（'+String(r?.error||'未找到磁盘原件')+'）');
          }
          hideRecord(item.id);
          generated=generated.filter(x=>x.id!==item.id);
        }
        dialog.close(); render();
        host.notify('已删除记录及本地文件');
      }catch(e){message(e);}
    };
    const delCancel=document.createElement('button');
    delCancel.type='button'; delCancel.textContent='取消';
    delCancel.onclick=()=>{deleteBox.hidden=true;};
    delBtns.append(delRecordOnly,delWithFile,delCancel);
    deleteBox.append(delText,delBtns);
    body.append(deleteBox);

    // Prompt section
    const promptSec=document.createElement('section'); promptSec.className='wd-pv-section';
    const promptHead=document.createElement('div'); promptHead.className='wd-pv-section-head';
    const promptLbl=document.createElement('span'); promptLbl.className='wd-pv-section-label'; promptLbl.textContent='图片提示词';
    const promptText=String(item.prompt||'').trim();
    const copyPromptBtn=document.createElement('button');
    copyPromptBtn.type='button'; copyPromptBtn.className='wd-pv-copy-prompt';
    copyPromptBtn.innerHTML='<span class="material-symbols-rounded" style="font-size:14px">content_copy</span><span>复制提示词</span>';
    copyPromptBtn.disabled=!promptText;
    copyPromptBtn.onclick=async()=>{
      await copyText(promptText,'已复制图片提示词');
      copyPromptBtn.lastElementChild.textContent='已复制 ✓';
      setTimeout(()=>{if(copyPromptBtn.isConnected)copyPromptBtn.lastElementChild.textContent='复制提示词';},1600);
    };
    promptHead.append(promptLbl,copyPromptBtn);
    const promptBox=document.createElement('div');
    promptBox.className='wd-pv-prompt-box'+(promptText?'':' wd-pv-prompt-empty');
    promptBox.textContent=promptText || '该图片暂无提示词记录';
    promptSec.append(promptHead,promptBox);
    body.append(promptSec);

    // Metadata section
    const metaSec=document.createElement('section'); metaSec.className='wd-pv-section';
    const metaLbl=document.createElement('span'); metaLbl.className='wd-pv-section-label'; metaLbl.textContent='详细信息';
    const metaChips=document.createElement('div'); metaChips.className='wd-pv-meta';
    const chipItems=[
      item.project?'项目：'+item.project:'',
      item.width&&item.height?item.width+' × '+item.height:'',
      item.model?'模型：'+item.model:'',
      item.local?'本地导入':'画布生成',
      item.created?timeFmt.format(new Date(item.created)):''
    ].filter(Boolean);
    for(const text of chipItems){
      const c=document.createElement('span'); c.className='wd-pv-chip'; c.textContent=text;
      metaChips.append(c);
    }
    metaSec.append(metaLbl,metaChips);
    body.append(metaSec);

    // Footer: Send to canvas CTA
    const foot=document.createElement('div'); foot.className='wd-pv-foot';
    if(item.type===0 && host?.sendImage){
      const send=document.createElement('button');
      send.type='button'; send.className='wd-pv-primary-btn';
      send.innerHTML='<span class="material-symbols-rounded" style="font-size:18px">add_photo_alternate</span><span>发送到画布</span>';
      send.onclick=async()=>{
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
      };
      foot.append(send);
    }

    side.append(head,body,foot);
    shell.append(stage,side);
    dialog.append(shell);
    document.body.append(dialog);
    const keyNav=e=>{
      if(!dialog.open) return;
      if(e.key==='ArrowLeft' && idx>0){e.preventDefault();void preview(currentList[idx-1]).catch(message);}
      if(e.key==='ArrowRight' && idx<currentList.length-1){e.preventDefault();void preview(currentList[idx+1]).catch(message);}
    };
    window.addEventListener('keydown',keyNav);
    dialog.onclose=()=>{window.removeEventListener('keydown',keyNav);URL.revokeObjectURL(src);dialog.remove();};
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
  const dayFormat=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric'});
  function render(){
    if(!active())return;
    disconnect(); ++previewId;
    main.replaceChildren(); main.scrollTop=0;
    activate(categories,categoryClass,category); activate(kinds,typeClass,kind);
    updateFilterTriggers();
    const ratio=Number(filterState[0]||0), period=Number(filterState[1]||0), sort=Number(filterState[2]||0);
    const proj=filterState.project;
    const since=new Date(); since.setHours(0,0,0,0);
    since.setDate(since.getDate()-[0,0,6,29][period]);
    const q=search.value.trim().toLocaleLowerCase();
    const list=local.concat(generated).filter(x=>{
      if(x.type!==kind || (category && x.category!==category && !x.sources?.includes(category))) return false;
      if(proj){
        const p=String(x.project||'').trim() || (x.local?'本地导入素材':'未分类项目');
        if(p!==proj) return false;
      }
      if(q && !displayInfo(x).search.includes(q)) return false;
      if(period && x.created<since.getTime()) return false;
      if(ratio===4 || ratio===5) return Boolean(x.local)===(ratio===4);
      if(!ratio) return true;
      if(!x.width || !x.height) return false;
      return ratio===1?x.width>x.height:ratio===2?x.width<x.height:x.width===x.height;
    });
    list.sort((a,b)=>sort===1?a.created-b.created:b.created-a.created);
    currentList=list;
    if(selections.size) {
      const shown=new Set(list);
      for(const x of selections) if(!shown.has(x)) selections.delete(x);
    }
    if(!list.length){
      const empty=document.createElement('p'); empty.className='text-body-sm text-light-on-surface-variant';
      empty.textContent=q||period||ratio||proj?'没有符合条件的素材':'暂无'+kinds[kind].textContent+'资产';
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
  kinds.forEach((b,i)=>b.onclick=()=>{kind=i;filterState.project='';render();});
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
    if(e.key==='Escape' && activeMenu){e.stopPropagation();closeMenu();return;}
    if(e.key!=='Escape' || $('dialog[open]')) return;
    if(!search.hidden){ e.stopPropagation(); searchButton.click(); }
    else if(multi) { e.stopPropagation(); selections.clear();batch.click(); }
  });
  window.addEventListener('focus',e=>{if(!e.isTrusted) void refresh();});
  parent.WandouFolders?.events.addEventListener('message',refresh);
  window.addEventListener('pagehide',()=>{
    released=true; revision++; previewId++; disconnect(); closeMenu();
    parent.WandouFolders?.events.removeEventListener('message',refresh);
  });
  updateFilterTriggers();
  stored('items').then(rows=>{local=rows;render();}).catch(message);
  void refresh();
})();
