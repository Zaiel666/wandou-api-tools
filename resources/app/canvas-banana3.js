function isBanana3(model) {
  return window.WandouImageCapabilities.isBanana3(model);
}

async function callBanana3(node, references, baseUrl, headers, signal) {
  const format = node.imageOutputFormat || 'png';
  const redrawSvg = format === 'svg' && node.bananaSvgMode === 'source';
  if (!headers.Authorization) throw new Error('此渠道尚未配置 API 密钥。');
  if (references.length > 14) throw new Error('Nano Banana 3 最多支持 14 张参考图。');
  if (format === 'psd' && references.length !== 1) throw new Error('PSD 分层需要一张原图。');
  if (node._requestTrace) node._requestTrace.blockRetry = true;
  const input = [];
  for (const [index, reference] of references.entries()) {
    const [resolved] = await WandouMediaUrls.materializeReferences([reference]);
    const part = await referenceToGeminiImagePart(resolved,index);
    if (!part?.inlineData?.data) throw new Error('第 '+(index+1)+' 张参考图读取失败。');
    input.push(part);
  }
  const alpha = format === 'png' && Boolean(node.transparentBackground);
  const instructions = format === 'psd'
    ? 'Decompose the source into aligned full-canvas raster layers. Return the opaque inpainted background plate first and one transparent PNG per foreground subject, in back-to-front order. Preserve positions and scale. Return each plate as a separate image.'
    : redrawSvg ? 'Return only a complete standalone SVG XML document. Redraw with editable paths and shapes in named groups and live text elements. Use a viewBox, explicit colors and static presentation attributes. Do not embed raster images, scripts, external resources, CSS imports or fonts.'
    : alpha && input.length ? 'Isolate the requested subject from the reference, preserve its appearance and use real alpha transparency.' : '';
  input.push({text:[node.prompt,instructions].filter(Boolean).join('\n') || '生成图片'});
  const size = format==='psd' && references[0]?.width && references[0]?.height
    ? references[0].width+'x'+references[0].height : node._targetSize || sizeFromRatio(node.ratio,node.resolution,references);
  const imageConfig = {aspectRatio:WandouImageCapabilities.closestRatio(size,WandouImageCapabilities.resolve(node.model).ratios),
    imageSize:format==='svg' ? '2K' : node.resolution || '1K'};
  const generationConfig={responseModalities:['TEXT','IMAGE'],imageConfig};
  if (format === 'svg') {
    imageConfig.task='SVG_LAYERING';
  } else if (format === 'psd' || alpha) {
    imageConfig.imageOutputOptions={mimeType:'image/png'};
    if (format==='psd') generationConfig.thinkingConfig={thinkingLevel:'HIGH'};
    else imageConfig.background='TRANSPARENT';
  }
  if (redrawSvg) input.at(-1).text += '\nUse this SVG canvas aspect ratio: ' + imageConfig.aspectRatio + '.';
  const body={contents:[{role:'user',parts:input}],generationConfig:redrawSvg?{responseModalities:['TEXT']}:generationConfig};
  const url=normalizeGeminiGenerateEndpoint(baseUrl,modelToApiModel(node.model).replace(/^models\//i,''));
  if (signal.aborted) throw signal.reason;
  if (node._requestTrace) node._requestTrace.dispatched=true;
  let response;
  try {
    response=await fetchMaybeProxied(url,{method:'POST',headers,body:JSON.stringify(body),signal});
  } catch (error) {
    if (format==='svg' && !redrawSvg && /HTTP\s*400|multi-turn/i.test(error.message)) throw new Error('渠道拒绝了官方分层 SVG 请求。可在「SVG 模式」选择「可编辑矢量重绘」后重新生成。');
    throw error;
  }
  if(response.status===400 && format==='svg' && !redrawSvg)throw new Error('渠道拒绝了官方分层 SVG 请求。可在「SVG 模式」选择「可编辑矢量重绘」后重新生成。');
  if (!response.ok) throw new Error('Nano Banana 3 渠道返回 HTTP '+response.status+'。请确认当前渠道已开通此模型和图像交互接口。');
  const result=await response.json();
  const parts=(result.candidates?.[0]?.content?.parts || []).filter(part=>!part.thought);
  if (redrawSvg) {
    const text=parts.map(part=>part.text || '').join('').trim();
    const xml=text.replace(/^```(?:svg|xml)?\s*\n([\s\S]*?)\n```$/i,'$1').trim();
    window.WandouNativeSvg.validate(xml);
    const url=await blobToDataUrl(new Blob([xml],{type:'image/svg+xml'}));
    return {url,urls:[url],fromApi:true,mediaType:'image',outputFormat:'svg'};
  }
  const images=parts.map(part=>part.inlineData || part.inline_data).filter(item=>item?.data);
  if (format === 'png' && !alpha) {
    const raster = images.find(item => ['image/png','image/jpeg'].includes(item.mimeType || item.mime_type));
    if (!raster) throw new Error('渠道未返回可导出为 PNG 的图片。');
    const canvas = await bananaLayerCanvas('data:'+(raster.mimeType || raster.mime_type)+';base64,'+raster.data,signal);
    const ctx = canvas.getContext('2d');
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    const url = canvas.toDataURL('image/png');
    return {url,urls:[url],fromApi:true,mediaType:'image',outputFormat:'png'};
  }
  const expected=format==='svg'?'image/svg+xml':'image/png';
  const urls=[];
  for (const part of parts) {
    const inline=part.inlineData || part.inline_data;
    const file=part.fileData || part.file_data;
    const item=inline || file;
    if (!item) continue;
    const mime=String(item.mimeType || item.mime_type).split(';')[0].trim().toLowerCase();
    if (mime!==expected && !(format==='psd' && !urls.length && mime==='image/jpeg')) continue;
    if (inline?.data) {
      urls.push('data:'+mime+';base64,'+inline.data);
    } else if (file) {
      const address=new URL(file.fileUri || file.file_uri);
      if (address.protocol==='gs:') {
        if (!/^[a-z0-9][a-z0-9.-]+$/.test(address.hostname)) throw new Error('无效的云存储桶名称。');
      } else if (address.protocol!=='https:' || address.username || address.password ||
          (address.origin!==new URL(baseUrl).origin && address.origin!=='https://storage.googleapis.com')) {
        throw new Error('渠道返回了当前无法读取的图层文件地址。');
      }
      const url=address.protocol==='gs:'?'https://storage.googleapis.com/'+address.hostname+address.pathname:address.href;
      const media=await fetchMediaWithTimeout(url,{signal,credentials:'omit',redirect:'error'},30000);
      if(!media.ok)throw new Error('图层文件读取失败（HTTP '+media.status+'），请检查文件读取权限。');
      urls.push(await blobToDataUrl(new Blob([await media.blob()],{type:mime})));
    }
  }
  if (format==='psd') {
    if (urls.length<2) throw new Error('渠道未提供足够的独立 PNG 前景及背景图层，无法生成分层 PSD（已收到 '+urls.length+' 张）。');
    return {layerFiles:urls,fromApi:true};
  }
  if (!urls.length) throw new Error('渠道未返回所选格式的图像文件（'+expected+'）。');
  if (alpha) {
    const canvas=await bananaLayerCanvas(urls[0],signal);
    if (!hasBananaAlpha(canvas)) throw new Error('模型返回的 PNG 没有透明像素。');
  }
  return {url:urls[0],urls:[urls[0]],fromApi:true,mediaType:'image',outputFormat:format};
}

async function bananaLayerCanvas(url,signal) {
  const blob=await (await fetch(url,{signal})).blob();
  const bitmap=await createImageBitmap(blob);
  try {
    const canvas=psdCanvas(bitmap.width,bitmap.height);
    canvas.getContext('2d').drawImage(bitmap,0,0);
    return canvas;
  } finally {bitmap.close()}
}

function hasBananaAlpha(canvas) {
  const context=canvas.getContext('2d');
  let visible=false,transparent=false;
  for(let y=0;y<canvas.height;y+=32){
    const pixels=context.getImageData(0,y,canvas.width,Math.min(32,canvas.height-y)).data;
    for(let i=3;i<pixels.length;i+=4){
      visible ||= pixels[i]>0; transparent ||= pixels[i]<255;
      if(visible && transparent)return true;
    }
  }
  return false;
}

async function saveBanana3Layers(node,files,ensureCurrent,signal,apiSeconds,originalSourceUrl) {
  // Member orders return layer records. The earlier adapter returns data URLs.
  // Use the same original bytes for PSD composition and the layer archive.
  const urls=files.map((file,index)=>{
    if(typeof file==='string' && file)return file;
    if(typeof file?.dataUrl==='string' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(file.dataUrl))return file.dataUrl;
    throw new Error('第 '+(index+1)+' 个图层没有可读取的图片。');
  });
  const layers=[];
  let width=0,height=0,missingAlpha=false;
  for(const [i,url] of urls.entries()){
    const canvas=await bananaLayerCanvas(url,signal);
    ensureCurrent();
    width=Math.max(width,canvas.width);
    height=Math.max(height,canvas.height);
    if(i && !hasBananaAlpha(canvas))missingAlpha=true;
    layers.push({name:i?'前景 '+i:'背景',canvas});
  }
  // Preserve original layer sizes and positions. Only the preview uses the union of their bounds.
  const composite=psdCanvas(width,height);
  const context=composite.getContext('2d');
  const mixedSizes=layers.some(({canvas})=>canvas.width!==width||canvas.height!==height);
  for(const {canvas} of layers)context.drawImage(canvas,0,0);
  const writer=await ensurePsdWriter();
  ensureCurrent();
  const buffer=writer.writePsd({width,height,canvas:composite,children:layers},{compress:true,generateThumbnail:false});
  const preview=originalSourceUrl ? null : composite.toDataURL('image/png');
  const exported={blob:new Blob([buffer],{type:'image/vnd.adobe.photoshop'}),name:'分层图片-'+Date.now()+'.psd',
    mode:'banana-layers',layerNames:layers.map(layer=>layer.name),sourceUrl:originalSourceUrl || preview,node};
  const originals=[];
  for (const [index,url] of urls.entries()) {
    const blob=await (await fetch(url,{signal})).blob();
    const name=String(index+1).padStart(2,'0')+'-'+layers[index].name+(blob.type==='image/jpeg'?'.jpg':blob.type==='image/webp'?'.webp':'.png');
    originals.push({blob,name});
  }
  exported.layerZip=await makeLayerZip(originals);
  exported.sourceMediaRef=originalSourceUrl
    ? window.WandouMediaUrls?.storedReference(originalSourceUrl)
    : localMediaPrefix+await window.WandouMediaHash.idAsync(preview);
  ensureCurrent();
  if (!originalSourceUrl) node.references=[{url:preview,mediaType:'image',width,height}];
  const isCurrent=()=>{try{ensureCurrent();return true}catch{return false}};
  const persisted=await persistNodeExport(node,'psd',exported,isCurrent);
  ensureCurrent();
  if (!persisted && originalSourceUrl && node.exportArtifact?.kind === 'psd') delete node.exportArtifact;
  if (persisted) {
    try {
      const metadata=await WandouExportStore.save(exported.layerZip);
      ensureCurrent();
      node.exportArtifact.layerZip=metadata;
    } catch (error) { ensureCurrent(); }
  }
  psdExportFiles.set(node.id,exported);
  if (!originalSourceUrl) Object.assign(node,{pending:false,apiReturned:true,apiSeconds,mediaType:'image',mediaUrl:preview,previewUrl:preview,fullUrl:preview,sourceUrl:preview,
    title:node.psdOutputMode==='zip'?'PNG 分层包':'PSD 分层',width,height,originalWidth:width,originalHeight:height,
    psdByteLength:exported.blob?.size||0,zipByteLength:exported.layerZip?.size||0});
  node.psdLayerNames=exported.layerNames;
  node.status=persisted?(node.psdOutputMode==='zip'?'PNG 分层包已生成，共 '+layers.length+' 个图层。':'PSD 已生成，共 '+layers.length+' 个图层。'):'分层文件仅保留在当前会话，请立即下载。';
  if(mixedSizes)node.status+='图层尺寸不同，已按原尺寸左上对齐。';
  if(missingAlpha)node.status+='部分前景未返回可用的透明区域，已保留原图层。';
  refreshRenderedNode(node.id);
  await saveCanvasState();
}

// Each file in the archive is an independent source layer. PNG/JPEG are already compressed.
async function makeLayerZip(files) {
  const table = Uint32Array.from({length:256}, (_,n) => {
    for (let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
    return n>>>0;
  });
  const local=[], central=[];
  let offset=0, directorySize=0;
  for (const file of files) {
    const bytes=new Uint8Array(await file.blob.arrayBuffer());
    const name=new TextEncoder().encode(file.name);
    let crc=0xffffffff;
    for (const byte of bytes) crc=table[(crc^byte)&255]^(crc>>>8);
    crc=(~crc)>>>0;
    const header=new Uint8Array(30), entry=new Uint8Array(46);
    const h=new DataView(header.buffer), c=new DataView(entry.buffer);
    h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x800,true);
    h.setUint16(12,0x21,true); h.setUint32(14,crc,true);
    h.setUint32(18,bytes.length,true); h.setUint32(22,bytes.length,true); h.setUint16(26,name.length,true);
    c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true);
    entry.set(header.subarray(4,30),6); c.setUint32(42,offset,true);
    local.push(header,name,file.blob); central.push(entry,name);
    offset+=header.length+name.length+bytes.length; directorySize+=entry.length+name.length;
    if (offset+directorySize>0xffffffff) throw Error('分层文件超出 ZIP 大小上限。');
  }
  const tail=new Uint8Array(22), end=new DataView(tail.buffer);
  end.setUint32(0,0x06054b50,true); end.setUint16(8,files.length,true); end.setUint16(10,files.length,true);
  end.setUint32(12,directorySize,true); end.setUint32(16,offset,true);
  return new Blob([...local,...central,tail],{type:'application/zip'});
}

async function archiveBananaLayers(exported, node) {
  if (exported.layerZip instanceof Blob) return exported.layerZip;
  if (node.exportArtifact?.layerZip) return WandouExportStore.load(node.exportArtifact.layerZip);
  // Older projects only saved the PSD. Restore the layer origin in the full canvas.
  const writer=await ensurePsdWriter();
  const psd=writer.readPsd(await exported.blob.arrayBuffer(),{useImageData:true,skipCompositeImageData:true});
  const files=[];
  for (const [index,layer] of (psd.children || []).entries()) {
    if (!layer.imageData) throw Error('无法读取 PSD 图层。');
    const canvas=psdCanvas(psd.width,psd.height);
    canvas.getContext('2d').putImageData(layer.imageData,layer.left||0,layer.top||0);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw Error('无法导出图层图片。');
    files.push({name:String(index+1).padStart(2,'0')+'.png',blob});
  }
  if(files.length<2) throw Error('未找到独立图层。');
  return makeLayerZip(files);
}
