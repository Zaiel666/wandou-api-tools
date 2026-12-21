(() => {
  'use strict';
  const {$,all,workspace,notify,on,args,controls,listen,choice,show,range,uploader,picture,canvas,copy}=window.WandouCreative;
  const field=$('#raw-prompt-input'), modal=$('#history-modal'), slider=$('input[type=range]');
  const modes=all('[data-mode]'), models=controls('selectPolishModel'), targets=controls('selectTargetModel');
  const values=['en','zh','neg'], output=id=>$('#'+id+'-prompt-output'), nameOf=b=>args(b)[0];
  let mode='polish', model='GPT', target=nameOf(targets[0]), image='', running=false, request=null, focus, revision=0;
  const catalog=window.WandouDrawingCatalog, engineChoice=$('#target-engine');
  const preference='wandou.workspace.prompt.model.v3';
  let saved={};
  try {saved=JSON.parse(localStorage.getItem(preference)||'{}')||{};} catch {}
  function remember() {
    try {localStorage.setItem(preference,JSON.stringify({model,target,engine:engineChoice.value}));} catch {}
  }
  function engines(selected=''){
    const ids=catalog.promptTargets('text').filter(id=>id.toLowerCase().startsWith(model.toLowerCase()+'-'));
    engineChoice.replaceChildren(new Option(model+' 自动选择',''),...ids.map(id=>new Option(id,id)));
    if(selected&&catalog.textEngine(selected)&&selected.toLowerCase().startsWith(model.toLowerCase()+'-')&&!ids.includes(selected)){
      engineChoice.add(new Option(selected+' · 待同步',selected));
    }
    engineChoice.value=selected;
    if(engineChoice.selectedIndex<0)engineChoice.selectedIndex=0;
  }
  // The existing cards describe prompt syntax, not live availability. Only
  // draft against known IDs. The actual provider is checked on submission.
  const imageIds=new Map([['Nano Banana 3','gemini-nano-banana-3'],['Seedream 5.5','seedream-5.5'],['Image 2.6 Flare','gpt-image-2.6-flare']]);
  for(const b of targets)if(imageIds.has(nameOf(b)))b.dataset.imageTarget=imageIds.get(nameOf(b));
  const currentClass=targets[0].className, idleClass=targets[1].className;
  function refreshImages() {
    for(const id of catalog.promptTargets('image')){
      if(targets.some(b=>b.dataset.imageTarget===id))continue;
      const name=id==='gpt-image-2.6-sunburst'?'Image 2.6 Sunburst':id;
      const btn=targets[1].cloneNode(true);
      btn.dataset.imageTarget=id;btn.dataset.proto="selectTargetModel(this, '"+name+"')";
      btn.className=idleClass;btn.setAttribute('aria-pressed','false');
      btn.firstElementChild.textContent=name;btn.lastElementChild.textContent='自然语言';
      targets[0].parentElement.append(btn);targets.push(btn);
    }
  }
  function selectImage(btn) {
    target=nameOf(btn);
    for(const item of targets){
      item.className=item===btn?currentClass:idleClass;
      item.setAttribute('aria-pressed',String(item===btn));
    }
  }
  refreshImages();
  selectImage(targets.find(b=>nameOf(b)===saved.target)||targets[0]);
  const initialModel=Math.max(0,models.findIndex(b=>nameOf(b)===saved.model));
  model=nameOf(models[initialModel]);
  if(initialModel)[models[0].className,models[initialModel].className]=[models[initialModel].className,models[0].className];
  engines(saved.engine);
  window.addEventListener('storage',e=>{
    if(e.key===catalog.promptKey+'image')refreshImages();
    if(e.key===catalog.promptKey+'text')engines(engineChoice.value);
  });
  const key='wandou.workspace.prompt.history.v3';
  let history=[];
  try {history=JSON.parse(localStorage.getItem(key)||'[]').filter(item=>item&&typeof item.en==='string'&&typeof item.zh==='string').slice(0,3);} catch {}
  function display(data={}) {
    values.forEach(id=>output(id).textContent=data[id]||'');
    $('#out-model-name').textContent=data.target||target;
    engineChoice.options[0].textContent=data.engine?'自动 · '+data.engine:model+' 自动选择';
    $('#prompt-status').textContent=data.engine?'已生成':'待输入';
  }
  function changed() {revision++; display();}
  function fill(value){ field.value=value; changed(); field.focus(); }
  function preview() {
    if (mode!=='weight' || !field.value.trim()) return;
    const source=field.value.trim(), weight=(+slider.value/100).toFixed(2);
    const result=target==='Midjourney'?source+'::'+weight:target==='Image 2.6 Flare'?'('+source+':'+weight+')':source;
    const lang=/[\u3400-\u9fff]/.test(source)?'zh':'en';
    display({[lang]:result});
    $('#prompt-status').textContent='本机语法预览';
  }
  choice(modes,b=>{
    mode=b.dataset.mode;
    show($('#input-text-box'),mode!=='reverse');
    show($('#input-reverse-box'),mode==='reverse');
    changed(); preview();
  });
  choice(models,b=>{
    if(model===nameOf(b))return;
    model=nameOf(b);engines();remember();changed();preview();
  },initialModel);
  listen(engineChoice,()=>{remember();changed();preview();},'change');
  listen(targets[0].parentElement,(_,e)=>{
    const b=e.target.closest('.pm-model');
    if(!b||!targets.includes(b)||nameOf(b)===target)return;
    selectImage(b);remember();changed();preview();
  });
  display();
  range(slider,$('#weight-val'),v=>(v/100).toFixed(2),()=>{changed(); preview();});
  listen(field,()=>{changed();preview();},'input');
  on('fillDemoPrompt',()=>{fill(field.dataset.example); preview();});
  on('clearInput',()=>fill(''));
  on('appendTag',b=>{
    if (mode==='reverse') modes[0].click();
    const text=field.value.trim(), tag=nameOf(b);
    if(text.includes(tag)) return;
    if(text.length+tag.length>4999) throw Error('提示词过长');
    fill(text?text+'，'+tag:tag); preview();
  });
  on('copyPrompt',b=>copy(output(nameOf(b)).innerText));
  listen($('#send-to-canvas'),async (_,e)=>{
    e.preventDefault();
    const text=output('en').innerText.trim() || output('zh').innerText.trim() || (mode!=='reverse'?field.value.trim():'');
    if(!text) throw Error('请先填写或生成提示词');
    if(!await workspace.sendPrompt(text)) notify('未发送到画布，请重试或复制提示词');
  });
  const upload=$('#reverse-upload');
  uploader(upload,'image/png,image/jpeg,image/webp',async (file,current)=>{
    const bitmap=await picture(file);
    try {
      if(!current()) return;
      const scale=Math.min(1,1536/Math.max(bitmap.width,bitmap.height));
      const c=canvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));
      const ctx=c.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);
      image=c.toDataURL('image/jpeg',.88);
      const img=$('#reverse-preview-img');
      img.src=image; img.hidden=false; $('span',upload).hidden=true;
      $('#reverse-features').textContent=file.name+' · '+bitmap.width+' × '+bitmap.height;
      changed();
    } finally {bitmap.close();}
  });
  listen(upload,(_,e)=>{ if(e.key==='Enter'||e.key===' ') upload.click(); },'keydown');
  on('setReverseSample',()=>notify('原稿未附这张示例，请点击左侧上传自己的参考图'));
  function historyPanel(visible) {
    if(visible) focus=document.activeElement;
    show(modal,visible);
    if(visible) $('button',modal).focus(); else focus?.focus();
  }
  function drawHistory() {
    $('#history-count').textContent='最近 '+history.length+' 条';
    controls('restoreHistory').slice(0,2).forEach((b,i)=>{
      const item=history[i];
      b.textContent=item?item.zh.slice(0,27)+' · '+item.model:'暂无记录';
      b.disabled=!item;
      b.hidden=i>0&&!item;
    });
    all('[data-history-entry]').forEach((row,i)=>{
      const item=history[i];
      row.hidden=!item;
      if(!item) return;
      const [engine,title,time]=all('span',row);
      engine.textContent=item.model;
      title.textContent=item.zh.slice(0,19);
      time.textContent=new Date(item.at).toLocaleDateString();
      $('p',row).textContent=item.zh.slice(0,120);
    });
  }
  on('toggleHistoryModal',b=>historyPanel(b.dataset.proto.includes('true')));
  listen(modal,(b,e)=>{if(e.target===b) historyPanel(false);});
  listen(document,(_,e)=>{if(e.key==='Escape'&&!modal.hidden) historyPanel(false);},'keydown');
  on('restoreHistory',b=>{
    const item=history[Number(b.dataset.proto.match(/\d+/)[0])];
    if(!item) return;
    modes[0].click();models.find(b=>nameOf(b)===item.model)?.click();targets.find(b=>nameOf(b)===item.target)?.click();
    engines(item.engine);remember();
    slider.value=item.weight||125; slider.dispatchEvent(new Event('input'));
    field.value=item.raw||item.zh;
    display(item);
    if (!modal.hidden) historyPanel(false);
  });
  function credentials(){
    const valid=[];
    for(const id of ['aiCanvasApi','ai-tools-api-config']){
      try{ const c=JSON.parse(localStorage.getItem(id)); if(c) valid.push(c); }catch{}
    }
    const latest=valid.sort((a,b)=>String(b.savedAt||'').localeCompare(String(a.savedAt||'')))[0];
    return ['channel1','channel2'].map((id,i)=>{
      const channel=latest?.channels?.[id];
      const url=channel?.gateway?.url||latest?.url;
      if(url&&!/^https:\/\/www\.zayapi\.top(?::443)?(?:\/|$)/i.test(url))return {token:'',number:i+1};
      const key=channel?(channel.provider==='openai'?'':channel.gateway?.key):latest?.[i?'key2':'key'];
      return {token:typeof key==='string'?key.trim():'',number:i+1};
    }).filter(({token},i,all)=>token&&all.findIndex(x=>x.token===token)===i);
  }
  async function remote(token,payload) {
    const api=parent.wandouDesktopApi, id='text-'+crypto.randomUUID();
    request=id;
    let timer;
    try{
      const reply=await Promise.race([
        api.fetch('https://www.zayapi.top/v1/'+(payload?'chat/completions':'models'),{
          method:payload?'POST':'GET',
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:payload?{kind:'text',value:JSON.stringify(payload)}:null
        },id),
        new Promise((_,reject)=>{timer=setTimeout(()=>{api.cancel?.(id); reject(Error());},payload?90000:15000);})
      ]).catch(()=>null);
      if(!reply) throw Error(payload?'请求中断，结果未知。未重新提交，请先核对渠道用量':'无法连接模型列表，请检查网络或渠道');
      if(!(reply.status>=200&&reply.status<300)) throw Error('渠道返回 HTTP '+reply.status+'，未自动重发');
      const bytes=Uint8Array.from(atob(reply.bodyBase64),c=>c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } finally {clearTimeout(timer);request=null;}
  }
  async function generate() {
    if(running) return;
    const raw=mode==='reverse'?'':field.value.trim(),version=revision;
    if(mode==='reverse'?!image:!raw) throw Error(mode==='reverse'?'请先上传参考图':'请先输入灵感描述');
    const profiles=credentials(),selected=engineChoice.value;
    if(!profiles.length || !parent.wandouDesktopApi?.fetch) throw Error('请先在桌面端设置老客户指定网址的 API 密钥。当前可编辑、复制和发送到画布');
    running=true;
    const actions=[...controls('runPolish'),...controls('runReverse')];
    actions.forEach(b=>b.disabled=true);
    try {
      $('#prompt-status').textContent='读取可用模型…';
      let engine,token,number,listError;
      for(const profile of profiles){
        let list;
        try{list=await remote(profile.token);}catch(error){listError=error;}
        if(version!==revision)return;
        if(!list)continue;
        const names=(Array.isArray(list.data)?list.data:[]).map(m=>m?.id).filter(n=>catalog.textEngine(n)&&n.toLowerCase().startsWith(model.toLowerCase()+'-'));
        engine=selected?names.find(n=>n===selected):names.find(n=>/^(gpt-4o(-mini)?|gemini-2\.5-flash|claude-3-5-sonnet)$/i.test(n))||names[0];
        if(engine){({token,number}=profile);break;}
      }
      if(!engine)throw listError||Error('渠道未提供可用的 '+(selected||model)+' 文本模型');
      if(!parent.confirm('使用渠道 '+number+' 的 '+engine+' 处理'+(image&&mode==='reverse'?'参考图':'提示词')+'？渠道可能收费，费用以服务商为准。')) return;
      const instructions='为 '+target+' 写一条可直接用于生图的提示词。主体权重 '+$('#weight-val').textContent+'，不支持权重语法的模型用自然语言突出主体。只返回 JSON，字段 en 英文提示词、zh 同义中文提示词、neg 英文负向提示词。';
      const content=mode==='reverse'?[{type:'text',text:instructions+'分析图片中的主体、材质、光线、构图和镜头。'},{type:'image_url',image_url:{url:image}}]:instructions+'\n创作描述：'+raw;
      $('#prompt-status').textContent='生成中…';
      const response=await remote(token,{model:engine,messages:[{role:'user',content}]});
      const answer=response.choices?.[0]?.message?.content||'';
      let out;
      try {out=JSON.parse(answer.slice(answer.indexOf('{'),answer.lastIndexOf('}')+1));} catch {}
      if(!out || !values.every(id=>typeof out[id]==='string')||!out.en.trim()||!out.zh.trim()) throw Error('模型未返回完整双语结果，未自动重试，请先核对用量');
      if(version!==revision) throw Error('输入已变更，未用旧结果覆盖新内容，请先核对本次用量');
      const item={en:out.en,zh:out.zh,neg:out.neg,at:Date.now(),raw,engine,target,model,weight:slider.value};
      display(item);history=[item,...history].slice(0,3);drawHistory();
      try{localStorage.setItem(key,JSON.stringify(history));}catch{notify('本次结果仍可用，历史记录未写入本地');}
    }finally{
      running=false;actions.forEach(b=>b.disabled=false);
      if($('#prompt-status').textContent.endsWith('…')) $('#prompt-status').textContent='未生成';
    }
  }
  on('runPolish',generate);on('runReverse',generate);
  listen(field,(_,e)=>{if(e.ctrlKey && e.key==='Enter'){e.preventDefault();return generate();}},'keydown');
  window.addEventListener('pagehide',()=>{if(request) parent.wandouDesktopApi?.cancel?.(request);});
  modal.hidden=true;
  drawHistory();
})();
