(() => {
  'use strict';
  const {$,all,controls,args,on,listen,choice,show,range,uploader,notify,picture,canvas,png,save,sendImage,transform}=window.WandouCreative;
  const stage=$('#compare-stage'),split=$('#split-range'),before=$('#before-img'),after=$('#after-img'),mask=$('#wm-mask');
  const info=$('#stage-status-text'),quality=$('#upscale-out-dim'),paintInfo=$('#wm-status');
  const [feather,denoise,sharp,brush,blend]=all('aside input[type=range]');
  const labels={cutout:'本机抠图',upscale:'本机放大',watermark:'本机修复'};
  let mode='cutout',profile=0,side=4096,background='',manual=false,hasPaint=false,painting=false;
  let source,result,sourceURL='',resultURL='',busy=false,version=0;
  function dimensions() {
    if(!source) return {};
    const s=side/Math.max(source.width,source.height);
    return {width:Math.max(1,Math.round(source.width*s)),height:Math.max(1,Math.round(source.height*s))};
  }
  const dim = ({width,height})=>width+' × '+height+' px';
  function status() {
    const drawing=source&&mode==='watermark'&&manual&&!result;
    stage.toggleAttribute('data-paint',Boolean(drawing));
    mask.hidden=!drawing;
    split.disabled=Boolean(drawing);
    $('#before-layer').style.clipPath=drawing?'none':'inset(0 '+(100-split.value)+'% 0 0)';
    $('#split-divider').style.left=split.value+'%';
    $('#split-percent-label').textContent=split.value+'%';
    $('#after-badge-text').textContent=result?labels[mode]:'处理后';
    $('#stage-dim-text').textContent=result?dim(result):source?dim(source):'—';
    quality.textContent=source?dim(dimensions()):'—';
    show($('#upscale-loupe'),!!result&&mode==='upscale');
    if(result) $('#upscale-loupe').textContent=dim(result);
    if(drawing) {
      const r=before.getBoundingClientRect(),p=stage.getBoundingClientRect();
      const s=Math.min(r.width/source.width,r.height/source.height);
      const w=source.width*s,h=source.height*s;
      Object.assign(mask.style,{width:w+'px',height:h+'px',left:(r.left-p.left+(r.width-w)/2)+'px',top:(r.top-p.top+(r.height-h)/2)+'px'});
    }
  }
  function clearResult(){
    version++;
    if(resultURL) URL.revokeObjectURL(resultURL);
    resultURL='';result=null;
    if(sourceURL) after.src=sourceURL;
    info.textContent=source?'原图已载入 · '+labels[mode]:'请上传本地图片';
    status();
  }
  function resetMask() {
    hasPaint=false;painting=false;
    mask.getContext('2d').clearRect(0,0,mask.width,mask.height);
    paintInfo.textContent=manual?'在原图上涂抹，按 Ctrl + Z 清空选区':'自动检测仅适合小面积浅色角标';
  }
  const upload=controls('请选择本地')[0];
  const picker=uploader(upload,'image/png,image/jpeg,image/webp',async(file,current)=>{
    const bitmap=await picture(file);
    if(!current()){bitmap.close();return;}
    source?.close();
    if(sourceURL) URL.revokeObjectURL(sourceURL);
    source=bitmap;sourceURL=URL.createObjectURL(file);
    before.src=sourceURL;before.hidden=after.hidden=false;
    const s=Math.min(1,2048/Math.max(source.width,source.height));
    mask.width=Math.max(1,Math.round(source.width*s));mask.height=Math.max(1,Math.round(source.height*s));
    resetMask(); clearResult();
  });
  listen(before,status,'load');
  new ResizeObserver(status).observe(stage);
  listen(stage,()=>{if(!source) picker.click();});
  on('selectSample',()=>notify('原稿未附该示例图片，请上传自己的素材'));
  choice(controls('switchToolMode'),b=>{
    mode=b.dataset.mode;
    Object.keys(labels).forEach(key=>show($('#panel-'+key),key===mode));
    clearResult();
  });
  on('resetSplit',()=>{split.value=52; status();});
  listen(split,status,'input');
  choice(controls('cutout-model'),(_,i)=>{profile=i;clearResult();});
  choice(controls('wm-mode'),(_,i)=>{manual=i===1; resetMask();clearResult();});
  choice(controls('setUpscaleFactor'),(_,i)=>{side=[2048,4096,7680][i];clearResult();},1);
  on('selectUpscaleModel',()=>notify('此处仅提供本机缩放与锐化。云端模型暂未开放，不会发起收费请求'));
  [feather,denoise,sharp,brush,blend].forEach((el,i)=>{
    range(el,$('#'+['feather','denoise','sharpen','brush','blend'][i]+'-val'),v=>v+([0,3].includes(i)?' px':'%'),clearResult);
  });
  listen($('#panel-cutout input[type=checkbox]'),clearResult,'change');
  const wheel=$('#bg-color-wheel'), panel=$('#color-wheel-panel');
  function setBg(value){
    background=value;
    if(value) {
      wheel.value=value;
      $('#custom-color-dot').style.background=value;
      $('#custom-hex-label').textContent=value.toUpperCase();
    }
    clearResult();
  }
  choice([$('#btn-bg-checker'),$('#btn-bg-custom')],(_,i)=>{
    show(panel,!!i && (panel.classList.contains('hidden') || panel.hidden));
    setBg(i?wheel.value:'');
  });
  on('applyCustomBgColor',b=>setBg(args(b)[0]));
  listen(wheel,()=>setBg(wheel.value),'input');
  listen(document,(_,e)=>{
    if(e.key==='Escape')show(panel,false);
    if(e.ctrlKey&&e.key.toLowerCase()==='z'&&manual&&mode==='watermark'){resetMask();clearResult();}
  },'keydown');
  const pen=mask.getContext('2d');
  function point(e,start) {
    const rect=mask.getBoundingClientRect(),factor=mask.width/rect.width;
    const x=(e.clientX-rect.left)*factor,y=(e.clientY-rect.top)*factor;
    if(start) {
      pen.strokeStyle='#ef4444';pen.lineWidth=+brush.value*factor;pen.lineCap='round';pen.lineJoin='round';
      pen.beginPath();pen.moveTo(x,y);
    }
    pen.lineTo(x+.01,y);pen.stroke();pen.beginPath();pen.moveTo(x,y);
    hasPaint=true; paintInfo.textContent='已选取修复区域 · Ctrl + Z 清空';
  }
  listen(mask,(_,e)=>{painting=true;mask.setPointerCapture(e.pointerId);point(e,true);},'pointerdown');
  listen(mask,(_,e)=>{if(painting) point(e,false);},'pointermove');
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(mask,()=>painting=false,type);
  on('runProcessing',async()=>{
    if(!source) throw Error('请先上传图片');
    if(busy) return;
    if(mode==='watermark'&&manual&&!hasPaint) throw Error('请先涂抹需要去除的区域');
    if(mode==='upscale'&&!parent.confirm('使用本机高质量缩放、降噪和锐化处理，不调用云端模型，不扣豆。继续处理？')) return;
    const opts={profile,background,shadow:$('#panel-cutout input[type=checkbox]').checked,feather:+feather.value,
      sharp:+sharp.value,denoise:+denoise.value,blend:+blend.value,...(mode==='upscale'?dimensions():{})};
    const id=version;
    busy=true;
    info.textContent='本机处理中…';
    const buttons=controls('runProcessing');
    buttons.forEach(b=>b.disabled=true);
    let output;
    try {
      output=await transform(mode,source,opts,mode==='watermark'&&manual?mask:null);
      if(id!==version) return;
      const c=canvas(output.width,output.height);
      c.getContext('bitmaprenderer').transferFromImageBitmap(output);
      const blob=await png(c);
      if(id!==version) return;
      if(resultURL) URL.revokeObjectURL(resultURL);
      result=c; resultURL=URL.createObjectURL(blob);
      after.src=resultURL;
      info.textContent=labels[mode]+'完成 · 拖动对比检查效果';
      status();
    } finally {
      output?.close();
      if(info.textContent==='本机处理中…') info.textContent='处理未完成，原图已保留';
      buttons.forEach(b=>b.disabled=false);
      busy=false;
    }
  });
  on('exportResult',async()=>{
    if(!result) throw Error('请先处理图片');
    return save(await png(result),'豌豆-'+labels[mode]+'.png');
  });
  on('已发送至节点画布',()=>sendImage(result));
  window.addEventListener('pagehide',()=>{
    source?.close();
    if(sourceURL) URL.revokeObjectURL(sourceURL);
    if(resultURL) URL.revokeObjectURL(resultURL);
  });
  resetMask();status();
})();
