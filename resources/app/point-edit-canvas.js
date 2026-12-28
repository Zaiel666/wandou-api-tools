/* 指哪改哪: free canvas UI, backed by the existing project/media/task pipeline. */
(() => {
  'use strict';
  if (!isAnnotationStudio) return;
  let busy = false, tool = 'select', selected = '', drag = null, scheduled = false;
  let root, viewport, stage, arrows, status, editor, editTarget;
  const figures = new Map(), notes = new Map(), imageButtons = new Map();
  const basePrompt = '按照每条箭头批注修改第1张原图。箭头终点是修改位置，批注文字是修改要求。其余参考图仅供明确要求替换的物体使用，不是要修改的底图。逐条完成所有要求；未要求修改的主体、文字、构图和细节保持原样。只输出一张干净完整的新图，不要画箭头、编号、框线或批注文字。';
  window.WandouAnnotationStudio = {isBusy:()=>busy, refresh:()=>schedule()};
  const svgNS = 'http://www.w3.org/2000/svg';
  const uid = () => 'point-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
  function source() { const n=nodes.find(n=>n.id===selected); if(n?.type==='image'&&n.annotationStudio)return n; return nodes.find(s=>s.type==='image'&&s.id===n?.annotationSourceId); }
  function generator(s=source()) { return nodes.find(n=>n.id===s?.annotationGeneratorId); }
  function message(text,error=false) { status.textContent=text; status.classList.toggle('error',error); }
  function locked() { if(canvasHasActiveTasks()||canvasProjectTransition){message('任务进行中，请等待完成后再修改画布。');return true;}return false; }
  function point(event) { const r=viewport.getBoundingClientRect();return {x:(event.clientX-r.left-view.x)/view.zoom,y:(event.clientY-r.top-view.y)/view.zoom}; }
  function dimensions(n) { const w=n.pointEditWidth||560; const ref=n.references?.[0];return {w,h:w*(n.height||ref?.height||768)/(n.width||ref?.width||1024)}; }
  function location(n) { return {x:n.pointEditX??n.x,y:n.pointEditY??n.y,...dimensions(n)}; }
  function originalAt(p) { return [...nodes].reverse().find(n=>{if(n.type!=='image'||!n.annotationStudio)return false;const r=location(n);return p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h;}); }
  function fit(n=source(),all=false) {
    const originals=all?nodes.filter(n=>n.type==='image'&&n.annotationStudio):n?[n]:[];
    if(!originals.length)return;
    const ids=new Set(originals.map(n=>n.id)),boxes=[...originals,...nodes.filter(r=>r.type==='result'&&ids.has(r.annotationSourceId))].map(location);
    for(const original of originals){const r=location(original);boxes.push({x:r.x-260,y:r.y,w:r.w+520,h:r.h});for(const c of original.references?.[0]?.comments||[])if(c.pointEdit)boxes.push({x:r.x+c.labelX,y:r.y+c.labelY,w:240,h:Math.max(80,Math.ceil(String(c.text).length/12)*28)});}
    const left=Math.min(...boxes.map(b=>b.x)),top=Math.min(...boxes.map(b=>b.y))-35,right=Math.max(...boxes.map(b=>b.x+b.w)),bottom=Math.max(...boxes.map(b=>b.y+b.h));
    const v=viewport.getBoundingClientRect(),inset=204,width=Math.max(200,v.width-295-inset),height=v.height-130;
    view.zoom=Math.max(all ? .04 : .12,Math.min(1,width/(right-left),height/(bottom-top)));
    view.x=inset+(width-(right-left)*view.zoom)/2-left*view.zoom;view.y=30+(height-(bottom-top)*view.zoom)/2-top*view.zoom;
    scheduleCanvasSave();schedule();
  }
  function chooseTool(next){tool=next;root.dataset.tool=next;root.querySelectorAll('[data-point-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pointTool===next)));message(next==='arrow'?'从空白处拖一条箭头，松开在原图要修改的位置，再填写要求。':'拖动图片可移动，拖动空白可平移，滚轮缩放。');}

  async function importFiles(files,referenceOnly=false){
    if(!files.length||locked())return;
    const project=activeProjectId,s=source(),g=generator(s);
    if(referenceOnly&&!g){message('先上传一张要修改的原图。',true);return;}
    if(referenceOnly&&(g.references||[]).length>=5){message('最多添加 5 张物体参考图。',true);return;}
    busy=true;message('正在读取并保存原图…');
    const failures=[];
    let saved=0;
    try{for(const file of files){
      if(project!==activeProjectId||canvasRecoveryBlocked){failures.push('画布已切换，导入已停止。');break;}
      try{
      const supported=file.type ? /^image\/(png|jpeg|webp)$/i.test(file.type) : /\.(png|jpe?g|webp)$/i.test(file.name);
      if(!supported||file.size>50*1024*1024)throw Error('请选择不超过 50 MB 的 PNG、JPG 或 WebP 图片。');
      const ref=await imageFileToReference(file,true);
      if(project!==activeProjectId||canvasRecoveryBlocked)throw Error('项目已改变，请重新上传。');
      if(referenceOnly&&(!nodes.includes(g)||!nodes.includes(s)))throw Error('原图已改变，请重新添加参考图。');
      pushHistory();
      if(referenceOnly){
        g.references=[...(g.references||[]),ref];
        message(`已加入参考图 ${g.references.length}。在批注中写“替换为参考图 ${g.references.length} 中的物体”。`);
      }else{
        const y=nodes.filter(n=>n.annotationStudio&&n.type==='image').reduce((m,n)=>Math.max(m,n.y+dimensions(n).h+240),80);
        const original=createNode('image',350,y,{title:file.name,references:[ref],mediaUrl:ref.url,width:ref.width,height:ref.height,pointEditWidth:560,annotationStudio:true,_deferRender:true});
        const edit=createNode('generator',original.x+950,y,{title:'指哪改哪',prompt:basePrompt,annotationStudio:true,annotationSourceId:original.id,count:1,autoSplit:false,skillId:'',skillName:'',creativeStyle:'',model:gptImageModelOptions.find(m=>modelToApiModel(m)==='gpt-image-2.6-flare')||defaultImageModel(gptImageModelOptions),_deferRender:true});
        original.annotationGeneratorId=edit.id;links.push({from:original.id,to:edit.id});selected=selectedNodeId=original.id;
        fit(original);message('原图已加入。选择“箭头”，指向要修改的位置。');
      }
      render();schedule();
      if(!await saveCanvasState()){failures.push('图片已读入，但保存失败。请检查存储位置，暂时不要关闭画布。');break;}
      saved++;
      }catch(e){failures.push(file.name+'：'+(e.message||'图片读取失败'));}
    }
    if(failures.length)message('已保存 '+saved+' 张。'+failures.join(' '),true);
    else if(saved>1)message('已添加 '+saved+' 张原图。点左侧缩略图，分别标注和修改。');
    return saved===files.length&&!failures.length;
    }finally{busy=false;schedule();}
  }

  function transferFiles(data){
    const files=Array.from(data?.files||[]);
    return files.length?files:Array.from(data?.items||[]).filter(i=>i.kind==='file').map(i=>i.getAsFile()).filter(Boolean);
  }

  function editNote(s,c,isNew=false){
    if(locked())return;
    selected=selectedNodeId=s.id;
    editTarget={s,c,isNew,project:activeProjectId};
    editor.querySelector('textarea').value=c.text||'';
    editor.querySelector('[data-delete-note]').hidden=isNew;
    editor.showModal();editor.querySelector('textarea').focus();
  }
  function finishNote(remove=false){
    const t=editTarget;if(!t||t.project!==activeProjectId||!nodes.includes(t.s)){editor.close();return;}
    const text=editor.querySelector('textarea').value.trim();
    if(!remove&&!text){editor.querySelector('textarea').focus();return;}
    pushHistory();const ref=normalizeReferences(t.s)[0];ref.comments=Array.isArray(ref.comments)?ref.comments:[];
    if(remove)ref.comments=ref.comments.filter(c=>c.id!==t.c.id);
    else if(t.isNew)ref.comments.push({...t.c,text});
    else Object.assign(ref.comments.find(c=>c.id===t.c.id)||t.c,{text});
    editor.close();editTarget=null;render();scheduleCanvasSave();schedule();
  }
  function addArrow(start,end){
    const s=originalAt(end);if(!s){message('箭头终点需要落在原图里。',true);return;}
    const r=location(s);selected=selectedNodeId=s.id;
    // Text stays outside the clean bitmap. Store normalized target coordinates.
    const c={id:uid(),shape:'point',x:(end.x-r.x)/r.w,y:(end.y-r.y)/r.h,text:'',pointEdit:true,labelX:start.x-r.x,labelY:start.y-r.y,color:'#c44143'};
    if(Math.hypot(start.x-end.x,start.y-end.y)<20){c.labelX=c.x<.5?-250:r.w+50;c.labelY=c.y*r.h-35;}
    editNote(s,c,true);
  }

  async function generate(){
    const s=source(),g=generator(s);if(!g){message('请先上传原图。',true);return;}
    if(locked())return;
    if(!generatorAnnotationItems(g).length){chooseTool('arrow');message('先画箭头并写至少一条修改要求。');return;}
    const model=root.querySelector('#pointModel').value;
    if(!gptImageModelOptions.includes(model)){message('请选择可用的 GPT 图片模型。',true);return;}
    const referenceMap=(g.references||[]).map((r,i)=>`界面中“参考图 ${i+1}”对应本次输入的第 ${i+2} 张图，文件名：${r.name||'参考图片'}。`).join('\n');
    const resolution=root.querySelector('#pointResolution').value,ref=s.references[0],width=s.width||ref.width,height=s.height||ref.height;
    if(!width||!height){message('原图尺寸还未读取完成，请重新打开后再生成。',true);return;}
    const scale=imageOutputEdge(resolution)/Math.max(width,height);
    Object.assign(g,{model,resolution,ratio:'自定义尺寸',customWidth:Math.round(width*scale),customHeight:Math.round(height*scale),count:1,autoSplit:false,prompt:basePrompt+'\n'+referenceMap,imageOutputFormat:'png',transparentBackground:false,skillId:'',creativeStyle:''});
    selected=selectedNodeId=s.id;message(`正在按 ${generatorAnnotationItems(g).length} 条批注生成新图…`);
    chooseTool('select');
    const pending=generateFromNode(g.id);schedule();await pending;paint();if(source()?.id===s.id)fit(s);
    const results=nodes.filter(n=>n.type==='result'&&links.some(l=>l.from===g.id&&l.to===n.id));
    const latest=results.at(-1);message(latest?.fullUrl?`${s.title} 的新图已生成，原图和箭头批注已保留。请逐项核对结果。`:g.status||'生成未完成，请查看结果状态。',!latest?.fullUrl);
  }

  function schedule(){if(scheduled||!root)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;paint();});}
  function setImage(img,url){
    if(img.dataset.source===url)return;img.dataset.source=url;img.removeAttribute('src');
    const token=url;getLocalMedia(url).then(value=>{if(img.isConnected&&img.dataset.source===token)img.src=value;}).catch(()=>{if(img.isConnected)img.alt='图片读取失败，请重新打开画布重试';});
  }
  function svg(tag,attrs){const e=document.createElementNS(svgNS,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);return e;}
  function paint(){
    const s=source(),g=generator(s),keep=new Set(),keepNotes=new Set();
    const imageSelect=root.querySelector('#pointImage'),originals=nodes.filter(n=>n.type==='image'&&n.annotationStudio),imageKey=originals.map(n=>n.id+':'+n.title).join('|');
    const list=root.querySelector('#pointImageList'),keepImages=new Set(),activeNumber=originals.findIndex(n=>n.id===s?.id)+1;
    root.querySelector('#pointImageCount').textContent=`原图 · ${originals.length} 张`;
    root.querySelector('#pointListHint').hidden=originals.length>0;
    root.querySelector('#pointGenerate').textContent=activeNumber?`修改图 ${activeNumber}`:'先选择一张原图';
    root.querySelector('#pointActiveSource').textContent=s?`当前修改图 ${activeNumber}：${s.references?.[0]?.name||s.title} · ${generatorAnnotationItems(g||{}).length} 条标注`:'从左侧添加原图，可在同一画布分别修改多张图';
    for(const [index,n]of originals.entries()){
      keepImages.add(n.id);let button=imageButtons.get(n.id);
      if(!button){button=document.createElement('button');button.type='button';button.className='point-image-choice';button.dataset.source=n.id;const thumb=document.createElement('img'),copy=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('small');thumb.alt='';copy.append(title,detail);button.append(thumb,copy);button.onclick=()=>{const current=nodes.find(item=>item.id===button.dataset.source);if(!current)return;selected=selectedNodeId=current.id;chooseTool('select');fit(current);schedule();};list.append(button);imageButtons.set(n.id,button);}
      if(list.children[index]!==button)list.insertBefore(button,list.children[index]||null);
      button.setAttribute('aria-current',String(n.id===s?.id));button.setAttribute('aria-label',`编辑图 ${index+1}：${n.title}`);button.title=n.title;
      button.lastChild.firstChild.textContent=`图 ${index+1} · ${n.title}`;
      button.lastChild.lastChild.textContent=`${n.references?.[0]?.comments?.length||0} 条标注`;
      setImage(button.firstChild,n.references?.[0]?.url||'');
    }
    for(const [id,button]of imageButtons)if(!keepImages.has(id)){button.remove();imageButtons.delete(id);}
    if(imageSelect.dataset.images!==imageKey){imageSelect.replaceChildren(new Option('选择要修改的原图',''),...originals.map((n,i)=>new Option(`原图 ${i+1} · ${n.title}`,n.id)));imageSelect.dataset.images=imageKey;}
    imageSelect.value=s?.id||'';
    stage.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.zoom})`;
    root.querySelector('#pointZoom').textContent=Math.round(view.zoom*100)+'%';
    root.querySelector('#pointEmpty').hidden=nodes.some(n=>n.type==='image'&&n.annotationStudio);
    const modelSelect=root.querySelector('#pointModel');
    const models=gptImageModelOptions.slice();
    const signature=models.join('|');if(modelSelect.dataset.models!==signature){modelSelect.replaceChildren(...models.map(m=>new Option(window.WandouImageCapabilities.displayName(m),m)));modelSelect.dataset.models=signature;}
    if(g&&models.includes(g.model)&&document.activeElement!==modelSelect)modelSelect.value=g.model;
    const resolutionSelect=root.querySelector('#pointResolution'),resolutions=imageResolutionOptionsForModel(g?.model||modelSelect.value);
    if(resolutionSelect.dataset.options!==resolutions.join('|')){resolutionSelect.replaceChildren(...resolutions.map(r=>new Option(r,r)));resolutionSelect.dataset.options=resolutions.join('|');}
    if(g&&resolutions.includes(g.resolution)&&document.activeElement!==resolutionSelect)resolutionSelect.value=g.resolution;
    const projectSelect=root.querySelector('#pointProject');const ps=projects.map(p=>p.id+':'+p.name).join('|');
    if(projectSelect.dataset.projects!==ps){projectSelect.replaceChildren(...projects.map(p=>new Option(p.name,p.id)));projectSelect.dataset.projects=ps;}projectSelect.value=activeProjectId;
    root.querySelector('#pointGenerate').disabled=canvasHasActiveTasks()||canvasProjectTransition||!g;
    root.querySelector('#pointCancel').hidden=![...imageGenerationJobs.values()].some(job=>job.node.annotationStudio&&!job.cancelled);
    const refs=root.querySelector('#pointReferences');refs.replaceChildren();
    (g?.references||[]).forEach((r,i)=>{const b=document.createElement('button');b.type='button';b.className='point-reference';b.title=`参考图 ${i+1}：${r.name}`;const img=document.createElement('img');img.alt=`参考图 ${i+1}`;setImage(img,r.url);const label=document.createElement('span');label.textContent=`参考图 ${i+1}`;b.append(img,label);b.onclick=()=>openLightbox(r.url,{mode:'image'});refs.append(b);});
    const drawn=nodes.filter(n=>(n.type==='image'&&n.annotationStudio)||n.type==='result');
    for(const n of drawn){
      let pos=location(n);
      if(n.type==='result'){
        const owner=nodes.find(g=>links.some(l=>l.from===g.id&&l.to===n.id)&&g.annotationStudio);
        const original=nodes.find(s=>s.id===(owner?.annotationSourceId||n.annotationSourceId));
        if(!original&&!n.annotationSourceId)continue;
        if(original){n.annotationSourceId=original.id;n.annotationSourceName=original.title;
          if(n.pointEditX==null){const previous=drawn.filter(a=>a!==n&&a.type==='result'&&a.annotationSourceId===original.id);n.pointEditWidth=dimensions(original).w;n.pointEditX=original.x+(dimensions(original).w+340)*(previous.length+1);n.pointEditY=original.y;}}
        pos=location(n);if(original&&(!n.width||!n.height))pos.h=dimensions(original).h;
      }
      keep.add(n.id);let f=figures.get(n.id);
      if(!f){f=document.createElement('figure');f.className='point-image';f.dataset.node=n.id;const caption=document.createElement('figcaption');const img=document.createElement('img');img.draggable=false;const pending=document.createElement('p');pending.className='point-pending';f.append(caption,img,pending);stage.append(f);figures.set(n.id,f);}
      f.classList.toggle('selected',n.id===selected);Object.assign(f.style,{left:pos.x+'px',top:pos.y+'px',width:pos.w+'px',height:pos.h+'px'});
      f.firstChild.textContent=n.type==='image'?`图 ${originals.indexOf(n)+1} · `+(n.references?.[0]?.name||n.title):(n.pending?'正在生成':'新图')+' · '+(n.annotationSourceName||'');
      const url=n.type==='image'?n.references?.[0]?.url:(n.fullUrl||n.mediaUrl||n.previewUrl);
      f.children[1].hidden=!url;if(url)setImage(f.children[1],url);
      f.lastChild.hidden=Boolean(url);f.lastChild.textContent=n.status||'等待生成结果';
      if(n.type==='image')for(const [i,c]of(normalizeReferences(n)[0]?.comments||[]).entries()){
        if(!c.pointEdit)continue;
        const key=n.id+':'+c.id;keepNotes.add(key);let label=notes.get(key);
        if(!label){label=document.createElement('button');label.type='button';label.className='point-note';label.dataset.source=n.id;label.dataset.comment=c.id;stage.append(label);notes.set(key,label);}
        const x=pos.x+c.labelX,y=pos.y+c.labelY;Object.assign(label.style,{left:x+'px',top:y+'px',color:c.color});label.textContent=`${i+1}　${c.text}`;label.title='双击编辑；拖动移动文字';
      }
    }
    for(const[id,e]of figures)if(!keep.has(id)){e.remove();figures.delete(id);}
    for(const[id,e]of notes)if(!keepNotes.has(id)){e.remove();notes.delete(id);}
    arrows.replaceChildren(svg('defs',{}));
    const marker=svg('marker',{id:'pointArrowHead',viewBox:'0 0 12 12',refX:'10',refY:'6',markerWidth:'8',markerHeight:'8',orient:'auto'});marker.append(svg('path',{d:'M2 2L10 6L2 10',fill:'none',stroke:'#c44143','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round'}));arrows.firstChild.append(marker);
    for(const n of drawn.filter(n=>n.type==='image'))for(const c of normalizeReferences(n)[0]?.comments||[]){
      if(!c.pointEdit)continue;const r=location(n),label=notes.get(n.id+':'+c.id),x=r.x+c.labelX,y=r.y+c.labelY;
      const tx=r.x+c.x*r.w,ty=r.y+c.y*r.h, startX=tx>x+115?x+(label?.offsetWidth||230):x;
      arrows.append(svg('path',{d:`M${startX} ${y+22} Q${(startX+tx)/2} ${y-25} ${tx} ${ty}`,fill:'none',stroke:c.color||'#c44143','stroke-width':'2.5','marker-end':'url(#pointArrowHead)'}));
    }
    if(drag?.kind==='arrow')arrows.append(svg('path',{d:`M${drag.start.x} ${drag.start.y} L${drag.end.x} ${drag.end.y}`,stroke:'#c44143','stroke-width':'2.5',fill:'none','marker-end':'url(#pointArrowHead)'}));
  }

  function mount(){
    document.body.classList.add('point-edit-mode');document.title='指哪改哪 · 豌豆工作站';
    setAssistantOpen(false,false);
    if(projects.length===1&&projects[0].name==='项目01'&&!nodes.length){projects[0].name='指哪改哪';saveProjects();}
    root=document.createElement('section');root.id='pointEditCanvas';root.setAttribute('aria-label','指哪改哪无限画布');root.tabIndex=-1;
    root.innerHTML=`<header class="point-header"><strong>指哪改哪</strong><select id="pointProject" aria-label="当前画布"></select><button id="pointNew" type="button">新建画布</button><button id="pointUndo" type="button" title="撤销">撤销</button><button id="pointRedo" type="button" title="重做">重做</button><span class="point-spacer"></span><button id="pointTheme" type="button">明暗</button><button id="pointApi" type="button">API 设置</button></header>
      <div class="point-viewport" tabindex="0" aria-label="拖动平移，滚轮缩放的画布"><div class="point-stage"><svg class="point-arrows" aria-hidden="true"></svg></div><div id="pointEmpty"><h1>指到哪里，就从哪里改。</h1><p>上传原图，画箭头，写要求。新图会出现在原图旁。</p><button id="pointEmptyUpload" type="button">上传一张原图</button></div></div>
      <aside class="point-settings" aria-label="图片编辑设置"><label>选择原图<select id="pointImage"></select></label><strong id="pointActiveSource"></strong><label>图片模型<select id="pointModel"></select></label><label>输出尺寸<select id="pointResolution"><option>1K</option><option>2K</option><option>4K</option></select></label><div id="pointReferences"></div><button id="pointAddReference" type="button">＋ 物体参考图</button><button id="pointGenerate" type="button">按标注修改</button><p>每张原图的标注和参考图独立保存。这里只修改当前选中的原图。</p><p>使用已配置的 GPT 图片 API，按服务商规则计费。</p></aside>
      <div class="point-toolbar" role="toolbar" aria-label="画布工具"><button data-point-tool="select" type="button" title="选择与移动">选择</button><button data-point-tool="hand" type="button" title="平移画布">抓手</button><button data-point-tool="arrow" type="button" title="画箭头并写修改要求">↗ 箭头标注</button><button id="pointUpload" type="button">＋ 原图</button><button id="pointFit" type="button">适应视图</button><button id="pointDownload" type="button">下载图片</button><button id="pointDelete" type="button">删除选中</button><span id="pointZoom">100%</span></div>
      <p id="pointStatus" role="status"></p><input id="pointUploadInput" type="file" accept="image/png,image/jpeg,image/webp" hidden><input id="pointReferenceInput" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <dialog id="pointNoteEditor"><form method="dialog"><h2>这里要怎么改？</h2><textarea aria-label="箭头修改要求" maxlength="500" rows="4" placeholder="例如：把这只包换成参考图 1 里的棕色手提包"></textarea><div><button data-delete-note type="button">删除这条</button><span class="point-spacer"></span><button value="cancel">取消</button><button id="pointSaveNote" type="button">保存标注</button></div></form></dialog>`;
    document.body.append(root);viewport=root.querySelector('.point-viewport');stage=root.querySelector('.point-stage');arrows=root.querySelector('.point-arrows');status=root.querySelector('#pointStatus');editor=root.querySelector('dialog');
    const imagePanel=document.createElement('aside');imagePanel.className='point-image-panel';imagePanel.setAttribute('aria-label','原图列表');imagePanel.innerHTML='<strong id="pointImageCount">原图 · 0 张</strong><button id="pointListUpload" type="button">＋ 添加原图</button><button id="pointFitAll" type="button">查看全部图片</button><p id="pointListHint">可继续添加第 2、第 3 张原图。每张图分别标注、分别生成。</p><div id="pointImageList"></div>';root.append(imagePanel);
    const $=s=>root.querySelector(s),on=(id,fn)=>$(id).addEventListener('click',fn);
    on('#pointListUpload',()=>$('#pointUploadInput').click());on('#pointFitAll',()=>{fit(null,true);message('已显示全部原图。点左侧图 1、图 2、图 3，可分别标注和生成。');});
    on('#pointUpload',()=>$('#pointUploadInput').click());on('#pointEmptyUpload',()=>$('#pointUploadInput').click());on('#pointAddReference',()=>$('#pointReferenceInput').click());
    $('#pointUploadInput').multiple=true;
    for(const input of [$('#pointUploadInput'),$('#pointReferenceInput')]){
      input.onchange=()=>{const files=Array.from(input.files);input.value='';void importFiles(files,input.id==='pointReferenceInput');};
    }
    const editing=target=>target?.closest?.('input,textarea,select,[contenteditable="true"],dialog[open],#settingsPopover');
    window.removeEventListener('paste',pasteClipboardImages);
    window.addEventListener('paste',e=>{
      if(editing(e.target)||editing(document.activeElement)||document.querySelector('dialog[open],.lightbox.open')||settingsPopover.classList.contains('open'))return;
      const files=transferFiles(e.clipboardData);
      e.stopImmediatePropagation();
      if(files.length){e.preventDefault();void importFiles(files);}
      else if(e.clipboardData?.types.length)message('剪贴板里没有可导入的图片。请复制图片本身，或把图片文件拖进画布。',true);
    },true);
    for(const eventName of ['dragover','drop'])root.addEventListener(eventName,e=>{
      if(!Array.from(e.dataTransfer?.types||[]).includes('Files'))return;
      e.preventDefault();e.stopPropagation();
      if(editing(e.target)||editor.open||settingsPopover.classList.contains('open'))return;
      if(eventName==='dragover')e.dataTransfer.dropEffect='copy';
      else void importFiles(transferFiles(e.dataTransfer));
    });
    root.querySelectorAll('[data-point-tool]').forEach(b=>b.onclick=()=>chooseTool(b.dataset.pointTool));
    on('#pointSaveNote',()=>finishNote());on('[data-delete-note]',()=>finishNote(true));
    on('#pointFit',()=>fit());on('#pointGenerate',()=>void generate());
    const cancel=document.createElement('button');cancel.id='pointCancel';cancel.type='button';cancel.textContent='取消当前生成';cancel.hidden=true;$('#pointGenerate').after(cancel);
    cancel.onclick=()=>{for(const job of imageGenerationJobs.values())if(job.node.annotationStudio){cancelImageJobsForNode(job.node.id);job.node.status='已取消生成；已提交的请求是否计费由服务商决定。';for(const n of job.pendingNodes)n.status='已取消生成。';}render();schedule();};
    $('#pointImage').onchange=e=>{selected=selectedNodeId=e.target.value;chooseTool('select');fit();schedule();};
    $('#pointModel').onchange=e=>{const g=generator();if(g&&!locked()){g.model=e.target.value;scheduleCanvasSave();}};
    $('#pointResolution').onchange=e=>{const g=generator();if(g&&!locked()){g.resolution=e.target.value;scheduleCanvasSave();}};
    on('#pointTheme',()=>applyGlobalTheme(readGlobalTheme()==='dark'?'light':'dark'));
    on('#pointUndo',async()=>{if(!locked()){await undoCanvas();schedule();}});on('#pointRedo',async()=>{if(!locked()){await redoCanvas();schedule();}});
    on('#pointNew',async()=>{if(!locked()){await createProject();selected='';schedule();}});
    $('#pointProject').onchange=async e=>{if(locked()){schedule();return;}await switchProject(e.target.value);selected='';schedule();};
    on('#pointDelete',()=>{const n=nodes.find(n=>n.id===selected);if(n&&!locked()){
      if(n.type==='image'&&n.annotationStudio){paint();pushHistory();const ids=new Set([n.id,n.annotationGeneratorId]);nodes=nodes.filter(item=>!ids.has(item.id));links=links.filter(l=>!ids.has(l.from)&&!ids.has(l.to));if(!nodes.length)intentionalResetAt=Date.now();render();scheduleCanvasSave();}
      else deleteNode(n.id);
      selected='';schedule();}});
    on('#pointDownload',()=>{const n=nodes.find(n=>n.id===selected)||source();const url=n?.type==='image'?n.references?.[0]?.url:n?.fullUrl||n?.mediaUrl;if(url)openLightbox(url,{mode:'image',nodeId:n.id});else message('先选中一张完整图片。');});
    on('#pointApi',()=>setSettingsOpen(!settingsPopover.classList.contains('open')));
    // Use the original settings dialog and IPC boundary in this same top-level page.
    root.append(settingsBackdrop,settingsPopover);
    viewport.addEventListener('pointerdown',e=>{
      if(e.target.closest('button:not(.point-note),input,select,textarea'))return;
      if(e.button!==0&&e.button!==1)return;const p=point(e),note=e.target.closest('.point-note'),figure=e.target.closest('.point-image');
      if(tool==='arrow'&&e.button===0){if(locked())return;drag={kind:'arrow',start:p,end:p};}
      else if(note&&tool!=='hand'){if(locked())return;const s=nodes.find(n=>n.id===note.dataset.source),c=s.references[0].comments.find(c=>c.id===note.dataset.comment);drag={kind:'note',s,c,start:p,x:c.labelX,y:c.labelY,moved:false};}
      else if(figure&&tool!=='hand'){selected=selectedNodeId=figure.dataset.node;const n=nodes.find(n=>n.id===selected);if(!locked())drag={kind:'image',n,start:p,...location(n),moved:false};}
      else drag={kind:'pan',start:{x:e.clientX,y:e.clientY},x:view.x,y:view.y};
      if(drag){viewport.setPointerCapture(e.pointerId);e.preventDefault();schedule();}
    });
    viewport.addEventListener('pointermove',e=>{if(!drag)return;const p=point(e);if(drag.kind==='arrow')drag.end=p;else if(drag.kind==='pan'){view.x=drag.x+e.clientX-drag.start.x;view.y=drag.y+e.clientY-drag.start.y;}else{if(!drag.moved&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>3){pushHistory();drag.moved=true;}if(drag.moved){if(drag.kind==='note'){drag.c.labelX=drag.x+p.x-drag.start.x;drag.c.labelY=drag.y+p.y-drag.start.y;}else{const x=drag.x+p.x-drag.start.x,y=drag.y+p.y-drag.start.y;if(drag.n.type==='image'){drag.n.x=x;drag.n.y=y;}else{drag.n.pointEditX=x;drag.n.pointEditY=y;}}}}schedule();});
    const finish=e=>{if(!drag)return;const d=drag;drag=null;if(viewport.hasPointerCapture(e.pointerId))viewport.releasePointerCapture(e.pointerId);if(d.kind==='arrow')addArrow(d.start,point(e));else if(d.kind==='note'&&!d.moved)editNote(d.s,d.c);if(d.moved||d.kind==='pan'){render();scheduleCanvasSave();}schedule();};
    const cancelDrag=()=>{if(drag?.moved){if(drag.kind==='note'){drag.c.labelX=drag.x;drag.c.labelY=drag.y;}else if(drag.kind==='image'){if(drag.n.type==='image'){drag.n.x=drag.x;drag.n.y=drag.y;}else{drag.n.pointEditX=drag.x;drag.n.pointEditY=drag.y;}}}drag=null;render();schedule();};
    viewport.addEventListener('pointerup',finish);viewport.addEventListener('pointercancel',cancelDrag);window.addEventListener('blur',cancelDrag);
    viewport.addEventListener('wheel',e=>{e.preventDefault();const p=point(e),r=viewport.getBoundingClientRect();view.zoom=Math.max(.12,Math.min(3,view.zoom*Math.exp(-e.deltaY*.001)));view.x=e.clientX-r.left-p.x*view.zoom;view.y=e.clientY-r.top-p.y*view.zoom;schedule();scheduleCanvasSave();},{passive:false});
    root.addEventListener('pointerdown',e=>e.stopPropagation());root.addEventListener('click',e=>e.stopPropagation());root.addEventListener('keydown',e=>{e.stopPropagation();if(e.target.matches('input,textarea,select'))return;if(e.key==='Escape'){drag=null;chooseTool('select');schedule();}if(e.key.toLowerCase()==='a')chooseTool('arrow');if(e.key.toLowerCase()==='v')chooseTool('select');});
    new MutationObserver(schedule).observe(canvas,{childList:true,subtree:true,characterData:true});
    new ResizeObserver(schedule).observe(viewport);
    selected=nodes.find(n=>n.annotationStudio&&n.type==='image')?.id||'';chooseTool('select');paint();
    window.WandouAnnotationStudio.receiveFile=async file=>{if(busy||canvasRecoveryBlocked||locked())return false;return importFiles([file])};
    window.dispatchEvent(new Event('wandou-point-ready'));
  }
  if(document.body.dataset.canvasReady==='true')mount();else{const o=new MutationObserver(()=>{if(document.body.dataset.canvasReady==='true'){o.disconnect();mount();}});o.observe(document.body,{attributes:true,attributeFilter:['data-canvas-ready']});}
})();
