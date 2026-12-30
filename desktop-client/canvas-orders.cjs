'use strict';
// Only trusted canvas pages. New order IDs are minted here. Recovery can only
// address a stored order for the authenticated member, never start a generation.
const fs=require('node:fs/promises'), path=require('node:path');
const {randomUUID,createHash,webcrypto}=require('node:crypto');
const digest=b=>createHash('sha256').update(b).digest('hex');
const max=64*1024*1024;
const dispatchTimeout=270000;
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
const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const validAccount=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
async function directory(root,account,create){
 const parent=path.join(root,'会员交付'),dir=path.join(parent,digest(account).slice(0,24));
 for(const d of [parent,dir]){
   if(create)await fs.mkdir(d,{recursive:true});
   const stat=await fs.lstat(d);
   if(!stat.isDirectory()||stat.isSymbolicLink())throw Error();
 }
 return dir;
}
async function readStored(file,limit){
 const stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||!stat.size||stat.size>limit)throw Error();
 const fh=await fs.open(file,'r');
 try{
   const now=await fh.stat();
   if(!now.isFile()||now.ino!==stat.ino||now.dev!==stat.dev||now.size!==stat.size)throw Error();
   const bytes=await fh.readFile();
   if(bytes.length!==stat.size)throw Error();
   return bytes;
 }finally{await fh.close()}
}
async function deliver(request,price,grant,bytes){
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
}
module.exports=function create({send,root}){
 const slots=new Map(), recovering=new Map(), dispatching=new Set();
 const invalid={error:'原订单信息无效，未提交。'};
 return async function run(input){
  if(!validAccount(input?.account))return invalid;
  const {account,version,model,spec,prompt,aspectRatio='1:1',references=[],outputFormat='png',options}=input;
  let {price}=input;
  if(Object.hasOwn(input,'prepare')){
    if(input.prepare!==true||Object.keys(input).length!==2)return invalid;
    for(const [id,s] of slots)if(s.expires<Date.now())slots.delete(id);
    if(slots.size>=256)return {error:'本地排队任务过多，请稍后再试。'};
    try{
      const ticket=randomUUID(),dir=await directory(root(),account,true);
      // This marker is created before the project can remember the ID. With no
      // .order file a crash here is distinguishable from a missing delivery.
      await write(path.join(dir,ticket+'.prepared'),Buffer.from(ticket));
      slots.set(ticket,{account,dir,expires:Date.now()+300000});
      return {ticket};
    }catch{return {error:'本地订单编号保存失败，未提交。'}}
  }
  const lookup=Object.hasOwn(input,'recover');
  if(lookup&&(!validId(input.recover)||Object.keys(input).length!==2))return invalid;
  const allowedKeys=new Set(['account','version','model','price','spec','prompt','aspectRatio','references','outputFormat','options','ticket']);
  if(!lookup&&(!Object.keys(input).every(k=>allowedKeys.has(k))||!Number.isSafeInteger(price)||price<1||
     !Number.isSafeInteger(version)||version<0||!['gemini-nano-banana-3','gpt-image-2.6-flare','gpt-image-2.6-sunburst','seedream-5.5'].includes(model)||
     (options!==undefined&&(!model.startsWith('gpt-image-2.6-')||!options||typeof options!=='object'||Array.isArray(options)||
       !Object.entries(options).every(([k,v])=>['size','quality','complexity','frame_count','frame_duration_ms','background'].includes(k)&&
          (Number.isSafeInteger(v)||typeof v==='string'&&v.length<=20))))||
     typeof aspectRatio!=='string'||!/^[1-9]\d{0,4}:[1-9]\d{0,4}$/.test(aspectRatio)||
     (spec==='8k'&&model!=='gemini-nano-banana-3')||
     !['png','svg','psd','gif'].includes(outputFormat)||
     (model==='seedream-5.5'?(spec!=='default'||references?.length||outputFormat!=='png'):!['1k','2k','4k','8k'].includes(spec))||typeof account!=='string'||
     !/^[a-zA-Z0-9_-]{1,100}$/.test(account)||typeof prompt!=='string'||!prompt.trim()||prompt.length>4096||
     !Array.isArray(references)||references.length>6||references.some(r=>typeof r!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r))))
    return {error:'请检查会员报价、参考图和提示词，未提交。'};
  const supplied=Object.hasOwn(input,'ticket');
  const request=lookup?input.recover:supplied?input.ticket:randomUUID();
  const slot=supplied&&slots.get(request);
  if(supplied){
    if(!validId(request)||slot?.account!==account||slot.expires<Date.now())return invalid;
    slots.delete(request);
    dispatching.add(request);
  }
  const post=async(action,data)=>{
    if(lookup&&action==='generate')throw Error();
    const res=await send('/api/v3/canvas/'+action,{method:'POST',credentials:'include',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(action==='generate'?dispatchTimeout:25000),
      headers:{'content-type':'application/json','x-wandou-client':'account-lab','x-wandou-account':account,'idempotency-key':request},
      body:JSON.stringify(data)});
    if(!res.ok){
      // A connection error or a proxy's generic 404 does not prove whether
      // the Worker received a request. Only its authenticated lookup can.
      if(lookup&&action==='status'&&res.status===404){
        const info=await json(res);
        throw Object.assign(Error(),{absent:info?.error==='没有对应的会员订单。'});
      }
      await res.body?.cancel().catch(()=>{});
      if([400,401,402,403,409,429].includes(res.status)&&action==='generate')return {rejected:true,status:res.status};
      throw Object.assign(Error(),{status:res.status,stop:res.status<500&&res.status!==408});
    }
    const result=await json(res);
    if(result.request!==request||result.reserved!==price)throw Object.assign(Error(),{stop:true});
    return result;
  };
  const checking=s=>s.checking===price&&s.held===price&&s.spent===0&&s.released===0;
  const settled=s=>s.spent===price&&s.held===0&&s.checking===0&&s.released===0;
  let base,submitted=false,saved=false,paid=false,needsStatus=false;
  if(lookup){
    const key=account+':'+request;
    if(recovering.has(key))return recovering.get(key);
    const work=(async()=>{
      try{
        const dir=await directory(root(),account,false);
        base=path.join(dir,request);
        let order;
        try{order=JSON.parse((await readStored(base+'.order',4096)).toString('utf8'))}
        catch(e){
          if(e.code==='ENOENT'&&(await readStored(base+'.prepared',64)).toString()===request&&
             !dispatching.has(request)&&!(slots.get(request)?.expires>=Date.now()))
            return {request,notSubmitted:true,error:'上次任务在发送前中断，未提交。'};
          throw e;
        }
        if(order.request!==request||!Number.isSafeInteger(order.price)||order.price<1)throw Error();
        price=order.price;
        let state;
        try{state=await post('status',{})}
        catch(e){
          if(e.absent&&!dispatching.has(request)){
            const orderFile=await fs.lstat(base+'.order');
            const noImage=await fs.lstat(base+'.wdimg').then(()=>false,err=>err.code==='ENOENT');
            if(noImage&&Date.now()-orderFile.mtimeMs>dispatchTimeout)
              return {request,notSubmitted:true,error:'未查到对应的会员订单，未重新生成。'};
          }
          throw e;
        }
        if(state.released===price)return {request,released:price,error:'原订单已退回 '+price+' 豆。'};
        paid=settled(state);
        if(!paid&&!checking(state))throw Error();
        const bytes=await readStored(base+'.wdimg',max+16);
        if(bytes.length<=16)throw Error();
        const grant=await post('confirm',{saved:true,sha256:digest(bytes)});
        if(!settled(grant))throw Error();
        paid=true;
        return await deliver(request,price,grant,bytes);
      }catch(e){
        let error=paid?'原单已扣 '+price+' 豆，未能恢复原图，请核对本地交付文件。':'原订单待核实，请稍后查原单。';
        if(!base||!price)error='请使用原会员账号和原项目库查原单。';
        if(e.status===401)error='请重新登录原会员账号查原单。';
        return {request,memberOrderNeedsReview:true,error:error+' 未重新生成。订单号 '+request};
      }
    })().finally(()=>recovering.delete(key));
    recovering.set(key,work);
    return work;
  }
  try{
    const dir=await directory(root(),account,true);
    if(supplied&&slot.dir!==dir)throw Error();
    base=path.join(dir,request);
    await write(base+'.order',Buffer.from(JSON.stringify({request,model,spec,price,version})));
    if(supplied)await fs.unlink(base+'.prepared').catch(()=>{});
    submitted=true;
    needsStatus=true;
    const order=await post('generate',{model,spec,prompt,price,version,aspectRatio,references,outputFormat,options});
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
    return await deliver(request,price,grant,bytes);
  }catch{
    if(!submitted)return {error:'本地保存位置不可用，未提交。'};
    if(!paid&&needsStatus)try{
      const state=await post('status',{});
      if(state.released===price)return {request,released:price,error:'已退回 '+price+' 豆。'};
      paid=settled(state);
    }catch{}
    const message=paid?'已扣 '+price+' 豆，请用交付文件恢复。':'订单结果待核实，请先查原单，未重新生成。';
    return {request,memberOrderNeedsReview:true,error:message+(saved?' 已保留 '+request+'.wdimg':' 订单号 '+request)};
  }finally{if(supplied)dispatching.delete(request)}
 };
};
