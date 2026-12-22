'use strict';
// Only called by the two trusted canvas pages. No credentials or caller-controlled
// endpoints, file paths or order numbers cross this boundary.
const fs=require('node:fs/promises'), path=require('node:path');
const {randomUUID,createHash,webcrypto}=require('node:crypto');
const digest=b=>createHash('sha256').update(b).digest('hex');
const max=12*1024*1024;
async function write(file,bytes){
 const handle=await fs.open(file,'wx',0o600);
 try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
 const hash=digest(bytes);
 if(digest(await fs.readFile(file))!==hash)throw Error('write verification failed');
 return hash;
}
async function json(res){
 if(!res.headers.get('content-type')?.startsWith('application/json'))throw Error();
 const reader=res.body.getReader(),parts=[];let n=0;
 try{for(;;){
   const {done,value}=await reader.read();if(done)break;
   n+=value.byteLength;if(n>max*4/3+65536){await reader.cancel();throw Error()}
   parts.push(value);
 }}finally{reader.releaseLock()}
 return JSON.parse(Buffer.concat(parts,n).toString('utf8'));
}
module.exports=function create({send,root}){
 return async function run(input){
  const {account,version,model,price,spec,prompt,aspectRatio='1:1',references=[]}=input||{};
  const allowedKeys=new Set(['account','version','model','price','spec','prompt','aspectRatio','references']);
  if(!input||!Object.keys(input).every(k=>allowedKeys.has(k))||!Number.isSafeInteger(price)||price<1||
     !Number.isSafeInteger(version)||version<0||!['gemini-nano-banana-3','gpt-image-2.6-flare','gpt-image-2.6-sunburst'].includes(model)||
     (spec==='8k'&&model!=='gemini-nano-banana-3')||
     typeof spec!=='string'||!['1k','2k','4k','8k'].includes(spec)||typeof account!=='string'||
     !/^[a-zA-Z0-9_-]{1,100}$/.test(account)||typeof prompt!=='string'||!prompt.trim()||prompt.length>4096||
     !Array.isArray(references)||references.length>6||references.some(r=>typeof r!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r)))
    return {error:'请检查会员报价、参考图和提示词，未提交。'};
  const request=randomUUID();
  const post=async(action,data)=>{
    const res=await send('/api/v3/canvas/'+action,{method:'POST',credentials:'include',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(action==='generate'?195000:15000),
      headers:{'content-type':'application/json','x-wandou-client':'account-lab','x-wandou-account':account,'idempotency-key':request},
      body:JSON.stringify(data)});
    const result=await json(res);
    if(!res.ok){
      if([400,401,403,409,429].includes(res.status)&&action==='generate')return {rejected:true,status:res.status};
      throw Error();
    }
    if(result.request!==request||result.reserved!==price)throw Error();
    return result;
  };
  let base,submitted=false,saved=false,paid=false;
  try{
    const dir=path.join(root(),'会员交付',digest(account).slice(0,24));
    for(const d of [path.dirname(dir),dir]){
      await fs.mkdir(d,{recursive:true});
      const stat=await fs.lstat(d);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error();
    }
    base=path.join(dir,request);
    await write(base+'.order',Buffer.from(JSON.stringify({request,model,spec,price,version})));
    submitted=true;
    const order=await post('generate',{model,spec,prompt,price,version,aspectRatio:String(aspectRatio||'1:1'),references});
    if(order.rejected)return {request,error:order.status===401?'请重新登录会员。':order.status===409?'请核对余额、登录账户及最新价格。':'会员生成暂不可用，请稍后查看。'};
    if(order.released===price)return {request,released:price,error:'生成失败，已退回 '+price+' 豆。'};
    if(!order.sealed||order.held!==price)throw Error();
    const bytes=Buffer.from(order.sealed.ciphertext,'base64');
    if(bytes.length<=16||bytes.length>max+16)throw Error();
    const proof={saved:true,sha256:await write(base+'.wdimg',bytes)};
    saved=true;
    // Only recover the existing order. Never post generation again.
    let grant;
    try{grant=await post('confirm',proof)}
    catch{
      const status=await post('status',{});
      if(status.spent!==price)throw Error();
      paid=true;
      grant=await post('confirm',proof);
    }
    if(grant.spent!==price)throw Error();
    paid=true;
    const {key,iv,mime}=grant.delivery;
    if(!['image/png','image/jpeg','image/webp'].includes(mime))throw Error();
    const secret=await webcrypto.subtle.importKey('raw',Buffer.from(key,'base64'),'AES-GCM',false,['decrypt']);
    const original=Buffer.from(await webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64')},secret,bytes));
    return {request,spent:price,mediaType:'image',fromApi:true,url:'data:'+mime+';base64,'+original.toString('base64')};
  }catch{
    if(!submitted)return {error:'本地保存位置不可用，未提交。'};
    if(!paid)try{
      const state=await post('status',{});
      if(state.released===price)return {request,released:price,error:'已退回 '+price+' 豆。'};
      paid=state.spent===price;
    }catch{}
    const message=paid?'已扣 '+price+' 豆，请用交付文件恢复。':'订单结果待核实，请先查原单，未重新生成。';
    return {request,error:message+(saved?' 已保留 '+request+'.wdimg':' 订单号 '+request)};
  }
 };
};
