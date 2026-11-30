const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {pathToFileURL}=require('node:url'),{chromium}=require('../desktop-client/node_modules/playwright'),sharp=require('../desktop-client/node_modules/sharp');
const caps=require('../app/image-model-capabilities.js'),qa=path.resolve(__dirname,'../../qa');let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});});after(()=>browser?.close());
test('documented 2.6 limits cover high pixel presets and reject guessed aliases',()=>{
 for(const model of ['gpt-image-2.6-flare','gpt-image-2.6-sunburst']){
  assert.deepEqual(caps.resolve(model).nativeTiers,['1K','2K','4K']);assert.ok(caps.resolve(model).nativeSvg&&caps.resolve(model).nativeGif&&caps.resolve(model).complexity);
  for(const [tier,ratio,expected]of [['1K','1x1','1024x1024'],['2K','1x1','2048x2048'],['4K','1x1','2880x2880'],['4K','16x9','3840x2160'],['4K','9x16','2160x3840']])assert.equal(caps.nativeSize(model,tier,ratio),expected);
  for(const tier of ['1K','2K','4K'])for(const size of ['1x100','100x1','1x1','3x1','1x3','16x9','9x16','5x4','4x5','21x9']){
   const {width:w,height:h}=caps.dimensions(caps.nativeSize(model,tier,size));assert.equal(w%16,0);assert.equal(h%16,0);assert.ok(Math.max(w,h)<=3840);assert.ok(w*h>=655360&&w*h<=8294400);assert.ok(Math.max(w/h,h/w)<=3);
  }
 }
 assert.equal(caps.resolve('gpt-image-2.6-flare-custom').verified,false);assert.deepEqual(caps.resolve('gpt-image-2.5-1k').nativeTiers,['1K']);
 const context={WandouImageCapabilities:caps,addEventListener(){}};vm.createContext(context);vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../app/image-workbench/resolution-output.js'),'utf8'),context);
 const plan=context.WandouWorkbenchOutput.plan('gpt-image-2.6-flare','high','4096x2304');assert.equal(plan.nativeSize,'3840x2160');assert.equal(plan.targetSize,'3840x2160');assert.equal(plan.mayUpscale,false);
});
async function fixture(t,{file='ai-node-canvas-test.html',width=1440,theme='dark',png}={}){
 const context=await browser.newContext({viewport:{width,height:800}});t.after(()=>context.close());const page=await context.newPage(),calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route(/^https?:/,route=>{if(route.request().method()==='POST'&&/\/images\/generations$/.test(route.request().url())&&png){calls.push(route.request().postDataJSON());return route.fulfill({contentType:'application/json',body:JSON.stringify({data:[{b64_json:png.toString('base64')}]})});}return route.abort();});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../app',file)).href);await page.waitForFunction(()=>typeof buildApiRequest==='function'&&apiInitialConfigReady);
 if(file.includes('-test'))await page.waitForFunction(()=>document.body.dataset.canvasReady==='true');
 await page.evaluate(theme=>{WandouTheme.set(theme);setAssistantOpen(false,false);apiKeyInput.value='synthetic-not-sent';nodes=[];links=[];nodeId=1;},theme);return{page,calls,errors};
}
for(const file of ['ai-node-canvas-test.html','ai-node-canvas.html'])test(`${file}: official and gateway requests keep high pixel JSON and editing form sizes`,async t=>{
 const{page,calls,errors}=await fixture(t,{file});
 const rows=await page.evaluate(async()=>{
  const old=apiProfileForModel,rows=[];const c=document.createElement('canvas');c.width=c.height=32;const reference={url:c.toDataURL(),width:32,height:32,mediaType:'image'};
  try{for(const endpoint of ['https://api.openai.com/v1','https://gateway.invalid/v1'])for(const model of ['gpt-image-2.6-flare','gpt-image-2.6-sunburst'])for(const resolution of ['1K','2K','4K'])for(const ratio of ['1:1','16:9','9:16'])for(const edit of [false,true]){
   apiProfileForModel=()=>({id:'channel1',url:endpoint,key:'synthetic',provider:'openai'});const n={type:'generator',model,ratio,resolution,prompt:'synthetic',count:1};const r=await buildApiRequest(n,edit?[reference]:[]);const body=r.isFormData?Object.fromEntries(r.body.entries()):JSON.parse(r.body);
   rows.push({endpoint,model,resolution,ratio,edit,form:r.isFormData,size:body.size,resolutionField:body.resolution,hint:imageResolutionHint(n),labels:['1K','2K','4K'].map(x=>imageResolutionChoiceLabel(model,x))});
  }
  const n={type:'generator',model:'gpt-image-2.6-flare',ratio:'自定义尺寸',resolution:'4K',customWidth:2560,customHeight:1440,_targetSize:'2560x1440',prompt:'synthetic',count:1};const r=await buildApiRequest(n,[]);rows.push({custom:true,size:JSON.parse(r.body).size,hint:imageResolutionHint(n)});
  }finally{apiProfileForModel=old;}return rows;
 });
 assert.equal(rows.length,73);for(const row of rows){if(row.custom){assert.equal(row.size,'2560x1440');assert.match(row.hint,/2560×1440/);continue;}
  assert.equal(row.form,row.edit);assert.deepEqual(row.labels,['1K','2K','4K']);assert.doesNotMatch(row.hint,/非原生/);
  if(row.endpoint.includes('api.openai.com'))assert.equal(row.resolutionField,undefined);
  if(row.resolution==='4K')assert.equal(row.size,({'1:1':'2880x2880','16:9':'3840x2160','9:16':'2160x3840'})[row.ratio]);
  if(row.ratio==='1:1'&&row.resolution==='2K')assert.equal(row.size,'2048x2048');
  const [w,h]=row.size.split('x').map(Number);assert.equal(w%16,0);assert.equal(h%16,0);assert.ok(w*h<=8294400&&w*h>=655360);
 }assert.deepEqual(calls,[]);assert.deepEqual(errors,[]);
});
async function fit(page){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await page.evaluate(()=>{view.zoom=Math.min(.9,(innerHeight-90)/document.querySelector('.node.generator').offsetHeight);applyCanvasTransform();const r=document.querySelector('.node.generator').getBoundingClientRect();view.x+=innerWidth/2-r.width/2-r.left;view.y+=35-r.top;applyCanvasTransform();});}
for(const width of [1024,1440])for(const theme of ['dark','light'])test(`4K picker sends native portrait pixels and preserves bytes ${width} ${theme}`,async t=>{
 const png=await sharp({create:{width:2160,height:3840,channels:4,background:{r:30,g:120,b:160,alpha:.5}}}).png().toBuffer(),{page,calls,errors}=await fixture(t,{width,theme,png});
 await page.evaluate(()=>{window.generator=createNode('generator',0,0,{model:'gpt-image-2.6-sunburst',prompt:'synthetic',ratio:'9:16 竖屏',resolution:'1K',count:1,_deferRender:true});render({skipSave:true});});await fit(page);
 const trigger=page.getByRole('button',{name:'生成分辨率',exact:true});await trigger.click();const menu=page.getByRole('listbox',{name:'生成分辨率',exact:true});assert.deepEqual(await menu.getByRole('option').allTextContents(),['1K','2K','4K']);
 await menu.evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished));});const rect=await menu.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=800);
 await page.screenshot({path:path.join(qa,`resolution-menu-${width}-${theme}.png`),animations:'disabled'});await menu.getByRole('option',{name:'4K',exact:true}).click();
 assert.equal(await page.evaluate(()=>generator.resolution),'4K');assert.match(await page.locator('[data-resolution-hint]').first().textContent(),/2160×3840/);
 await page.locator('.node.generator [data-generate]').click();await page.waitForFunction(()=>nodes.some(n=>n.type==='result')&&!wandouHasActiveTasks(),null,{timeout:30000});
 const result=await page.evaluate(async()=>{const n=nodes.find(n=>n.type==='result');window.resultId=n.id;const blob=await sourceToBlob(n.fullUrl);await saveCanvasState();return{width:n.width,height:n.height,processing:n.resolutionProcessing,edge:n.outputLongEdgeTarget,bytes:Array.from(new Uint8Array(await blob.arrayBuffer())),transparent:n.transparent};});
 assert.equal(calls.length,1);assert.equal(calls[0].size,'2160x3840');assert.deepEqual([result.width,result.height,result.edge],[2160,3840,3840]);assert.equal(result.processing,'native');assert.equal(result.transparent,true);assert.deepEqual(Buffer.from(result.bytes),png);
 await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady&&nodes.some(n=>n.type==='result'));
 assert.deepEqual(await page.evaluate(()=>{const n=nodes.find(n=>n.type==='result');return[n.width,n.height,n.outputLongEdgeTarget,n.resolutionProcessing]}),[2160,3840,3840,'native']);assert.deepEqual(errors,[]);
});
for(const [ratio,width,height]of [['1:1',2880,2880],['16:9',3840,2160]])test(`native ${ratio} retry after processing failure keeps persisted edge and makes no second generation`,async t=>{
 const png=await sharp({create:{width,height,channels:4,background:{r:80,g:160,b:120,alpha:.5}}}).png().toBuffer(),{page,calls,errors}=await fixture(t,{png});
 await page.evaluate(ratio=>{window.generator=createNode('generator',0,0,{model:'gpt-image-2.6-flare',prompt:'synthetic',ratio:({'1:1':'1:1 方图','16:9':'16:9 横屏'})[ratio],resolution:'4K',count:1,_deferRender:true});render({skipSave:true});const output=WandouImageOutput;window.WandouImageOutput={...output,process:async()=>{throw Error('synthetic processing failure');}};window.originalOutput=output;},ratio);
 await page.evaluate(()=>generateFromNode(generator.id));assert.equal(calls.length,1);assert.equal(calls[0].size,`${width}x${height}`);assert.equal(await page.evaluate(()=>nodes.find(n=>n.type==='result').resolutionProcessing),'incomplete');
 await page.evaluate(()=>saveCanvasState());await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady&&nodes.some(n=>n.type==='result'));await page.evaluate(()=>{const n=nodes.find(n=>n.type==='result');view.zoom=.7;centerOnNode(n.id);});
 await page.locator('[data-retry-output]').click();await page.waitForFunction(()=>!localResolutionJobs.size&&nodes.find(n=>n.type==='result').resolutionProcessing!=='incomplete');
 const result=await page.evaluate(async()=>{const n=nodes.find(n=>n.type==='result');return{width:n.width,height:n.height,processing:n.resolutionProcessing,bytes:Array.from(new Uint8Array(await(await sourceToBlob(n.fullUrl)).arrayBuffer()))};});assert.deepEqual([result.width,result.height,result.processing],[width,height,'native']);assert.deepEqual(Buffer.from(result.bytes),png);assert.equal(calls.length,1);assert.deepEqual(errors,[]);
});
