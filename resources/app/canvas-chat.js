(() => {
'use strict';
const $=selector=>document.querySelector(selector)
const paths={
panel:'M5 4H19Q21 4 21 6V18Q21 20 19 20H5Q3 20 3 18V6Q3 4 5 4ZM9 4V20',
compose:'M11 4H6Q3 4 3 7V18Q3 21 6 21H17Q20 21 20 18V13 M10 14L11 10L19 2L22 5L14 13Z M17 4L20 7',
search:'M17.5 10.5A7 7 0 1 1 3.5 10.5A7 7 0 1 1 17.5 10.5M16 16L21 21',
folderAdd:'M3 8V6Q3 4 5 4H10L12 7H19Q21 7 21 9V18Q21 20 19 20H5Q3 20 3 18V8 M9 13H15M12 10V16',
folder:'M3 9V6Q3 4 5 4H10L12 7H19Q21 7 21 9V18Q21 20 19 20H5Q3 20 3 18V9Z',
sliders:'M3 7H7M13 7H21M3 17H12M18 17H21 M13 7A3 3 0 1 0 7 7A3 3 0 1 0 13 7M18 17A3 3 0 1 0 12 17A3 3 0 1 0 18 17',
moon:'M20 14A9 9 0 0 1 10 3A9.1 9.1 0 1 0 20 14Z',sun:'M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',
nodes:'M3 9H9V15H3ZM15 3H21V9H15ZM15 15H21V21H15ZM9 12H12V6H15M12 12V18H15',
export:'M4 14V18Q4 20 6 20H18Q20 20 20 18V14M12 3V15M7 10L12 15L17 10',
plus:'M12 4V20M4 12H20',minus:'M5 12H19',up:'M12 20V4M5 11L12 4L19 11',
photo:'M5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 5 3ZM3 17L8 12L12 16L16 11L21 16 M10 8A1.5 1.5 0 1 1 7 8A1.5 1.5 0 1 1 10 8',
spark:'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4ZM19 2V8M16 5H22',
type:'M4 8V4H20V8M12 4V20M8 20H16',
cursor:'M5 3L21 11L14 13L17 19L14 21L11 15L6 20Z',
hand:'M7 12V6Q8.5 3 10 6V4Q12 1 13.5 4V6Q15.5 3 17 6V9Q19 6 20.5 9V15Q20.5 21 14 21H12Q9 21 7 18L3 12Q3 9 7 12ZM10 6V10M13.5 6V10M17 9V11',
close:'M6 6L18 18M6 18L18 6',fit:'M3 9V4H9M15 4H21V9M21 15V20H15M9 20H3V15',
chat:'M4 17V8Q4 4 8 4H16Q20 4 20 8V14Q20 18 16 18H9L4 21Z',
video:'M3 6H15V18H3ZM15 10L21 7V17L15 14',
down:'M6 9L12 15L18 9',right:'M9 6L15 12L9 18',check:'M4 12L10 18L20 6'
}
function icon(key){return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[key]+'"/></svg>'}
;
const escapeHTML=v=>String(v??'').replace(/[<>&"']/g,k=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[k]))
const uid=()=>crypto.randomUUID(),dateText=time=>new Date(time).toLocaleString('zh-CN',{hour12:false})
const urlOf=blob=>new Promise((res,rej)=>{const reader=new FileReader();reader.onerror=()=>rej(Error('无法读取图片'));reader.onload=()=>res(reader.result);reader.readAsDataURL(blob)})
async function mediaFrom(file,name){
 const bm=await createImageBitmap(file)
 try{
 const c=document.createElement('canvas'),ratio=Math.min(1,440/Math.max(bm.width,bm.height))
 c.width=Math.max(1,Math.round(bm.width*ratio));c.height=Math.max(1,Math.round(bm.height*ratio))
 const ctx=c.getContext('2d');ctx.drawImage(bm,0,0,c.width,c.height)
 const mini=c.toDataURL('image/webp',.84)
 c.width=c.height=1;ctx.drawImage(bm,0,0,1,1)
 const color='#'+[...ctx.getImageData(0,0,1,1).data].slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase()
 return {id:uid(),name,file,width:bm.width,height:bm.height,mini,color}
 }finally{bm.close()}
}
async function wordUrl(file){
 if(/^image\/(png|jpeg)$/.test(file.type))return urlOf(file)
 const bm=await createImageBitmap(file)
 try{const c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;c.getContext('2d').drawImage(bm,0,0);return c.toDataURL('image/png')}finally{bm.close()}
}
;
function contextFor(t){
 const prior=t.messages.slice(t.summary?.end||0)
 return {summary:t.summary?.text||'',prior,chars:prior.reduce((n,m)=>n+m.text.length,0)+(t.summary?.text.length||0)}
}
function compactText(t){
 const end=Math.max(0,t.messages.length-4)
 const user=t.messages.slice(0,end).filter(m=>m.role==='用户')
 const brief=user.slice(-8).map(m=>m.text.slice(0,90)+(m.images.length?'（附图 '+m.images.length+' 张）':'')).join(' / ')
 return {text:'前 '+end+' 条的需求摘录 · '+brief,end}
}
;
function database(){
 return new Promise((resolve,reject)=>{
 const r=indexedDB.open('wandou-canvas-chat-v1',1)
 r.onupgradeneeded=()=>{for(const name of ['threads','assets','settings'])r.result.createObjectStore(name,{keyPath:'id'})}
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
 })
}
function get(store,key){return new Promise((resolve,reject)=>{const os=db.transaction(store).objectStore(store),r=key?os.get(key):os.getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
;
async function asset(id){
 let m=cache.get(id)||await get('assets',id)
 if(!m)throw Error('未找到本机图片')
 if(m.legacy){
  const local=m.legacy.startsWith('indexed-media:')?await window.WandouMediaUrls.toDataUrl(m.legacy):m.legacy
  m={...await mediaFrom(memberImage(local),m.name),id}
 }
 if(cache.size>=48)cache.delete(cache.keys().next().value)
 cache.set(id,m);return m
}
;
function intent(t){
 if(t.mode==='video')return 'video'
 const s=t.draft.trim().replace(/^(请|麻烦|能不能|帮我|给我|我想要?|我需要|能否|\s)+/,'')
 if(t.mode==='chat'&&(/^(不要|不需要|如何|怎样|怎么|为什么|什么是|写个|了解)/.test(s)||/(怎么写|怎么做|如何|什么区别|关键词|提示词)[？?]?$/.test(s)))return 'chat'
 const work=/^(?:把|将|用|根据|做|生成|制作|画|创建|设计|绘制|出|转|变|图生|文生|来一|生图|给.{0,8}做)/.test(s)
 const video=/(?:视频|短片|动画|动图)(?!的?(?:风|片|封面|海报|配图|截图|插画|背景图|素材|脚本|分镜|文案|标题|关键词|提示词))/.test(s)
 if(work&&video)return 'video'
 if(t.mode==='photo'||(work&&/(?:图|海报|插画|封面|壁纸|照片|画一|画两|画个|画张|绘制)/.test(s)))return 'photo'
 return 'chat'
}
;
function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
;
async function exportFile(t,fmt){
 if(fmt==='docx'&&!window.makeWord)await new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='./canvas-chat-word.js'
  script.onload=resolve
  script.onerror=()=>reject(Error('Word 导出组件读取失败。'))
  document.head.append(script)
 })
 const label=projectOf(t).name+' · '+t.title
 const entries=[],lines=[(fmt==='md'?'# '+label.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/[!\[\]()`]/g,'\\$&'):label),'']
 for(const m of t.messages.slice()){
 const entry={role:m.role,time:dateText(m.time),text:m.text,images:[]}
 const clean=s=>fmt==='md'?s.replace(/&/g,'&amp;').replace(/[\\`*{}\[\]()#+!_>|~-]/g,'\\$&').replace(/</g,'&lt;'):s
 lines.push((fmt==='md'?'## ':'')+entry.role+' · '+entry.time,'',clean(m.text),'')
 for(const id of m.images){
 const a=await asset(id)
 const desc=a.name+' ('+a.width+' × '+a.height+')'
 if(fmt==='docx')entry.images.push({name:a.name,src:await wordUrl(a.file)})
 else lines.push(fmt==='md'?'!['+clean(desc)+']('+await wordUrl(a.file)+')':'[图片] '+desc,'')
 }
 entries.push(entry)
 }
 const file=fmt==='docx'?makeWord(label,entries):new Blob(['\uFEFF',lines.join('\r\n')],{type:(fmt==='md'?'text/markdown':'text/plain')+';charset=utf-8'})
 download(file,label+'.'+fmt)
}
;
// An explicit reference is a snapshot of selected text and media IDs, never a link
// that can automatically import the source's future messages, prompt or board.
const quotedImages=t=>(t.quotes||[]).flatMap(item=>item.images)
const quotedText=t=>(t.quotes||[]).map(item=>
 '[引用 · '+item.source+' · '+item.role+(item.images.length?' · '+item.images.length+' 张图':'')+']'+(item.text?'\n'+item.text:'')
).join('\n\n')
function historyEntry(t){
 const title='<span>'+h(t.title)+'</span><small>'+h(label(t))+' · '+t.messages.length+' 条'+(t.id===active?' · 当前':'')+'</small>'
 const select=btn('pick',t.title,t.id,title,t.id===active?'wd-on':'')
 const ref=t.messages.length&&t.id!==active?btn('reference','引用到当前对话',t.id,'引用','wd-reference'):''
 return '<div class="wd-history-item">'+select+ref+'</div>'
}
function showQuotes(t){
 const holder=$('#wdQuotes')
 holder.innerHTML=(t.quotes||[]).map(item=>{
  const title=item.source+' · '+item.role
  return '<div class="wd-quote"><div class="wd-quote-copy"><strong>'+h(title)+'</strong><span title="'+h(item.text)+'">'+h(item.text||'引用图片')+'</span></div>'+
   '<div class="wd-quote-images">'+item.images.map(tile).join('')+'</div>'+btn('unquote','移除此条引用',item.id,icon('close'))+'</div>'
 }).join('')
 hydrate(holder)
}
function previewQuote(source,t){
 if(!source||source===t||!source.messages.length)return
 const messages=source.messages.slice(),chosen=new Map()
 const caption=label(source)+' · '+source.title
 popup('引用到当前对话','<p class="wd-origin">'+h(caption)+'</p>'+
 '<input id="wdQuoteSearch" type="search" aria-label="搜索这段对话" placeholder="搜索这段对话">'+
 '<div id="wdQuoteChoices"></div><footer><small id="wdPicked" aria-live="polite"></small>'+
 btn('dismiss','取消')+btn('quoteApply','引用到当前对话',source.id,'引用到当前对话','wd-primary')+'</footer>','wd-quote-pop')
 const pane=$('#wdQuoteChoices')
 const apply=$('#wdPop [data-wd=quoteApply]')
 function update(){
  let texts=0,images=0
  for(const selection of chosen.values()){if(selection.text)texts++;images+=selection.images.size}
  apply.disabled=!texts&&!images
  $('#wdPicked').textContent=apply.disabled?'请选择文字或图片':texts+' 条文字 · '+images+' 张图'
 }
 function renderChoices(limit=30){
  const q=$('#wdQuoteSearch').value.toLowerCase().trim()
  const list=messages.filter(m=>m.text.toLowerCase().includes(q))
  const previous=pane.scrollHeight-pane.scrollTop
  pane.innerHTML=(list.length>limit?'<button type="button" class="wd-more-quotes">查看更早的记录</button>':'')+list.slice(-limit).map(m=>{
   const picked=chosen.get(m.id)
   const check='<input type="checkbox" data-quote-text="'+h(m.id)+'" '+(picked?.text?'checked':'')+'>'
   const pics=m.images.map((id,i)=>'<div>'+tile(id)+'<label><input type="checkbox" data-quote-image="'+h(id)+'" '+(picked?.images.has(id)?'checked':'')+'>图 '+(i+1)+'</label></div>').join('')
   return '<article data-message="'+h(m.id)+'"><label>'+check+'<span><small>'+h(m.role)+' · '+h(dateText(m.time))+'</small><span class="wd-quote-text">'+h(m.text)+'</span></span></label>'+
     (pics?'<div class="wd-pick-images">'+pics+'</div>':'')+'</article>'
  }).join('')||'<p>没有匹配的消息</p>'
  const more=pane.querySelector('.wd-more-quotes')
  if(more)more.onclick=()=>renderChoices(limit+30)
  hydrate(pane)
  pane.scrollTop=limit===30?(q?0:pane.scrollHeight):pane.scrollHeight-previous
 }
 pane.onchange=e=>{
  const box=e.target,part=box.closest('[data-message]')
  if(!part||!box.matches('input[type=checkbox]'))return
  const key=part.dataset.message
  let state=chosen.get(key)
  if(!state){state={text:false,images:new Set()};chosen.set(key,state)}
  if(box.hasAttribute('data-quote-text'))state.text=box.checked
  else if(box.checked)state.images.add(box.dataset.quoteImage)
  else state.images.delete(box.dataset.quoteImage)
  update()
 }
 $('#wdQuoteSearch').oninput=()=>renderChoices()
 update();renderChoices()
 // The quote action only edits the current draft. The main Send button remains the sole sender.
 apply.onclick=async e=>{
  e.preventDefault();e.stopPropagation()
  if(!same(t)||modalOwner!==t.id||apply.disabled)return
  apply.disabled=true
  const before=t.quotes||[],next=before.slice()
  for(const m of messages){
   const picked=chosen.get(m.id)
   if(!picked||(!picked.text&&!picked.images.size))continue
   const index=next.findIndex(r=>r.threadId===source.id&&r.messageId===m.id)
   const prev=next[index]
   const item={id:prev?.id||uid(),threadId:source.id,messageId:m.id,source:label(source)+' · '+dateText(m.time),role:m.role,
     text:picked.text?m.text:prev?.text||'',images:m.images.filter(id=>picked.images.has(id)||prev?.images.includes(id))}
   if(index<0)next.push(item);else next[index]=item
  }
  t.quotes=next
  try{await save(t)}catch(err){t.quotes=before;update();error(err);return}
  if(!same(t)||!apply.isConnected)return
  dismiss();historyPanel(false);showBottomHistory(false);composer();$('#wdInput').focus()
 }
}
async function enlargeQuotedImage(t,id){
 const a=await asset(id)
 if(!same(t)||!$('#wdQuoteChoices'))return
 const preview=document.createElement('dialog'),url=URL.createObjectURL(a.file)
 preview.className='wd-quoted-light'
 preview.innerHTML='<button type="button" aria-label="关闭大图">'+icon('close')+'</button><img alt="引用原图">'
 preview.querySelector('img').src=url
 preview.querySelector('button').onclick=()=>preview.close()
 preview.onkeydown=e=>e.stopPropagation()
 preview.onclick=e=>{if(e.target===preview)preview.close()}
 const close=()=>preview.close()
 $('#wdPop').addEventListener('close',close,{once:true})
 preview.onclose=()=>{$('#wdPop').removeEventListener('close',close);URL.revokeObjectURL(url);preview.remove()}
 document.body.append(preview);preview.showModal()
}
function newSeriesCommand(text){
 // Only unambiguous commands may change the destination. A question or a quote cannot.
 const raw=text.trim().replace(/^(?:请|帮我|给我|麻烦|现在|再|我想|我要|\s)+/u,'')
 const hit=raw.match(/^(?:(?:重新|另|再)?(?:新建|创建|建|开|新开)|换)(?:一|1)?(?:个|组)?(?:新的?|空白)?(?:系列底框|系列框|底框|框|系列|分组)(?:吧)?(?:[。！!]|$|[，,：:\n]\s*([\s\S]+))$/u)
 return hit?{rest:(hit[1]||'').trim()}:null
}
function seriesFor(t){
 if(t.series?.id)return t.series
 // Old previews created one group per turn. Continue the latest without moving old work.
 const jobs=t.messages.filter(m=>m.job)
 const last=jobs.at(-1)
 const legacy=last&&nodes.find(n=>n.wdChat?.threadId===t.id&&n.wdChat.turnId===last.id&&n.wdChat.key===t.key)
 const id=legacy?.chatGroupId?.match(/^wd-turn-([0-9a-f-]{36})$/i)?.[1]
 return {id:id||uid(),no:id?jobs.length:jobs.length+1}
}
function nextSeries(t){
 const count=t.series?.no||t.messages.filter(m=>m.job).length
 return {id:uid(),no:count+1}
}
async function startSeries(t){
 if(work.has(t.id)||!same(t))return
 const before=structuredClone(t),series=nextSeries(t),question=t.draft.trim()
 const ctl=new AbortController()
 work.set(t.id,ctl)
 t.series=series;t.draft='';t.time=Date.now()
 if(!t.messages.length)t.title='系列 '+series.no
 t.messages.push(msg('用户',question),msg('豌豆','已切换到系列 '+series.no+'。下次出图会新建底框，之前的图保留在原处。'))
 state()
 try{await save(t)}catch(e){
  if(!before.series)delete t.series
  Object.assign(t,before);throw e
 }finally{
  work.delete(t.id)
  if(same(t)){composer();showBottomHistory(false);historyPanel(false);feed();$('#wdInput').focus()}
 }
}
function turnPlan(t){
 // Only direct commands, never a question or a quoted suggestion, change the graph.
 const text=t.draft.trim().replace(/^(?:(?:请|麻烦|帮我|给我|我想|我要|这张图?|看起来|感觉|还是|有点|不太好看|不好看|不喜欢|不满意|不行|换一版吧)[，,。！!\s]*)+/u,'')
 const imperative=t.mode!=='video'&&!/[?？]|^(?:如何|怎么|可以|能否|不要|别|能不能)/u.test(text)
 const last=t.messages.findLast(m=>m.job&&(!t.series?.id||m.job.seriesId===t.series.id))
 const edit=imperative&&text.match(/^(?:(?:把|将)?(?:关键词|提示词)(?:改成|换成|修改为|改为|修改成|改一下)|(?:改|修改|更改|调整|替换|换)(?:一下|下)?(?:关键词|提示词)(?:为|成)?)(?:[，,:：\s]*)([\s\S]*)$/u)
 if(edit){
  const prompt=edit[1].trim()
  if(!prompt||/^[。！!]+$/.test(prompt))return {issue:'请写上新关键词，例如「关键词改成海边日落」。'}
  return {type:'photo',prompt,change:{rest:prompt},reuse:last?.job.refs}
 }
 if(imperative&&/^(?:重新画|重画|重新绘图|重新生成|重新出图|再生成|再来|再画|换|重新绘制)(?:一遍|一次|一下|一版|一张|两张|一组|[12]张|张|图片|图)?(?:吧|试试|看看)?[。！!]*$/u.test(text)){
  if(!last)return {issue:'当前系列还没有图片，请先描述要画的内容。'}
  if(t.attachments.length||t.quotes?.length)return {issue:'重画沿用原提示词和参考图。请移除新附件，或写明新关键词。'}
  return {type:'photo',prompt:last.job.prompt,reuse:last.job.refs,redraw:last.job.rootTurn||last.id}
 }
 const change=newSeriesCommand(t.draft)
 const prompt=change?.rest||t.draft.trim()
 let type=intent({...t,draft:prompt})
 if(type==='chat'&&/^(?:请|帮我|给我|继续|再)*(?:生成|做|画|来|出)(?:一|两|二|三|四|五|六|七|八|九|十|\d+)?张/.test(prompt)&&!/(?:提示词|关键词|怎么|如何|[?？])/.test(prompt))type='photo'
 return {type,change,prompt}
}
;
'use strict'
/* Project and turn IDs tie message history to the native canvas. */
const h=escapeHTML,threads=new Map(),cache=new Map(),work=new Map(),uploads=new Map(),locating=new Set()
const reopened=new Set()
let db,prefs,active='',projectKey='',writes=0,modalOwner='',limit=38,selecting=false,resizeFrame,noticeTimer
const current=()=>threads.get(active),scope=()=>window.wdActiveProject?.(),open=()=>$('.app').classList.contains('assistant-open')
const same=t=>!!t&&active===t.id&&scope()?.key===t.key
const btn=(k,title,id='',text='',cls='')=>'<button type="button" data-wd="'+k+'" data-id="'+h(id)+'" title="'+h(title)+'" aria-label="'+h(title)+'" class="'+cls+'">'+(text||h(title))+'</button>'
function info(s){
 const n=$('#wdNotice');if(!n){console.warn(s);return}
 n.textContent=s;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.textContent='',3700)
}
function error(e){info(e.name==='QuotaExceededError'?'本机空间不足，请先导出对话。':e.message||'操作未完成，请重试。')}
function save(t,media=[],settings=false){
 return new Promise((ok,no)=>{
 const names=[t&&'threads',settings&&'settings',media.length&&'assets'].filter(Boolean)
 const tx=db.transaction(names,'readwrite')
 let failure
 try{
  if(t){
   // Never overwrite a newer draft or a pending order saved by another canvas window.
   const store=tx.objectStore('threads'),query=store.get(t.id)
   const revision=uid(),next={...t,revision},parent=t.revision
   t.revision=revision
   query.onsuccess=()=>{
    if(query.result?.revision!==parent){
     failure=Error('另一窗口已更新这段对话，请重新打开项目后再发送。')
     tx.abort()
    }
   }
   store.put(next)
   tx.addEventListener('abort',()=>{if(t.revision===revision)t.revision=parent})
  }
  if(settings)tx.objectStore('settings').put(prefs)
  for(const m of media)tx.objectStore('assets').put(m)
 }catch(e){failure=e;tx.abort()}
 // Changing the drawer or reminder preference must not block a project switch.
 if(t)writes++
 tx.oncomplete=()=>{if(t)writes--;ok()}
 tx.onabort=()=>{if(t)writes--;no(failure||tx.error||Error('保存中断，请重试'))}
 })
}
function popup(title,html,css=''){
 const p=$('#wdPop')
 modalOwner=active;p.className=css
 p.innerHTML='<header><strong>'+h(title)+'</strong>'+btn('dismiss','关闭','',icon('close'))+'</header>'+html
 if(!p.open)p.showModal()
 p.querySelector('.wd-primary,[data-wd=count]')?.focus()
}
function dismiss(){$('#wdPop').close();$('#wdPop').replaceChildren()}
function mount(){
 const dock=document.createElement('section')
 dock.id='wdDock';dock.setAttribute('aria-label','画布对话输入')
 dock.innerHTML='<div id="wdNotice" role="status"></div><div id="wdQuotes"></div><div id="wdAttachments"></div><div class="wd-write"><textarea id="wdInput" rows="1" placeholder="问问豌豆，或描述想生成的图片…" aria-label="输入对话内容"></textarea></div>'+
 '<div class="wd-controls">'+btn('attach','添加图片','',icon('plus'))+'<input id="wdFile" type="file" accept="image/*" multiple hidden><i></i><span id="wdModes"></span>'+btn('catalog','选择对话模型','','选择模型','wd-catalog')+'<small id="wdStatus"></small>'+btn('send','发送','',icon('up'))+'</div>'
 document.body.append(dock)
 window.addEventListener('wandou-canvas-catalog',()=>{if(current()){syncCatalog(current());if($('#wdPop')?.open&&$('#wdPop').classList.contains('wd-model-pop'))modelPanel(current())}})
 dock.insertAdjacentHTML('afterbegin',
  '<div id="wdPeek" hidden><span id="wdPeekText"></span><span id="wdPeekImages"></span></div>'+
  '<section id="wdDrawer" aria-label="底部对话记录" hidden><header>'+
  btn('recent','当前对话')+btn('all','全部历史')+'<span class="wd-spacer"></span>'+
  btn('new','新建对话','',icon('compose'))+btn('export','导出当前对话','',icon('export'))+btn('settings','对话设置','',icon('sliders'))+
  btn('collapse','收起记录','',icon('down'))+'</header>'+
  '<div id="wdDockFeed" tabindex="0" aria-label="底部当前对话"></div>'+
  '<div id="wdDockArchive" hidden><input id="wdDockSearch" placeholder="搜索所有项目的对话" aria-label="底部搜索全部对话"><div id="wdDockList"></div></div></section>')
 $('#wdDock .wd-write').insertAdjacentHTML('beforeend',btn('expand','对话记录','','对话记录'+icon('down'),'wd-reveal'))
 const expand=$('#wdDock .wd-reveal')
 expand.setAttribute('aria-controls','wdDrawer')
 $('#wdPeekText').setAttribute('role','button')
 $('#wdPeekText').tabIndex=0
 $('#wdPeekText').dataset.wd='expand'
 $('#wdPeekText').onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.target.click()}}
 $('#wdDockSearch').oninput=()=>historyList(true)
 $('#wdDock').addEventListener('keydown',e=>{
  e.stopPropagation()
  if(e.key==='Escape'&&prefs.expanded&&!e.isComposing){e.preventDefault();setExpanded(false)}
 })
 $('[data-wd=send]').id='wdSend';$('[data-wd=attach]').id='wdAttach'
 const toggle=$('#assistantToggleButton');$('#wdDock .wd-write').prepend(toggle)
 const panel=$('#assistantPanel')
 const head=$('.assistant-history-toggle')
 head.insertAdjacentHTML('beforebegin',btn('new','新建对话','',icon('compose'),'wd-headbtn')+btn('export','导出对话','',icon('export'),'wd-headbtn')+btn('settings','对话设置','',icon('sliders'),'wd-headbtn'))
 $('[data-wd=new]').id='wdNew';$('[data-wd=export]').id='wdExport';$('[data-wd=settings]').id='wdSettings'
 $('#assistantMessages').insertAdjacentHTML('afterend','<section id="wdFeed" role="log" aria-label="当前对话消息"></section>')
 panel.insertAdjacentHTML('beforeend','<section id="wdHistory" hidden><header><strong>对话历史</strong>'+btn('back','返回对话','',icon('close'))+'</header><input id="wdSearch" placeholder="搜索所有项目的对话" aria-label="搜索所有项目的对话"><div id="wdList"></div></section>')
 head.onclick=e=>{e.stopPropagation();historyPanel($('#wdHistory').hidden)}
 head.setAttribute('aria-controls','wdHistory')
 document.body.insertAdjacentHTML('beforeend','<dialog id="wdPop" aria-label="对话操作"></dialog>')
 $('#assistantChatView').classList.add('wd-integrated')
 document.body.classList.add('wd-canvas')
 const batch=()=>$('#batchImageDialog')?.open
 const batchSync=()=>{
 dock.hidden=!!batch();panel.classList.toggle('wd-batch',!!batch())
 if(batch())historyPanel(false)
 layout()
 }
 new MutationObserver(batchSync).observe($('#batchImageDialog'),{attributes:true,attributeFilter:['open']})
 batchSync()
 window.wdSplitTools()
 for(const feed of [$('#wdFeed'),$('#wdDockFeed')])watchReadingPosition(feed)
 const resize=new ResizeObserver(layout)
 for(const n of [$('.canvas-wrap'),panel,dock])resize.observe(n)
 window.addEventListener('resize',layout);window.addEventListener('wd-tools-layout',layout)
 new MutationObserver(layout).observe($('.app'),{attributes:true,attributeFilter:['class']})
 new MutationObserver(layout).observe(panel,{attributes:true,attributeFilter:['style','class']})
 panel.addEventListener('transitionend',layout)
 window.addEventListener('resize',refit)
 panel.addEventListener('transitionend',refit)
 const input=$('#wdInput')
 input.oninput=()=>{
 const t=current();if(!same(t)){input.value=t?.draft||'';return}
 $('#wdNotice').textContent=''
 t.draft=input.value;resizeInput();state();save(t).catch(error)
 }
 input.onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();request(current()).catch(error)}
 }
 input.onpaste=e=>{const files=[...e.clipboardData.files];if(files.length){e.preventDefault();e.stopPropagation();attach(files,current()).catch(error)}}
 $('#wdFile').onchange=e=>{attach([...e.target.files],current()).catch(error);e.target.value=''}
 dock.ondragover=e=>{e.stopPropagation();e.preventDefault()}
 dock.ondrop=e=>{e.stopPropagation();e.preventDefault();attach([...e.dataTransfer.files],current()).catch(error)}
 $('#wdSearch').oninput=()=>historyList(false)
 $('#wdHistory').onkeydown=e=>{e.stopPropagation();if(e.key==='Escape')historyPanel(false)}
 $('#wdPop').addEventListener('keydown',e=>e.stopPropagation())
 document.addEventListener('click',e=>{
 const button=e.target.closest('[data-wd]')
 if(button){e.preventDefault();act(button).catch(error)}
 const starter=e.target.closest('[data-chat-starter]')
 if(starter){input.value=starter.dataset.chatStarter;input.dispatchEvent(new Event('input'));input.focus()}
 if(e.target===$('#wdPop')){
 const box=e.target.getBoundingClientRect()
 if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dismiss()
 }
 })
 for(const b of document.querySelectorAll('.wd-headbtn'))b.onpointerdown=e=>e.stopPropagation()
 layout()
}
function layout(){
 cancelAnimationFrame(resizeFrame)
 resizeFrame=requestAnimationFrame(()=>{
 const dock=$('#wdDock'),area=$('.canvas-wrap').getBoundingClientRect(),panel=$('#assistantPanel').getBoundingClientRect()
 const left=Math.max(area.left+12,12)
 let right=Math.min(innerWidth-14,area.right-14)
 if(open()&&panel.left>left+266&&panel.top<innerHeight-60)right=Math.min(right,panel.left-16)
 const rail=$('#assistantRailButton')?.getBoundingClientRect()
 if(rail?.width&&rail.left>left+290&&rail.left<right)right=rail.left-8
 const narrow=open()&&panel.left<=left+266&&panel.right>left
 dock.classList.toggle('wd-compact',narrow)
 document.body.classList.toggle('wd-narrow',narrow)
 const width=Math.max(220,Math.min(574,right-left)),x=left+(right-left-width)/2
 const bottom=16
 dock.style.width=width+'px';dock.style.left=x+'px';dock.style.bottom=bottom+'px'
 dock.classList.toggle('wd-small',width<454)
 document.body.style.setProperty('--wd-input-bottom',bottom+dock.offsetHeight+'px')
 const spare=innerHeight-bottom-dock.offsetHeight+$('#wdDrawer').offsetHeight-(narrow?panel.top+218:90)
 const drawerHeight=Math.max(105,Math.min(308,Math.floor(innerHeight*.34),spare))
 dock.style.setProperty('--wd-drawer-height',drawerHeight+'px')
 if(narrow){
 const available=Math.max(154,innerHeight-bottom-dock.offsetHeight-panel.top-14)
 const railHeight=$('#assistantRailButton').offsetHeight
 document.body.style.setProperty('--wd-rail-height',available+'px')
 document.body.style.setProperty('--wd-rail-top',Math.round(panel.top+(Math.min(panel.height,available)-railHeight)/2)+'px')
 }
 })
}
let lastFocus,refitTimer
function remember(id){
 lastFocus={id,t:current(),x:view.x,y:view.y,z:view.zoom}
}
function refit(){
 clearTimeout(refitTimer)
 refitTimer=setTimeout(()=>{
 const a=lastFocus
 if(!a||!same(a.t)||view.x!==a.x||view.y!==a.y||view.zoom!==a.z||$('#batchImageDialog').open)return
 if(wdLocateChatGroup(a.id))remember(a.id)
 },120)
}
function resizeInput(){
 const n=$('#wdInput')
 n.style.height='auto';n.style.height=Math.max(32,Math.min(104,n.scrollHeight+1))+'px'
}
// A draft can remember an id, but only the most recent published catalog may enable it.
const catalog=()=>window.WandouCanvasPricing?.publishedTextModels?.()||[]

const pricing=window.WandouCanvasPricing
const account=()=>pricing.accountToken?.()
const textChoice=t=>catalog().find(m=>m.id===(t.textModel||assistantModelSelect?.value))||(!t.textModel&&catalog()[0])
const imageOptions=()=>ASSISTANT_IMAGE_MODELS.map(m=>({...m,quote:pricing.memberOrder({type:'generator',model:m.id,resolution:'1K'})})).filter(m=>m.quote)
function selectedImage(t){
 const id=t.imageModel||matchedImageModelForChat(textChoice(t)?.id)?.id
 const options=imageOptions()
 return options.find(m=>m.id===id)||(!t.imageModel&&options[0])
}
function syncCatalog(t){
 const button=$('#wdDock .wd-catalog'),photo=t.mode==='photo'
 const chosen=photo?selectedImage(t)?.label:textChoice(t)?.name
 const text=chosen||'选择模型'
 button.title=button.ariaLabel=(photo?'生图':'对话')+'模型 · '+text
 button.innerHTML='<span>'+h(text)+'</span>'+icon('down')
 button.hidden=t.mode==='video'
}
function modelPanel(t){
 const photo=t.mode==='photo'
 const list=photo?imageOptions():catalog()
 const currentId=photo?selectedImage(t)?.id:textChoice(t)?.id
 popup(photo?'选择生图模型':'选择对话模型','<div class="wd-choices">'+(list.length?list.map(m=>{
  const name=photo?m.label:m.name
  return btn(photo?'imageModel':'textModel',name,m.id,h(name)+(m.id===currentId?' ✓':''),m.id===currentId?'wd-on':'')
 }).join(''):'<p>'+(pricing.isMember()?'后台暂未提供可选模型。':'请先登录会员。')+'</p>')+'</div>','wd-model-pop')
}
function msg(role,text,images=[],job){return {id:uid(),role,text,images,time:Date.now(),job}}
const refsOf=async ids=>Promise.all(ids.map(async id=>{
 const m=await asset(id)
 return {url:await urlOf(m.file),width:m.width,height:m.height}
}))
const sameQuote=(a,b)=>a&&b&&['model','spec','account','version','price'].every(k=>a[k]===b[k])
let confirmation=null
function offerImages(t,plan){
 const selected=selectedImage(t)
 if(!selected)return info(pricing.isMember()?'请选择已上架的生图模型。':'请先登录会员。')
 const {quote,label}=selected
 const review=t.messages.find(m=>m.review)
 if(review){
   popup('先核对原单','<p>上一次生成仍待核实。请先查询原单，避免再次扣豆。</p><footer>'+btn('dismiss','返回')+btn('recover','查询原单',review.id,'查询原单','wd-primary')+'</footer>')
   return
 }
 confirmation={id:t.id,draft:t.draft,quote,refs:[...t.attachments,...quotedImages(t)].join(),label}
 popup('这次生成几张图？','<p>'+h((plan.redraw?'沿用原提示词重画 · ':plan.change?'另起底框 · ':'')+(plan.prompt.slice(0,130)||'使用参考图构图'))+'</p><p>系列 '+(plan.change?nextSeries(t):seriesFor(t)).no+' · '+h(label)+' · '+h(quote.spec.toUpperCase())+'</p><footer>'+[1,2].map(n=>btn('count',n+' 张',n,n+' 张 · '+n*quote.price+' 豆')).join('')+'</footer>')
}
function acceptImage(t,count){
 const offer=confirmation;confirmation=null
 dismiss()
 if(![1,2].includes(count)||!offer||!same(t)||offer.id!==t.id||offer.draft!==t.draft||offer.refs!==[...t.attachments,...quotedImages(t)].join()||!sameQuote(offer.quote,selectedImage(t)?.quote))return info('内容、账号或报价已变化，请重新确认。')
 return send(t,count,offer)
}
function memberImage(url){
 const parts=/^data:(image\/(?:png|webp|jpeg|jpg|gif|avif|bmp));base64,([A-Za-z0-9+/=]+)$/i.exec(url)
 if(!parts)throw Error('原图格式无法读取，请保留原订单。')
 const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(parts[2]):Uint8Array.from(atob(parts[2]),c=>c.charCodeAt(0))
 return new Blob([bytes],{type:parts[1]})
}
async function memberAnswer(t,model,q,ids,context,control){
 const {signal}=control
 const history=context.prior.filter(m=>!m.review&&!m.failed)
 const extra=ids.length||t.messages.at(-1)?.references?.length?[]:history.findLast(m=>m.images?.length)?.images.slice(0,4)||[]
 const refs=await refsOf(ids.length?ids:extra)
 const policy=await selectedAssistantSkillRules()
 const creative=selectedAssistantCreativeSkillRules()
 const system=['你是豌豆工作站的创作助手。用中文讨论创意、画面和提示词。只回复文字，不调用工具，不代用户发送生成请求。',policy,creative].filter(Boolean).join('\n')
 const header='[[WANDOU_CHAT_V1:'+JSON.stringify({model:model.id})+']]\n'
 const user='用户：'+q
 const prior=history.map(m=>(m.role==='用户'?'用户':'助手')+'：'+m.text)
 const prompt=header+[context.summary,...prior,user].filter(Boolean).join('\n\n')
 if(prompt.length>12000)throw Error('上下文太长，请在对话设置中压缩上下文，或精简本轮文字。')
 signal.throwIfAborted()
 if(!same(t)||control.owner!==account()||model.id!==textChoice(t)?.id)throw Error('会员或模型已切换，未提交。')
 const raw=await pricing.callText({prompt,system,references:refs,signal})
 const match=/\n?\[\[WANDOU_USAGE:(\{[^\n]+\})\]\]\s*$/.exec(raw)
 let usage=null
 if(match)try{usage=JSON.parse(match[1])}catch{}
 // An answer, including markup from a model, is untrusted text. Never dispatch it.
 const text=String(raw).slice(0,match?.index??raw.length).replace(/<wandou_generate>([\s\S]*?)<\/wandou_generate>/gi,(_,s)=>{
    try{const spec=JSON.parse(s);return typeof spec?.prompt==='string'?'\n建议提示词\n'+spec.prompt:''}catch{return ''}
 }).trim()
 if(!text)throw Error('对话模型未返回可显示内容，请核对原单。')
 const response=msg('豌豆',text)
 if(usage?.model===model.id&&Number.isSafeInteger(usage.beans)&&usage.beans>=0)response.beans=usage.beans
 return response
}
window.wandouChatIsBusy=()=>work.size>0||uploads.size>0||locating.size>0||writes>0

function state(){
 const t=current(),run=work.has(active),read=uploads.has(active)
 const action=$('#wdSend')
 action.disabled=!run&&(!t||read||(!t.draft.trim()&&!t.attachments.length&&!t.quotes?.length&&t.mode!=='video'))
 if(action.dataset.wd!==(run?'stop':'send')){
  action.dataset.wd=run?'stop':'send'
  action.title=action.ariaLabel=run?'停止生成':'发送'
  action.innerHTML=run?'<span class="wd-stop-square"></span>':icon('up')
 }
 $('#wdStatus').textContent=read?'正在读图…':run?'正在处理…':(t?.series?'系列 '+t.series.no:'')
}
function composer(){
 const t=current()
 $('#wdInput').value=t.draft
 $('#wdInput').placeholder=t.mode==='photo'?'描述要生成的画面，按回车选择张数…':t.mode==='video'?'当前暂无视频模型':'问问豌豆，或描述想生成的图片…'
 $('#wdModes').innerHTML=[['chat','对话'],['photo','生图'],['video','视频']].map(([k,v])=>btn('mode',v,k,icon(k)+v,t.mode===k?'wd-on':'')).join('')
 $('#wdAttachments').innerHTML=t.attachments.map(id=>'<span class="wd-thumb">'+tile(id)+btn('detach','移除图片',id,icon('close'),'wd-delete')+'</span>').join('')
 syncCatalog(t);showQuotes(t);hydrate($('#wdAttachments'));resizeInput();state()
}
const lazy=new IntersectionObserver(list=>{for(const entry of list)if(entry.isIntersecting){const n=entry.target;lazy.unobserve(n);asset(n.dataset.wdImg).then(m=>{n.src=m.mini;n.alt=m.name}).catch(()=>n.alt='图片读取失败')}},{rootMargin:'300px'})
function hydrate(root){for(const m of root.querySelectorAll('img[data-wd-img]'))lazy.observe(m)}
const tile=id=>btn('light','点击放大',id,'<img data-wd-img="'+h(id)+'" alt="查看图片">','wd-tile')
// Keep each reader at the end only when it was already following new messages.
const stickToLatest=new WeakMap()
function watchReadingPosition(el){
 stickToLatest.set(el,true)
 el.addEventListener('scroll',()=>{
 if(el.clientHeight)stickToLatest.set(el,el.scrollHeight-el.scrollTop-el.clientHeight<3)
 },{passive:true})
 new ResizeObserver(()=>{
 if(el.clientHeight&&stickToLatest.get(el))el.scrollTop=el.scrollHeight
 }).observe(el)
}
function setExpanded(on,store=true){
 prefs.expanded=on
 $('#wdDrawer').hidden=!on
 const b=$('.wd-reveal')
 b.hidden=on;b.setAttribute('aria-expanded',String(on))
 showBottomHistory(false)
 feed(false,store);layout()
 if(store)save(null,[],true).catch(error)
 if(!on&&store)$('#wdInput').focus()
 requestAnimationFrame(()=>refit())
}
function showBottomHistory(on){
 $('#wdDockArchive').hidden=!on;$('#wdDockFeed').hidden=on
 for(const [k,yes] of [['recent',!on],['all',on]]){
 const b=$('#wdDrawer [data-wd='+k+']')
 b.classList.toggle('wd-on',yes);b.setAttribute('aria-pressed',String(yes))
 }
 if(on){$('#wdDockSearch').value='';historyList(true);$('#wdDockSearch').focus();refreshHistory().catch(error)}
 else $('#wdDockFeed').scrollTop=$('#wdDockFeed').scrollHeight
}
function feed(older=false,bottomOnly=false){
 const t=current(),n=$('#wdFeed'),start=Math.max(0,t.messages.length-limit)
 const bottom=$('#wdDockFeed'),peek=$('#wdPeek'),last=t.messages.at(-1)
 if(bottomOnly){
 for(const img of $('#wdDock').querySelectorAll('img[data-wd-img]'))lazy.unobserve(img)
 }else lazy.disconnect()
 $('#assistantChatView').classList.toggle('wd-has-msg',!!t.messages.length)
 const html=(start?btn('older','查看更早的 '+start+' 条记录','','','wd-link'):'')+t.messages.slice(start).map(m=>{
 const user=m.role==='用户'
 return '<article class="wd-msg '+(user?'user':'')+'"><div class="wd-by">'+(user?'我':'豌豆')+' · '+h(new Date(m.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}))+'</div><div class="wd-copy">'+h(m.text)+'</div>'+
 (m.images.length?'<div class="wd-tiles">'+m.images.map(tile).join('')+'</div>':'')+
 (Number.isSafeInteger(m.beans)?'<small class="wd-by">本次 '+m.beans+' 豆</small>':'')+
 (m.review&&!work.has(t.id)?btn('recover','查询原单',m.id,'查询原单','wd-link'):'')+
 (m.job?btn('locate',m.job.saved?'定位画布节点':'加入当前画布',m.id,icon('nodes')+(m.job.saved?'定位画布节点':'加入当前画布'),'wd-link'):'')+'</article>'
 }).join('')+(work.has(t.id)?'<div class="wd-wait">处理中…</div>':'')
 for(const target of bottomOnly?[bottom]:[n,bottom]){
 const shift=target.scrollHeight-target.scrollTop
 const visible=target===n||prefs.expanded
 target.innerHTML=visible?html||'<p class="wd-empty">发送第一条消息后，这里会显示当前对话。</p>':''
 if(!visible)continue
 if(!older)stickToLatest.set(target,true)
 hydrate(target);target.scrollTop=target.scrollHeight-(older?shift:0)
 }
 peek.hidden=!!prefs.expanded||!last
 $('#wdPeekText').textContent=last?(last.role==='用户'?'我':last.role)+' · '+last.text.slice(0,140):''
 $('#wdPeekImages').innerHTML=peek.hidden?'':last.images.slice(0,2).map(tile).join('')
 hydrate(peek);hydrate($('#wdAttachments'));hydrate($('#wdQuotes'))
 if($('#wdQuoteChoices'))hydrate($('#wdQuoteChoices'))
 if(!$('#wdDockArchive').hidden)historyList(true)
 if(!bottomOnly&&!$('#wdHistory').hidden)historyList(false)
}
function historyList(lower=false){
 const query=$(lower?'#wdDockSearch':'#wdSearch').value.trim().toLowerCase()
 const list=[...threads.values()].sort((a,b)=>b.time-a.time).filter(t=>!query||[label(t),t.title,...t.messages.map(m=>m.text)].some(s=>s.toLowerCase().includes(query)))
 $(lower?'#wdDockList':'#wdList').innerHTML=list.map(historyEntry).join('')||'<p>没有找到相关对话</p>'
}
function historyPanel(on){
 $('#wdHistory').hidden=!on;$('.assistant-history-toggle').setAttribute('aria-expanded',String(on))
 if(on){$('#wdSearch').value='';historyList();$('#wdSearch').focus();refreshHistory().catch(error)}
}
function label(t){return (t.folderId===scope()?.folderId&&projects.find(p=>p.id===t.projectId)?.name)||t.name||'旧项目'}
function projectOf(t){return {name:label(t)}}
function create(p){
 const t={id:uid(),key:p.key,folderId:p.folderId,projectId:p.projectId,title:'新对话',draft:'',mode:'chat',messages:[],attachments:[],time:Date.now()}
 t.name=label(t);threads.set(t.id,t);return t
}
// Import only the prior assistant's own namespace. Keep its records intact.
// Old media references are read on demand. A history search does not decode originals.
async function importPriorDialogs(){
 const prefix=canvasStoragePrefix+'aiCanvasAssistantV1:'
 const known=new Set([...threads.values()].map(t=>t.legacyKey))
 for(const k of Object.keys(localStorage).filter(key=>key.startsWith(prefix))){
  const suffix=k.slice(prefix.length)
  const match=/^([^:]+):([^:]+)(:history)?$/.exec(suffix)
  if(!match)continue
  const [,folderId,projectId,history]=match,key=canvasStorageKey+':'+folderId+':'+projectId
  let value
  try{value=JSON.parse(localStorage.getItem(k))}catch{continue}
  if(!Array.isArray(value)||!value.length)continue
  const rows=history?value:[{messages:value,id:'current'}]
  for(const [index,row] of rows.entries()){
   const legacyKey=suffix+':'+(row?.id||index)
   if(known.has(legacyKey)||!Array.isArray(row?.messages))continue
   const media=[],messages=[]
   const time=Date.parse(row.date)||Date.now()-index
   for(const old of row.messages){
    if(!['user','assistant'].includes(old?.role)||typeof old.text!=='string')continue
    const m=msg(old.role==='user'?'用户':'豌豆',old.text)
    m.time=time
    if(old.status==='cancelled'||old.status==='error')m.failed=true
    if(Array.isArray(old.images))for(const url of old.images.slice(0,6)){
     if(typeof url!=='string'||!/^indexed-media:|^data:image\/(?:png|webp|jpeg|jpg|gif|avif|bmp);base64,/i.test(url))continue
     const id=uid()
     media.push({id,legacy:url,name:'历史图片-'+(media.length+1)})
     m.images.push(id)
    }
    messages.push(m)
   }
   if(!messages.length)continue
   const t=create({key,folderId,projectId})
   Object.assign(t,{time,legacyKey,messages,title:String(row.title||messages.find(m=>m.role==='用户')?.text||'图片对话').slice(0,60)})
   try{await save(t,media)}catch(e){threads.delete(t.id);throw e}
   known.add(legacyKey)
   if(!history&&!prefs.last[key])prefs.last[key]=t.id
  }
 }
}
async function refreshHistory(){
 for(const t of await get('threads')){
  if(t.id!==active&&!work.has(t.id)&&!uploads.has(t.id)&&!writes)threads.set(t.id,t)
 }
 if(!$('#wdHistory').hidden)historyList()
 if(!$('#wdDockArchive').hidden)historyList(true)
}
async function choose(t){
 if(scope()?.key!==t.key)return
 if(!wdShowThread(t.id))return
 projectKey=t.key;active=t.id;prefs.last[t.key]=active;t.name=label(t);limit=38
 historyPanel(false);composer();setExpanded(!!prefs.expanded,false)
 $('#wdInput').disabled=false;$('#wdDock').inert=false;$('#wdDock').dataset.ready='true'
 await save(t.revision?null:t,[],true)
 for(const m of t.messages.filter(m=>m.job&&!m.job.saved))if(same(t))await insert(t,m)
 if(same(t))resumeReview(t)
}
async function sync(){
 const p=scope()
 if(!p||selecting||projectKey===p.key)return
 selecting=true
 try{await choose(threads.get(prefs.last[p.key])||create(p))}finally{selecting=false}
}


async function attach(files,t){
 if(!files.length||!same(t))return
 const q=(uploads.get(t.id)||Promise.resolve()).catch(()=>{}).then(async()=>{
 const list=[]
 if(t.attachments.length+files.length>6)throw Error('最多添加 6 张图片，文字对话最多 4 张。已选图片保留。')
 for(const f of files){
 if(!f.type.startsWith('image/'))throw Error('请选择图片文件。')
 try{list.push(await mediaFrom(f,f.name))}catch{throw Error('这张图片无法读取，请重新选择。')}
 }
 const ids=list.map(m=>m.id);t.attachments.push(...ids)
 try{await save(t,list)}catch(e){t.attachments=t.attachments.filter(id=>!ids.includes(id));throw e}
 if(same(t))composer()
 })
 uploads.set(t.id,q);state()
 try{await q}finally{if(uploads.get(t.id)===q)uploads.delete(t.id);state()}
}
async function insert(t,m){
 if(!same(t)||locating.has(m.id))return
 locating.add(m.id)
 try{
 const toUrls=ids=>Promise.all(ids.map(async id=>urlOf((await asset(id)).file)))
 const refs=await toUrls(m.job.refs),outputs=await toUrls(m.images)
 if(!same(t))return
 const r=await wdInsertChatGroup({projectId:t.projectId,folderId:t.folderId,projectKey:t.key,threadId:t.id,turnId:m.id,model:m.job.model,resolution:m.job.resolution,seriesId:m.job.seriesId,seriesNo:m.job.seriesNo,rootTurn:m.job.rootTurn,prompt:m.job.prompt,refs,outputs})
 if(r&&r.saved){m.job.saved=true;if(same(t))remember(m.id);await save(t)}
 else if(same(t))info('图片已保存在对话里，画布尚未写入。可点「加入当前画布」。')
 }catch(e){error(e)}
 finally{locating.delete(m.id);if(same(t))feed()}
}
function compress(t,send=false,daily=false){
 const plan=compactText(t)
 popup(daily?'今天是否压缩上下文？':'压缩当前对话', '<p>保留最近 4 条完整消息，用需求摘录代替早期上下文。历史、节点和导出均保留。可在对话设置中恢复。</p><p>'+h(plan.end?plan.text:'记录较短，暂时无需压缩。')+'</p><footer>'+btn(send?'continue':'dismiss',send?'保留原文并发送':'暂不压缩')+(plan.end?btn(send?'compressSend':'compress','使用摘录','','','wd-primary'):'')+'</footer>')
}
function settings(t){
 popup('对话设置','<p>当前对话共 '+t.messages.length+' 条。仅本机保存，原始消息可随时导出。</p><label><input type="checkbox" id="wdDaily" '+(prefs.daily?'checked':'')+'> 每天 10 点后首次打开时询问压缩</label><p>上下文达到 6,000 字时，发送前也会询问。</p>'+(t.summary?'<p>'+h(t.summary.text)+'</p>'+btn('restore','恢复完整上下文'):'')+'<footer>'+btn('preview','查看压缩预览')+btn('dismiss','完成','','','wd-primary')+'</footer>')
 $('#wdPop header').insertAdjacentHTML('afterend','<label class="wd-theme-row">主题<select id="wdTheme" aria-label="主题"><option value="light">浅色</option><option value="dark">深色</option></select></label>')
 $('#wdTheme').value=window.WandouTheme.get()
 $('#wdTheme').onchange=e=>writeGlobalTheme(e.target.value)
 for(const control of [assistantSkillSelect,assistantCreativeSkillSelect]){
   if(!control)continue
   const row=document.createElement('label')
   row.className='wd-theme-row'
   row.textContent=control.ariaLabel||'创作技能'
   const menu=document.createElement('select')
   for(const opt of control.options)menu.add(new Option(opt.text,opt.value))
   menu.value=control.value
   menu.onchange=()=>{control.value=menu.value;control.dispatchEvent(new Event('change'))}
   row.append(menu);$('#wdPop footer').before(row)
 }
 $('#wdDaily').onchange=e=>{prefs.daily=e.target.checked;save(null,[],true).catch(error)}
}
async function request(t,check=true){
 if(!same(t)||work.has(t.id)||uploads.has(t.id)||$('#wdPop').open)return
 const plan=turnPlan(t),{type:task,change}=plan
 if(plan.issue)return info(plan.issue)
 const max=task==='photo'?6:4
 if(task!=='video'&&new Set([...t.attachments,...quotedImages(t)]).size>max)return info((task==='photo'?'生图':'文字对话')+'最多使用 '+max+' 张图片，含引用图片。请移除多余图片。')
 if(change&&!change.rest)return startSeries(t)
 if(task==='video'){popup('暂无视频模型','<p>当前未接入视频服务，没有提交任务。输入和参考图已保留。</p>'+btn('dismiss','知道了','','','wd-primary'));return}
 if(!t.draft.trim()&&!t.attachments.length&&!t.quotes?.length)return
 const ctx=contextFor(t)
 if(check&&ctx.chars+t.draft.length+quotedText(t).length>=6000&&ctx.prior.length>=6){compress(t,true);return}
 if(!pricing.isMember()||!account())return info('请先登录会员。')
 if(task==='photo')return offerImages(t,plan)
 if(!textChoice(t))return modelPanel(t)
 return send(t,0)
}
// Persist the exact original order before sending it. A crash cannot turn recovery into another purchase.
async function holdOrder(t,control,request,job){
 if(!same(t)||control.owner!==account()||!request)throw Error('账号或项目已切换，未提交。')
 const note=msg('豌豆','正在生成图片…')
 note.review={request,account:control.owner,job}
 t.messages.push(note)
 control.review=note
 try{await save(t);control.signal.throwIfAborted()}
 catch(e){t.messages=t.messages.filter(m=>m!==note);control.review=null;throw e}
 if(!same(t)||control.owner!==account())return false
}
async function storeImage(t,note,result,previous){
 const recipe=note.review.job
 const file=memberImage(result.url)
 const media=await mediaFrom(file,'豌豆-'+note.review.request+'.'+file.type.slice(6))
 const before=structuredClone(note)
 const prev=previous&&structuredClone(previous)
 const answer=previous||note
 const index=t.messages.indexOf(note)
 if(previous)t.messages.splice(index,1)
 else {answer.job=recipe;delete answer.review}
 answer.images.push(media.id)
 answer.beans=(answer.beans||0)+result.spent
 answer.text='系列 '+recipe.seriesNo+' · 已生成 '+answer.images.length+' 张图片，点击可放大。'
 try{await save(t,[media])}
 catch(e){
  if(previous){Object.assign(previous,prev);t.messages.splice(index,0,note)}
  else {delete note.job;Object.assign(note,before)}
  throw e
 }
 return answer
}
function setReview(note,e){
 if(e.memberOrderReleased){note.text='本次生成已退豆。';note.failed=true;delete note.review}
 else if(e.memberOrderNeedsReview===false){note.text=e.message||'本次生成未提交。';note.failed=true;delete note.review}
 else if(note.review)note.text='订单待核实，请先查询原单。'+note.review.request
}
function resumeReview(t){
 // One read-only lookup after reopening, never an automatic retry of generation.
 if(!same(t)||!account()||work.has(t.id))return
 const note=t.messages.find(m=>m.review?.account===account()&&reopened.has(m.review.request))
 if(note&&reopened.delete(note.review.request))recoverTurn(t,note.id,true).catch(error)
}
async function recoverTurn(t,id,automatic=false){
 if(!automatic&&$('#wdPop').open)dismiss()
 const note=t.messages.find(m=>m.id===id)
 if(work.has(t.id)||!same(t)||!note?.review)return
 if(account()!==note.review.account)return info('请先登录原下单会员。')
 const ctl=new AbortController()
 work.set(t.id,ctl)
 try{
  state()
  const result=await pricing.recover(note.review.request)
  const answer=await storeImage(t,note,result)
  if(same(t))await insert(t,answer)
 }catch(e){
  setReview(note,e)
  await save(t)
  if(same(t))info(e.message||'暂未取回原图。')
 }finally{
  work.delete(t.id)
  if(same(t)){state();feed()}
  pricing.refresh()
 }
}
async function send(t,n,offer){
 if(!same(t)||work.has(t.id)||uploads.has(t.id))return
 const context=contextFor(t),plan=turnPlan(t),quote=quotedText(t)
 const inputIds=[...new Set([...t.attachments,...quotedImages(t)])]
 const ids=inputIds.length?inputIds:plan.reuse||[]
 if(plan.issue||ids.length>(n?6:4)||!!n!==(plan.type==='photo'))return info(plan.issue||'输入内容已更改，请重新确认。')
 const q=plan.prompt||(n?'参考图构图':ids.length?'分析图片':'回顾引用的内容')
 const shown=plan.change||plan.redraw?t.draft.trim():q
 const model=n?null:textChoice(t)
 const control=new AbortController()
 control.owner=account()
 if(!control.owner||(!n&&!model)||(n&&!sameQuote(offer?.quote,selectedImage(t)?.quote)))return info('会员账号或报价已变，请重新确认。')
 const prompt=q+(quote?'\n\n'+quote:'')
 if(prompt.length>(n?4096:11500))return info('当前内容过长，请精简文字或减少引用。')
 const before=structuredClone(t),turn=msg('用户',shown+(quote?'\n\n'+quote:''),ids)
 const series=plan.change?nextSeries(t):n?seriesFor(t):t.series
 if(series)t.series=series
 if(quote)turn.references=t.quotes
 work.set(t.id,control)
 t.messages.push(turn);if(t.messages.length===1)t.title=shown.slice(0,36)
 t.time=Date.now();t.draft='';t.attachments=[];t.quotes=[]
 state()
 let answer
 try{
  try{await save(t)}catch(e){if(!before.series)delete t.series;Object.assign(t,before);throw e}
  if(same(t)){if(!prefs.expanded)setAssistantOpen(true);historyPanel(false);showBottomHistory(false);composer();feed()}
  if(n){
   const references=await refsOf(ids),{quote:price}=offer
   const job={prompt,refs:ids,rootTurn:plan.redraw,saved:false,seriesId:series.id,seriesNo:series.no,model:price.model,resolution:price.spec.toUpperCase()}
   for(let i=0;i<n;i++){
    control.signal.throwIfAborted()
    if(!same(t)||control.owner!==account())throw Error('已切换账号或对话，未继续生成。')
    control.review=null;control.dispatched=false
    const node={type:'generator',model:job.model,resolution:job.resolution,prompt,references,imageOutputFormat:'png',count:1,
       _reserveMemberOrder:request=>holdOrder(t,control,request,{...job,rootTurn:answer?.id||job.rootTurn}),
       _onMemberDispatch:()=>{control.dispatched=true}}
    const result=await pricing.generate(price,node,control.signal)
    if(!control.review)throw Error('没有找到原订单，请先核对账单。')
    // A paid response that arrived after Stop still belongs to this exact conversation.
    answer=await storeImage(t,control.review,result,answer)
    control.review=null
   }
  }else {
   answer=await memberAnswer(t,model,prompt,ids,context,control)
   t.messages.push(answer);await save(t)
  }
 }catch(e){
  if(t.messages.includes(turn)){
   const note=control.review
   if(note?.review&&(e.memberOrderNeedsReview||control.dispatched)){
    setReview(note,e)
   }else{
    if(note)t.messages=t.messages.filter(m=>m!==note)
    const fail=msg('豌豆',e.name==='AbortError'?'已停止后续请求。':e.message||'未完成本次处理，请核对原订单。')
    fail.failed=true;t.messages.push(fail)
   }
   await save(t)
  }
  if(e.name!=='AbortError'&&same(t))error(e)
 }finally{
  try{if(answer?.job&&same(t))await insert(t,answer)}
  finally{
   work.delete(t.id)
   if(same(t)){state();feed();if(!$('#wdPop').open)$('#wdInput').focus()}
   pricing.refresh()
  }
 }
}
async function act(button){
 const {wd:k,id}=button.dataset,t=current()
 if(!t)return
 if(k==='dismiss'){dismiss();return}
 if(button.closest('#wdPop')&&modalOwner!==active){dismiss();return}
 if(!same(t))return
 switch(k){
 case 'catalog':modelPanel(t);break
 case 'imageModel':t.imageModel=id;dismiss();syncCatalog(t);return save(t)
 case 'textModel':{
  if(!catalog().some(m=>m.id===id))return modelPanel(t)
  const old=t.textModel;t.textModel=id
  try{await save(t)}catch(err){t.textModel=old;throw err}
  if(same(t)){dismiss();syncCatalog(t);$('#wdInput').focus()}
  break
 }
 case 'expand':setExpanded(true);break
 case 'collapse':setExpanded(false);break
 case 'all':showBottomHistory(true);break
 case 'recent':showBottomHistory(false);break
 case 'reference':previewQuote(threads.get(id),t);break
 case 'unquote':{
 const previous=t.quotes||[]
 t.quotes=previous.filter(item=>item.id!==id)
 composer()
 try{await save(t)}catch(e){t.quotes=previous;if(same(t))composer();throw e}
 break
 }
 case 'attach':$('#wdFile').click();break
 case 'detach':t.attachments=t.attachments.filter(x=>x!==id);composer();return save(t)
 case 'mode':t.mode=id;composer();$('#wdInput').focus();if(id==='video')await request(t);return save(t)
 case 'send':return request(t)
 case 'count':return acceptImage(t,Number(id))
 case 'recover':return recoverTurn(t,id)
 case 'stop':work.get(t.id)?.abort();break
 case 'older':limit+=44;feed(true);break
 case 'locate':{
 if(prefs.expanded&&innerHeight<740)setExpanded(false)
 if(open()&&$('#assistantPanel').getBoundingClientRect().left-$('.canvas-wrap').getBoundingClientRect().left<300)setAssistantOpen(false)
 if(wdLocateChatGroup(id)){remember(id);return}
 const m=t.messages.find(m=>m.id===id)
 if(m?.job){m.job.saved=false;await insert(t,m)}
 break
 }
 case 'light':{
 if(button.closest('#wdQuoteChoices'))return enlargeQuotedImage(t,id)
 const m=await asset(id)
 if(!same(t))return
 const url=URL.createObjectURL(m.file)
 popup(m.name,'<img src="'+url+'" id="wdLarge" alt="原图"><footer><small>'+m.width+' × '+m.height+'</small>'+btn('download','保存原图',id,'','wd-primary')+'</footer>','wd-lightbox')
 $('#wdPop').addEventListener('close',()=>URL.revokeObjectURL(url),{once:true})
 break
 }
 case 'download':{const m=await asset(id);download(m.file,m.name);break}
 case 'new':if(!selecting)await choose(create(scope()));break
 case 'pick':{
 if(selecting)return
 const other=threads.get(id)
 if(!other)return
 selecting=true
 try{
 if(t.key!==other.key){
 if(!projects.some(p=>p.id===other.projectId)||scope()?.folderId!==other.folderId){info('原项目已不在当前文件夹，保留的对话可以导出。');historyPanel(false);offerExport(other);return}
 await switchProject(other.projectId)
 }
 if(scope()?.key===other.key)await choose(other)
 else info('项目没有切换成功，请稍后重试。')
 }finally{selecting=false;if(same(current())){$('#wdInput').disabled=false;$('#wdDock').inert=false;$('#wdDock').dataset.ready='true'}}
 break
 }
 case 'back':historyPanel(false);break
 case 'export':if(!t.messages.length)info('这条对话还没有消息。');else offerExport(t);break
 case 'format':{
 const entry=threads.get($('#wdPop').dataset.export)
 dismiss();if(entry)await exportFile(entry,id)
 break
 }
 case 'settings':settings(t);break
 case 'preview':compress(t);break
 case 'restore':delete t.summary;dismiss();await save(t);info('已恢复全文');break
 case 'compressSend':case 'compress':t.summary=compactText(t);dismiss();await save(t);if(k==='compressSend')return request(t,false);info('已使用摘录，原文保留。');break
 case 'continue':dismiss();return request(t,false)
 }
}
function offerExport(t){
 popup('导出当前对话','<p>'+h(t.title)+' · '+t.messages.length+' 条消息</p>'+[['md','Markdown · 含图'],['docx','Word · 含图'],['txt','纯文本 · 图片名称']].map(([id,title])=>btn('format',title,id,icon('export')+title,'wd-option')).join(''))
 $('#wdPop').dataset.export=t.id
}
async function boot(){
 if(!document.body.classList.contains('v3-canvas')||document.body.dataset.canvasReady==='error')return
 if(!scope()||!$('.assistant-history-toggle')||!$('.test-canvas-toolbar')||!$('.batch-mode-bar')){setTimeout(()=>boot().catch(error),80);return}
 db=await database();prefs=await get('settings','main')||{id:'main',daily:true,last:{}}
 for(const t of await get('threads')){
 for(const m of t.messages)if(m.review){reopened.add(m.review.request);setReview(m,{})}
 threads.set(t.id,t)
 }
 const migrationError=await importPriorDialogs().catch(e=>e)
 mount()
 if(migrationError)error(migrationError)
 window.addEventListener('wandou-canvas-catalog',()=>resumeReview(current()))
 const lock=on=>{
 $('#wdInput').disabled=on
 $('#wdDock').inert=on
 $('#wdDock').dataset.ready=String(!on)
 }
 window.addEventListener('wd-project-leaving',()=>{lock(true);dismiss()})
 window.addEventListener('wd-project-entered',()=>{
 if(selecting)return
 sync().catch(error).finally(()=>lock(!same(current())))
 })
 await sync()
 const now=new Date(),day=now.toLocaleDateString('zh-CN')
 if(prefs.daily&&prefs.day!==day&&now.getHours()>=10&&current()?.messages.length){prefs.day=day;await save(null,[],true);compress(current(),false,true)}
 new MutationObserver(()=>sync().catch(error)).observe($('#projectList')||$('.sidebar'),{childList:true,subtree:true})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync().catch(error)})
 window.addEventListener('beforeunload',e=>{if(writes||uploads.size||work.size){e.preventDefault();e.returnValue=true}})
}
window.addEventListener('DOMContentLoaded',()=>boot().catch(error),{once:true})
;
})();
