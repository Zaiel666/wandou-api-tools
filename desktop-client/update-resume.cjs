'use strict';
// The caller must supply the verified SHA-256 before this operation.
const fs=require('node:fs/promises'),nativeFs=require('node:fs'),crypto=require('node:crypto');
const DEFAULT_TOTAL_MS=2*60*60*1000;
class TransferError extends Error { constructor(message){super(message);this.name='TransferError';} }
function stop(reader,reason){try{Promise.resolve(reader?.cancel(reason)).catch(()=>{});}catch{}}
const strongEtag=value=>typeof value==='string'&&value.length<=512&&/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(value);
async function fileHash(file){const hash=crypto.createHash('sha256');for await(const c of nativeFs.createReadStream(file))hash.update(c);return hash.digest('hex');}
const cancelled = () => Error('更新下载已取消，原程序未被替换');
async function unlink(file) {
  await fs.unlink(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
}

async function readCheckpoint(partial, marker, maxBytes) {
  // Only use a plain cache file with a validated length and strong validator.
  // The trusted manifest digest is part of the file name and checked at the end.
  try {
    const meta = await fs.lstat(marker);
    if (!meta.isFile() || meta.isSymbolicLink() || meta.size > 2048) return null;
    const {size, etag} = JSON.parse(await fs.readFile(marker, 'utf8'));
    if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes || !strongEtag(etag)) return null;
    const stat = await fs.lstat(partial);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !stat.size || stat.size > size) return null;
    const handle = await fs.open(partial, 'a');
    const opened = await handle.stat().catch(() => null);
    if (opened?.isFile() && opened.dev === stat.dev && opened.ino === stat.ino &&
        opened.nlink === 1 && opened.size === stat.size) return {handle, size, etag, total:stat.size};
    await handle.close();
  } catch { /* A missing or damaged checkpoint can be replaced by a clean download. */ }
  return null;
}

async function download({url, destination, expectedSha256, fetchResponse, maxBytes=1024*1024*1024,
    idleMs=60000, totalMs=DEFAULT_TOTAL_MS, maxAttempts=5, onProgress=()=>{}, signal, persistPartial=false}) {
  if (!/^[a-f0-9]{64}$/.test(expectedSha256||'')) throw Error('必须先取得可信 SHA256');
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts<1 || maxAttempts>5 || !Number.isSafeInteger(idleMs) ||
      idleMs<1 || !Number.isSafeInteger(totalMs) || totalMs<1) throw Error('续传设置无效');
  const partial = destination+'.partial-'+(persistPartial ? expectedSha256 : crypto.randomBytes(8).toString('hex'));
  const marker = partial+'.json', deadline=Date.now()+totalMs;
  let handle, total=0, size=null, etag=null, attempt=0, retain=false, ownFile=false;

  async function fresh() {
    if (handle) { await handle.close(); handle=null; }
    if (persistPartial) await unlink(marker);
    if (persistPartial || ownFile) await unlink(partial);
    ownFile=false;
    handle=await fs.open(partial,'wx');
    ownFile=true;
    size=null; total=0; etag=null;
  }

  try {
    const prior=persistPartial && await readCheckpoint(partial,marker,maxBytes);
    if (prior) {
      ({handle,size,etag,total}=prior);
      ownFile=true;
      onProgress({bytes:total,total:size,attempt:1});
    } else await fresh();

    while (attempt < maxAttempts && total !== size) {
      attempt++;
      const resume=total>0, controller=new AbortController();
      let response, reader, idleTimer, deadlineTimer, expired=false;
      let expire, cancel;
      const timeoutPromise=new Promise((_,reject)=>{
        const fail = error => {
          if (expired) return;
          expired=true;
          controller.abort(error);
          stop(reader,error);
          reject(error);
        };
        expire=()=>fail(new TransferError('更新下载超时，原程序未被替换'));
        cancel=()=>fail(cancelled());
        deadlineTimer=setTimeout(expire,Math.max(1,deadline-Date.now()));
        idleTimer=setTimeout(expire,idleMs);
      });
      timeoutPromise.catch(()=>{});
      signal?.addEventListener('abort',cancel,{once:true});
      const reset=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(expire,idleMs)};
      try {
        if (signal?.aborted) throw cancelled();
        if (Date.now()>=deadline) throw new TransferError('更新下载超过总时限');
        try {
          response=await Promise.race([
            fetchResponse(url,{start:resume?total:null,etag:resume?etag:null,signal:controller.signal}), timeoutPromise
          ]);
        } catch (e) {
          if (expired) throw new TransferError('更新请求超时');
          throw new TransferError('更新连接失败: '+String(e?.message||e));
        }
        const lengthText=response.headers?.get('content-length');
        if (lengthText!=null && !/^\d+$/.test(lengthText)) throw Error('更新文件长度无效');
        const length=lengthText==null?null:Number(lengthText), currentEtag=response.headers?.get('etag');
        const encoding=response.headers?.get('content-encoding'),range=response.headers?.get('content-range');
        if (encoding && encoding.toLowerCase()!=='identity') throw Error('更新文件使用不支持的内容编码');
        if (response.status===200) {
          if (range!=null) throw Error('更新响应范围无效');
          if (length!==null && (!Number.isSafeInteger(length)||length<1||length>maxBytes)) throw Error('更新文件长度无效');
          // The server may ignore Range or return a new full body for If-Range.
          // Consume that response from offset zero, without another request.
          if (resume) {
            await fresh();
            onProgress({bytes:0,total:length||0,attempt});
          }
          size=length;
          etag=strongEtag(currentEtag)?currentEtag:null;
          if (persistPartial) {
            await unlink(marker);
            if (etag && size) await fs.writeFile(marker,JSON.stringify({size,etag}),{flag:'wx'});
          }
        } else if (resume && response.status===416) {
          await fresh();
          onProgress({bytes:0,total:0,attempt});
          throw new TransferError('服务器未接受续传范围');
        } else {
          if (!resume || response.status!==206) throw Error('更新下载响应无效 HTTP '+response.status);
          const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(range||'');
          if (!match || Number(match[1])!==total || Number(match[2])!==size-1 ||
              Number(match[3])!==size || length!==size-total) throw Error('续传范围或长度不匹配');
          if (!etag || currentEtag!==etag) throw Error('续传文件标识发生变化');
        }
        if (!response.body?.getReader) throw Error('更新下载没有可读取的数据流');
        reader=response.body.getReader();
        reset();
        while (true) {
          let part;
          try { part=await Promise.race([reader.read(),timeoutPromise]); }
          catch (e) { throw new TransferError('更新响应中断: '+String(e?.message||e)); }
          if (expired) throw new TransferError('更新下载超时');
          if (part.done) break;
          if (!part.value?.byteLength) continue;
          if (total+part.value.byteLength>maxBytes || (size!==null&&total+part.value.byteLength>size))
            throw Error('更新文件超过声明长度');
          await handle.writeFile(part.value);
          total+=part.value.byteLength;
          onProgress({bytes:total,total:size||0,attempt});
          if (expired) throw new TransferError('更新下载超时');
          reset();
        }
        if (total===0 || (size!==null && total!==size)) throw new TransferError('更新响应不完整');
        break;
      } catch (error) {
        stop(reader||response?.body,error);
        if (!controller.signal.aborted) controller.abort(error);
        if (signal?.aborted) throw cancelled();
        if (!(error instanceof TransferError) || attempt>=maxAttempts || Date.now()>=deadline) throw error;
        if (total>0 && (!etag || size===null)) {
          await fresh();
          onProgress({bytes:0,total:0,attempt});
        }
      } finally {
        signal?.removeEventListener('abort',cancel);
        clearTimeout(idleTimer);
        clearTimeout(deadlineTimer);
      }
    }
    if (signal?.aborted) throw cancelled();
    if (total===0 || (size!==null && total!==size)) throw Error('更新文件不完整');
    await handle.sync();
    await handle.close();
    handle=null;
    if (await fileHash(partial)!==expectedSha256) throw Error('更新文件 SHA256 校验失败');
    if (signal?.aborted) throw cancelled();
    // A same-directory hard link publishes an already verified file atomically.
    // On filesystems without links the exclusive copy keeps overwrite protection.
    try { await fs.link(partial,destination); }
    catch (error) {
      if (error.code==='EEXIST') throw error;
      await fs.copyFile(partial,destination,nativeFs.constants.COPYFILE_EXCL);
    }
    return {bytes:total,attempts:attempt};
  } catch (error) {
    retain=persistPartial && !signal?.aborted && error instanceof TransferError && !!etag && size && total>0;
    throw error;
  } finally {
    if (handle) await handle.close().catch(()=>{});
    if (!retain && ownFile) {
      if (persistPartial) await unlink(marker);
      await unlink(partial);
    }
  }
}
module.exports={download,strongEtag,DEFAULT_TOTAL_MS};
