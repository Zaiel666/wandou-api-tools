(function (global) {
  'use strict';
  const pattern = /^wandou-media:\/\/[a-f0-9]{64}\/([A-Za-z0-9_-]{1,100})$/;
  const urls = new Map();
  // Only pending/failed undo writes need a safety copy. Keep this bounded;
  // oversized entries remain inline in their existing history snapshot.
  const history = new Map();
  let historyBytes = 0;
  function retainHistory(id, value) {
    if (history.has(id)) return true;
    const bytes = value.length * 2;
    if (historyBytes + bytes > 64 * 1024 * 1024) return false;
    history.set(id, value); historyBytes += bytes; return true;
  }
  function forgetHistory(id) {
    const value = history.get(id);
    if (value !== undefined) { historyBytes -= value.length * 2; history.delete(id); }
  }
  const fields = ['url', 'maskUrl', 'maskSelectionUrl', 'doodleUrl', 'markupUrl'];
  function displaySources(item) {
    if (!item) return [];
    const ref = item.type === 'result' && item.references?.[0];
    const output = [item.previewUrl, item.mediaUrl, item.fullUrl, item.url, ref?.previewUrl, ref?.url].filter(Boolean);
    const remote = value => /^https?:/i.test(value);
    return [...new Set([...output.filter(value => !remote(value)), ...output.filter(remote),
      item.previewSourceUrl, item.mediaSourceUrl, item.fullSourceUrl, item.sourceUrl].filter(value => typeof value === 'string' && value))];
  }
  function storedReference(value) {
    const match = typeof value === 'string' && pattern.exec(value);
    return match ? `indexed-media:${match[1]}` : '';
  }
  async function resolve(id) {
    if (!global.wandouShell?.getCanvasMediaUrl) return '';
    if (urls.has(id)) return urls.get(id);
    const task = global.wandouShell.getCanvasMediaUrl({ id }).then(result => {
      return result?.success && storedReference(result.url) === `indexed-media:${id}` ? result.url : '';
    }).catch(() => '');
    urls.set(id, task);
    if (urls.size > 512) urls.delete(urls.keys().next().value);
    const result = await task;
    if (!result) urls.delete(id);
    return result;
  }
  async function toDataUrl(value) {
    if (typeof value === 'string' && value.startsWith('indexed-media:')) {
      const readable = typeof getLocalMedia === 'function' ? await getLocalMedia(value) : await resolve(value.slice('indexed-media:'.length));
      if (!readable || readable.startsWith('indexed-media:')) throw new Error('本地参考图暂时无法读取，请恢复图片后重试，未发送生成请求');
      return toDataUrl(readable);
    }
    if (!storedReference(value)) return value;
    const response = await fetch(value);
    if (!response.ok) throw new Error('本地原图读取失败，请重新打开项目或恢复原图');
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error('本地原图转换失败')); reader.readAsDataURL(blob);
    });
  }
  async function downloadRaster(url, signal) {
    const response = await fetchMediaWithTimeout(url, {signal, cache:'default'}, 60000);
    return response.blob();
  }
  // A signed URL can be single-use. Share only in-flight reads, never keep
  // the signed URL or decoded payload in a cache once its readers leave.
  const receipts = new Map();
  async function receiveRaster(url, signal) {
    signal?.throwIfAborted();
    let receipt = receipts.get(url);
    if (!receipt) {
      const controller = new AbortController();
      receipt = {controller, readers:0, result:readRaster(url,controller.signal)};
      receipts.set(url,receipt);
    }
    receipt.readers++;
    try {
      return await abortablePromise(receipt.result,signal);
    } finally {
      if (--receipt.readers === 0) {
        receipts.delete(url);
        if (signal?.aborted) receipt.controller.abort();
      }
    }
  }
  async function readRaster(url, signal) {
    let blob;
    try {
      blob = await downloadRaster(url, signal);
    } catch (error) {
      const transient = error?.mediaDownload && (error.name === 'TimeoutError' || error.retryMedia);
      if (signal.aborted || !transient) throw error;
      // Retry one failed GET, not an expired/denied URL or a decode error.
      await new Promise(resolve=>setTimeout(resolve,350));
      signal.throwIfAborted();
      blob = await downloadRaster(url, signal);
    }
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const prefix = String.fromCharCode(...header);
    let mime = blob.type.split(';')[0].toLowerCase();
    if (prefix.startsWith('\x89PNG\r\n\x1a\n')) mime = 'image/png';
    else if (header[0] === 255 && header[1] === 216 && header[2] === 255) mime = 'image/jpeg';
    else if (prefix.startsWith('GIF8')) mime = 'image/gif';
    else if (prefix.startsWith('RIFF') && prefix.endsWith('WEBP')) mime = 'image/webp';
    if (!mime.startsWith('image/') || mime === 'image/svg+xml') throw new Error('图片链接返回了无法读取的图片内容。');
    const raster = mime === blob.type ? blob : blob.slice(0, blob.size, mime);
    const preview = URL.createObjectURL(raster);
    try {
      const dimensions = await getImageDimensions(preview);
      if (!dimensions.width || !dimensions.height) throw new Error('下载的图片无法解码。');
      signal?.throwIfAborted();
      return await blobToDataUrl(raster);
    } finally {
      URL.revokeObjectURL(preview);
    }
  }
  async function retryReceivedRaster(node) {
    const source = node.sourceUrl;
    if (!node.imageReceiptError || node.receivingImageUrl || !/^https?:\/\//i.test(source)) return;
    const project = activeProjectId;
    const current = () => project === activeProjectId && nodes.includes(node) && node.sourceUrl === source;
    node.receivingImageUrl = source;
    refreshRenderedNode(node.id);
    try {
      const raw = await receiveRaster(source);
      if (!current()) return;
      const thumbnail = await createPreviewImageUrl(raw, 320, true);
      const dimensions = await getImageDimensions(raw);
      if (!current()) return;
      Object.assign(node, dimensions, {sourceUrl:raw, fullUrl:raw, mediaUrl:raw, previewUrl:thumbnail || raw, status:""});
      node.references = [{url:raw, mediaType:"image", ...dimensions, name:node.title || "扩图"}];
      delete node.resolutionProcessing;
      finishReceipt(node);
    } catch (error) {
      if (current()) node.imageReceiptError = error?.message || "下载中断";
    } finally {
      delete node.receivingImageUrl;
      if (project === activeProjectId && nodes.includes(node)) {
        refreshRenderedNode(node.id);
        await saveCanvasState();
      }
    }
  }
  function restoreReceipt(node, canResize) {
    if (node.type !== 'result' || node.mediaType !== 'image' || node.pending) return;
    const source = node.fullUrl || node.sourceUrl;
    if (!/^https?:\/\//i.test(source)) return;
    // A 2.0 interrupted download was saved as an incomplete resize. On
    // reopen, rendering that URL as <img> could consume it before recovery.
    if (!node.imageReceiptError && node.resolutionProcessing === 'incomplete' &&
        /图片下载|下载图片/.test(node.resolutionError || node.status || '')) {
      node.imageReceiptError = '上次图片下载未完成';
    }
    if (!node.imageReceiptError) return;
    if (!node.sourceUrl) node.sourceUrl = source;
    if (canResize && (node.retryDownloadWithResolution || node.outputResolutionReady)) {
      node.retryDownloadWithResolution = true;
      node.outputResolutionReady = true;
      node.resolutionProcessing = 'incomplete';
    }
  }
  function finishReceipt(node) {
    delete node.receivingImageUrl;
    delete node.imageReceiptError;
    delete node.retryDownloadWithResolution;
    delete node.errorDetails;
    for (const link of links.filter(item => item.to === node.id)) {
      const parent = nodes.find(item => item.id === link.from);
      if (!parent || !/^\d+ 张(?:扩图|图片)尚未下载/.test(parent.status || '')) continue;
      const children = new Set(links.filter(item => item.from === parent.id).map(item => item.to));
      const count = nodes.filter(item => children.has(item.id) && item.imageReceiptError).length;
      setNodeStatus(parent.id, count ? count + " 张图片尚未下载，可在结果卡片重试。" : "");
    }
  }
  async function materializeReferences(references = []) {
    const cache = new Map(), result = [];
    for (const reference of references) {
      const copy = { ...reference };
      for (const field of fields) {
        const value = copy[field];
        if (!storedReference(value) && !(typeof value === 'string' && value.startsWith('indexed-media:'))) continue;
        if (!cache.has(value)) cache.set(value, toDataUrl(value));
        copy[field] = await cache.get(value);
      }
      result.push(copy);
    }
    return result;
  }
  async function materializeMessages(messages = []) {
    const cache = new Map(), result = [];
    for (const message of messages) {
      if (!Array.isArray(message.content)) { result.push(message); continue; }
      const content = [];
      for (const item of message.content) {
        const value = item?.image_url?.url;
        if (!storedReference(value) && !(typeof value === 'string' && value.startsWith('indexed-media:'))) { content.push(item); continue; }
        if (!cache.has(value)) cache.set(value, toDataUrl(value));
        content.push({ ...item, image_url: { ...item.image_url, url: await cache.get(value) } });
      }
      result.push({ ...message, content });
    }
    return result;
  }
  global.WandouMediaUrls = { isRuntimeUrl: value => Boolean(storedReference(value)), storedReference, resolve, toDataUrl, materializeReferences, materializeMessages,
    displaySources, receiveRaster, retryReceivedRaster, restoreReceipt, finishReceipt, retainHistory, forgetHistory, historyValue: id => history.get(id) || '' };
})(window);
