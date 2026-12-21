// D03A: the published buttons drive the local tools. No prototype scripts or remote UI libraries.
(() => {
  'use strict';
  const $ = s => document.querySelector(s), all = s => Array.from(document.querySelectorAll(s));
  const desk = $('#workbench'), main = $('main'), search = $('#global-search');
  const panels = ['home-main-sections','all-skills-view','skill-manager-view'].map(id=>document.getElementById(id));
  const slides = [
    ['无限画布','./ai-node-canvas-v2.html','节点画布'],
    ['指哪改哪','./ai-node-canvas-test.html?studio=ps','指哪改哪（PS版）'],
    ['分层模式','./ai-node-canvas-test.html?workspace=production&compose=psd','节点画布'],
    ['抠图与放大','#image','图片工具']
  ];
  let index=0, idle, toastTimer, modal, opener, loadId=0, projects=[], skillRevision=0;
  const notify = text => {
    const el=$('#toast');$('#toast-msg').textContent=text; el.classList.remove('hidden');el.classList.add('flex');
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.classList.add('hidden');el.classList.remove('flex')},2800);
  };
  const hero=$('#hero'),cover=$('#hero-img'),target=$('#hero-target'),dots=all('[data-slide]');
  function slide(num){
    index=(num+slides.length)%slides.length;
    const [title,link,tab]=slides[index];
    cover.alt=title;cover.src='./stitch/poster-'+(index+1)+'.png';target.href=link;
    target.dataset.tabTitle=tab;target.setAttribute('aria-label',title);
    if(link==='#image') target.dataset.action='image'; else delete target.dataset.action;
    dots.forEach((dot,i)=>dot.setAttribute('aria-pressed',String(i===index)));
  }
  function schedule(){
    clearTimeout(idle);
    if(document.hidden||desk.hidden||modal||!$('[data-api-modal]').hidden||panels[0].classList.contains('hidden')||
      matchMedia('(prefers-reduced-motion: reduce)').matches||hero.matches(':hover,:focus-within'))return;
    idle=setTimeout(()=>{slide(index+1);schedule()},8000);
  }
  slide(0); schedule();
  for(const evt of ['pointerenter','pointerleave','focusin','focusout'])hero.addEventListener(evt,()=>queueMicrotask(schedule));
  document.addEventListener('visibilitychange',schedule);
  new MutationObserver(schedule).observe($('[data-api-modal]'),{attributes:true,attributeFilter:['hidden']});
  const images=[
    ['image','抠图 PNG','提取图片主体，导出透明背景图片。','./png-workflow.html'],
    ['zoom_in','高清放大','选择原图，放大并检查细节。','./upscale-4k.html'],
    ['ink_eraser','去水印','在授权图片上选择要清除的区域。','./watermark-remove.html'],
    ['draw','指哪改哪','圈选区域，修改局部画面。',slides[1][1]],
    ['layers','分层模式','在画布中添加分层 PSD 节点。',slides[2][1]],
    ['view_in_ar','3D 导演台','在画布内调整三维场景与构图。','./ai-node-canvas-v2.html?open=director']
  ];
  const prompts=[
    ['image_search','图片反推提示词','从参考图整理构图和风格。','./keyword-reverse.html'],
    ['subject','白话转专业语言','将简短描述整理成图像提示词。','./plain-to-pro.html'],
    ['movie','视频提示词','整理视频分镜与镜头提示词。','./video-prompt-pro.html'],
    ['account_tree','提示词思维导图','用思维导图组织创作思路。','./prompt-mind-map.html']
  ];
  const fixed=[
    ['dashboard','网格海报','编辑图片、文字和海报版式。','./gridform.html'],
    ['mic','录音文字互转','按需下载语音模型，在本机转写。','https://wandou-video-workbench.netlify.app/'],
    ['animation','文字动态海报','导出动态文字作品。','./type-motion.html'],
    ['workspaces','无限画布','图片与视频节点工作流。',slides[0][1]],
    ['folder','画布和项目','查看本机项目文件夹。','./project-hub.html'],
    ['video_camera_back','视频生成','打开可编辑的视频节点。','./ai-node-canvas-test.html?workspace=production&compose=video'],
    ['image','图片生成','打开可编辑的生图节点。','./ai-node-canvas-test.html?workspace=production&compose=generator']
  ];
  function open(url,title){
    const route={'./project-hub.html':'d04c','./asset-library-test.html':'d09','./type-motion.html':'d11','https://wandou-video-workbench.netlify.app/':'d14'}[url];
    if(route&&window.wandouWorkspace)return window.wandouWorkspace.go(route);
    if(url.startsWith('./')&&window.wandouDesktopTabs){
      const next=new URL(url,location.href);
      // The folder catalog canonicalizes an unqualified URL with replaceState.
      // Supply the same project id before tab lookup, keeping PS and explicit links separate.
      if(/\/ai-node-canvas-(?:test|v2)\.html$/i.test(next.pathname)&&
          !next.searchParams.has('studio')&&!next.searchParams.has('project')){
        try{
          const id=localStorage.getItem('aiCanvasActiveProjectV1');
          if(id&&/^[\w-]{1,100}$/.test(id)&&(!projects.length||projects.some(row=>row.id===id)))next.searchParams.set('project',id);
        }catch{ /* A fresh profile resolves the first folder in the canvas. */ }
      }
      window.wandouDesktopTabs.open(next.href,title);
    }
    else if(url.startsWith('https://'))window.open(url,'_blank','noopener,noreferrer');
    else location.assign(url);
  }
  const title=$('#all-skills-view h2'), subtitle=$('#all-skills-view p'), list=$('#all-skills-view .grid');
  const original={title:title.textContent,sub:subtitle.textContent,children:Array.from(list.children)};
  function view(i){
    panels.forEach((s,k)=>s.classList.toggle('hidden',i!==k));
    for (const [k,id] of ['#nav-home','#nav-skills-btn','#nav-skill-manager'].entries()){
      const item=$(id);
      if(i===k)item.setAttribute('aria-current','page');else item.removeAttribute('aria-current');
    }
    main.scrollTop=0;schedule();
  }
  function choices(label,desc,items){
    title.textContent=label;subtitle.textContent=desc;
    list.replaceChildren(...items.map(([symbol,name,detail,url])=>{
      const el=$('#tool-template').content.firstElementChild.cloneNode(true);
      el.querySelector('span').textContent=symbol;el.querySelector('.text-title-md').textContent=name;
      el.querySelector('p').textContent=detail;
      el.addEventListener('click',()=>open(url,name));
      return el;
    }));
    view(1);
  }
  function filter(){
    const q=search.value.trim().toLocaleLowerCase();
    if(!q){view(0);return}
    const records=projects.map(x=>['folder',x.name||'未命名项目','本机项目',projectURL(x)]);
    const items=[...images,...prompts,...fixed,...records].filter(a=>a.slice(1,3).join(' ').toLocaleLowerCase().includes(q));
    choices('搜索结果',items.length?items.length+' 个匹配项':'没有匹配的项目或工具',items);
  }
  search.addEventListener('input',filter);
  search.addEventListener('keydown',e=>{
    if(e.key==='Escape'){search.value='';view(0)}
    if(e.key==='Enter'&&!e.isComposing&&search.value.trim())list.firstElementChild?.click();
  });
  const time=x=>Math.max(+x.updatedAt||0,+x.lastOpenedAt||0);
  const projectURL=x=>'./ai-node-canvas-v2.html?project='+encodeURIComponent(x.id);
  const projectCard=$('#project-card').content.firstElementChild, recent=$('#recent-projects');
  async function refresh(){
    const id=++loadId;let local=[],data,bad=false;
    try{local=JSON.parse(localStorage.getItem('aiCanvasProjectsV1')||'[]')}catch{bad=true}
    try{data=await window.wandouShell?.readProjectHubState?.();if(data?.success===false)bad=true}catch{bad=true}
    if(id!==loadId)return;
    const saved=data?.success&&data.state;
    const valid=x=>x&&typeof x.id==='string'&&/^[\w-]{1,100}$/.test(x.id);
    const map=new Map((Array.isArray(saved?.projects)?saved.projects:[]).filter(valid).map(x=>[x.id,x]));
    for(const item of (Array.isArray(local)?local:[]).filter(valid)){
      const earlier=map.get(item.id);
      if(!saved||+item.updatedAt>+(earlier?.updatedAt||saved.savedAt||0))map.set(item.id,item);
    }
    projects=[...map.values()].sort((a,b)=>time(b)-time(a));
    $('#project-total').textContent=String(projects.length);
    recent.replaceChildren();
    if(!projects.length){const a=document.createElement('a');a.href='./project-hub.html';a.className='col-span-full text-body-sm text-light-secondary py-4';a.textContent=bad?'读取未完成，打开项目文件夹核对':'还没有项目，打开项目文件夹新建';recent.append(a)}
    for(const x of projects.slice(0,6)){
      const card=projectCard.cloneNode(true);
      const name=String(x.name||'未命名项目');card.href=projectURL(x);card.dataset.tabTitle=name;card.title=name;
      card.querySelector('.truncate').textContent=name;
      card.querySelector('.font-mono').textContent=time(x)?new Date(time(x)).toLocaleDateString('zh-CN'):'本地项目';
      const img=document.createElement('img');
      if(typeof x.thumbnail==='string'&&/^data:image\/(?:webp|png|jpeg);base64,/.test(x.thumbnail)&&x.thumbnail.length<512000){
        img.src=x.thumbnail;img.alt='';img.className='h-full w-full object-cover';card.firstElementChild.append(img);
      }else{
        const icon=document.createElement('span');icon.className='material-symbols-rounded';icon.textContent='folder';card.firstElementChild.append(icon);
      }
      recent.append(card);
    }
  }
  addEventListener('focus',refresh);addEventListener('storage',e=>{if(e.key==='aiCanvasProjectsV1')refresh()});refresh();
  function displaySkill(el,skill,selector){
    const {title,explanation}=window.WandouSkills.translate(skill);
    const label=title===skill.name?title:title+' · '+skill.name;
    el.querySelector(selector).textContent=label;
    el.querySelector('p').textContent=explanation;
    el.title=label+'\n'+explanation;
  }
  async function skills(force=false,announce=force){
    const rev=++skillRevision;
    const entries=await window.WandouSkills.list({force});
    if(rev!==skillRevision)return;
    const local=$('#local-skills');local.replaceChildren();
    all('#skill-news a').forEach((a,i)=>{
      const v=entries[i];a.hidden=!v;if(!v)return;
      displaySkill(a,v,'.min-w-0 > div:nth-child(2)');
    });
    for(const skill of entries){
      const el=$('#tool-template').content.firstElementChild.cloneNode(true);
      el.querySelector('span').textContent='extension';
      displaySkill(el,skill,'.text-title-md');
      el.setAttribute('aria-pressed',String(window.WandouSkills.getSelected()?.id===skill.id));
      el.onclick=()=>{window.WandouSkills.setSelected(skill);for(const b of local.children)b.setAttribute('aria-pressed',String(b===el));notify('已选择 '+skill.name)};
      local.append(el);
    }
    if(announce)notify('已刷新本机 Skill');
  }
  skills();
  addEventListener('wandou-skills-changed',()=>skills(true,false));
  function close(){
    if(!modal)return;
    modal.classList.add('hidden');modal.classList.remove('flex');modal=null;desk.inert=desk.hidden;
    $('#workspace-frame')?.removeAttribute('inert');
    opener?.focus({preventScroll:true});schedule();
  }
  function popup(name,button){
    close();opener=button;modal=$('#'+name+'-modal');desk.inert=true;
    $('#workspace-frame')?.setAttribute('inert','');
    modal.classList.remove('hidden');modal.classList.add('flex');
    modal.firstElementChild.scrollTop=0;modal.querySelector('button').focus({preventScroll:true});schedule();
  }
  document.addEventListener('keydown',e=>{
    if(!modal){
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&$('[data-api-modal]').hidden){e.preventDefault();search.focus();search.select()}
      return;
    }
    if(e.key==='Escape'){e.preventDefault();close()}
    else if(e.key==='Tab'){
      const controls=Array.from(modal.querySelectorAll('button,a[href],textarea,select')).filter(x=>!x.disabled&&x.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
    }
  });
  async function copy(text){
    if(!text)return;
    try{await navigator.clipboard.writeText(text);notify('已复制到剪贴板')}catch{notify('无法写入剪贴板，请检查系统权限')}
  }
  const dialogs={styles:'style-library',notice:'announcement',feedback:'feedback',contact:'contact',blog:'blog'};
  async function portal(btn,kind){
    if(btn.getAttribute('aria-busy')==='true')return;
    btn.setAttribute('aria-busy','true');
    const fallback='会员网站暂时没有响应，请检查网络后重试。';
    let result;
    try{result=await window.wandouShell.openLocalPortal(kind)}
    catch{ /* Unavailable bridge follows the same path as a stopped service. */ }
    finally{btn.removeAttribute('aria-busy')}
    if(result?.success)return;
    if(kind==='blog'||kind==='notice'){
      // A slow response must not replace a dialog opened in the meantime.
      if(!modal&&$('[data-api-modal]').hidden)popup(dialogs[kind],btn);
    }else notify(result?.error||fallback);
  }
  document.addEventListener('click',e=>{
    if(e.target===modal){close();return}
    const btn=e.target.closest('[data-action],[data-slide],a[href]');if(!btn)return;
    if(btn.dataset.slide!==undefined){slide(+btn.dataset.slide);return}
    const a=btn.dataset.action;
    const localPage=btn.matches('.home-membership')?'member':['feedback','blog','notice'].includes(a)?a:null;
    if(localPage&&typeof window.wandouShell?.openLocalPortal==='function'){
      e.preventDefault();portal(btn,localPage);return;
    }
    if(!a){
      if(btn.getAttribute('href')?.startsWith('./')&&window.wandouDesktopTabs){e.preventDefault();open(btn.getAttribute('href'),btn.dataset.tabTitle||btn.title||btn.innerText.trim())}
      return;
    }
    e.preventDefault();
    if(a==='next'||a==='prev'){slide(index+(a==='next'?1:-1));return}
    if(a==='expand'){
      const expanded=btn.getAttribute('aria-expanded')==='true';
      btn.setAttribute('aria-expanded',String(!expanded));$('#creative-skills-nav').hidden=expanded;
      $('#creative-skills-arrow').textContent=expanded?'chevron_right':'expand_more';return;
    }
    if(a==='settings'){$('[data-api-open]').click();return}
    if(dialogs[a]){popup(dialogs[a],btn);return}
    if(a==='copy'){copy(btn.dataset.copy);return}
    close();
    if(a==='close')return;
    search.value='';
    if(a==='home')view(0);
    if(a==='image')choices('抠图 / 放大 / 去水印','图片工具',images);
    if(a==='text')choices('提示词工具','选择要打开的提示词工具',prompts);
    if(a==='tools'){title.textContent=original.title;subtitle.textContent=original.sub;list.replaceChildren(...original.children);view(1)}
    if(a==='manager'){view(2);skills()}
    if(a==='refresh')skills(true);
    const urls={projects:fixed[4],grid:fixed[0],audio:fixed[1],motion:fixed[2],canvas:fixed[3],ps:images[3],guide:fixed[4]};
    if(urls[a])open(urls[a][3],urls[a][1]);
  });
  $('[role=button][data-action=notice]')?.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click()}
  });
  window.mountWorkspace({open,notify,refresh,schedule,view,close,popup,portal});
  view(0);
})();
