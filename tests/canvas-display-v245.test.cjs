const {test,before,after}=require('node:test');
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('../desktop-client/node_modules/playwright');
let browser;
before(async()=>{browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});});
after(async()=>browser?.close());
async function open(t,modern=true){
 const page=await browser.newPage({viewport:{width:1500,height:970}});t.after(()=>page.close());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await page.route(/^https?:/,route=>route.abort());
 await page.goto(pathToFileURL(path.join(process.env.WANDOU_TEST_APP_ROOT||path.resolve(__dirname,'../app'),modern?'ai-node-canvas-test.html':'ai-node-canvas.html')).href);
 await page.waitForFunction(m=>document.body.dataset.canvasReady==='true'&&(!m||document.body.dataset.testReady==='true'),modern);
 await page.evaluate(()=>{nodes=[];links=[];view={x:10,y:20,zoom:.8};selectedNodeId=null;
 window.qaPng=(w,h,color='#37a')=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,h);return c.toDataURL()};});
 return page;
}
for(const modern of [true,false]){
 const name=modern?'主画布':'兼容画布';
 test(name+' 旧结果仅有原图或缩略图，断网保存重开仍显示',async t=>{
  const p=await open(t,modern);
  const ids=await p.evaluate(async()=>{const opts={mediaType:'image',width:80,height:45,_deferRender:true};
   const full=createNode('result',10,50,{...opts,fullUrl:qaPng(80,45)}),thumb=createNode('result',440,50,{...opts,previewUrl:qaPng(40,22)});
   full.mediaUrl='';thumb.mediaUrl='';thumb.fullUrl='';
   render({skipSave:true});applyCanvasTransform();return [full.id,thumb.id];});
  const pixels=()=>p.waitForFunction(ids=>ids.every(id=>document.querySelector('[data-id="'+id+'"] .preview img')?.naturalWidth>0),ids,{timeout:4500});
  await pixels();assert.ok(await p.evaluate(()=>saveCanvasState()));await p.reload();await p.waitForFunction(()=>document.body.dataset.canvasReady==='true');await pixels();
  assert.equal(await p.evaluate(id=>nodes.find(n=>n.id===id).fullUrl,ids[1]),'');
 });
 test(name+' 生图节点参考图能独立从缩略图及原图回退',async t=>{
  const p=await open(t,modern);
  const id=await p.evaluate(()=>{const g=createNode('generator',15,25,{references:[{url:'indexed-media:missing-original',previewUrl:qaPng(48,32)},{url:qaPng(64,44),previewUrl:'indexed-media:missing-preview'}],_deferRender:true});
   render({skipSave:true});applyCanvasTransform();return g.id;});
  const ok=()=>p.waitForFunction(id=>{const pics=document.querySelectorAll('[data-id="'+id+'"] [data-generator-ref-index] img:first-child');return pics.length===2&&pics[0].naturalWidth===48&&pics[1].naturalWidth===64;},id,{timeout:5000});
  await ok();await p.evaluate(()=>{view.x=-2300;applyCanvasTransform()});await p.waitForTimeout(260);await p.evaluate(()=>{view.x=10;view.zoom=.72;applyCanvasTransform()});await ok();
  assert.equal(await p.evaluate(id=>nodes.find(n=>n.id===id).references[0].url,id),'indexed-media:missing-original');
 });
 test(name+' 普通生图一次性远程地址只读取一次，离线仍可打开原图',async t=>{
  const p=await open(t,modern);const a=await p.evaluate(async()=>{
   const raw=qaPng(320,160), img=await(await fetch(raw)).blob(), url='https://once.invalid/temporary.png';let calls=0,gets=0;
   const fetchNormal=window.fetch;window.fetch=(input,opts)=>String(input)===url?Promise.resolve(++gets===1?new Response(img):new Response('',{status:410})):fetchNormal(input,opts);
   callApi=async()=>{calls++;return{mediaType:'image',url,fromApi:true}};
   const g=createNode('generator',15,25,{prompt:'合成素材',_deferRender:true});
   const n=createNode('result',590,40,{pending:true,mediaType:'image',_deferRender:true});render({skipSave:true});await generateOneResult(g,n,0,'320x160');
   const stored=await serializeNodeForStorage(n);const original=await getLocalMedia(stored.sourceUrl);
   return {calls,gets,exact:original===raw,fullLocal:!/^https?:/.test(stored.fullUrl),complete:n.resolutionProcessing!=='incomplete',saved:await saveCanvasState(),id:n.id};});
  assert.deepEqual([a.calls,a.gets,a.exact,a.fullLocal,a.complete,a.saved],[1,1,true,true,true,true]);
  await p.reload();await p.waitForFunction(()=>document.body.dataset.canvasReady==='true');
  await p.waitForFunction(id=>document.querySelector('[data-id="'+id+'"] .preview img')?.naturalWidth>0,a.id,{timeout:5000});
 });
}
test('概览中 150 个可见图片节点在缩放、平移并返回后都有实际像素',async t=>{
 const p=await open(t);
 await p.evaluate(()=>{document.querySelector('.app').classList.add('sidebar-collapsed');const urls=[qaPng(40,32),qaPng(40,32,'#d34')];view={x:8,y:9,zoom:.12};
  for(let i=0;i<150;i++){const url=urls[i%2], type=i%2?'result':'image';createNode(type,(i%15)*530,Math.floor(i/15)*520,{_deferRender:true,width:40,height:32,mediaType:'image',mediaUrl:url,previewUrl:url,fullUrl:url,references:[{url,previewUrl:url,width:40,height:32}]});}
  selectedNodeId=null;render({skipSave:true});applyCanvasTransform();});
 async function painted(){await p.waitForFunction(()=>{const box=canvasWrap.getBoundingClientRect();window.coverage=[...canvas.querySelectorAll('.node')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=box.left&&r.right<=box.right&&r.top>=box.top&&r.bottom<=box.bottom;});return coverage.length===150&&coverage.every(el=>Array.from(el.querySelectorAll('img')).some(im=>im.naturalWidth>0));},null,{timeout:6500});}
 await painted();await p.evaluate(()=>{view.x=-1000;view.zoom=.25;applyCanvasTransform()});await p.waitForTimeout(350);
 await p.evaluate(()=>{view.x=8;view.zoom=.12;applyCanvasTransform()});await painted();
 assert.ok(await p.evaluate(()=>WandouCanvasPreview.stats().remoteWorkLimit<=3));
});
for(const modern of [true,false]){
 const name=modern?'主画布':'兼容画布';
 test(name+' 本地上传还在解码时重绘并加入另一张图，两张都保留且重开可见',async t=>{
  const p=await open(t,modern);
  const seed=await p.evaluate(()=>{
    const n=createNode('image',50,60,{_deferRender:true});render({skipSave:true});applyCanvasTransform();
    const normal=imageFileToReference;window.waitUpload=new Promise(r=>window.resumeUpload=r);
    imageFileToReference=async(...args)=>{const ref=await normal(...args);window.uploadWaiting=true;await waitUpload;return ref;};
    return {id:n.id,png:qaPng(90,50,'#ca5').split(',')[1]};});
  const card=p.locator('[data-id="'+seed.id+'"]');
  await card.locator('input[data-upload]').setInputFiles({name:'reference.png',mimeType:'image/png',buffer:Buffer.from(seed.png,'base64')});
  await p.waitForFunction(()=>window.uploadWaiting===true);
  await p.evaluate(async id=>{const n=nodes.find(n=>n.id===id);await addImageUrlsToNode(n,[qaPng(64,48,'#12a')]);refreshRenderedNode(id);resumeUpload();},seed.id);
  const check=()=>p.waitForFunction(id=>{const n=nodes.find(n=>n.id===id),images=Array.from(document.querySelectorAll('[data-id="'+id+'"] img[data-photo-ref]'));return n.references.length===2&&images.length===2&&images.every(i=>i.naturalWidth>0);},seed.id,{timeout:5000});
  await check();await p.evaluate(()=>saveCanvasState());await p.reload();await p.waitForFunction(()=>document.body.dataset.canvasReady==='true');await check();
 });
 test(name+' 小缩略图移入可见区时手势中就显示',async t=>{
  const p=await open(t,modern);
  const id=await p.evaluate(()=>{const n=createNode('result',2500,40,{mediaType:'image',mediaUrl:qaPng(640,360),fullUrl:qaPng(640,360),previewUrl:qaPng(45,26),width:640,height:360,_deferRender:true});render({skipSave:true});applyCanvasTransform();return n.id;});
  await p.waitForTimeout(150);
  await p.evaluate(()=>{canvasWrap.classList.add('is-panning');view.x=-1950;applyCanvasTransform()});
  await p.waitForFunction(id=>document.querySelector('[data-id="'+id+'"] .preview img')?.naturalWidth===45,id,{timeout:2000});
  assert.ok(await p.evaluate(()=>canvasWrap.classList.contains('is-panning')));
 });
 test(name+' 大图弹窗保留本地缩略图，下载仍指向原图',async t=>{
  const p=await open(t,modern);
  const values=await p.evaluate(async()=>{const thumbnail=await putLocalMedia(qaPng(90,45)),missing='indexed-media:missing-original-lightbox';
   const g=createNode('generator',0,0,{references:[{url:missing,previewUrl:thumbnail}],_deferRender:true});
   openLightbox(missing,{nodeId:g.id,refIndex:0,mode:'image'});return {missing};});
  await p.waitForFunction(()=>lightboxImage.naturalWidth===90,null,{timeout:3500});
  assert.equal(await p.evaluate(()=>activeLightbox.downloadSrc),values.missing);
 });
}
for(const modern of [true,false]) test((modern?'主画布':'兼容画布')+' 粘贴一次性图片后切换项目，离线返回可见并保留原件',async t=>{
 const p=await open(t,modern);
 const result=await p.evaluate(async()=>{
  const png=qaPng(108,72),file=await(await fetch(png)).blob(),url='https://once.invalid/paste.png',originalFetch=window.fetch;let reads=0;
  window.fetch=(input,opts)=>String(input)===url?Promise.resolve(++reads===1?new Response(file):new Response('',{status:410})):originalFetch(input,opts);
  const id=activeProjectId,n=createNode('image',15,40,{_deferRender:true});
  const count=await addImageUrlsToNode(n,[url]);render({skipSave:true});if (!await saveCanvasState()) throw Error("fixture save failed");
  await createProject();const other=activeProjectId;await switchProject(id);
  const restored=nodes.find(v=>v.id===n.id);
  return {reads,count,switched:other!==id,id:n.id,exact:restored && await getLocalMedia(restored.references[0].url)===png};
 });
 assert.equal(result.count,1);assert.equal(result.reads,1);assert.ok(result.switched);assert.ok(result.exact);
 await p.waitForFunction(id=>document.querySelector('[data-id="'+id+'"] [data-photo-ref]')?.naturalWidth>0,result.id,{timeout:4500});
});
