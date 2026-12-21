'use strict';
// Data from NanoBanana Trending Prompts © 2026 MeiGen.ai, selected fields only.
// https://github.com/jau123/nanobanana-trending-prompts (CC BY 4.0)
// https://creativecommons.org/licenses/by/4.0/
// Only fetch the independent public JSON. Never enumerate the website or fetch the images here.
const fs = require('node:fs').promises;
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const DATA = 'https://raw.githubusercontent.com/jau123/nanobanana-trending-prompts/main/prompts/prompts.json';
const MAX = 12 * 1024 * 1024;
const checksum = entries => createHash('sha256').update(JSON.stringify(entries)).digest('hex');
const cleanTag = str => typeof str === 'string' && /^(?:W\/)?"[!\x23-\x7e]{1,180}"$/.test(str) ? str : '';
const day = ms => new Date(ms).toDateString();
const text = (s,cap) => typeof s === 'string' && s.length <= cap && !!s.trim();

function normalize(list) {
  if (!Array.isArray(list) || !list.length || list.length > 10000) throw Error('rows');
  const ids = new Set();
  return list.map(row => {
    const {id,prompt,author,author_name,model,categories,date,likes,image}=row;
    if (typeof id !== 'string' || !/^\d{8,24}$/.test(id) || ids.has(id)
      || !text(author,32) || !/^\w+$/.test(author) || !text(author_name,200)
      || !text(prompt,65536) || !text(model,80)
      || !Array.isArray(categories) || categories.length>32 || !categories.every(c=>text(c,100))
      || !text(date,10) || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !Number.isSafeInteger(likes) || likes<0) throw Error('entry');
    ids.add(id);
    const ok = typeof image==='string' &&
      image.startsWith('https://images.meigen.ai/tweets/'+id+'/') &&
      /^https:\/\/images\.meigen\.ai\/tweets\/\d+\/\d{1,3}\.(?:jpg|png|jpeg|webp)$/.test(image);
    return {id,prompt,author,author_name,model,categories,date,likes,
      source_url:'https://x.com/'+author+'/status/'+id,image:ok?image:''};
  });
}

async function parseBody(response) {
  if(response.status!==200 || Number(response.headers.get('content-length'))>MAX){
    await response.body?.cancel();
    throw Error('status');
  }
  let bytes=0;
  const pieces=[];
  for await(const piece of response.body) {
    bytes+=piece.byteLength;
    if(bytes>MAX)throw Error('size');
    pieces.push(piece);
  }
  const raw=new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(pieces));
  return normalize(JSON.parse(raw));
}

module.exports=function createLibrary({previewRoot,offline=false,now=Date.now,request=globalThis.fetch}) {
  const file=path.join(previewRoot,'meigen-trending-v1.json');
  let cache,loading,pending,timer,controller,closed=false,last=-Infinity,retry=0,failures=0;
  async function load() {
    try{
      const st=await fs.lstat(file);
      if(!st.isFile()||st.size>MAX)return;
      const data=JSON.parse(await fs.readFile(file,'utf8'));
      if(data.schema!==1 || !Number.isSafeInteger(data.syncedAt) || data.syncedAt<=0)return;
      const entries=normalize(data.entries);
      if(data.digest!==checksum(entries))return;
      cache={entries,digest:data.digest,etag:cleanTag(data.etag),syncedAt:data.syncedAt};
    }catch{/* A missing or interrupted cache triggers an ordinary first sync. */}
  }
  async function read(){
    await (loading ||= load());
    return {entries:cache?.entries || [],syncedAt:cache?.syncedAt || 0};
  }
  async function store(data){
    const encoded=JSON.stringify({schema:1,...data});
    if(Buffer.byteLength(encoded)>MAX)throw Error('size');
    await fs.mkdir(previewRoot,{recursive:true});
    const tmp=file+'.'+randomUUID()+'.tmp';
    try{
      await fs.writeFile(tmp,encoded,{encoding:'utf8',flag:'wx',mode:0o600});
      if(closed)throw Error('closed');
      await fs.rename(tmp,file);
      cache=data;
    }catch(e){await fs.unlink(tmp).catch(()=>{});throw e}
  }
  async function check(force) {
    await read();
    const time=now();
    if(offline||closed)return;
    if(time>=last && time-last<60000)return;
    if(!force && ((cache && day(cache.syncedAt)===day(time)) || (time>=last && time<retry)))return;
    last=time;
    controller=new AbortController();
    const watchdog=setTimeout(()=>controller?.abort(),30000);
    try{
      const headers={Accept:'application/json'};
      if(cache?.etag)headers['If-None-Match']=cache.etag;
      const res=await request(DATA,{headers,signal:controller.signal,redirect:'error',credentials:'omit',cache:'no-store'});
      if(res.status===304 && cache?.etag)await store({...cache,syncedAt:now()});
      else {
        const entries=await parseBody(res);
        await store({entries,digest:checksum(entries),etag:cleanTag(res.headers.get('etag')),syncedAt:now()});
      }
      failures=retry=0;
    }catch{
      retry=now()+Math.min(60,Math.pow(2,Math.min(failures++,6)))*60000;
    }finally{clearTimeout(watchdog);controller=null}
  }
  function sync(force=true){
    return pending ||= check(force).then(read).finally(()=>{pending=null});
  }
  function start(){
    if(closed||offline||timer)return;
    const tick=()=>{void sync(false)};
    timer=setInterval(tick,60000);
    timer.unref();
    tick();
  }
  function stop(){
    closed=true;
    clearInterval(timer);
    controller?.abort();
  }
  return {start,read,sync,stop};
};
