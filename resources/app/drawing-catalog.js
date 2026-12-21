(function(root){
  'use strict';
  const vendors=[
    ['Google',/google|gemini|imagen|nano[-_. ]?banana|bananer/i],
    ['OpenAI',/openai|gpt[-_. ]?image|chatgpt|dall[-_. ]?e/i],
    ['字节跳动',/bytedance|seedream|doubao|volcengine/i],
    ['xAI',/\bxai\b|grok/i],['Black Forest Labs',/black forest|\bflux/i],
    ['Ideogram',/ideogram/i],['Recraft',/recraft/i],['阿里巴巴',/alibaba|qwen|wanx/i]
  ];
  const numeric=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
  function vendor(id,owner){
    return vendors.find(([,pattern])=>pattern.test(id))?.[0] ||
      vendors.find(([,pattern])=>pattern.test(owner||''))?.[0] || owner || '其他';
  }
  function compare(a,b,ownerOf){
    const av=vendor(a,ownerOf(a)),bv=vendor(b,ownerOf(b));
    const priority=v=>{const i=vendors.findIndex(([name])=>name===v);return i<0?vendors.length:i};
    return priority(av)-priority(bv)||numeric.compare(av,bv)||numeric.compare(a,b);
  }
  function describe(item){
    const id=typeof item==='string'?item:item?.id||item?.name;
    if(typeof id!=='string'||!id.trim())return null;
    const fields=item?.output_modalities || item?.architecture?.output_modalities || item?.modalities?.output || [];
    const endpoints=item?.supported_endpoint_types || [];
    const image=(Array.isArray(fields)&&fields.some(x=>/^image$/i.test(x))) ||
      (Array.isArray(endpoints)&&endpoints.some(x=>/^image(?:[-_](?:generation|generations|edits))?$/i.test(x))) ||
      /^image[-_]generation$/i.test(item?.type||item?.task||'');
    return {id:id.trim(),image,owner:String(item?.owned_by||item?.provider||'').slice(0,100)};
  }
  async function read(endpoint,readPage){
    const entries=new Map(),visited=new Set();
    const first=new URL(endpoint);
    let next=first;
    while(next){
      if(visited.has(next.href))throw Error('模型目录分页重复');
      visited.add(next.href);
      const payload=await readPage(next.href);
      const items=payload?.data || payload?.models;
      if(!Array.isArray(items))throw Error('渠道未返回模型目录');
      items.map(describe).filter(Boolean).forEach(record=>entries.set(record.id,record));
      next=null;
      if(payload.nextPageToken || payload.has_more){
        const cursor=payload.nextPageToken || payload.last_id || items.at(-1)?.id;
        if(!cursor)throw Error('模型目录缺少下一页游标');
        next=new URL(first);next.searchParams.set(payload.nextPageToken?'pageToken':'after',cursor);
      }else if(typeof payload.next==='string' && payload.next){
        next=new URL(payload.next,first);
        if(next.origin!==first.origin || next.pathname!==first.pathname || next.username || next.password)throw Error('无效的模型目录分页地址');
      }
    }
    return [...entries.values()];
  }
  const directories = new Map();
  function directoryKey(url, channel) {
    try {
      const address = new URL(url);
      return 'wandouDrawingDirectory:' + channel + ':' + address.origin + address.pathname;
    } catch { return ''; }
  }
  function remember(url, records, channel) {
    const key = directoryKey(url, channel);
    const map = new Map(records.map(record => [record.id,record]));
    directories.set(key,map);
    try { localStorage.setItem(key,JSON.stringify([...map.values()])); } catch {}
  }
  function directory(url,channel) {
    const key = directoryKey(url,channel);
    if (!directories.has(key)) {
      let records = [];
      try { records = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
      directories.set(key,new Map((Array.isArray(records) ? records : []).filter(r=>r?.id).map(r=>[r.id,r])));
    }
    return directories.get(key);
  }
  const lookup=(url,id,channel)=>directory(url,channel).get(id);
  const ids=(url,channel)=>Array.from(directory(url,channel).keys());
  // Offline selection only. These IDs match the administrator's catalog, but
  // never enter the channel's callable lists or grant generation privileges.
  const draftImages=Object.freeze(['gemini-nano-banana-3','gpt-image-2.6-flare','gpt-image-2.6-sunburst','seedream-5.5']);
  const draftText=Object.freeze([
    'gpt-6.1-sol','gpt-6.2-astra','gpt-6.2-sol','gpt-6.3-astra',
    'claude-fable-5','claude-opus-4-6','claude-opus-5','claude-opus-5-5',
    'gemini-3.1-flash-lite','gemini-3.1-pro-preview','gemini-3.8-flash','gemini-4-argon'
  ]);
  const promptKey='wandou.workspace.model-targets.v3.';
  function validPromptId(id) {
    return typeof id==='string' && /^(?:[a-z0-9._-]+\/)?(?:gpt|chatgpt|gemini|claude|nano|imagen|seedream|grok|dall|flux|doubao|recraft|ideogram|qwen|wanx|bananer)[a-z0-9._-]{0,90}$/i.test(id);
  }
  function textEngine(id){
    return validPromptId(id)&&/^(?:gpt|claude|gemini)-/i.test(id)&&!/image|tts|speech|audio|realtime|embed|banana|video|veo|preview-tools|codex|research|moderation|transcrib/i.test(id);
  }
  function promptIds(type,list) {
    return [...new Set(list.filter(type==='text'?textEngine:validPromptId))].slice(0,256);
  }
  function rememberTargets(type,models){
    try{
      const key=promptKey+type,value=JSON.stringify(promptIds(type,models));
      if(localStorage.getItem(key)!==value)localStorage.setItem(key,value);
    }catch{}
  }
  function promptTargets(type){
    const defaults=type==='text'?draftText:draftImages;
    try{
      const stored=JSON.parse(localStorage.getItem(promptKey+type)||'[]');
      if(Array.isArray(stored))return [...new Set([...defaults,...promptIds(type,stored)])];
    }catch{}
    return defaults;
  }
  root.WandouDrawingCatalog={compare,vendor,read,remember,lookup,ids,draftImages,draftText,promptKey,rememberTargets,promptTargets,textEngine};
})(globalThis);
