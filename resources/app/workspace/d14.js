(() => {
  'use strict';
  const {$,all,controls,args,on,listen,choice,show,range,uploader,notify,save,copy,fail} = window.WandouCreative;
  const audio = new Audio(), transcript = $('#transcript'), draft = $('#view-tts textarea');
  const [speakers,cleanWords,srt] = all('#panel-asr input[type=checkbox]');
  const [speed,pitch] = all('#panel-tts input[type=range]');
  const mic = $('#mic-record-btn'), modeTabs = all('.a-mode-tab');
  let recordingTimer=null, recordingStart=0;
  let mode='asr', media=null, recorder=null, stream=null, url='', elapsed=0, speech, locale='zh-CN', busy=false;
  const pad = n => String(n).padStart(2,'0');
  const clock = t => pad(Math.floor(t/60))+':'+pad(Math.floor(t%60));
  const time = t => pad(Math.floor(t/3600))+':'+clock(t%3600)+','+String(Math.floor(t*1000)%1000).padStart(3,'0');
  const duration = () => isFinite(audio.duration) ? audio.duration : elapsed;
  const seek = $('#seek'), bars = [...seek.children];
  const text = () => {
    const raw = transcript.value.trim();
    if (!raw) throw Error('请先输入文稿或完成本地转写');
    const lines = raw.split(/\r?\n/).filter(line => !line.includes('-->') && !/^\d+$/.test(line.trim()));
    let value = (raw.includes('-->') ? lines.join('\n') : raw).trim();
    if (!speakers.checked) value=value.replace(/^说话人\s*[\dA-Za-z]+[：:]\s*/gm,'');
    return cleanWords.checked ? value.replace(/(^|[，。！？\n])\s*(嗯+|呃+)[，、 ]+/g,'$1') : value;
  };
  function update() {
    if(recorder){
      const live=clock(Math.max(0,performance.now()-recordingStart)/1000);
      $('#timecode').textContent=live;
      $('#audio-position').textContent='录音中 '+live;
      return;
    }
    const total=duration(), t=audio.currentTime;
    $('#audio-length').textContent=clock(total);
    $('#audio-position').textContent=clock(t)+' / '+clock(total);
    $('#timecode').textContent=clock(t);
    $('#asr-play-icon').textContent=audio.paused ? 'play_arrow':'pause';
    const f = total>0 ? t/total : 0;
    seek.setAttribute('aria-valuenow',String(Math.round(f*100)));
    bars.forEach((b,i) => {
      b.classList.toggle('bg-light-primary',i<bars.length*f);
      b.classList.toggle('bg-light-outline-variant',i>=bars.length*f);
    });
  }
  for (const type of ['timeupdate','durationchange','loadedmetadata','pause','play','ended']) listen(audio, update, type);
  listen(seek, (_,e) => { if(duration()) audio.currentTime=duration()*Math.min(1,Math.max(0,(e.clientX-seek.getBoundingClientRect().left)/seek.clientWidth)); });
  listen(seek, (_,e) => {
    if (['ArrowLeft','ArrowRight'].includes(e.key)) audio.currentTime=Math.max(0,Math.min(duration(),audio.currentTime+(e.key==='ArrowLeft'?-5:5)));
  },'keydown');
  function load(blob,name,seconds=0) {
    if(job)throw Error('请先取消当前操作，再更换音频');
    timeline=null;
    audio.pause();
    if(url) URL.revokeObjectURL(url);
    media=blob;
    elapsed=seconds;
    url=URL.createObjectURL(blob);
    audio.src=url;
    $('#audio-name').textContent=name;
    update();
  }
  listen(audio,()=>notify('系统无法播放这段音频，请换用 MP3、M4A 或 WAV 格式'),'error');
  on('toggleAsrPlay',async () => {
    if(recorder||busy)throw Error('请先停止录音');
    if(!media) throw Error('请先上传音频或录音');
    if (audio.paused) await audio.play(); else audio.pause();
  });
  uploader(controls('请选择本地')[0],'.mp3,.wav,.m4a,.ogg,.webm,audio/*',file => {
    if (busy || recorder) throw Error('请先结束录音');
    if(!/\.(mp3|wav|m4a|ogg|webm|flac)$/i.test(file.name)||!file.size) throw Error('请选择有效的音频文件');
    if (media && !parent.confirm('替换当前音频？未保存的录音会丢失，文稿仍将保留。')) return;
    load(file,file.name);
  });
  function release() {
    clearInterval(recordingTimer);
    recordingTimer=null;
    if(recorder)recorder.onstop=recorder.onerror=recorder.ondataavailable=null;
    stream?.getTracks().forEach(t => t.stop());
    recorder=null;
    stream=null;
    $('#mic-btn-text').textContent='开始实时录音';
    mic.firstElementChild.textContent='mic';
    update();
  }
  on('toggleRecording',async () => {
    if(job)throw Error('请先取消当前操作，再开始录音');
    if(busy) return;
    if(recorder) { if(recorder.state==='recording') recorder.stop(); return; }
    if (media && !parent.confirm('开始新的录音？请先保存需要保留的当前音频。')) return;
    busy=true;
    audio.pause();
    report('正在等待麦克风权限…');
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(closed||!mic.isConnected) return release();
      const chunks=[];
      const current=recorder=new MediaRecorder(stream);
      current.ondataavailable=e=>{ if(current===recorder&&e.data.size) chunks.push(e.data); };
      current.onerror=()=>{
        if(current!==recorder)return;
        release();report('录音中断，请检查麦克风授权。原音频和文稿已保留。');
      };
      current.onstop=()=>{
        if(current!==recorder||closed)return;
        const type=current.mimeType || 'audio/webm';
        const file=new Blob(chunks,{type});
        release();
        if(!file.size)return report('未取得录音，请检查麦克风后重试。');
        load(file,'本地录音.'+(type.includes('mp4')?'m4a':'webm'),(performance.now()-recordingStart)/1000);
        if(ready&&variant==='zh'&&!transcript.value.trim())void recognize();
        else report(ready?'录音已保留在本页，点击「本地转写」识别。':'录音已保留在本页，请先选择下载本地模型。');
      };
      current.start(1000);
      recordingStart=performance.now();
      update();
      recordingTimer=setInterval(update,500);
      report(ready&&variant==='zh'&&!transcript.value.trim()?'正在录音，停止后自动在本机识别普通话。':'正在录音，停止后可在本机转写。');
      $('#mic-btn-text').textContent='停止录音';
      mic.firstElementChild.textContent='stop';
    } catch(e) {
      release();
      if(!closed)report(e.name==='NotAllowedError'?'麦克风权限未开启，请在系统设置中允许录音，或上传音频。':'麦克风不可用，请检查设备连接或上传音频文件。');
    }
    finally { busy=false; }
  });
  for(const b of [$('#audio-download'),$('#online-transcribe')]) {
    b.style.cursor='pointer';
    listen(b,(_,e)=>{ if(e.key==='Enter'||e.key===' ') b.click(); },'keydown');
  }
  listen($('#audio-download'),()=>{
    if(recorder||busy)throw Error('请先停止录音');
    if(!media)throw Error('请先录音或选择音频文件');
    return save(media,$('#audio-name').textContent);
  });
  listen($('#online-transcribe'),()=>{
    if(recorder) throw Error('请先停止录音并保存');
    if(!parent.wandouDesktopTabs?.open) throw Error('请在桌面端使用在线转写');
    if(parent.confirm('打开原在线录音工具？请自行选择要转写的音频，本页不会上传文件或传送文稿。'))
      parent.wandouDesktopTabs.open('https://wandou-video-workbench.netlify.app/','录音视频转文字');
  });
  const action=$('#local-transcribe'), status=$('#asr-status'), shell=parent.wandouShell;
  const languages=controls('selectAsrOpt');
  let ready=false, job=null, timeline=null, language=null, closed=false;
  let variant='tiny', choices=false;
  const setting='wandou.d14.localModel';
  const labels={tiny:'轻量版',small:'增强版',zh:'中文快版'};
  const validKey=key=>Object.hasOwn(labels,key);
  try{const saved=localStorage.getItem(setting);if(validKey(saved))variant=saved}catch{}
  const op=(name,key)=>key==='tiny'?name:name+'-'+key;
  const stateFor=key=>shell.speechModel(op('status',key));
  const report=message=>{status.textContent=message};
  const modelURL='wandou-speech://local/';
  function display(label,message){
    action.textContent=label;
    action.disabled=false;
    report(message);
  }
  function idle(info){
    ready=info?.ready===true;
    choices=info?.choices===true;
    variant=validKey(info?.key)?info.key:'tiny';
    if(ready&&choices)try{localStorage.setItem(setting,variant)}catch{}
    const size=Number(info?.totalBytes);
    const estimate=size>0?'约 '+Math.round(size/1048576)+' MiB，':'';
    if(choices){
      if(ready&&variant==='zh')languages[1]?.click();
      display(ready?'本地转写':'下载本地模型',ready?'已安装'+labels[variant]+'，右键「本地转写」可切换模型。':'点击选择本地模型，仅在本机识别，不上传录音。');
      return;
    }
    display(ready?'本地转写':'下载本地模型',ready?'已安装本地模型。选择音频或录音后，点击「本地转写」。':'首次使用需下载模型，'+estimate+'仅在本机识别，不上传录音。');
  }
  async function inspect(){
    if(!shell?.speechModel){report('请在桌面客户端打开本地识别。');action.textContent='本地转写';return}
    action.disabled=true;
    try{
      let state=await stateFor(variant);
      if(!state?.ready&&variant!=='tiny')state=await stateFor('tiny');
      if(!closed)idle(state);
    }
    catch{if(!closed){ready=null;display('重新检查','无法检查本地模型，请重试。')}}
  }
  const unsubscribe=shell?.onSpeechProgress?.(({received,totalBytes})=>{
    if(job?.kind!=='install'||!(totalBytes>0)||!Number.isFinite(received))return;
    const percent=Math.max(0,Math.min(100,Math.floor(received*100/totalBytes)));
    report(percent<100?'正在下载本地模型 '+percent+'% · 不上传录音':'正在校验模型文件…');
  });
  async function choose(){
    if(!choices)return install('tiny');
    if(job||action.disabled||busy||recorder||closed)return;
    action.disabled=true;
    try{
      const picked=await shell.speechModel('choose');
      if(closed||!picked||!validKey(picked.key))return;
      if(picked.ready)idle(picked);
      else await install(picked.key);
    }catch{if(!closed)report('无法选择模型，请重试。')}
    finally{if(!closed&&!job)action.disabled=false}
  }
  async function install(key){
    const task=job={kind:'install'};
    display('取消下载','正在准备下载本地模型…');
    try{
      const state=await shell.speechModel(op('install',key));
      if(job!==task)return;
      if(!state?.ready)throw Error('download');
      idle(state);
    }catch{
      if(job===task){
        if(ready)display('本地转写','下载失败，原模型仍可使用。右键「本地转写」重试。');
        else display('重试下载','下载或校验失败。请检查网络和可用磁盘空间后重试。');
      }
    }finally{if(job===task)job=null}
  }
  // Self-contained module worker. Only reviewed, local, read-only model files
  // are visible to the runtime. No audio or transcript crosses the desktop IPC.
  function chineseRecognizer(){
    // The pinned sherpa-onnx 2.0.4 loader mounts Node's native filesystem.
    // Keep Emscripten's memory filesystem instead, with only in-memory POSIX paths.
    function memoryPaths(){
      const normalize=s=>new URL(s,'https://memory.invalid/').pathname;
      const resolve=(...items)=>items.reduce((prev,s)=>normalize(s.startsWith('/')?s:prev.replace(/\/$/,'')+'/'+s),'/');
      function relative(source,dest){
        const a=normalize(source).split('/').filter(Boolean),b=normalize(dest).split('/').filter(Boolean);
        while(a.length&&a[0]===b[0]){a.shift();b.shift()}
        return [...a.map(()=>'..'),...b].join('/');
      }
      return {posix:{resolve,relative},isAbsolute:s=>s.startsWith('/'),normalize,dirname:s=>s.slice(0,s.lastIndexOf('/'))||'/',
        basename:s=>s.slice(s.lastIndexOf('/')+1),join:(...s)=>normalize(s.join('/').replace(/\/+/g,'/'))};
    }
    async function loadEngine(){
      const base='wandou-speech://local/';
      const get=fetch.bind(self);
      self.fetch=async()=>{throw Error('Local resources only')};
      const read=async path=>{
        const response=await get(base+path,{method:'GET',credentials:'omit',redirect:'error'});
        if(!response.ok)throw Error('Missing local file');
        return new Uint8Array(await response.arrayBuffer());
      };
      const decode=async name=>new TextDecoder().decode(await read('vendor/sherpa/'+name));
      const impl=await decode('sherpa-onnx-wasm-nodejs.js'),asr=await decode('sherpa-onnx-asr.js');
      const start=impl.indexOf('if(ENVIRONMENT_IS_NODE){NODEFS.staticInit()}');
      const end=impl.indexOf('{if(Module["noExitRuntime"])',start);
      if(start<=0||end<=start||!impl.includes('require("path")'))throw Error('Unknown runtime');
      const bundle=[impl.slice(0,start).replace('require("path")','('+memoryPaths.toString()+')()'),
        impl.slice(end),'\n',asr,'\nexport {Module,createOnlineRecognizer};'];
      const url=URL.createObjectURL(new Blob(bundle,{type:'text/javascript'}));
      let runtime;
      try{runtime=await import(url)}finally{URL.revokeObjectURL(url)}
      const mod=await runtime.Module({wasmBinary:await read('vendor/sherpa/sherpa-onnx-wasm-nodejs.wasm')});
      for(const name of ['model.int8.onnx','tokens.txt'])mod.FS.writeFile('/'+name,await read('models/zipformer-zh/'+name));
      const recognizer=runtime.createOnlineRecognizer(mod,{
        featConfig:{sampleRate:16000,featureDim:80},
        modelConfig:{zipformer2Ctc:{model:'/model.int8.onnx'},tokens:'/tokens.txt',numThreads:1,provider:'cpu',debug:0},
        decodingMethod:'greedy_search',maxActivePaths:4,enableEndpoint:0
      });
      for(const name of ['model.int8.onnx','tokens.txt'])mod.FS.unlink('/'+name);
      return recognizer;
    }
    self.onmessage=async({data:{samples}})=>{
      let engine,stream;
      try{
        engine=await loadEngine();
        stream=engine.createStream();
        const chunks=[],seconds=samples.length/16000;
        function collect(){
          const result=engine.getResult(stream);
          const text=result.text.trim();
          if(!text)return;
          const chars=Array.from(text),stamps=result.timestamps||[],start=result.start_time||0;
          const count=chars.length;
          const append=(value,a,b)=>chunks.push({text:value,timestamp:[start+a,Math.min(seconds,start+b)]});
          if(!stamps.length||stamps.length!==count){
            append(text,stamps[0]||0,(stamps.at(-1)??(seconds-start))+0.35);
            return;
          }
          let a=0;
          for(let i=1;i<=count;i++){
            if(i<count&&i-a<24&&stamps[i]-stamps[i-1]<0.65)continue;
            const end=Math.min(stamps[i]??Infinity,stamps[i-1]+0.38);
            append(chars.slice(a,i).join(''),stamps[a],end);a=i;
          }
        }
        function decode(){while(engine.isReady(stream))engine.decode(stream)}
        let previous=-1;
        for(let i=0;i<samples.length;i+=4000){
          stream.acceptWaveform(16000,samples.subarray(i,i+4000));
          decode();
          // The full recording is available. Keep acoustic context across pauses and split subtitles by timestamp below.
          const percent=Math.floor(i*100/samples.length);
          if(previous!==percent){self.postMessage({kind:'progress',percent});previous=percent}
        }
        stream.acceptWaveform(16000,new Float32Array(19200));
        stream.inputFinished();decode();collect();
        self.postMessage({kind:'complete',text:chunks.map(c=>c.text).join('\n'),chunks});
      }catch{self.postMessage({kind:'failed'})}
      finally{stream?.free();engine?.free()}
    };
  }
  function recognizer(){
    self.onmessage=async ({data:{samples,language,base,variant}})=>{
      const send=(kind,fields={})=>self.postMessage({kind,...fields});
      try{
        if(base!=='wandou-speech://local/')throw Error();
        const vendor=base+'vendor/transformers/',models=base+'models/';
        const model=variant==='small'?'Xenova/whisper-small':'Xenova/whisper-tiny';
        const allowed=new Set([vendor+'ort-wasm-simd.wasm',
          ...['config.json','tokenizer.json','preprocessor_config.json','tokenizer_config.json','generation_config.json',
              'onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx'].map(f=>models+model+'/'+f)]);
        const read=fetch.bind(self);
        self.fetch=async(input,init)=>{
          const url=input instanceof Request?input.url:String(input);
          if(!allowed.has(url)||(init?.method||input?.method||'GET')!=='GET'||init?.body||input?.body)throw Error('Local files only');
          return read(url,{method:'GET',credentials:'omit',redirect:'error',signal:init?.signal});
        };
        const {env,pipeline}=await import(vendor+'transformers.min.js');
        Object.assign(env,{allowRemoteModels:false,allowLocalModels:true,useBrowserCache:false,localModelPath:models});
        Object.assign(env.backends.onnx.wasm,{wasmPaths:vendor,numThreads:1,proxy:false});
        const run=await pipeline('automatic-speech-recognition',model,{quantized:true});
        send('progress',{percent:0});
        const duration=samples.length/16000;
        let parts=0;
        const output=await run(samples,{task:'transcribe',...(language?{language}:{}),
          chunk_length_s:30,stride_length_s:5,return_timestamps:true,
          chunk_callback:()=>send('progress',{percent:Math.min(99,Math.floor(++parts*2000/duration))})});
        send('complete',{text:output.text,chunks:output.chunks});
      }catch{send('failed')}
    };
  }
  async function decode(file){
    const decoder=new OfflineAudioContext(1,1,16000);
    const audioData=await decoder.decodeAudioData(await file.arrayBuffer());
    if(!audioData.length)throw Error();
    const samples=audioData.getChannelData(0);
    for(let c=1;c<audioData.numberOfChannels;c++){
      const other=audioData.getChannelData(c);
      for(let i=0;i<samples.length;i++)samples[i]+=other[i];
    }
    if(audioData.numberOfChannels>1)for(let i=0;i<samples.length;i++)samples[i]/=audioData.numberOfChannels;
    return samples;
  }
  function finish(task,message){
    if(job!==task)return;
    task.worker?.terminate();
    job=null;
    transcript.readOnly=false;
    for(const button of languages)button.disabled=false;
    display('本地转写',message);
  }
  async function recognize(){
    if(!media){report('请先上传音频文件或完成录音。');return}
    if(transcript.value.trim()&&!parent.confirm('识别成功后替换当前文稿？取消或失败会保留原文。'))return;
    const task=job={kind:'recognize'};
    audio.pause();transcript.readOnly=true;
    for(const button of languages)button.disabled=true;
    display('取消转写','正在本机读取音频…');
    const failed=async()=>{
      if(job!==task)return;
      finish(task,'本地识别失败。请检查内存和模型文件后重试，原文稿已保留。');
      action.disabled=true;
      try{
        const state=await stateFor(variant);
        if(!closed&&!state?.ready){
          ready=false;
          display('重新下载模型','本地模型缺失或不完整，请重新下载。原文稿已保留。');
        }
      }catch{
        ready=null;
        if(!closed)display('重新检查','无法检查本地模型，请重试。原文稿已保留。');
      }finally{action.disabled=false}
    };
    try{
      const samples=await decode(media);
      if(job!==task)return;
      const seconds=samples.length/16000;
      report('正在加载本地模型…');
      const engine=variant==='zh'?chineseRecognizer:recognizer;
      const source=URL.createObjectURL(new Blob(['('+engine.toString()+')()'],{type:'text/javascript'}));
      try{task.worker=new Worker(source,{type:'module',name:'wandou-d14'})}
      finally{URL.revokeObjectURL(source)}
      task.worker.onerror=failed;
      task.worker.onmessageerror=failed;
      task.worker.onmessage=({data})=>{
        if(job!==task)return;
        if(data.kind==='progress'){report('正在本机识别 '+data.percent+'%…');return}
        if(data.kind!=='complete')return failed();
        const value=data.text?.trim();
        if(!value)return finish(task,'未识别到有效语音，已保留原文稿。');
        transcript.value=value;
        timeline={value,seconds,chunks:data.chunks||[]};
        finish(task,'本地转写完成，可编辑或导出。模型已退出，录音未上传。');
      };
      task.worker.postMessage({samples,language,base:modelURL,variant},[samples.buffer]);
    }catch{
      if(task.worker)failed();
      else finish(task,'无法读取音频，请检查文件或换用 MP3、M4A 或 WAV 格式。');
    }
  }
  async function cancel(){
    const task=job;
    if(!task)return;
    if(task.kind==='recognize')return finish(task,'已取消转写，原文稿已保留。');
    job=null;action.disabled=true;
    try{await shell.speechModel('cancel')}catch{}
    if(!closed)await inspect();
  }
  listen(action,()=>{
    if(job)return cancel();
    if(recorder||busy)throw Error('请先停止录音');
    if(ready===null)return inspect();
    return ready?recognize():choose();
  });
  listen(action,(_,event)=>{
    if(!choices)return;
    event.preventDefault();
    return choose();
  },'contextmenu');
  inspect();
  for(const button of languages)button.addEventListener('click',event=>{
    if(variant==='zh'&&button!==languages[1]){
      event.stopImmediatePropagation();
      report('中文快版仅支持普通话。右键「本地转写」切换其他模型以识别多种语言。');
    }
  },true);
  choice(languages,(_,i)=>{
    locale=['zh-CN','zh-CN','en-US','zh-HK'][i];
    language=[null,'zh','en',null][i];
    notify(language?'本地识别语言已切换':'本地模型将自动判断录音语言');
  });
  listen(speakers,()=>notify('保留或去除原有的说话人标签。本地模型不自动区分说话人。'),'change');
  const count = () => { $('#script-length').textContent=draft.value.length+' / 2000 字'; };
  listen(draft,count,'input');
  const stopVoice = () => {if(speech) {speech=null; window.speechSynthesis?.cancel();}};
  choice(modeTabs,b=>{
    mode=args(b)[0];
    for(const name of ['asr','tts']) for(const type of ['view','panel']) show($('#'+type+'-'+name),mode===name);
    if(mode==='tts') audio.pause(); else stopVoice();
    $('#export-btn-label').textContent=mode==='asr'?'导出文稿 / SRT':'导出配音文案';
  });
  listen(controls("switchAudioMode('tts'").at(-1),()=>{
    const value=text();
    if(value.length>2000) throw Error('文稿超过 2000 字，请分段配音');
    if(draft.value && draft.value!==value && !parent.confirm('用转写文稿替换当前配音文案？')) return;
    draft.value=value;
    count(); modeTabs[1].click();
  });
  choice(controls('selectVoice'),b=>{stopVoice(); $('#tts-voice-label').textContent=args(b)[0];});
  range(speed,$('#tts-speed-val'),v=>(v/100).toFixed(2)+'×');
  range(pitch,$('#tts-pitch-val'),v=>(v>0?'+':'')+v+' st');
  function preview() {
    if(speech){stopVoice(); $('#speech-state').textContent='已停止试听'; return;}
    if(!draft.value.trim()) throw Error('请先输入配音文案');
    const voices=window.speechSynthesis?.getVoices().filter(v=>v.localService) || [];
    const label=$('#tts-voice-label').textContent.split('·').pop().trim();
    const voice=voices.find(v=>v.name.includes(label)) || voices.find(v=>v.lang===locale) || voices[0];
    if(!voice) throw Error('设备没有可用的本地语音，请先安装系统语音包');
    const msg=new SpeechSynthesisUtterance(draft.value);
    msg.voice=voice; msg.lang=voice.lang; msg.rate=+speed.value/100; msg.pitch=2**(+pitch.value/12);
    msg.onend=msg.onerror=e=>{
      if(speech!==msg) return;
      speech=null;
      $('#speech-state').textContent=e.type==='error'?'本机试听失败':'试听结束';
    };
    speech=msg;
    $('#speech-state').textContent='正在试听，再次点击停止';
    $('#speech-info').textContent='实际使用本机语音 · '+voice.name;
    speechSynthesis.speak(msg);
  }
  on('已合成高清配音',preview);
  on('正在试听',preview);
  on('已导出 WAV',()=>notify('当前使用系统本地试听，尚未接入可导出音频的配音服务'));
  on('已一键复制',()=>copy(text()));
  on('已提炼',()=>{
    const value=mode==='asr'?text():draft.value.trim();
    if(!value) throw Error('请先输入文案');
    const rows=value.split(/(?<=[。！？!?])\s*|\n+/).map(s=>s.trim()).filter(Boolean);
    return copy(rows.map((s,i)=>'镜头 '+(i+1)+'\n'+s).join('\n\n'));
  });
  on('exportAudioText',()=>{
    let value=mode==='asr'?text():draft.value.trim(),ext='txt';
    if(!value) throw Error('暂无文案可导出');
    if(mode==='asr'&&srt.checked) {
      if(/\d\d:\d\d:\d\d,\d{3}\s+-->\s+\d\d:\d\d:\d\d,\d{3}/.test(transcript.value)) {
        value=transcript.value.trim(); ext='srt';
      } else if(timeline?.value===transcript.value&&timeline.chunks.length) {
        const entries=[];
        for(const part of timeline.chunks){
          const [start,end]=part.timestamp||[];
          const stop=Math.min(end??timeline.seconds,timeline.seconds);
          if(!Number.isFinite(start)||!(stop>start)||!part.text?.trim())continue;
          entries.push((entries.length+1)+'\n'+time(start)+' --> '+time(stop)+'\n'+part.text.trim());
        }
        value=entries.join('\n\n')||'1\n00:00:00,000 --> '+time(timeline.seconds)+'\n'+value;
        ext='srt';
      } else if(duration()>0) {
        value='1\n00:00:00,000 --> '+time(duration())+'\n'+value; ext='srt';
        notify('文稿没有逐句时间轴，按整段音频导出一条字幕');
      } else notify('当前没有时间轴，已选择纯文本文稿');
    }
    return save(new Blob(['\ufeff',value],{type:'text/plain'}),(mode==='tts'?'配音文案':'转写文稿')+'.'+ext);
  });
  window.addEventListener('pagehide',()=>{
    closed=true;
    if(typeof unsubscribe==='function')unsubscribe();
    cancel();
    if(recorder) recorder.onstop=null;
    release();
    stopVoice();
    audio.pause();
    if(url) URL.revokeObjectURL(url);
  });
  update();
})();
