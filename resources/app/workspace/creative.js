(() => {
  'use strict';
  const workspace = parent.wandouWorkspace;
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const notify = message => workspace.notify(message);
  const fail = error => notify(error?.message || '操作未完成，请重试');
  const controls = key => all('[data-proto]').filter(b => b.dataset.proto.includes(key));
  const args = b => [...b.dataset.proto.matchAll(/'([^']*)'/g)].map(m => m[1]);
  function listen(el, fn, type = 'click') {
    if (!el) return;
    el.addEventListener(type, async e => {
      try { await fn(el, e); } catch (error) { fail(error); }
    });
  }
  const on = (key, fn) => controls(key).forEach(b => listen(b, fn));
  function choice(buttons, fn, first = 0) {
    if (!buttons.length) return;
    let current = buttons[first];
    current.setAttribute('aria-pressed','true');
    buttons.forEach((b,i) => listen(b, async () => {
      if (current !== b) {
        [current.className,b.className] = [b.className,current.className];
        current.setAttribute('aria-pressed','false');
        b.setAttribute('aria-pressed','true');
        current = b;
      }
      await fn(b,i);
    }));
  }
  function show(el, visible) {
    el.classList.toggle('hidden', !visible);
    el.hidden = !visible;
  }
  function range(el, badge, fmt = String, fn = () => {}) {
    const update = () => { badge.textContent = fmt(+el.value); fn(+el.value); };
    listen(el, update, 'input');
    update();
  }
  function uploader(el, accept, fn) {
    const field = document.createElement('input');
    field.type = 'file';
    field.accept = accept;
    field.hidden = true;
    document.body.append(field);
    let generation = 0;
    async function read(file) {
      if (!file) return;
      const number = ++generation;
      await fn(file, () => number === generation);
    }
    listen(field, async () => {
      const file = field.files[0];
      field.value = '';
      await read(file);
    }, 'change');
    listen(el, () => field.click());
    const drop = el.closest('[data-drop]') || el;
    listen(drop, (_,e) => e.preventDefault(), 'dragover');
    listen(drop, (_,e) => {e.preventDefault(); return read(e.dataTransfer.files[0]);}, 'drop');
    return field;
  }
  async function picture(file, maxMB = 40) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw Error('请选择 JPG、PNG 或 WebP 图片');
    if (file.size > maxMB * 1048576) throw Error('图片不能超过 '+maxMB+' MB');
    const image = await createImageBitmap(file).catch(() => null);
    if (!image) throw Error('图片无法读取，请检查文件');
    if (image.width * image.height > 48000000) { image.close(); throw Error('图片像素过大，请先缩小后再导入'); }
    return image;
  }
  function canvas(w,h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  const png = c => new Promise((resolve,reject) => c.toBlob(blob => blob ? resolve(blob) : reject(Error('生成 PNG 失败'))));
  async function save(blob, name) {
    if (!blob?.size) throw Error('没有可保存的内容');
    if (parent.wandouShell?.saveFileAs && /\.(png|webm|mp4|gif|txt|wav|m4a)$/i.test(name)) {
      const result = await parent.wandouShell.saveFileAs(name,new Uint8Array(await blob.arrayBuffer()),blob.type.split(';')[0]);
      if (result?.canceled) return false;
      if (!result?.success) throw Error(result?.error || '保存失败');
      notify('已保存 '+(result.filename || name));
    } else {
      const a = document.createElement('a');
      a.download = name;
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href),60000);
    }
    return true;
  }
  async function copy(text) {
    if (!text.trim()) throw Error('还没有可以复制的内容');
    await navigator.clipboard.writeText(text);
    notify('已复制');
  }
  async function sendImage(c) {
    if (!c) throw Error('请先完成图片处理');
    const data = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('无法读取图片'));
      png(c).then(blob => reader.readAsDataURL(blob),reject);
    });
    if (!await workspace.sendImage(data)) notify('画布未接收图片，请重试或先导出');
  }
  window.WandouCreative = {workspace,$,all,notify,fail,controls,args,on,listen,choice,show,range,uploader,picture,canvas,png,save,copy,sendImage};
})();

// Keep pixel loops off the UI thread. Input bitmaps are clones, so a rejected job
// never discards the imported source or commits half an edit.
(() => {
  function pixelTask() {
    function cutout(ctx,w,h,opts) {
      const image=ctx.getImageData(0,0,w,h), p=image.data, n=w*h;
      const corners=[0,w-1,n-w,n-1].map(i=>p.slice(i*4,i*4+4));
      const q=new Uint32Array(n), mask=new Uint8Array(n);
      let end=0;
      const limit=[38,23,54][opts.profile||0];
      function mark(i) {
        if(mask[i]) return;
        mask[i]=1;
        const j=i*4;
        let d=255;
        for (const c of corners) {
          if(!p[j+3]) {d=0;break;}
          if(c[3]<8) continue;
          d=Math.min(d,Math.max(Math.abs(c[0]-p[j]),Math.abs(c[1]-p[j+1]),Math.abs(c[2]-p[j+2])));
        }
        if(d>limit) return;
        q[end++]=i;
        p[j+3]=opts.shadow?Math.min(p[j+3],Math.floor(d*1.5)):0;
      }
      for(let x=0;x<w;x++){mark(x);mark(n-w+x);}
      for(let y=0;y<h;y++){mark(y*w);mark(y*w+w-1);}
      for(let k=0;k<end;k++){
        const i=q[k];
        if(i%w) mark(i-1);
        if(i%w<w-1) mark(i+1);
        if(i>=w) mark(i-w);
        if(i<n-w) mark(i+w);
      }
      if(!end||end===n) throw Error('未找到独立主体，请尝试背景对比更明显的图片');
      ctx.putImageData(image,0,0);
      if(opts.feather) {
        const buffer=new OffscreenCanvas(w,h), b=buffer.getContext('2d');
        b.filter='blur('+opts.feather+'px)';
        b.drawImage(ctx.canvas,0,0);
        ctx.globalCompositeOperation='destination-in';
        ctx.drawImage(buffer,0,0);
      }
      if(opts.background) {
        ctx.globalCompositeOperation='destination-over';
        ctx.fillStyle=opts.background;ctx.fillRect(0,0,w,h);
      }
    }
    function enhance(ctx,w,h,opts) {
      const amount=opts.sharp/95-opts.denoise/125;
      if(!amount || w<3 || h<3) return;
      // Include the next line in each strip and carry the unmodified previous line.
      let last;
      for(let y=1;y<h-1;y+=96) {
        const rows=Math.min(96,h-y-1);
        const src=ctx.getImageData(0,y-1,w,rows+2).data;
        if(last) src.set(last);
        last=src.slice(rows*w*4,(rows+1)*w*4);
        const result=new ImageData(src.slice(w*4,(rows+1)*w*4),w,rows);
        const r=result.data;
        for(let row=0;row<rows;row++) for(let x=1;x<w-1;x++) {
          let i=(row*w+x)*4;
          for(let c=0;c<3;c++,i++){
            const j=i+w*4,avg=(src[j-4]+src[j+4]+src[i]+src[j+w*4])*.25;
            r[i]=src[j]+(src[j]-avg)*amount;
          }
        }
        ctx.putImageData(result,0,y);
      }
    }
    function repair(ctx,w,h,opts,selection) {
      const image=ctx.getImageData(0,0,w,h), p=image.data;
      const mask=new Uint8Array(w*h), q=new Uint32Array(w*h);
      let total=0,end=0;
      if(selection) {
        const layer=new OffscreenCanvas(w,h).getContext('2d');
        layer.drawImage(selection,0,0,w,h);
        const a=layer.getImageData(0,0,w,h).data;
        for(let i=0;i<w*h;i++) if(a[i*4+3]>0) {mask[i]=1; total++;}
      } else {
        // Constrain automatic retouching to small bright, low-chroma corner marks.
        for(let y=0;y<h;y++) for(let x=0;x<w;x++){
          if ((y>h*.16 && y<h*.84)||(x>w*.27&&x<w*.73)) continue;
          const i=y*w+x,j=i*4;
          if(p[j+3] && Math.min(p[j],p[j+1],p[j+2])>216 && Math.max(p[j],p[j+1],p[j+2])-Math.min(p[j],p[j+1],p[j+2])<12) {mask[i]=1; total++;}
        }
        if (total>w*h*.02) throw Error('亮区过多，无法可靠识别，请选择手动涂抹');
      }
      if (!total || total===w*h) throw Error('没有可修复的区域，请选择手动涂抹后重试');
      function adjacent(i,visit){
        if(i%w) visit(i-1);
        if(i%w<w-1) visit(i+1);
        if(i>=w) visit(i-w);
        if(i<w*(h-1)) visit(i+w);
      }
      for(let i=0;i<mask.length;i++) if(mask[i]) adjacent(i,j=>{
        if(!mask[j] && mask[i]===1){q[end++]=i;mask[i]=2;}
      });
      for(let k=0;k<end;k++){
        const i=q[k],sum=[0,0,0,0];
        let count=0;
        adjacent(i,j=>{
          if(mask[j]===1) {q[end++]=j;mask[j]=2;}
          if(mask[j]) return;
          for(let c=0;c<4;c++)sum[c]+=p[j*4+c];
          count++;
        });
        if(!count) continue;
        mask[i]=0;
        const alpha=opts.blend/100;
        for(let c=0;c<4;c++) p[i*4+c]=p[i*4+c]*(1-alpha)+alpha*sum[c]/count;
      }
      ctx.putImageData(image,0,0);
    }
    self.onmessage=({data:{source,selection,mode,opts}})=>{
      try {
        const w=opts.width||source.width,h=opts.height||source.height;
        const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});
        ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,w,h);
        if(mode==='cutout') cutout(ctx,w,h,opts);
        if(mode==='upscale') enhance(ctx,w,h,opts);
        if(mode==='watermark') repair(ctx,w,h,opts,selection);
        const image=c.transferToImageBitmap();
        self.postMessage({image},[image]);
      } catch (e) { self.postMessage({error:e.message}); }
      finally {source.close();selection?.close();}
    };
  }
  window.WandouCreative.transform=async (mode,bitmap,opts={},mask=null) => {
    if(mode!=='upscale' && bitmap.width*bitmap.height>24000000) throw Error('本机修图请使用 2400 万像素以内的图片');
    const source=await createImageBitmap(bitmap),selection=mask?await createImageBitmap(mask):null;
    const url=URL.createObjectURL(new Blob(['('+pixelTask.toString()+')()'],{type:'application/javascript'}));
    let worker;
    try{
      worker=new Worker(url);
      return await new Promise((resolve,reject)=>{
        worker.onerror=()=>reject(Error('本机图片处理失败，请换用尺寸较小的图片'));
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.image);
        worker.postMessage({source,selection,mode,opts},selection?[source,selection]:[source]);
      });
    } finally {
      worker?.terminate(); URL.revokeObjectURL(url);
      source.close();selection?.close();
    }
  };
})();
