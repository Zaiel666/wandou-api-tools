'use strict';
// Only called by the two trusted canvas pages. No credentials or caller-controlled
// endpoints, file paths or order numbers cross this boundary.
const fs=require('node:fs/promises'), path=require('node:path');
const {randomUUID,createHash,webcrypto}=require('node:crypto');
const digest=b=>createHash('sha256').update(b).digest('hex');
const max=64*1024*1024;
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
  const {account,version,model,price,spec,prompt,aspectRatio='1:1',references=[],outputFormat='png'}=input||{};
  const allowedKeys=new Set(['account','version','model','price','spec','prompt','aspectRatio','references','outputFormat']);
  if(!input||!Object.keys(input).every(k=>allowedKeys.has(k))||!Number.isSafeInteger(price)||price<1||
     !Number.isSafeInteger(version)||version<0||!['gemini-nano-banana-3','gpt-image-2.6-flare','gpt-image-2.6-sunburst'].includes(model)||
     (spec==='8k'&&model!=='gemini-nano-banana-3')||
     !['png','svg','psd','gif'].includes(outputFormat)||
     typeof spec!=='string'||!['1k','2k','4k','8k'].includes(spec)||typeof account!=='string'||
     !/^[a-zA-Z0-9_-]{1,100}$/.test(account)||typeof prompt!=='string'||!prompt.trim()||prompt.length>4096||
     !Array.isArray(references)||references.length>6||references.some(r=>typeof r!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r)))
    return {error:'请检查会员报价、参考图和提示词，未提交。'};
  const request=randomUUID();
  const post=async(action,data)=>{
    const res=await send('/api/v3/canvas/'+action,{method:'POST',credentials:'include',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(action==='generate'?195000:25000),
      headers:{'content-type':'application/json','x-wandou-client':'account-lab','x-wandou-account':account,'idempotency-key':request},
      body:JSON.stringify(data)});
    if(!res.ok){
      await res.body?.cancel().catch(()=>{});
      if([400,401,402,403,409,429].includes(res.status)&&action==='generate')return {rejected:true,status:res.status};
      throw Object.assign(Error(),{stop:res.status<500&&res.status!==408});
    }
    const result=await json(res);
    if(result.request!==request||result.reserved!==price)throw Object.assign(Error(),{stop:true});
    return result;
  };
  const checking=s=>s.checking===price&&s.held===price&&s.spent===0&&s.released===0;
  const settled=s=>s.spent===price&&s.held===0&&s.checking===0&&s.released===0;
  let base,submitted=false,saved=false,paid=false,needsStatus=false;
  try{
    const dir=path.join(root(),'会员交付',digest(account).slice(0,24));
    for(const d of [path.dirname(dir),dir]){
      await fs.mkdir(d,{recursive:true});
      const stat=await fs.lstat(d);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error();
    }
    base=path.join(dir,request);
    await write(base+'.order',Buffer.from(JSON.stringify({request,model,spec,price,version})));
    submitted=true;
    needsStatus=true;
    const order=await post('generate',{model,spec,prompt,price,version,aspectRatio:String(aspectRatio||'1:1'),references,outputFormat});
    if(order.rejected)return {request,error:order.status===401?'请重新登录会员。':order.status===409?'请核对余额、登录账户及最新价格。':'会员生成暂不可用，请稍后查看。'};
    if(order.released===price)return {request,released:price,error:'生成失败，已退回 '+price+' 豆。'};
    if(!order.sealed||!checking(order))throw Error();
    const bytes=Buffer.from(order.sealed.ciphertext,'base64');
    if(bytes.length<=16||bytes.length>max+16)throw Error();
    const proof={saved:true,sha256:await write(base+'.wdimg',bytes)};
    saved=true;
    // Only recover the existing order. Never post generation again.
    let grant;
    try{
      grant=await post('confirm',proof);
      if(!grant.delivery)throw Error();
    }catch(error){
      if(error.stop)throw error;
      // A timeout can occur on either side of settlement. Only a verified
      // response for this exact order permits one more confirmation.
      needsStatus=false;
      let status;
      try{status=await post('status',{})}
      catch(first){
        if(first.stop)throw first;
        status=await post('status',{});
      }
      if(status.released===price)return {request,released:price,error:'已退回 '+price+' 豆。'};
      paid=settled(status);
      if(!paid&&!checking(status))throw Error();
      const file=base+'.wdimg';
      saved=false;
      const stat=await fs.lstat(file);
      if(!stat.isFile()||stat.size!==bytes.length||digest(await fs.readFile(file))!==proof.sha256)throw Error();
      saved=true;
      needsStatus=true;
      grant=await post('confirm',proof);
    }
    if(!settled(grant))throw Error();
    paid=true;
    const {key,iv,mime}=grant.delivery;
    if(!['image/png','image/jpeg','image/webp','image/svg+xml','image/gif','application/vnd.wandou.layers+json'].includes(mime))throw Error();
    const secret=await webcrypto.subtle.importKey('raw',Buffer.from(key,'base64'),'AES-GCM',false,['decrypt']);
    const original=Buffer.from(await webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'base64')},secret,bytes));
    if(mime==='application/vnd.wandou.layers+json'){
      const parsed=JSON.parse(original.toString('utf8'));
      const layerFiles=Array.isArray(parsed?.layerFiles)?parsed.layerFiles:[];
      if(!layerFiles.length)throw Error();
      return {request,spent:price,mediaType:'image',outputFormat:'psd',fromApi:true,layerFiles,url:layerFiles[0]?.dataUrl||''};
    }
    const outFmt=mime==='image/svg+xml'?'svg':mime==='image/gif'?'gif':'png';
    return {request,spent:price,mediaType:'image',outputFormat:outFmt,fromApi:true,url:'data:'+mime+';base64,'+original.toString('base64')};
  }catch{
    if(!submitted)return {error:'本地保存位置不可用，未提交。'};
    if(!paid&&needsStatus)try{
      const state=await post('status',{});
      if(state.released===price)return {request,released:price,error:'已退回 '+price+' 豆。'};
      paid=settled(state);
    }catch{}
    const message=paid?'已扣 '+price+' 豆，请用交付文件恢复。':'订单结果待核实，请先查原单，未重新生成。';
    return {request,error:message+(saved?' 已保留 '+request+'.wdimg':' 订单号 '+request)};
  }
 };
};
