'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');

// No local queries, names or project data are sent. Skill contents are pinned separately from popularity.
const search='https://skills.sh/api/search?q=anthropics&limit=50';
const commit='c82f95bc9d46711013adb11f692bcd915f559ce0';
const digest={
 'canvas-design':'a1f288079624402f30682753c1d43920b6664785698d21d3e7aa197450a6448b',
 'brand-guidelines':'1120b3769e2985cefb3d25be981b1f914abeba57ae079b83c20c666c164fa9fe',
 'slack-gif-creator':'2efca615ce55a3edd8fc05c779068a8085816617991987e446606403cd3abb22',
 'algorithmic-art':'3bc4092c09804853186524c826bc0621b940bb6122c05b84496dff95388e6eef',
 'theme-factory':'c35893e221e28895c52143cc11bf30e41a44817796b39d4b15727dadc9796552',
 'frontend-design':'d91970639e9f5c37682ac7ab60094d35f1c7c1f38d731bd56396563aee10c1d3',
 'skill-creator':'dcd4803e61e913e6fc27294184cd3a71f09f5e924ff20c8a9a20173e7b3c2bcf',
 'internal-comms':'067b7587a344a928fc6534ef66b1bcd591fc7c26d207ea7ca3334aeb678d6475',
 'mcp-builder':'b483b56d6673134497e45489c317f26ae0f1429c194db0297e43073e17e6748c',
 'web-artifacts-builder':'81c5002c6643b0de7b8710b00e7a9038daa6fb9b68d59870ee6adb12da8d10f8',
 'webapp-testing':'51b7349e77ec63b7744a6f63647e7566a0b4d2e301121cc10e8c2113af6556a2',
 'claude-api':'d5907e45353aa67e513b800cc7c68a7f869e254f3a3bbd94e295b459e4fd9118'
};
const names=[...Object.keys(digest),'docx','pptx','pdf','xlsx','doc-coauthoring'];
// Read-only public snapshot. Display date and source even if the first run is offline.
// QA copy: qa/workspace/skill-live-vqCm6C/online-skill-stats-v1.json.
const initial={savedAt:1797770210602,counts:{
 'frontend-design':1277063,'skill-creator':468921,pptx:282297,pdf:254754,docx:242507,
 'webapp-testing':238489,xlsx:221950,'mcp-builder':160394,'canvas-design':157275,
 'web-artifacts-builder':133610,'brand-guidelines':132346,'theme-factory':117116,
 'doc-coauthoring':115717,'algorithmic-art':108643,'internal-comms':96946,
 'claude-api':91436,'slack-gif-creator':91180
}};
function source(name){
 return names.includes(name)?'https://github.com/anthropics/skills/blob/'+commit+'/skills/'+name+'/SKILL.md':null;
}
async function readPublic(url){
 const max=256*1024;
 const response=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(response.status!==200||Number(response.headers.get('content-length'))>max){
  await response.body?.cancel();
  throw Object.assign(Error('response'),{status:response.status});
 }
 let length=0;
 const buffers=[];
 for await(const chunk of response.body){
  length+=chunk.byteLength;
  if(length>max)throw Error('response');
  buffers.push(chunk);
 }
 return Buffer.concat(buffers);
}
// Only the fixed, anonymous public GETs are safe to repeat. No retry after
// a redirect, validation failure, access restriction, throttling or bad hash.
async function readWithRetry(get,url){
 try{return await get(url)}
 catch(e){
  const code=e?.cause?.code||e?.code;
  const retry=e?.name==='TimeoutError'||[500,502,503,504].includes(e?.status)||
   ['EAI_AGAIN','ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code);
  if(!retry)throw e;
  await new Promise(resolve=>setTimeout(resolve,450));
  return get(url);
 }
}
const count=n=>Number.isSafeInteger(n)&&n>=0;
function verified(bytes,expected){
 return Buffer.isBuffer(bytes)&&crypto.createHash('sha256').update(bytes).digest('hex')===expected;
}
module.exports=function onlineSkills({previewRoot,get=readPublic,installed=()=>[],confirm=async()=>false,offline=false}){
 const cache=path.join(previewRoot,'online-skill-stats-v1.json');
 let snapshot,request,busy=false,attempt=0;
 try{
  const info=fs.lstatSync(cache);
  if(info.isFile()&&info.size<=4096){
   const prior=JSON.parse(fs.readFileSync(cache,'utf8'));
   if(count(prior.savedAt)&&prior.savedAt<=Date.now()&&prior.commit===commit&&prior.counts&&names.some(n=>count(prior.counts[n])))snapshot=prior;
  }
 }catch{}
 function results(live){
  const stats=snapshot||initial;
  return {source:live?'live':snapshot?'cache':'bundled',savedAt:stats.savedAt,
   entries:names.map(name=>({name,source:source(name),canImport:Object.hasOwn(digest,name),
    installs:count(stats.counts[name])?stats.counts[name]:null}))};
 }
 async function sync(){
  attempt=Date.now();
  try{
   const parsed=JSON.parse((await readWithRetry(get,search)).toString('utf8'));
   const counts={};
   for(const item of parsed.skills){
    if(item?.source==='anthropics/skills'&&names.includes(item.name)&&item.id==='anthropics/skills/'+item.name&&count(item.installs))counts[item.name]=item.installs;
   }
   if(!Object.keys(counts).length)throw Error('empty');
   snapshot={commit,counts,savedAt:Date.now()};
   const tmp=cache+'.'+crypto.randomUUID()+'.tmp';
   try{
    fs.writeFileSync(tmp,JSON.stringify(snapshot),{flag:'wx',encoding:'utf8'});
    fs.renameSync(tmp,cache);
   }catch{try{fs.unlinkSync(tmp)}catch{}}
   return results(true);
  }catch{return results(false)}
 }
 async function catalog(refresh){
  if(!refresh||offline)return results(false);
  if(request)return request;
  if(Date.now()-attempt<60000)return results(false);
  request=sync().finally(()=>{request=null});
  return request;
 }
 async function install(name){
  const fail=error=>({success:false,error});
  if(!names.includes(name)||!Object.hasOwn(digest,name))return fail('此技能仅提供原文');
  if(offline)return fail('离线验证环境不下载');
  if(busy)return fail('请等待当前 Skill 下载完成');
  const exists=()=>installed().some(item=>item.name.toLowerCase()===name);
  if(exists())return fail('本地已有同名 Skill，未覆盖');
  busy=true;
  let staging;
  try{
   if(!await confirm(name))return {success:false,canceled:true};
   const link='https://raw.githubusercontent.com/anthropics/skills/'+commit+'/skills/'+name+'/';
   const [markdown,license]=await Promise.all([readWithRetry(get,link+'SKILL.md'),readWithRetry(get,link+'LICENSE.txt')]);
   const permission=name==='frontend-design'?'0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594':'bc6b3af2f331cbc7fb0da1344efb2cbe5877a31498b4d70dbc7000f3405a1362';
   if(!verified(markdown,digest[name])||!verified(license,permission))return fail('官方规则或许可校验未通过，未安装');
   const root=path.join(previewRoot,'skills'),target=path.join(root,name);
   fs.mkdirSync(root,{recursive:true});
   if(fs.lstatSync(root).isSymbolicLink()||fs.existsSync(target)||exists())return fail('目录不可用或已有同名 Skill，未覆盖');
   staging=fs.mkdtempSync(path.join(previewRoot,'.online-skill-'));
   fs.writeFileSync(path.join(staging,'SKILL.md'),markdown,{flag:'wx'});
   fs.writeFileSync(path.join(staging,'LICENSE.txt'),license,{flag:'wx'});
   fs.writeFileSync(path.join(staging,'.wandou-skill.json'),JSON.stringify({name,source:source(name),commit,importedAt:Date.now()}),{flag:'wx'});
   if(fs.lstatSync(root).isSymbolicLink()||fs.existsSync(target))return fail('目录已更改，请刷新');
   fs.renameSync(staging,target);
   staging=null;
   return {success:true,name};
  }catch{return fail('未能保存官方规则，请检查网络和应用目录后重试')}
  finally{
   busy=false;
   if(staging&&path.dirname(staging)===previewRoot&&path.basename(staging).startsWith('.online-skill-')){
    for(const file of ['SKILL.md','LICENSE.txt','.wandou-skill.json'])try{fs.unlinkSync(path.join(staging,file))}catch{}
    try{fs.rmdirSync(staging)}catch{}
   }
  }
 }
 return {catalog,install,source};
};
