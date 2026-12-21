/* Native vectors keep their original XML; previews and raster output remain separate. */
function nativeSvgRequested(node) {
  return node?.imageOutputFormat === 'svg' || node?.outputFormat === 'svg'
    || (node?.type === 'result' && String(node?.mimeType || '').split(';')[0].trim().toLowerCase() === 'image/svg+xml');
}

function nativeSvgModelSupported(model) {
  if (window.WandouImageCapabilities.isBanana3(model)) return true;
  return /^gpt-image-2\.6-(?:sunburst|flare)$/.test(String(imageGenerationApiModel(model)).toLowerCase());
}

function nativeSvgFormatRowHtml(node) {
  if (node.type !== 'generator') return '';
  const busy=imageGenerationJobs.has(node.id)||vectorJobs.has(node.id);
  const options=window.WandouImageOptions.render({...node, model:imageGenerationApiModel(node.model)}, {includeFormat:true, compact:true, localVectorAvailable:true, disabled:busy});
  if (!nativeSvgRequested(node)) return options;
  const method=svgOutputMethod(node), local=method!=='model', format=local?(node.vectorFormat||'svg'):'svg';
  const supported=nativeSvgModelSupported(node.model);
  const choice=(value,label,selected,unavailable=false)=>`<option value="${value}"${selected===value?' selected':''}${unavailable?' disabled':''}>${label}</option>`;
  const fileTypes=local?(method==='trace'?['svg','ai','eps']:['svg','ai']):['svg'];
  const lock=busy?' disabled':'';
  return options+`<div class="vector-output-pair">
    <div class="vector-choice"><span>输出方式</span><select aria-label="输出方式" data-vector-method${lock}>${choice('model','模型生成',method,!supported)}${choice('trace','本地颜色描摹',method)}${choice('preserve','本地嵌入原图',method)}</select></div>
    <div class="vector-choice"><span>文件格式</span><select aria-label="文件格式" data-vector-file${fileTypes.length===1?' disabled':lock}>${fileTypes.map(f=>choice(f,f==='ai'?'AI（PDF 兼容）':f.toUpperCase(),format)).join('')}</select></div></div>
    ${local?'<small class="vector-local-hint">使用第 1 张参考图，本地处理。'+(method==='preserve'?'文件中保留位图。':'按颜色生成可编辑路径。')+'</small>':''}
    ${local && nodeExportRecord(node,'vector')?'<button type="button" data-vector-save>下载已转换文件</button>':''}`;
}
function svgOutputMethod(node) {
  if (['trace','preserve'].includes(node.vectorMode)) return node.vectorMode;
  return 'model';
}
function localSvgConversion(node) {
  return node?.type==='generator' && nativeSvgRequested(node) && svgOutputMethod(node)!=='model';
}
function bindVectorOutputControls(wrap,node) {
  for(const select of wrap.querySelectorAll('[data-vector-method],[data-vector-file]')){
    select.addEventListener('change',()=>{
      if(imageGenerationJobs.has(node.id)||vectorJobs.has(node.id))return;
      pushHistory();
      if(select.hasAttribute('data-vector-method')){
        node.vectorMode=select.value;
        if(node.vectorMode==='model'||(node.vectorMode==='preserve'&&node.vectorFormat==='eps'))node.vectorFormat='svg';
      }else node.vectorFormat=select.value;
      invalidateNodeExport(node,'vector');node.status='';render();
    });
  }
  wrap.querySelector('[data-vector-save]')?.addEventListener('click',()=>downloadVectorExport(node.id));
}

function nativeSvgRequestError(node, references = []) {
  if (!nativeSvgRequested(node)) return '';
  if (node.type !== 'generator') return '原生 SVG 请使用图片生成节点；图片编辑、抠图和扩图请使用 PNG。';
  if (!nativeSvgModelSupported(node.model)) return '原生 SVG 需要 GPT-Image-2.6 Flare 或 Sunburst。请切换模型或选择 PNG。';
  if (node.autoSplit) return '原生 SVG 暂不使用自动拆分，请关闭自动拆分后生成。';
  if (references.length > 16) return 'SVG 编辑最多支持 16 张参考图，请减少参考图后再生成。';
  return '';
}

function imageResponseMime(value, fallback = 'image/png') {
  const formats = { png:'image/png', jpeg:'image/jpeg', jpg:'image/jpeg', webp:'image/webp', gif:'image/gif', svg:'image/svg+xml' };
  const format = formats[String(value?.output_format || value?.outputFormat || '').toLowerCase()];
  const explicit = String(value?.mime_type || value?.mimeType || '').split(';')[0].toLowerCase();
  return format || (Object.values(formats).includes(explicit) ? explicit : fallback);
}

async function nativeSvgReferenceFile(blob, index) {
  const vector = await window.WandouNativeSvg.prepare(blob, {previewMaxEdge:2048});
  if (vector.previewFallback || !vector.previewUrl.startsWith('data:image/png')) throw new Error('SVG 参考图转换失败，原件已保留；请先导出 PNG 副本再作为参考图。');
  const raster = await fetch(vector.previewUrl).then(response => response.blob());
  return new File([raster], `reference-${index + 1}.png`, {type:'image/png'});
}

async function svgEditReferenceFile(reference, index, signal) {
  try {
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    if (!reference?.url) throw new Error('缺少图片');
    const response = await fetchMaybeProxied(reference.url, {signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    const type = await window.WandouImageExport.detectFileType(blob);
    let file;
    if (type === 'image/svg+xml') file = await nativeSvgReferenceFile(blob, index);
    else {
      if (!['image/png','image/jpeg','image/webp'].includes(type)) throw new Error('请使用 PNG、JPEG、WebP 或 SVG 图片');
      file = new File([blob], `reference-${index + 1}.${type === 'image/jpeg' ? 'jpg' : type.split('/')[1]}`, {type});
    }
    const bitmap = await createImageBitmap(file);
    try { if (!(bitmap.width > 0 && bitmap.height > 0)) throw new Error('图片无法解码'); }
    finally { bitmap.close(); }
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    return file;
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw error;
    throw new Error(`第 ${index + 1} 张 SVG 参考图读取失败：${error.message}。未发送生成请求，请重新上传这张图片。`);
  }
}

async function completeNativeSvgResult({sourceNode, pending, rawUrl, signal, ensureCurrent, apiSeconds, startedAt}) {
  if (!window.WandouNativeSvg) throw new Error('SVG 处理组件未加载，请重新打开软件。');
  let input = rawUrl;
  if (!/^data:/i.test(input)) {
    const response = await fetchMediaWithTimeout(input, {signal}, 20000);
    if (!response.ok) throw new Error('SVG 原文件读取失败，请检查渠道返回的文件。');
    input = await response.blob();
  }
  ensureCurrent();
  const vector = await window.WandouNativeSvg.prepare(input, {signal, previewMaxEdge:640,
    allowRasterLayers:window.WandouImageCapabilities.isBanana3(sourceNode.model) && sourceNode.bananaSvgMode==='native'});
  ensureCurrent();
  const comparison = window.WandouImageOutputContract.compare(pending.outputRequest, {format:'svg',width:vector.width,height:vector.height});
  const totalSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  Object.assign(pending, {
    pending:false, apiReturned:true, apiSeconds, totalSeconds, mediaType:'image',
    imageOutputFormat:'svg', outputFormat:'svg', mimeType:'image/svg+xml',
    fullUrl:vector.dataUrl, sourceUrl:vector.dataUrl, mediaUrl:vector.dataUrl,
    previewUrl:vector.previewUrl || vector.dataUrl,
    width:vector.width, height:vector.height, originalWidth:vector.width, originalHeight:vector.height,
    resolutionProcessing:'native-vector', outputResolutionReady:false, outputLongEdgeTarget:0,
    outputComparison:comparison, outputRatioMismatch:comparison.ratioMismatch, resolutionError:'', errorDetails:'',
    transparent:vector.hasTransparency ?? Boolean(sourceNode.transparentBackground),
    status:(window.WandouImageCapabilities.isBanana3(sourceNode.model) && sourceNode.bananaSvgMode!=='native'?'矢量重绘 SVG 已生成。':'原生 SVG 已生成。') + (comparison.message || '保留可编辑矢量原文件；下载可选择保存位置。') + (vector.previewFallback ? '缩略图暂不可用，正在显示矢量预览。' : '')
  });
  pending.references = [{url:vector.dataUrl, mediaType:'image', width:vector.width, height:vector.height, name:pending.title || 'SVG 矢量图'}];
  setNodeStatus(pending.id, pending.status);
  refreshRenderedNode(pending.id);
  if (!sourceNode._deferCanvasSave) await saveCanvasState();
}
