'use strict';

// Only official stable desktop-v3 releases are eligible for in-place updates.
const LOCAL = (process.env.WANDOU_PREVIEW_PORT==='39732'?'http://127.0.0.1:39732':'http://127.0.0.1:39731')+'/v3/update-manifest.json';
const online=true;
const publicOrigin='https://wandouwork.cn';
const portalOrigin=online?publicOrigin:new URL(LOCAL).origin;
const previewManifest=publicOrigin+'/updates/desktop-v3/manifest.json';
const OFFICIAL = new Set([
  previewManifest,
  'https://wandouwork.cn/updates/desktop-v3/manifest.json',
  'https://updates.wandouwork.cn/updates/desktop-v3/manifest.json'
]);
const LIMIT = 32 * 1024;
const pending = new Map();

function versionParts(value) {
  if (typeof value !== 'string' || value.trim() !== value) return null;
  const m = /^3\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-preview\.([1-9]\d{0,5}))?$/.exec(value);
  if (!m) return null;
  // Stable ranks after any preview of the same version.
  return [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : Infinity];
}

async function readManifest(url, fetchManifest) {
  if (url !== LOCAL && fetchManifest) {
    // The same credential-free direct/system routes used for the download.
    const response = await fetchManifest(url, {headers:{Accept:'application/json','Cache-Control':'no-cache'},
      signal:AbortSignal.timeout(15000)},7000);
    const reader=response.body?.getReader();
    try {
      if (!reader || response.status!==200 || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'') ||
          Number(response.headers.get('content-length'))>LIMIT) throw Error();
      const chunks=[]; let size=0;
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        size+=value.byteLength;
        if (size>LIMIT) throw Error();
        chunks.push(value);
      }
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
    } finally { await reader?.cancel().catch(()=>{}); }
  }
  const transport = url === LOCAL ? require('node:http') : require('node:https');
  const options = {
    agent:false, rejectUnauthorized:true, signal:AbortSignal.timeout(6000),
    headers:{Accept:'application/json','Cache-Control':'no-cache'}
  };
  const get = () => new Promise((resolve,reject) => {
    transport.get(url,options,resolve).once('error',reject);
  });
  // One idempotent retry before headers only, sharing the original deadline.
  // Never switch sources, follow a redirect, or retry a response/body failure.
  const response = await get().catch(error => {
    if (options.signal.aborted || !['ECONNRESET','EPIPE','EAI_AGAIN'].includes(error?.code)) throw error;
    return get();
  });
  try {
    if (response.statusCode !== 200 ||
        !/^application\/json(?:\s*;|$)/i.test(response.headers['content-type'] || '') ||
        Number(response.headers['content-length']) > LIMIT) throw Error();
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > LIMIT) throw Error();
      chunks.push(chunk);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  } finally { response.destroy(); }
}

function selectDelta(items,version) {
  if (!Array.isArray(items) || items.length>12) return;
  const matches=items.filter(x=>x?.from===version);
  if (matches.length!==1) return;
  const {from,bytes,sha256}=matches[0];
  if (Number.isSafeInteger(bytes) && bytes>0 && bytes<=20*1024*1024 &&
      typeof sha256==='string' && /^[0-9a-f]{64}$/.test(sha256)) return {from,bytes,sha256};
}

async function check({config,currentVersion,fetchManifest}) {
  const current = versionParts(currentVersion);
  const cloudPreview=online&&current?.[2]!==Infinity&&config?.updateV3Source==='local';
  const source = cloudPreview?'official':config?.updateV3Source;
  const base = {currentVersion,configured:false,available:false,installable:false,retryable:false};
  if (!source) return {...base,state:'unconfigured'};
  const local = source === 'local';
  const url = local ? LOCAL : cloudPreview ? previewManifest : config.updateV3ManifestUrl;
  if (!current || (local ? current[2] === Infinity : source !== 'official' || !OFFICIAL.has(url))) {
    return {...base,state:'failed',error:'3.0 更新源或当前版本配置无效。'};
  }
  base.configured = true;
  base.source = source;
  // Startup, reconnect and a manual check may fire together. A completed
  // request is never reused, especially after changing connection or server.
  if (!pending.has(url)) pending.set(url,readManifest(url,fetchManifest).finally(()=>pending.delete(url)));
  let data;
  try { data = await pending.get(url); }
  catch {
    return {...base,state:'failed',error:local ? '本机更新服务未响应或清单异常，请启动内测服务后再试。' : '3.0 更新清单暂时不可用，请稍后重试。'};
  }
  const next = versionParts(data?.version);
  if (!next || data.schemaVersion !== 1 || data.channel !== 'desktop-v3' ||
      (current[2] === Infinity && next[2] !== Infinity) ||
      (data.notes !== undefined && typeof data.notes !== 'string')) {
    return {...base,state:'failed',error:'版本清单与 3.0 更新通道不匹配。'};
  }
  const index = next.findIndex((part,i) => part !== current[i]);
  const available = index >= 0 && next[index] > current[index];
  if(data.sha256 !== undefined && !/^[0-9a-f]{64}$/i.test(data.sha256))
    return {...base,state:'failed',error:'版本清单校验信息无效。'};
  const installable = available && !local && current[2] === Infinity && next[2] === Infinity;
  if (installable && data.sha256) base.delta=selectDelta(data.deltas,currentVersion);
  return {...base,installable,sha256:data.sha256?.toLowerCase(),state:available?'available':'current',available,latestVersion:data.version,
    notes:(data.notes || '').slice(0,2000),error:''};
}

// Never accept file names or download addresses from the UI or announcements.
function release(config, info) {
  const v=info.latestVersion;
  if(!info.installable || !info.available || info.source!=='official' || versionParts(v)?.[2]!==Infinity)
    throw Error('更新通道只允许安装正式版本');
  const assetName='wandou-studio-windows-'+v+'.zip';
  const item=info.sha256 && selectDelta([info.delta],info.currentVersion);
  const delta=item ? {...item,url:publicOrigin+'/updates/desktop-v3/delta/'+item.sha256+'.wdp'} : undefined;
  const url='https://github.com/Zaiel666/wandou-api-tools/releases/download/v'+v+'/'+assetName;
  return require('./update-policy.cjs')({...config,assetName,checksumAssetName:assetName+'.sha256'})
    .metadata({...info,delta,downloadUrl:url,checksumUrl:url+'.sha256'});
}
module.exports = {check,portalOrigin,online,release};
