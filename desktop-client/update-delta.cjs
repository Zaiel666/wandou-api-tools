'use strict';

// WDD1 rebuilds the exact full ZIP. No extracted patch path is ever written or executed.
// The caller must supply BOTH digests from a trusted release and still use the normal installer.
const fs = (process.versions.electron ? require('original-fs') : require('node:fs')).promises;
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const z = require('node:zlib');
const {promisify} = require('node:util');
const {pipeline} = require('node:stream/promises');
const inflate = promisify(z.inflateRaw);
const MiB=1024*1024, MAX_PATCH_BYTES=32*MiB, MAX_FILES=4096, MAX_TOTAL=1024*MiB;
const BLOCK=64*1024, SHELL='豌豆工作站.exe', VERSION='resources/app/VERSION.txt';
const sha=()=>createHash('sha256');
const digest=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
function need(ok){if(!ok) throw Error('差异更新校验失败，原程序未被替换');}
function uniqueName(key,seen) {
  need(typeof key==='string' && key.length<=240 && key.normalize()===key);
  const parts=key.split('/');
  need(parts.length<=16 && (parts.length===1 || ['resources','locales'].includes(parts[0])));
  for (const name of parts) {
    need(/^[\p{L}\p{N}_. ()（）-]+$/u.test(name) && !/[. ]$/.test(name));
    need(!/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(name));
  }
  const folded=key.toUpperCase();
  need(!seen.has(folded)); seen.add(folded);
}
function checkTable(entries) {
  need(Array.isArray(entries) && entries.length>0 && entries.length<=MAX_FILES);
  const seen=new Set();
  for (const e of entries) { uniqueName(e.key,seen); need(digest(e.sha)); }
  for (const name of seen) {
    for(let i=name.indexOf('/');i>=0;i=name.indexOf('/',i+1)) need(!seen.has(name.slice(0,i)));
  }
  for (const required of [SHELL,VERSION,'resources/app.asar']) need(entries.some(e=>e.key===required));
}

async function plainDir(dir) {
  for(let current=path.resolve(dir);;current=path.dirname(current)) {
    const s=await fs.lstat(current);
    need(s.isDirectory() && !s.isSymbolicLink());
    if(path.dirname(current)===current) break;
  }
}
async function plainFile(file,max=512*MiB) {
  await plainDir(path.dirname(file));
  const s=await fs.lstat(file);
  need(s.isFile() && !s.isSymbolicLink() && s.nlink===1 && s.size<=max);
  return s;
}
async function openRead(file,max) {
  const stat=await plainFile(file,max);
  const f=await fs.open(file,'r');
  try {
    const opened=await f.stat();
    need(opened.isFile() && opened.dev===stat.dev && opened.ino===stat.ino &&
      opened.size===stat.size && opened.nlink===1);
    return f;
  } catch (err) { await f.close(); throw err; }
}
async function readBounded(file,max) {
  const f=await openRead(file,max);
  try {
    const b=Buffer.alloc((await f.stat()).size);
    need((await f.read(b,0,b.length,0)).bytesRead===b.length && (await f.stat()).size===b.length);
    return b;
  } finally { await f.close(); }
}
async function decode(args) {
  const {sourceVersion,targetVersion,patchFile,patchSha256,zipSha256}=args;
  need(digest(zipSha256) && digest(patchSha256));
  for(const v of [sourceVersion,targetVersion]) need(typeof v==='string' && /^3\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v));
  const [,sm,sp]=sourceVersion.split('.').map(Number), [,tm,tp]=targetVersion.split('.').map(Number);
  need(tm>sm || tm===sm && tp>sp);
  const data=await readBounded(patchFile,MAX_PATCH_BYTES);
  need(sha().update(data).digest('hex')===patchSha256 && data.length>8 && data.toString('latin1',0,4)==='WDD1');
  const end=8+data.readUInt32LE(4);
  need(end>8 && end<=data.length && end<=MiB);
  const raw=await inflate(data.subarray(8,end),{maxOutputLength:MiB});
  const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  need(m.source===sourceVersion && m.target===targetVersion);
  checkTable(m.entries);
  let offset=end, total=0, changed=0;
  const take=n=>{
    need(Number.isSafeInteger(n) && n>0 && offset+n<=data.length);
    const chunk=data.subarray(offset,offset+n);offset+=n;return chunk;
  };
  const entries=m.entries.map(({key,size,sha,base,full,blocks})=>{
    need(Number.isSafeInteger(size) && size>=0 && size<=512*MiB);
    total+=size;
    if (full!==undefined) {
      need(base===undefined && blocks===undefined && size<=MAX_PATCH_BYTES);
      changed+=size;
      return {key,size,sha,full:take(full)};
    }
    need(digest(base));
    const edits=new Map();
    if(blocks!==undefined) {
      need(Array.isArray(blocks) && blocks.length>0 && blocks.length<=8192);
      let last=-1;
      for(const pair of blocks) {
        need(Array.isArray(pair) && pair.length===2);
        const [i,n]=pair;
        need(Number.isSafeInteger(i) && i>last && i<Math.ceil(size/BLOCK));
        last=i; changed+=Math.min(BLOCK,size-i*BLOCK);
        edits.set(i,take(n));
      }
    } else need(base===sha);
    return {key,size,sha,base,edits};
  });
  need(offset===data.length && changed<=96*MiB && total<=MAX_TOTAL);
  return entries;
}

// A bounded async generator feeds zlib from the installed program or small patch fragments.
// Only the input program files listed by the release are read. No project library traversal.
async function* source(entry,args) {
  const {baseDir,exeName=SHELL,signal}=args;
  const {key,size,base,edits,full}=entry;
  let version;
  if (key===VERSION) need(size>0 && size<=64);
  if (full) {
    const data=await inflate(full,{maxOutputLength:Math.max(size,1)});
    need(data.length===size);
    if(key===VERSION) version=data;
    yield data;
  } else {
    const handle=await openRead(path.join(baseDir,key===SHELL ? exeName : key));
    const previous=edits?.size ? sha() : null;
    try {
      need((await handle.stat()).size===size);
      for(let pos=0;pos<size;) {
        signal?.throwIfAborted();
        const length=Math.min(size-pos,previous ? BLOCK : BLOCK*4);
        let bytes=Buffer.allocUnsafe(length);
        need((await handle.read(bytes,0,length,pos)).bytesRead===length);
        previous?.update(bytes);
        const edit=edits?.get(pos/BLOCK);
        if(edit) {
          bytes=await inflate(edit,{maxOutputLength:length});
          need(bytes.length===length);
        }
        if(key===VERSION) version=bytes;
        yield bytes;
        pos+=length;
      }
      if(previous) need(previous.digest('hex')===base);
    } finally { await handle.close(); }
  }
  if(version && args.targetVersion) need(version.toString().trim()==='v'+args.targetVersion);
}

// Fixed WDD1 ZIP profile. Both release packaging and client reconstruction use this writer.
// UTF-8 + data descriptor, DOS date 1980-01-01. ZIP32 sizes are bounded above.
function fields(...pairs) {
  const b=Buffer.alloc(pairs.reduce((n,v,i)=>i%2?n:n+v,0));
  for(let i=0,pos=0;i<pairs.length;i+=2) {
    b.writeUIntLE(pairs[i+1],pos,pairs[i]); pos+=pairs[i];
  }
  return b;
}
async function streamZip(entries,args,output) {
  const {signal,onProgress}=args;
  const total=entries.reduce((sum,e)=>sum+e.size,0);
  need(total<=MAX_TOTAL);
  const index=[],hash=sha();
  let offset=0,bytes=0,last=0;
  async function write(b) {
    signal?.throwIfAborted();
    hash.update(b);
    await output.writeFile(b);
    offset+=b.length;
  }
  const common=fields(2,20,2,0x0808,2,8,2,0,2,33);
  entries.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
  for(const entry of entries) {
    const name=Buffer.from(entry.key), start=offset;
    const lengths=fields(2,name.length,2,0);
    await write(Buffer.concat([fields(4,0x04034b50),common,Buffer.alloc(12),lengths,name]));
    const body=offset, target=sha();
    let crc=0,n=0;
    async function* input() {
      for await(const b of source(entry,args)) {
        signal?.throwIfAborted(); n+=b.length; bytes+=b.length;
        crc=z.crc32(b,crc);target.update(b);
        if (bytes-last>=MiB) {last=bytes;onProgress?.({bytes,total});}
        yield b;
      }
      need(n===entry.size && target.digest('hex')===entry.sha);
    }
    const deflate=z.createDeflateRaw({level:entry.size>=32*MiB?6:9,chunkSize:256*1024});
    await pipeline(input(),deflate,async chunks=>{for await(const b of chunks) await write(b);},{signal});
    const sizes=fields(4,crc,4,offset-body,4,entry.size);
    await write(Buffer.concat([fields(4,0x08074b50),sizes]));
    index.push(Buffer.concat([fields(4,0x02014b50,2,20),common,sizes,lengths,Buffer.alloc(10),fields(4,start),name]));
  }
  const central=offset;
  await write(Buffer.concat(index));
  await write(fields(4,0x06054b50,4,0,2,entries.length,2,entries.length,4,offset-central,4,central,2,0));
  onProgress?.({bytes,total});
  return {sha256:hash.digest('hex'),bytes:offset,files:entries.length};
}
async function assemble(entries,args) {
  const {signal,destination,zipSha256}=args;
  signal?.throwIfAborted();
  await plainDir(path.dirname(destination));
  const temp=destination+'.staging-'+randomUUID();
  const f=await fs.open(temp,'wx');
  try {
    let result;
    try {
      result=await streamZip(entries,args,f);
      if(zipSha256) need(result.sha256===zipSha256);
      need((await f.stat()).size===result.bytes);
      await f.sync();
    } finally { await f.close(); }
    signal?.throwIfAborted();
    // A concurrent job must never replace, truncate or remove an existing package.
    await fs.link(temp,destination);
    return result;
  } finally { await fs.unlink(temp); }
}
async function packZip({baseDir,files,destination,signal,onProgress}) {
  const entries=Object.entries(files).map(([key,sha])=>({key,sha}));
  checkTable(entries);
  for(const e of entries) {
    signal?.throwIfAborted();
    e.size=(await plainFile(path.join(baseDir,e.key))).size;
  }
  return assemble(entries,{baseDir,destination,signal,onProgress});
}
async function reconstruct(args) {
  args.signal?.throwIfAborted();
  need([undefined,SHELL,'豌豆AI工具.exe'].includes(args.exeName));
  const entries=await decode(args);
  const actual=await readBounded(path.join(args.baseDir,VERSION),64);
  need(actual.toString().trim()==='v'+args.sourceVersion);
  return assemble(entries,args);
}
module.exports={MAX_PATCH_BYTES,packZip,reconstruct};
