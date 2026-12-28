'use strict';
window.mountWorkspace = function ({open, notify, refresh, schedule, view, close, popup, portal}) {
  const desk=document.querySelector('#workbench'), search=document.querySelector('#global-search');
  const targets={home:'d03a',styles:'d08',tools:'d10',manager:'d16',motion:'d11',audio:'d14',image:'d12',text:'d13',projects:'d04c',guide:'d04c'};
  const addresses={'./project-hub.html':'d04c','./asset-library-test.html':'d09','./type-motion.html':'d11','https://wandou-video-workbench.netlify.app/':'d14'};
  const pages={d04c:'画布和项目',d08:'风格库',d09:'资产库',d10:'创作工具',d11:'文字动态海报',d12:'图片工具',d13:'提示词工具',d14:'录音文字互转',d16:'Skill 管理',d19:'安装向导',d20:'自动更新中心'};
  const web={d06:'blog',d07:'notice',d18:'feedback',u01:'member',u02:'account',u06:'balance'};
  let frame, current='d03a', revision=0, accountRetry, retryDelay=2500;
  const member=document.querySelector('a.home-membership');
  const slot=document.createElement('template');
  slot.innerHTML=window.wandouMemberMarkup;
  const userNodes=Array.from(slot.content.children);
  for(const node of userNodes){node.hidden=true;member.before(node)}
  const history=document.getElementById('history-popover');
  const field=key=>document.querySelector('[data-member="'+key+'"]');
  member.parentElement.style.position='relative';
  function mirrorAccount(){
    const doc=frame?.contentDocument;
    const anchor=doc?.querySelector('[data-route="u01"],[data-login-state]');
    if(!anchor)return;
    if(!anchor.dataset.loginState){
      anchor.dataset.loginState='guest';anchor.dataset.loginMarkup=anchor.innerHTML;
    }
    const mode=member.hidden?'user':'guest';
    if(mode==='user'){
      const original=field('name').closest('a');
      anchor.dataset.route='u02';anchor.setAttribute('href','#u02');anchor.title='会员中心';
      anchor.replaceChildren(...Array.from(original.children,n=>n.cloneNode(true)));
    }else if(mode!==anchor.dataset.loginState){
      anchor.dataset.route='u01';anchor.setAttribute('href','#u01');anchor.title='登录';
      anchor.innerHTML=anchor.dataset.loginMarkup;
    }
    anchor.dataset.loginState=mode;
  }
  async function account(){
    if(!window.wandouShell?.getPreviewAccount)return;
    const seq=++revision;
    clearTimeout(accountRetry);
    let user;
    try{
      user=await window.wandouShell.getPreviewAccount();
    }catch{user={unavailable:true}}
    if(seq!==revision)return;
    if(user?.unavailable || user?.balanceUnavailable){
      accountRetry=setTimeout(()=>{if(!document.hidden)account()},retryDelay);
      retryDelay=Math.min(60000,retryDelay*2);
      if(user.unavailable)return;
    }else retryDelay=2500;
    member.hidden=!!user;
    for(const n of userNodes)n.hidden=!user;
    history.classList.add('hidden');
    const displayName=user?.name||'没有名称';
    field('name').textContent=displayName;
    const initEl=field('initial');
    const avatarLink=initEl?.closest('a');
    if(avatarLink)avatarLink.title=user?(displayName+' ('+(user.email||'')+') · 点击进入会员中心'):'会员中心';
    if(initEl){
      if(user?.avatar&&user.avatar.startsWith('data:image/jpeg;base64,')){
        initEl.textContent='';
        const img=document.createElement('img');
        img.src=user.avatar;img.alt=displayName;
        img.style.cssText='width:100%;height:100%;object-fit:cover;display:block;border-radius:9999px';
        initEl.replaceChildren(img);
      }else{
        initEl.replaceChildren();
        initEl.textContent=Array.from(user?.name||user?.email||'')[0]||'';
      }
    }
    field('balance').textContent=user?.available?.toLocaleString('zh-CN')??'—';
    mirrorAccount();
  }
  field('history').onclick=async()=>{
    history.classList.toggle('hidden');
    const grid=history.querySelector('.grid');grid.replaceChildren();
    if(history.classList.contains('hidden') || field('history').hidden)return;
    const accountVersion=revision, token=Symbol('history');
    history.request=token;
    const active=()=>history.request===token && revision===accountVersion &&
      current==='d03a' && !desk.hidden && !field('history').hidden && !history.classList.contains('hidden');
    const cleanup=new MutationObserver(()=>{
      if(active())return;
      cleanup.disconnect();
      if(history.request===token)grid.replaceChildren();
    });
    cleanup.observe(history,{attributes:true,attributeFilter:['class']});
    history.querySelector('span.font-mono').textContent='打开项目';
    const msg=document.createElement('span');msg.style.gridColumn='1/-1';msg.textContent='正在读取本地记录…';grid.append(msg);
    try{
      const records=await window.WandouAssetImport.canvasAssets({recent:true,current:active});
      if(!active())return;
      const links=[];
      for(const item of records){
        if(!active())return;
        if(!/^[\w-]{1,100}$/.test(item.projectId||''))continue;
        const src=await window.WandouAssetImport.source(item.preview).catch(()=>'');
        if(!active())return;
        if(!/^(?:data:image\/|wandou-media:\/\/)/i.test(src))continue;
        const a=document.createElement('a'),img=document.createElement('img');
        a.className='aspect-square rounded-md overflow-hidden border border-light-outline-variant hover:border-light-primary';
        a.href='./ai-node-canvas-v2.html?project='+encodeURIComponent(item.projectId);
        a.title='打开项目「'+item.project+'」';
        a.dataset.tabTitle=item.project;
        a.onclick=()=>{history.classList.add('hidden');};
        img.className='w-full h-full object-cover';img.alt=item.name;img.decoding='async';img.src=src;
        img.onerror=()=>{a.remove();if(active()&&!grid.children.length){msg.textContent='本地预览不可用';grid.append(msg);}};
        a.append(img);links.push(a);
      }
      if(links.length)grid.replaceChildren(...links);
      else msg.textContent='暂无本地生成图片';
    }catch{if(active())msg.textContent='读取未完成，请重新打开最近记录';}
  };
  function dismiss(){
    close();
    if(!document.querySelector('[data-api-modal]').hidden)document.querySelector('[data-api-close]')?.click();
    history.classList.add('hidden');
    search.value='';
  }
  function home(){
    dismiss();
    frame?.remove();frame=null;current='d03a';
    desk.hidden=false;desk.inert=false;
    view(0);refresh();account();schedule();
  }
  function go(page,button){
    const id=String(page).toLowerCase();
    if(/^d03[ad]?$/.test(id))return home();
    if(id==='d02')return open('./ai-node-canvas-test.html?studio=ps','指哪改哪（PS版）');
    if(id==='d15'||id==='d15a')return open('./ai-node-canvas-v2.html','节点画布');
    if(Object.hasOwn(web,id))return portal(button||member,web[id]);
    if(id==='d05'){home();document.querySelector('[data-api-open]').click();return}
    if(id==='contact'){popup('contact',button||member);return}
    if(!Object.hasOwn(pages,id))return notify('此入口暂未接通');
    if(frame&&id===current)return;
    dismiss();
    const next=document.createElement('iframe');
    next.id='workspace-frame';next.title=pages[id];
    next.allow='clipboard-read; clipboard-write';next.src='./workspace/'+id+'.html';
    next.addEventListener('load',()=>{if(frame===next){syncTheme();mirrorAccount()}},{once:true});
    next.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:none;z-index:20;background:inherit';
    frame?.remove();frame=next;current=id;
    desk.hidden=true;desk.inert=true;schedule();
    document.body.append(next);
  }
  function projects(){
    if(current==='d04c'&&frame?.contentWindow?.openNewFolderModal)frame.contentWindow.openNewFolderModal();
    else go('d04c');
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-action],a[href]');
    if(!history.contains(e.target)&&!field('history').contains(e.target))history.classList.add('hidden');
    if(!el)return;
    const route=el.dataset.route||targets[el.dataset.action]||addresses[el.getAttribute('href')];
    if(route){e.preventDefault();e.stopImmediatePropagation();go(route,el)}
  },true);
  const syncTheme=()=>{
    try{const win=frame?.contentWindow;if(!win)return;
      win.document.documentElement.dataset.theme=document.documentElement.dataset.theme||'light';
      win.dispatchEvent(new win.CustomEvent('wandou-theme-change',{detail:{theme:win.document.documentElement.dataset.theme}}));
    }catch{}
  };
  new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  async function send(type,payload){
    let project='';
    try{project=localStorage.getItem('aiCanvasActiveProjectV1')||'';
      return await window.wandouShell.sendWorkspace({type,payload,project})===true;
    }catch{return false}
  }
  const previous=window.wandouSetDesktopTabActive;
  window.wandouSetDesktopTabActive=on=>{previous?.(on);if(on){account();refresh();frame?.contentWindow?.dispatchEvent(new Event('focus'))}};
  window.wandouWorkspace={home,go,open,notify,projects,refreshProjects:refresh,
    sendPrompt:text=>send('prompt',text),sendImage:url=>send('image',url),
    get current(){return current}};
  addEventListener('keydown',e=>{if(!e.defaultPrevented&&e.key==='Escape')history.classList.add('hidden')});
  addEventListener('focus',account);
  addEventListener('online',account);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)account()});
  account();
};
