'use strict';
(()=>{
 const host=parent.wandouWorkspace;
 const page=document.body.dataset.page;
 // Share the approved D03A contact row without replacing blog or notices.
 const footer=document.querySelector('body > div.flex-1 > aside > div:last-child');
 if(footer?.querySelector('[data-route="d07"]')){
   const existing=footer.querySelector('[data-href$="#contact"]');
   if(existing)existing.dataset.route='contact';
   else if(!footer.querySelector('[data-route="contact"]')){
     const actions=parent.document.querySelector('#workbench > aside [data-action="contact"]')?.parentElement.cloneNode(true);
     if(actions){
       actions.querySelector('[data-action="contact"]').dataset.route='contact';
       actions.querySelector('[data-action="feedback"]').dataset.route='d18';
       footer.lastElementChild.before(actions);
     }
   }
 }
 const toggle=document.querySelector('[aria-controls="d04c-skills-nav"]');
 if(toggle)toggle.addEventListener('click',()=>{
   const pane=document.getElementById('d04c-skills-nav');
   pane.hidden=!pane.hidden;
   toggle.setAttribute('aria-expanded',String(!pane.hidden));
   document.getElementById('d04c-skills-arrow').textContent=pane.hidden?'chevron_right':'expand_more';
 });
 try {document.documentElement.dataset.theme=parent.document.documentElement.dataset.theme||'light'}catch{}
 if(page==='d08'||page==='d16'){
   const settings=document.querySelector('a[data-route="d05"]');
   const button=document.createElement('button'),icon=settings.querySelector('span').cloneNode(false);
   button.className=settings.className;
   button.type='button';
   button.dataset.themeToggle='';
   icon.setAttribute('aria-hidden','true');
   button.append(icon);
   settings.after(button);
   function reflectTheme(){
     const dark=document.documentElement.dataset.theme==='dark';
     button.title=dark?'切换到浅色主题':'切换到暗色主题';
     button.setAttribute('aria-label',button.title);
     icon.textContent=dark?'wb_sunny':'dark_mode';
   }
   button.addEventListener('click',()=>{
     const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
     parent.WandouTheme?.set(next);
     document.documentElement.dataset.theme=next;
     reflectTheme();
   });
   addEventListener('wandou-theme-change',reflectTheme);
   reflectTheme();
 }
 document.addEventListener('click',e=>{
   if(e.defaultPrevented)return;
   const entry=e.target.closest('[data-route]');
   if(!entry||!host)return;
   e.preventDefault();
   host.go(entry.dataset.route,entry);
 });
 document.addEventListener('keydown',e=>{
   if(e.defaultPrevented||!host)return;
   if(e.key==='Escape'&&page==='d10'){e.preventDefault();host.home();return}
   if(e.altKey&&e.key==='ArrowLeft'){e.preventDefault();host.go(/^d1[1-4]$/.test(page)?'d10':'d03a')}
   if(page==='d20'&&e.key==='Escape'){e.preventDefault();host.home()}
 });
 if(page==='d10'){
   const cats=Array.from(document.querySelectorAll('button.skill-cat'));
   const cards=Array.from(document.querySelectorAll('.skill-card'));
   const active=cats[0].className,normal=cats[1].className;
   for(const el of cats)el.addEventListener('click',()=>{
      for(const btn of cats){btn.className=el===btn?active:normal;btn.setAttribute('aria-pressed',String(btn===el))}
      for(const card of cards)card.hidden=el.dataset.cat!=='all'&&card.dataset.cat!==el.dataset.cat;
      document.querySelector('#skill-count').textContent='显示 '+cards.filter(x=>!x.hidden).length+' / '+cards.length+' 项技能';
   });
   cats[0].click();
 }
 if(page==='d20'){
   const stage=document.querySelector('#upd-stage-1'),title=stage.querySelector('.font-title'),desc=stage.querySelector('.font-body');
   const btn=stage.querySelector('button'),symbol=stage.querySelector('span');
   let next='';
   async function check(){
     next='';btn.textContent='重新检查';
     btn.disabled=true;symbol.classList.add('animate-spin');symbol.textContent='sync';title.textContent='正在检测新版本…';desc.textContent='';
     try{
       const info=await parent.wandouShell.checkForUpdates();
       title.textContent=info.state==='current'?'当前已是最新版本':info.state==='available'?'发现新版本 v'+info.latestVersion:'未能检测更新';
       document.querySelector('#upd-version').textContent=info.currentVersion?'v'+info.currentVersion+(info.installable?' → v'+info.latestVersion:''):'';
       if(info.installable){next=info.latestVersion;btn.textContent='立即更新'}
       desc.textContent=info.error||(next?'自动备份项目和设置，更新完成后重新打开。':info.source==='local'?'本机内测清单':'正式版更新通道');
       symbol.textContent=['available','current'].includes(info.state)?'verified':'info';
     }catch{title.textContent='未能检测更新';desc.textContent='请从桌面客户端打开，并确认网络连接。';symbol.textContent='info'}
     finally{symbol.classList.remove('animate-spin');btn.disabled=false}
   }
   btn.onclick=async event=>{
     if(!next)return check();
     if(!event.isTrusted)return;
     btn.disabled=true;
     try{
       if(!await parent.wandouShell.requestStudioUpdate(next))throw Error();
       host?.home();
     }catch{desc.textContent='无法启动更新，请稍后重试。';next='';btn.textContent='重新检查'}
     finally{btn.disabled=false}
   };check();
   const backdrop=stage.closest('.fixed');
   backdrop.addEventListener('click',e=>{if(e.target===backdrop)host?.home()});
 }
})();
