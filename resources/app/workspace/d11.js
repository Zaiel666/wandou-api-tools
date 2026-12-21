(() => {
  'use strict';
  const { $,all,args,notify,controls,on,listen,show,choice,range,canvas,uploader,picture,png,save,sendImage,transform }=window.WandouCreative;
  const engine=window.WandouPosterEngine;
  const cards=all('#tpl-grid .tpl-card'), preview=$('#poster-preview'), stage=$('#poster-canvas'), timeline=$('#time-slider');
  const controlsPanel=['content','rhythm','frame','project'];
  const text=id=>$('#'+id+'-input').value.trim();
  const project=()=>text('project-name').replace(/[<>:"/\\|?*]/g,'-')||'豌豆海报';
  const fields=['main-title','sub-title','left-note','right-note','edition-note'];
  const [scale,amp,stagger,size,leading]=all('#tab-content input[type=range],#tab-rhythm input[type=range],#tab-frame input[type=range]');
  const exportButton=controls('exportPoster')[0], assetButton=controls('已保存至')[0];
  const status=$('#export-info');
  let index=7, colors=['#1A1B1E','#C9EB76','#E6E8F0'], motion='wave', speed=1, duration=5;
  let width=900,height=1200,ext='mp4', fps=60, uhd=false, subject=null;
  let phase=.66, playing=!matchMedia('(prefers-reduced-motion: reduce)').matches,last=0,raf,busy=false,cancel=false;
  const effects=['pulse','perspective','skew','orbitalring','gyroscope','softflag'];
  const state=()=>({
    title:text(fields[0]),subtitle:text(fields[1]),topLeft:text(fields[2]),topRight:text(fields[3]),detailText:text(fields[4]),
    effect:effects[index]||engine.catalog[index][0],size:+size.value*100/26,weight:900,
    background:colors[0],accent:colors[1],foreground:colors[2],smallText:$('#toggle-notes').checked,
    decoration:$('#toggle-notes').checked,subjectImage:subject,subjectScale:+scale.value,
    index,motion,amp:+amp.value,stagger:stagger.value/100,leading:leading.value/100,transparent:false
  });
  function paint(c,s,f) {
    const w=c.width,h=c.height,x=c.getContext('2d'), t=f*Math.PI*2;
    x.save();
    if (s.index===7) {
      x.clearRect(0,0,w,h);
      if(!s.transparent) {x.fillStyle=s.background;x.fillRect(0,0,w,h);}
      const unit=Math.min(w/330,h/405);
      x.translate(w/2,h/2); x.scale(unit,unit);
      const font=26*s.size/100, line=s.title.replace(/\n/g,' ');
      x.textAlign='center';x.textBaseline='middle';x.font='900 '+font+'px "Microsoft YaHei", sans-serif';
      for(let i=0;i<9;i++) {
        x.save();
        x.translate(0,(i-4)*font*s.leading);
        const d=Math.sin(t+i*s.stagger)*s.amp;
        const solid=i%3!==0;
        x.fillStyle=i===4?s.accent:s.foreground;
        x.strokeStyle=s.foreground; x.lineWidth=1.4;
        if(s.motion==='skew') x.transform(1,0,d/32,1,0,0);
        else if(s.motion==='pulse') x.scale(1+d/90,1+d/90);
        else if(s.motion==='marquee') x.translate((i%2?1:-1)*f*290,0);
        else x.translate(d,0);
        for(const dx of s.motion==='marquee'?[-580,-290,0,290,580]:[0]){
          if(solid) x.fillText(line,dx,0,278); else x.strokeText(line,dx,0,278);
        }
        x.restore();
      }
      if(s.smallText){
        x.font='500 10px monospace'; x.fillStyle=s.foreground;
        for(const [str,right,bottom] of [[s.topLeft,false,false],[s.topRight,true,false],[s.subtitle,false,true],[s.detailText,true,true]]){
          x.textAlign=right?'right':'left';
          x.fillText(str,(right?1:-1)*(w/unit/2-20),(bottom?1:-1)*(h/unit/2-26),w/unit*.42);
        }
      }
    } else {
      engine.draw(c,s,f);
    }
    x.restore();
    if(s.subjectImage && !['gyroscope','typeglobe','cylinder','helix'].includes(s.effect)){
      const image=s.subjectImage, z=Math.min(w*s.subjectScale/100/image.width,h*.87/image.height);
      x.drawImage(image,(w-image.width*z)/2,(h-image.height*z)/2,image.width*z,image.height*z);
    }
  }
  function refresh() {
    paint(preview,state(),phase);
    timeline.max=duration*10;
    timeline.value=Math.round(phase*duration*10);
    $('#time-display').textContent=(phase*duration).toFixed(1)+' / '+duration.toFixed(1)+' 秒';
    $('#play-icon').textContent=playing?'pause':'play_arrow';
  }
  function run(now) {
    if (!playing||document.hidden) return;
    if (now-last>31) {
      phase=(phase+Math.min(100,now-last)*speed/(duration*1000))%1;
      last=now;refresh();
    }
    raf=requestAnimationFrame(run);
  }
  function play(active) {
    playing=active;
    cancelAnimationFrame(raf);
    last=performance.now();
    refresh();
    if(playing&&!document.hidden)raf=requestAnimationFrame(run);
  }
  function resize() {
    const z=Math.min(1,800/Math.max(width,height));
    preview.width=Math.round(width*z);preview.height=Math.round(height*z);
    stage.style.aspectRatio=width+' / '+height;
    stage.style.maxWidth=Math.min(455,440*width/height)+'px';
    $('#pv-dim-label').textContent=width+' × '+height;
    refresh();
  }
  function outputInfo() {
    status.textContent=(ext==='gif'?15:fps)+' FPS · '+ext.toUpperCase()+(uhd&&ext!=='gif'?' · 4K':'');
  }
  choice(controls('filterTemplates'),b=>{
    const cat=args(b)[0];
    cards.forEach(card=>card.hidden=cat!=='all' && card.dataset.cat!==cat);
  });
  choice(cards,(b,i)=>{
    const [,name,bg,accent]=args(b);
    index=i;
    if(bg.startsWith('#')) colors=[bg,accent,i===3?'#18191D':'#E6E8F0'];
    $('#pv-tpl-name').textContent=name+' / 实时预览';
    refresh();
  },7);
  choice(controls('switchInspectorTab'),b=>controlsPanel.forEach(key=>show($('#tab-'+key),args(b)[0]===key)));
  on('togglePlay',()=>play(!playing));
  const themeButton=$('button[aria-label="切换明暗主题"]');
  function syncTheme(theme) {
    document.documentElement.dataset.theme=theme;
    $('span',themeButton).textContent=theme==='dark'?'dark_mode':'light_mode';
  }
  syncTheme(document.documentElement.dataset.theme||'light');
  listen(themeButton,()=>{
    const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
    parent.WandouTheme?.set(theme);
    syncTheme(theme);
  });
  listen(timeline,()=>{phase=timeline.value/(duration*10);play(false);},'input');
  listen(document,()=>play(playing),'visibilitychange');
  for(const id of fields) listen($('#'+id+'-input'),refresh,'input');
  listen($('#toggle-notes'),refresh,'change');
  choice(controls('setMotionType'),b=>{motion=args(b)[0];refresh();});
  choice(controls('setSpeed'),(_,i)=>{speed=[.5,1,1.5,2][i];},1);
  choice(controls('setDuration'),(_,i)=>{duration=[3,5,8][i];refresh();},1);
  choice(controls('setAspect'),b=>{[width,height]=args(b)[1].split(' × ').map(Number);resize();});
  choice(controls('setPalette'),b=>{colors=args(b);refresh();});
  choice(controls('selectExportFmt'),(_,i)=>{ext=['mp4','gif','webm','png'][i];outputInfo();});
  const fpsToggle=controls('60 fps')[0],uhdToggle=controls('4K 超清渲染')[0];
  const active=fpsToggle.className,inactive=uhdToggle.className;
  listen(fpsToggle,b=>{fps=fps===60?30:60;b.className=fps===60?active:inactive;outputInfo();});
  listen(uhdToggle,b=>{uhd=!uhd;b.className=uhd?active:inactive;outputInfo();});
  const replace=controls('尚未添加产品图片')[0],upload=controls('产品主体图')[0];
  function setSubject(bitmap){
    subject?.close();subject=bitmap;
    replace.lastElementChild.textContent=bitmap?'移除产品':'未添加产品';
    refresh();
  }
  uploader(upload,'image/png,image/jpeg,image/webp',async(file,current)=>{
    const img=await picture(file,8);
    if(current()&&!busy) setSubject(img);else img.close();
  });
  listen(upload,(_,e)=>{if(e.key==='Enter'||e.key===' ')upload.click();},'keydown');
  listen(replace,()=>{if(subject)setSubject(null);else upload.click();});
  on('已启用智能移除背景',async b=>{
    if(!subject)throw Error('请先上传产品图片');
    const old=subject;
    b.disabled=true;
    try {
      const img=await transform('cutout',old,{feather:1});
      if(subject===old&&!busy)setSubject(img);else img.close();
    } finally {b.disabled=false;}
  });
  [scale,amp,stagger,size,leading].forEach((input,i)=>{
    range(input,$('#'+['subject-scale','amp','stagger','font-size','leading'][i]+'-badge'),
      v=>[v+'%',v+' px',(v/100).toFixed(2)+' rad',v+' px',(v/100).toFixed(2)][i], refresh);
  });
  function snapshot() {
    const c=canvas(width,height);
    paint(c,state(),phase);
    return c;
  }
  on('已发送至节点画布',()=>sendImage(snapshot()));
  listen(assetButton,async b=>{
    if(!parent.WandouAssetImport?.save) throw Error('当前窗口无法保存到资产库，请返回工作台打开');
    b.disabled=true;
    try{
      const record=await parent.WandouAssetImport.save(await png(snapshot()),project()+'.png','文字动态');
      if(!record?.success)throw Error(record?.error||'未写入资产库');
      notify(record.duplicate?'当前画面已在资产库中':'当前画面已保存到资产库 · 文字动态');
    } finally {b.disabled=false;}
  });

  function zipParts() {
    const body=[],directory=[],crcTable=Uint32Array.from({length:256},(_,n)=>{
      for(let k=0;k<8;k++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;
      return n>>>0;
    });
    let offset=0,count=0;
    function header(size,fields) {
      const data=new Uint8Array(size), view=new DataView(data.buffer);
      for(const [at,value,len=2] of fields) view[len===4?'setUint32':'setUint16'](at,value,true);
      return data;
    }
    return {
      add(image) {
        const name=new TextEncoder().encode('frame-'+String(++count).padStart(4,'0')+'.png');
        let crc=0xffffffff;
        for(const n of image)crc=crcTable[(crc^n)&255]^(crc>>>8);
        const common=header(26,[[0,20],[8,33],[10,crc^0xffffffff,4],[14,image.length,4],[18,image.length,4],[22,name.length]]);
        body.push(header(4,[[0,0x04034b50,4]]),common,name,image);
        directory.push(header(6,[[0,0x02014b50,4],[4,20]]),common,header(14,[[10,offset,4]]),name);
        offset+=30+name.length+image.length;
        if(offset>350*1024*1024) throw Error('序列超过本机 350 MB 保护上限，请缩短时长或关闭 4K');
      },
      close(){
        const bytes=directory.reduce((sum,b)=>sum+b.length,0);
        return new Blob([...body,...directory,header(22,[[0,0x06054b50,4],[8,count],[10,count],[12,bytes,4],[16,offset,4]])],{type:'application/zip'});
      }
    };
  }
  function gifParts(c) {
    const {width:w,height:h}=c,table=[];
    for(let i=0;i<256;i++) table.push(Math.round((i>>5)*255/7),Math.round(((i>>2)&7)*255/7),(i&3)*85);
    const parts=['GIF89a',Uint8Array.of(w,w>>8,h,h>>8,247,0,0),new Uint8Array(table),Uint8Array.of(33,255,11),'NETSCAPE2.0',Uint8Array.of(3,1,0,0,0)];
    return {
      add(frame){
        const rgba=c.getContext('2d').getImageData(0,0,w,h).data;
        const delay=Math.round((frame+1)*100/15)-Math.round(frame*100/15);
        parts.push(Uint8Array.of(33,249,4,4,delay,0,0,0,44,0,0,0,0,w,w>>8,h,h>>8,0,8));
        const bytes=[],map=new Map();
        let bits=0,n=0,size=9,next=258,prefix;
        function put(code){
          bits|=code<<n;n+=size;
          while(n>=8){bytes.push(bits&255);bits>>>=8;n-=8;}
        }
        put(256);
        for(let i=0;i<rgba.length;i+=4) {
          const pixel=(rgba[i]&224)|((rgba[i+1]&224)>>3)|(rgba[i+2]>>6);
          if(prefix===undefined){prefix=pixel;continue;}
          const key=prefix*256+pixel;
          if(map.has(key)){prefix=map.get(key);continue;}
          put(prefix);
          if(next===1<<size&&size<12)size++;
          if(next===4096){put(256);map.clear();size=9;next=258;}
          else map.set(key,next++);
          prefix=pixel;
        }
        put(prefix);if(next===1<<size&&size<12)size++;put(257);
        if(n)bytes.push(bits);
        const data=new Uint8Array(bytes.length+Math.ceil(bytes.length/255)+1);
        for(let j=0,k=0;j<bytes.length;j+=255){
          const count=Math.min(255,bytes.length-j);
          data[k++]=count;data.set(bytes.slice(j,j+count),k);k+=count;
        }
        parts.push(data);
      },
      close(){return new Blob([...parts,Uint8Array.of(59)],{type:'image/gif'});}
    };
  }
  async function frames(c,s,seconds,gif) {
    const total=Math.round(seconds*(gif?15:fps)), encoder=gif?gifParts(c):zipParts();
    for(let i=0;i<total;i++) {
      if(cancel)return null;
      paint(c,s,i/total);
      if(gif) encoder.add(i);
      else encoder.add(new Uint8Array(await (await png(c)).arrayBuffer()));
      status.textContent='导出 '+(i+1)+' / '+total;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    return encoder.close();
  }
  async function video(c,s,seconds) {
    const type=ext==='webm'?'video/webm;codecs=vp9':'video/mp4';
    if(!window.MediaRecorder?.isTypeSupported(type)) throw Error('系统不支持此视频编码，请在“项目”中更换导出格式');
    const stream=c.captureStream(fps),chunks=[];
    let recorder,frame,timer;
    try {
      recorder=new MediaRecorder(stream,{mimeType:type, videoBitsPerSecond:uhd?20000000:7500000});
      await new Promise((resolve,reject)=>{
        recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
        recorder.onstop=resolve;
        recorder.onerror=()=>reject(Error('视频编码失败'));
        recorder.start(120);
        const start=performance.now();
        function next(now) {
          const f=Math.max(0,Math.min(1,(now-start)/(seconds*1000)));
          paint(c,s,f);
          status.textContent='导出中 '+Math.round(f*100)+'%';
          if(cancel||f>=1){if(recorder.state!=='inactive')recorder.stop();return;}
          frame=requestAnimationFrame(next);
        }
        frame=requestAnimationFrame(next);
        timer=setTimeout(()=>reject(Error('视频录制超时，请保持页面可见')),seconds*1000+8000);
      });
      return new Blob(chunks,{type:type.split(';')[0]});
    } finally {
      clearTimeout(timer);cancelAnimationFrame(frame);
      if(recorder&&recorder.state!=='inactive')recorder.stop();
      stream.getTracks().forEach(t=>t.stop());
    }
  }
  listen(exportButton,async b=>{
    if(busy){cancel=true;return;}
    if(!text('main-title')) throw Error('请先输入主标题');
    const isGif=ext==='gif',scaleFactor=(isGif?640:uhd?3840:Math.max(width,height))/Math.max(width,height);
    const c=canvas(Math.round(width*scaleFactor/2)*2,Math.round(height*scaleFactor/2)*2);
    const s={...state(),transparent:ext==='webm'},wasPlaying=playing;
    paint(c,s,0);
    busy=true;cancel=false;play(false);
    const locked=all('main button,main input,main textarea').filter(el=>!el.disabled&&el!==b);
    locked.forEach(el=>el.disabled=true);
    const label=b.lastElementChild;
    label.textContent='取消导出';
    try {
      const seconds=duration/speed;
      const blob=isGif||ext==='png'?await frames(c,s,seconds,isGif):await video(c,s,seconds);
      if(!cancel)await save(blob,project()+'.'+(ext==='png'?'zip':ext));
      else notify('已取消导出');
    } finally {
      busy=false;
      locked.forEach(el=>el.disabled=false);
      label.textContent='导出动态海报';
      play(wasPlaying);outputInfo();
    }
  });
  const observer=new IntersectionObserver(entries=>entries.forEach(({target, isIntersecting})=>{
    if(!isIntersecting)return;
    const i=cards.indexOf(target.closest('.tpl-card'));
    engine.draw(target,{...state(),effect:engine.catalog[i][0],sample:true,preview:true,subjectImage:null,title:'文字\n动起来'},.33);
    observer.unobserve(target);
  }),{rootMargin:'120px'});
  all('.tpl-card canvas').forEach(c=>observer.observe(c));
  window.addEventListener('pagehide',()=>{cancel=true;cancelAnimationFrame(raf);observer.disconnect();subject?.close();});
  resize();play(playing);outputInfo();
})();
