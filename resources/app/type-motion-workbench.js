/* Local editor refinements. Does not change other studios or project namespaces. */
(()=>{
 'use strict';
 const api=window.WandouTypeMotion,$=id=>document.getElementById(id);
 if(!api?.update)return;
 const svg=path=>`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
 $('theme').innerHTML=svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>');
 $('theme').setAttribute('aria-label','切换明暗主题');$('theme').title='切换明暗主题';
 document.querySelector('.motion-heading p:last-child').textContent='选择排版，放入产品，完成一张会呼吸的海报。';
 document.querySelector('.motion-library .motion-note').textContent='点击应用 · 停留片刻预览动效';
 $('status').textContent='本地制作 · 无需接口。可导出图片、动画或备份项目。';
 $('duration').insertAdjacentHTML('beforeend','<option value="10">10 秒</option>');
 // The catalog stores stable project IDs, internal family names and the original
 // OFL font hashes. The preview strip is rendered once during development.
 const catalog=new Map([
  ["notosanssc","思源风格黑体 · Noto Sans SC","Noto Sans SC","a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da",["Noto Sans SC Thin","NotoSansSC-Thin"]],
  ["notoserifsc","思源风格宋体 · Noto Serif SC","Noto Serif SC","050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9",["Noto Serif SC ExtraLight","NotoSerifSC-ExtraLight"]],
  ["mashanzheng","马善政楷书","Ma Shan Zheng","6d2546bb189c732a8ca29af9e22457b152387d158aa459e4ac2ce1e51788b7fb",[]],
  ["zhimangxing","志莽行书","Zhi Mang Xing","644e0cae9b40f0b10ab729a01bd32032e3973bac22be3dccae01bf6ae7fde969",["钟齐志莽行书"]],
  ["zcoolkuaile","站酷快乐体","ZCOOL KuaiLe","812a6fc1fe54b6d73a419245c32dfeba8aa33104d5be90d1cf6af082007cb71d",[]],
  ["zcoolqingkehuangyou","站酷庆科黄油体","ZCOOL QingKe HuangYou","54f0c0df4308cd74cd0f2fd3494ae054dbc4a1fd6fa7d71f4807eb4cdd8b4136",["站酷庆科黄油体"]],
  ["zcoolxiaowei","站酷小薇体","ZCOOL XiaoWei","a42b620140f493db42f741351dfbf343c0936d58588ee8004b8b2a218d997ff1",["站酷小薇体"]],
  ["longcang","龙藏手写体","Long Cang","e5bf2c3f24ef2327c6f136d8f73e2f9dfdf44896fdbeb35a9515f44777bb91bc",["有字库龙藏体"]],
  ["liujianmaocao","刘建毛草","Liu Jian Mao Cao","cab396b91a5b7c0b4005a35891180d06e6751f5ac261fe680aec65c1ae209033",["钟齐流江毛笔草体"]],
  ["bebasneue","Bebas Neue · 英文标题","Bebas Neue","08e4623805102d819f58601e46e345648846075e363b2ceb23313c2d1c83ec73",[]]
 ].map(([id,label,family,hash,aliases],index)=>{
  const names=[family,family+' Regular',family.replace(/ /g,'')+'-Regular',...aliases];
  const src=names.map(name=>'local("'+name+'")').join(', ');
  const option=document.createElement('option');option.value=id;option.textContent=label;$('font').append(option);
  return [id,{index,label,family,hash,names,src}];
 }));
 const fontNote=document.createElement('p');
 fontNote.className='motion-note';fontNote.setAttribute('aria-live','polite');
 $('font').parentElement.after(fontNote);
 const loaded=new Map(),ready=new Set(),missing=new Set(),images=new Map();
 const familyFor=id=>'"Motion-'+id+'","Microsoft YaHei",sans-serif';
 let described;
 function describeFont(id){
  described=api.getState().font;
  const font=catalog.get(id);
  if(!font||!missing.has(id)){
   fontNote.textContent=font&&ready.has(id)?'已识别本机字体 '+font.family+'。':'10 款 OFL 开源字体可离线预览。安装后重新选择即可使用。';
   return;
  }
  const source=document.createElement('a');
  source.id='motion-font-source';source.target='_blank';source.rel='noopener noreferrer';
  source.href='https://fonts.google.com/specimen/'+font.family.replace(/ /g,'+');
  source.textContent='获取 '+font.family;
  const mirror=source.cloneNode(false);
  mirror.id='motion-font-repository';mirror.textContent='备用来源';
  mirror.href='https://github.com/google/fonts/tree/main/ofl/'+id;
  source.onclick=mirror.onclick=async e=>{
   if(!window.wandouShell?.openExternal)return;
   e.preventDefault();
   const url=e.currentTarget.href;
   try{
    const result=await window.wandouShell.openExternal(url);
    if(result!==true)throw Error();
   }catch{notify('请在浏览器打开 '+url);}
  };
  fontNote.replaceChildren(described===id?'当前字体缺失，暂用系统字体预览。':'尚未检测到这款字体。',source,' 或使用',mirror,'，安装后重新选择。');
 }
 async function loadFont(id,retry=false){
  const font=catalog.get(id);
  if(!font)return true;
  if(retry)missing.delete(id);
  if(missing.has(id))return false;
  if(!loaded.has(id)){
   const task=async()=>{
    const face=new FontFace('Motion-'+id,font.src,{weight:id.startsWith('noto')?'100 900':'400'});
    document.fonts.add(await face.load());
    ready.add(id);
    return true;
   };
   loaded.set(id,task().catch(()=>{loaded.delete(id);missing.add(id);return false;}));
  }
  return loaded.get(id);
 }
 // A restored draft can still be edited and backed up with its original font ID.
 // Never save an unintended fallback font to PNG, APNG, video or HTML.
 function canExport(){
  const id=api.getState().font;
  if(!catalog.has(id)||ready.has(id))return true;
  describeFont(id);notify('请安装并重新选择 '+catalog.get(id).family+'，或改用系统字体再导出。');
  return false;
 }
 const startExport=api.externalExport,video=$('video').onclick;
 api.externalExport=cancel=>canExport()?startExport(cancel):null;
 $('video').onclick=e=>{if(canExport())return video(e);};
 document.addEventListener('motion-state-change',()=>{
  const id=api.getState().font;
  if(id!==described)describeFont(id);
 });
 async function loadSubject(src){if(!src||images.has(src))return;const im=new Image();im.src=src;await im.decode();if(im.width*im.height>24000000)throw Error('产品图片像素过大，请缩小后导入');images.clear();images.set(src,im);}
 api.prepare=async state=>{await Promise.all([loadFont(state.font),loadSubject(state.subject)]);};
 api.decorate((state,main)=>{
  if(state.preview)return state;
  const fontFamily=state.font==='local'?api.localFamily?.(state.localFontName):catalog.has(state.font)?familyFor(state.font):undefined;
  return {...state,fontFamily,subjectImage:images.get(state.subject),draft:main&&!api.busy()};
 });
 const notify=text=>$('status').textContent=text;
 // Native select remains the form state; the visible popover follows the studio theme.
 const menus=[];
 for(const id of ['duration','ratio','font']){
  const select=$(id),box=document.createElement('div');box.className='motion-select';select.after(box);box.append(select);select.hidden=true;
  const trigger=document.createElement('button');trigger.type='button';trigger.className='motion-select-trigger';trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls',id+'-menu');trigger.setAttribute('aria-label',id==='font'?'选择字体':id==='ratio'?'选择画面比例':'选择循环时长');
  const menu=document.createElement('div');menu.id=id+'-menu';menu.className='motion-select-menu';menu.hidden=true;
  const close=()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');};menus.push({box,close});
  const update=()=>{trigger.textContent=select.options[select.selectedIndex]?.textContent||select.value;menu.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===select.value)));};
  [...select.options].forEach(option=>{
   const b=document.createElement('button');
   b.type='button';b.dataset.value=option.value;b.textContent=option.textContent;
   const font=id==='font'&&catalog.get(option.value);
   if(font){
    const sample=document.createElement('span');sample.className='motion-font-sample';
    sample.style.setProperty('--sample-y',font.index*-28+'px');
    sample.setAttribute('aria-hidden','true');b.append(sample);
   }
   menu.append(b);
   b.onclick=async()=>{
    if(api.busy())return;
    close();trigger.focus();trigger.disabled=true;
    try{
     if(font&&!await loadFont(option.value,true)){
      describeFont(option.value);
      notify('没有检测到 '+font.family+'，已保留当前字体。');
      return;
     }
     if(api.busy())return;
     await api.update(id==='font'?{font:option.value,localFontName:''}:{[id]:option.value});
     if(String(api.getState()[id])!==option.value)return;
     select.value=option.value;api.refresh();update();
     if(id==='font')describeFont(option.value);
     notify('已应用「'+option.textContent+'」');
    }catch(error){notify(error.message);}
    finally{trigger.disabled=false;}
   };
  });
  trigger.onclick=()=>{if(api.busy())return;const opening=menu.hidden;menus.forEach(m=>m.close());menu.hidden=!opening;trigger.setAttribute('aria-expanded',String(opening));if(opening)menu.querySelector('button[aria-pressed=true]')?.focus();};
  box.addEventListener('keydown',e=>{if(e.key==='Escape'){close();trigger.focus();}if(!menu.hidden&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const choices=[...menu.querySelectorAll('button')],at=choices.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?choices.length-1:(at+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length;choices[next].focus();}});
  box.append(trigger,menu);update();select.addEventListener('change',update);document.addEventListener('motion-state-change',update);
  new MutationObserver(update).observe(select,{childList:true});
 }
 document.addEventListener('pointerdown',e=>menus.forEach(m=>{if(!m.box.contains(e.target))m.close();}));
 const subject=document.createElement('div');subject.className='motion-subject';subject.innerHTML='<h3>产品主体</h3><p class="motion-note">上传产品图片，不是三维模型。建议使用透明 PNG；空间模板的字带会从主体前后绕过。</p><label class="motion-drop">＋ 上传产品图片<input id="subjectFile" type="file" accept="image/png,image/jpeg,image/webp"></label><p id="subjectInfo" class="motion-note">未添加产品 · PNG / JPG / WebP，最大 8 MB</p><label>主体大小<input id="subjectScale" type="range" min="15" max="70" value="38"></label><button id="removeSubject" type="button">移除产品图片</button>';
 $('motion-panel-0').append(subject);
 const subjectInfo=()=>{$('subjectInfo').textContent=api.getState().subject?'已添加产品 · 随 JSON 导出备份。使用「空间」分类前四款模板查看环绕效果。':'未添加产品 · PNG / JPG / WebP，最大 8 MB';$('removeSubject').disabled=!api.getState().subject;$('subjectScale').value=api.getState().subjectScale;};document.addEventListener('motion-state-change',subjectInfo);
 async function upload(file){if(!file||api.busy())return;let url;try{if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('请选择 8 MB 以内的 PNG、JPG 或 WebP 图片');notify('正在载入产品图片…');url=URL.createObjectURL(file);const im=new Image();im.src=url;await im.decode();if(im.width*im.height>24000000)throw Error('图片超过 2400 万像素，请缩小后重试');const c=document.createElement('canvas'),scale=Math.min(1,1000/Math.max(im.width,im.height));c.width=Math.round(im.width*scale);c.height=Math.round(im.height*scale);c.getContext('2d').drawImage(im,0,0,c.width,c.height);const data=c.toDataURL('image/png');if(data.length>=4000000)throw Error('图片内容过大，请压缩后上传');await api.update({subject:data,...(!['helix','cylinder','gyroscope','typeglobe'].includes(api.getState().effect)?{effect:'helix'}:{})});subjectInfo();notify('产品已置于字带中央，可调节主体大小。');}catch(e){notify(e.message);}finally{if(url)URL.revokeObjectURL(url);$('subjectFile').value='';}}
 $('subjectFile').onchange=e=>upload(e.target.files[0]);
 const drop=subject.querySelector('.motion-drop');drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('is-over');});drop.addEventListener('dragleave',()=>drop.classList.remove('is-over'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('is-over');upload(e.dataTransfer.files[0]);});
 $('subjectScale').oninput=async e=>{await api.update({subjectScale:e.target.value});};$('removeSubject').onclick=async()=>{await api.update({subject:null});images.clear();subjectInfo();};
 const projectLabel=$('loadProject').parentElement;projectLabel.firstChild.textContent='导入项目备份（JSON）';
 // Resizing has keyboard alternatives and a hard minimum for the central stage.
 const workspace=document.querySelector('.motion-workspace');
 for(const [side,panel,min,max,initial] of [['left','.motion-library',220,420,272],['right','.motion-controls',280,440,320]]){
  const handle=document.createElement('div');handle.className='motion-divider '+side;handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label',side==='left'?'调整模板栏宽度':'调整设置栏宽度');handle.setAttribute('aria-valuemin',min);handle.setAttribute('aria-valuemax',max);let width=initial;const set=value=>{const other=workspace.querySelector(side==='left'?'.motion-controls':'.motion-library').getBoundingClientRect().width;const limit=Math.max(min,workspace.clientWidth-other-330);width=Math.round(Math.max(min,Math.min(max,limit,value)));workspace.style.setProperty('--'+side+'-width',width+'px');handle.setAttribute('aria-valuenow',width);};handle.setAttribute('aria-valuenow',width);workspace.querySelector(panel).append(handle);let drag;
  handle.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();drag={x:e.clientX,width:workspace.querySelector(panel).getBoundingClientRect().width};handle.setPointerCapture(e.pointerId);};handle.onpointermove=e=>{if(drag)set(drag.width+(e.clientX-drag.x)*(side==='left'?1:-1));};handle.onpointerup=handle.onpointercancel=()=>drag=null;handle.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();set(width+(e.key==='ArrowRight'?16:-16)*(side==='left'?1:-1));}};handle.ondblclick=()=>set(initial);
 }
 // Standalone HTML only embeds an exact, licensed copy from the user-approved list.
 // Any other installed version is referenced by name and stays on this device.
 async function htmlFont(state){
  const font=catalog.get(state.font);
  if(!font)return;
  state.fontLocal=font.src;
  state.fontFamily=familyFor(state.font);
  state.fontLabel=font.family;
  try{
   const source=api.catalogSource?.(font.names);
   if(!source||!globalThis.crypto?.subtle)return;
   const blob=await source.blob();
   if(blob.size>32*1024*1024)return;
   const bytes=await blob.arrayBuffer();
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
   if(Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')!==font.hash)return;
   const license=await fetch('./assets/motion-fonts/'+state.font+'/OFL.txt');
   if(!license.ok)return;
   const terms=await license.text();
   if(!/SIL Open Font License/i.test(terms))return;
   const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(new Blob([bytes],{type:'font/ttf'}));
   });
   state.fontData=data;state.fontLicense=terms;
  }catch{/* No local bytes are required for named-font playback. */}
 }
 function playPoster(s,draw,size){
  const c=document.querySelector("canvas");
  [c.width,c.height]=size;
  let playing=!matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelector("button").onclick=()=>playing=!playing;
  async function start(){
   if(s.fontLocal){
    try{
     const source=s.fontData?'url("'+s.fontData+'")':s.fontLocal;
     const face=new FontFace("Motion-"+s.font,source,{weight:s.font.startsWith("noto")?"100 900":"400"});
     document.fonts.add(await face.load());
    }catch{
     const note=document.createElement('p');
     note.textContent='缺少 '+s.fontLabel+'，正在使用系统字体预览。';
     document.body.prepend(note);
    }
   }
   if(s.subject){const im=new Image();im.src=s.subject;await im.decode();s.subjectImage=im;}
   let p=0,last=0;
   function frame(n){
    if(last&&playing&&!document.hidden)p=(p+Math.min(n-last,100)/1000*s.speed/s.duration)%1;
    last=n;draw(c,s,p);requestAnimationFrame(frame);
   }
   requestAnimationFrame(frame);
  }
  start();
 }
 const download=(blob,name)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);};
 $('html').onclick=async()=>{
  if(api.busy())return;
  let cancelled=false;
  const release=api.externalExport(()=>{cancelled=true;});
  if(!release)return;
  try{
   const state=api.getState();
   if(state.font==='local')throw Error('本地字体不自动分发');
   delete state.localFontName;
   await htmlFont(state);
   if(cancelled){notify('HTML 导出已取消。');return;}
   const data=JSON.stringify(state).replace(/</g,'\\u003c');
   const html='<!doctype html><meta charset="utf-8"><title>文字动态海报</title><style>body{margin:0;background:#111;color:white;display:grid;place-items:center;min-height:100vh}canvas{max-width:100%;max-height:94vh}button{position:fixed;bottom:8px;right:8px}</style><canvas></canvas><button>播放 / 暂停</button><script>('+playPoster.toString()+')('+data+','+api.draw.toString()+','+JSON.stringify(api.dimensions(state.ratio))+');<\/script>';
   download(new Blob([html],{type:'text/html'}),'文字动态海报.html');
   notify(state.fontLocal&&!state.fontData?'动态 HTML 已导出。播放设备需安装 '+state.fontLabel+'，未安装会显示系统字体。':'动态 HTML 已导出。');
  }catch(e){notify(cancelled?'HTML 导出已取消。':'HTML 打包失败，'+e.message+'。可改用 PNG、视频或系统字体。');}
  finally{release();}
 };
 api.prepare(api.getState()).then(()=>{api.refresh();subjectInfo();describeFont(api.getState().font);}).catch(e=>notify(e.message));
})();
