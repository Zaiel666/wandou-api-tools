'use strict';
// D14: only install() may contact a pinned upstream. No URL or filename comes from the renderer.
const fs = require('node:fs/promises');
const {existsSync} = require('node:fs');
const {createHash, randomUUID} = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const {download} = require('./update-resume.cjs');

const runtime = 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/';
const revisions = Object.freeze({
  'whisper-tiny':'5332fcc35e32a33b86612b9a57a89be7906102b1',
  'whisper-small':'2d67713f236afa48a18992566e7647f6ca848e13'
});
const version = 'whisper-tiny-v1';
const defaultRoot = path.join(process.platform === 'win32' && existsSync('D:\\')
  ? 'D:\\AI\\Models' : (process.env.LOCALAPPDATA || os.homedir()), '豌豆工作站', '语音', version);
const files = Object.freeze([
  {path:'/vendor/transformers/transformers.min.js', size:897938, sha256:'bcf7cf304e51f470ed59409622b9d6ffbad80dfcf5baf6a40c919e4b9c4ff812', mime:'application/javascript'},
  {path:'/vendor/transformers/ort-wasm-simd.wasm', size:10014674, sha256:'9bd07bababc65f53d061f457233eeae501be7ceb8a2adb9eef52d87fe776d865', mime:'application/wasm'},
  {path:'/models/Xenova/whisper-tiny/config.json', size:2248, sha256:'2b2e4e519084e0ea028b19b153f95202735a971870d6844aa26e559edd292e94', mime:'application/json'},
  {path:'/models/Xenova/whisper-tiny/tokenizer.json', size:2480466, sha256:'27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566', mime:'application/json'},
  {path:'/models/Xenova/whisper-tiny/preprocessor_config.json', size:339, sha256:'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d', mime:'application/json'},
  {path:'/models/Xenova/whisper-tiny/onnx/encoder_model_quantized.onnx', size:10124910, sha256:'fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e', mime:'application/octet-stream'},
  {path:'/models/Xenova/whisper-tiny/onnx/decoder_model_merged_quantized.onnx', size:30727765, sha256:'6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0', mime:'application/octet-stream'},
  {path:'/models/Xenova/whisper-tiny/tokenizer_config.json', size:282683, sha256:'2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce', mime:'application/json'},
  {path:'/models/Xenova/whisper-tiny/generation_config.json', size:3716, sha256:'68ac791fcb4999461a313472125042934656240ba1cba7d1c2627fcbb19ac24c', mime:'application/json'}
].map(Object.freeze));
const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
// Share the runtime, tokenizer and preprocessor byte-for-byte with v1, without moving its cache.
const smallOverrides = {
  'config.json':{size:2232,sha256:'5a6429d21d7a3379dd0861b74510f9f7076f32b563bffc9fcb072482d55ab3be'},
  'generation_config.json':{size:3837,sha256:'0b7407a4e53a677f826e03c75d409e6f830663932bf43dda3b08c5efa2223279'},
  'onnx/encoder_model_quantized.onnx':{size:92324809,sha256:'969f5ac12974340386bf7a02ea6626003e5e2dee396ffc6ab0eec282bf55ba06'},
  'onnx/decoder_model_merged_quantized.onnx':{size:156780950,sha256:'fcfc6100dc7339e7507e10f8b274350be7c4f8d8b575f0293f94cc0e156d6d24'}
};
const smallFiles = Object.freeze(files.map(file => {
  if (file.path.startsWith('/vendor/')) return file;
  const name = file.path.split('/whisper-tiny/')[1];
  return Object.freeze({...file, path:'/models/Xenova/whisper-small/' + name,
    ...(smallOverrides[name] || {cachePath:file.path})});
}));
const zhModelRoot = 'https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01/resolve/763e4e5169ede1a08c65ee03b20ee6adb797ad0a/';
const zhFiles = Object.freeze([
  {path:'/vendor/sherpa/sherpa-onnx-asr.js',size:57659,sha256:'191ee3602b62191c8d19a9cfa66d5f3a10f454365fafada3b56ed728d70b1302',mime:'application/javascript'},
  {path:'/vendor/sherpa/sherpa-onnx-wasm-nodejs.js',size:103321,sha256:'677afa67e4d3e7ef32bf11af62b62a73fd966b977bf0a25bf52106f87e1a1d3f',mime:'application/javascript'},
  {path:'/vendor/sherpa/sherpa-onnx-wasm-nodejs.wasm',size:16553660,sha256:'9c3a0caf3091c02b0027c5dfae4253bf9acecee3cd239008a46c0d6afe700b6a',mime:'application/wasm'},
  {path:'/models/zipformer-zh/model.int8.onnx',size:26342340,sha256:'68c9c943840f7d9cf3e8a4970ba50f404feb5277f611fa82b7e72267786fa84a',mime:'application/octet-stream'},
  {path:'/models/zipformer-zh/tokens.txt',size:13366,sha256:'6fed8c6c248516f38e7faa19404b57413e8ce259f1cbc1fa4aebc86eac32fdfd',mime:'text/plain'}
].map(Object.freeze));

async function statOrNull(name) {
  try { return await fs.lstat(name); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// Follow no directory junctions. Refuse to read or replace linked or non-regular files.
async function localFile(location, createDirs = false) {
  let current = path.parse(location).root;
  const parent = path.dirname(location);
  for (const piece of parent.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, piece);
    let info = await statOrNull(current);
    if (!info && createDirs) {
      try { await fs.mkdir(current); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      info = await statOrNull(current);
    }
    if (!info && !createDirs) return null;
    if (!info?.isDirectory() || info.isSymbolicLink()) throw Error('语音模型必须存储在独立的本地目录。');
  }
  const info = await statOrNull(location);
  if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)) throw Error('语音模型目录包含不安全的文件。');
  return info;
}

// Status checks use a bounded scratch buffer. Serve only the exact buffer that passed the digest.
async function verified(location, file, withData = false) {
  const info = await localFile(location);
  if (!info || info.size !== file.size) return null;
  const handle = await fs.open(location, 'r');
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.size !== file.size || current.nlink !== 1 ||
        current.ino !== info.ino || current.dev !== info.dev) return null;
    const hash = createHash('sha256');
    const chunk = 128 * 1024;
    const data = Buffer.allocUnsafe(withData ? file.size : Math.min(chunk, file.size));
    let position = 0;
    while (position < file.size) {
      const offset = withData ? position : 0;
      const {bytesRead} = await handle.read(data, offset, Math.min(chunk, file.size - position), position);
      if (!bytesRead) return null;
      hash.update(data.subarray(offset, offset + bytesRead));
      position += bytesRead;
    }
    if (hash.digest('hex') !== file.sha256) return null;
    return withData ? data : true;
  } finally { await handle.close(); }
}

function sourceFor(file) {
  if (file.path.startsWith('/vendor/sherpa/')) return 'https://cdn.jsdelivr.net/npm/sherpa-onnx@2.0.4/' + path.posix.basename(file.path);
  if (file.path.startsWith('/models/zipformer-zh/')) return zhModelRoot + path.posix.basename(file.path);
  if (file.path.startsWith('/vendor/transformers/')) return runtime + path.posix.basename(file.path);
  const [, , owner, model, ...name] = file.path.split('/');
  return 'https://huggingface.co/' + owner + '/' + model + '/resolve/' + revisions[model] + '/' + name.join('/');
}

async function upstream(url, init) {
  const options = {...init, redirect:'manual'};
  let res = await fetch(url, options);
  if ([301,302,303,307,308].includes(res.status)) {
    await res.body?.cancel();
    const source = new URL(url);
    const next = new URL(res.headers.get('location') || '', url);
    const metadata = next.hostname === 'huggingface.co' &&
      next.pathname === '/api/resolve-cache/models' + source.pathname.replace('/resolve/', '/');
    const weight = source.pathname.endsWith('.onnx') &&
      ['us.aws.cdn.hf.co','cas-bridge.xethub.hf.co'].includes(next.hostname) &&
      /^\/xet-bridge-us\/[a-f0-9]{24}\/[a-f0-9]{64}$/.test(next.pathname);
    if (source.hostname !== 'huggingface.co' || next.protocol !== 'https:' || next.port ||
        next.username || next.password || next.hash || !(metadata || weight)) throw Error('模型地址无效。');
    url = next.href;
    res = await fetch(url, options);
  }
  if (res.redirected || (res.url && res.url !== url)) throw Error('语音模型下载地址无效。');
  // The signed CDN redirect is transient. Keep it out of progress, persistence and IPC.
  return {status:res.status, headers:res.headers, body:res.body};
}

async function request(fetcher, url, {start, etag, signal}) {
  const headers = start === null ? {} : {Range:'bytes=' + start + '-', 'If-Range':etag};
  const res = await fetcher(url, {
    method:'GET', signal, headers, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer'
  });
  if (res.redirected || (res.url && res.url !== url)) throw Error('语音模型下载地址无效。');
  // fetch delivers decoded bytes. The compressed length cannot safely identify a byte range.
  if (start === null && /^(gzip|br|deflate|zstd)$/i.test(res.headers.get('content-encoding'))) {
    const decoded = new Headers(res.headers);
    decoded.delete('content-encoding');
    decoded.delete('content-length');
    return {status:res.status, headers:decoded, body:res.body};
  }
  return res;
}

function createPack({root = defaultRoot, fallbackRoot, fetch:fetcher, timeoutMs = 15 * 60000, idleMs = 45000}, files, version) {
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const byPath = new Map(files.map(f => [f.path, f]));
  function snapshot(completed, received, downloading) {
    const ready = completed === files.length;
    const percent = ready ? 100 : Math.min(99, Math.floor(100 * received / totalBytes));
    return Object.freeze({version, ready, downloading, completed, total:files.length, received, totalBytes, percent});
  }
  const locations = fallbackRoot && root !== fallbackRoot ? [root, fallbackRoot] : [root];
  for (const folder of locations) {
    if (!path.isAbsolute(folder) || /^[\\/]{2}/.test(folder) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(folder))) {
      throw Error('请指定本机语音模型目录。');
    }
  }
  if (![timeoutMs, idleMs].every(ms => Number.isSafeInteger(ms) && ms > 0 && ms <= 2147483647)) {
    throw Error('语音模型下载超时设置无效。');
  }
  const location = (file, folder = root) => path.join(folder, (file.cachePath || file.path).slice(1));
  let active = null;

  // Existing fallback downloads survive a restart. No file is created by status().
  if (locations.length>1 && existsSync(fallbackRoot)) {
    const present=dir=>files.every(f=>existsSync(location(f,dir)));
    if(!present(root) && (present(fallbackRoot) || !existsSync(location(files[0]))))root=fallbackRoot;
  }
  async function scan(signal) {
    try {
      const current=await inspect(signal);
      if(current.missing.length && signal && locations.length>1 && root!==fallbackRoot){
        // Probe only during an explicit install, before requesting any model bytes.
        const probe=path.join(root,'.write-'+randomUUID());
        await localFile(probe,true);
        const handle=await fs.open(probe,'wx');
        await handle.close();
        await fs.unlink(probe);
      }
      return current;
    } catch(e) {
      if(signal?.aborted || locations.length===1 || root===fallbackRoot)throw e;
      root=fallbackRoot;
      return inspect(signal);
    }
  }
  async function inspect(signal) {
    const missing = [];
    let received = 0;
    for (const file of files) {
      signal?.throwIfAborted();
      if (await verified(location(file), file)) received += file.size;
      else missing.push(file);
    }
    return {missing, received};
  }
  async function status() {
    if (active) return active.latest;
    const {missing, received} = await scan();
    return active?.latest || snapshot(files.length - missing.length, received, false);
  }
  async function read(resource) {
    const file = byPath.get(resource);
    if (!file) throw Error('未知语音模型资源。');
    const data = await verified(location(file), file, true);
    if (!data) throw Error('语音模型缺失或校验失败，请重新下载。');
    return {data, mime:file.mime};
  }

  async function run(job) {
    const {signal} = job.controller;
    const deadline = Date.now() + timeoutMs;
    function progress(state) {
      job.latest = state;
      try { job.onProgress?.(state); } catch { /* UI may have closed. */ }
    }
    try {
      const cached = await scan(signal);
      let completed = files.length - cached.missing.length, received = cached.received;
      if (cached.missing.length) progress(snapshot(completed, received, true));
      for (const file of cached.missing) {
        signal.throwIfAborted();
        const target = location(file);
        await localFile(target, true);
        const incoming = target + '.incoming-' + randomUUID();
        const mirrored = files === zhFiles;
        const transfer = async fromMirror => {
          signal.throwIfAborted();
          const remaining = deadline - Date.now();
          if (remaining <= 0) throw Error('语音模型下载超时。');
          // Never carry a partial response or ETag between origins.
          const url = fromMirror ? 'https://wandouwork.cn/voice' + file.path :
            fetcher && files !== zhFiles ? 'https://wandou-video-workbench.netlify.app' + file.path : sourceFor(file);
          const totalMs = fromMirror ? Math.ceil(remaining / 2) : remaining;
          return download({
            url,
            destination:incoming, expectedSha256:file.sha256, maxBytes:file.size,
            idleMs:Math.min(totalMs, idleMs, fromMirror ? 12000 : idleMs), totalMs, signal,
            fetchResponse:(url, opts) => request(fetcher || upstream, url, opts),
            onProgress({bytes}) {
              const next = snapshot(completed, received + bytes, true);
              if (next.percent > job.latest.percent) progress(next);
            }
          });
        };
        try {
          const result = await transfer(mirrored).catch(error => {
            if (!mirrored || signal.aborted || error.code) throw error;
            return transfer(false);
          });
          if (result.bytes !== file.size) throw Error('语音模型长度无效。');
          await localFile(target, true);
          signal.throwIfAborted();
          await fs.rename(incoming, target);
        } finally {
          await fs.unlink(incoming).catch(e => { if (e.code !== 'ENOENT') throw e; });
        }
        received += file.size;
        completed++;
        if (completed < files.length) progress(snapshot(completed, received, true));
      }
      signal.throwIfAborted();
      progress(snapshot(completed, received, false));
      return job.latest;
    } catch (e) {
      if (signal.aborted) throw Object.assign(Error('语音模型下载已取消。'), {name:'AbortError', code:'ABORT_ERR'});
      if (/超时|总时限/.test(e.message)) throw Error('语音模型下载超时，请重试。');
      if (/校验|SHA256|超过|长度|不完整/.test(e.message)) throw Error('语音模型文件校验失败，请重试。');
      if (e.code === 'ENOSPC') throw Error('本机存储空间不足，无法下载语音模型。');
      if (e.code === 'EACCES' || e.code === 'EPERM') throw Error('无法写入本机语音模型目录。');
      throw Error('未能下载语音模型，已保留通过校验的文件，请重试。');
    }
  }

  function install({onProgress, signal} = {}) {
    if (active) return active.promise;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, {once:true});
    const job = {controller, onProgress, latest:snapshot(0, 0, true)};
    active = job;
    job.promise = run(job).finally(() => {
      active = null;
      signal?.removeEventListener('abort', abort);
    });
    return job.promise;
  }
  function cancel() { active?.controller.abort(); }
  return Object.freeze({status, install, cancel, read, files});
}

function createSpeechModel(options = {}) {
  const tiny = createPack(options, files, version);
  const small = createPack(options, smallFiles, 'whisper-small-v1');
  const zh = createPack(options, zhFiles, 'zipformer-zh-v1');
  return Object.freeze({...tiny, small, zh, cancel() {tiny.cancel();small.cancel();zh.cancel();}});
}

module.exports = {createSpeechModel, files, totalBytes, version, defaultRoot};
