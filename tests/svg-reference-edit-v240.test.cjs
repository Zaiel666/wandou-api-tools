const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../desktop-client/node_modules/playwright');
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><path fill="#278" d="M2 2H94V62H2Z"/></svg>',b64=Buffer.from(svg).toString('base64');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
async function fixture(t,{width=1440,theme='dark',reject=false,hold=false}={}){
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height:900}}),calls=[],errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 await page.route(/^https?:/,async route=>{
  const r=route.request();
  if(r.method()==='POST'&&/\/v1\/images\/(edits|generations)$/.test(r.url())){
   const raw=r.postDataBuffer(),ct=r.headers()['content-type'];let fields;
   if(ct.includes('multipart')){const f=await new Response(raw,{headers:{'content-type':ct}}).formData();fields=[];for(const [k,v]of f.entries())fields.push([k,typeof v==='string'?v:{type:v.type,name:v.name,sha:sha(Buffer.from(await v.arrayBuffer()))}]);}else fields=Object.entries(JSON.parse(raw));
   calls.push({url:r.url(),fields});if(hold)await new Promise(resolve=>{page.releaseResponse=resolve;});
   return route.fulfill({status:reject?400:200,contentType:'application/json',body:JSON.stringify(reject?{error:{message:'SVG edits not enabled for this channel'}}:{output_format:'svg',data:[{b64_json:b64}]})}).catch(()=>{});
  }
  if(r.url()==='https://missing.invalid/ref.png')return route.fulfill({status:404,contentType:'image/png',body:Buffer.from('not an image')});
  return route.abort();
 });
 await page.goto(pathToFileURL(path.resolve(__dirname,'../app/ai-node-canvas-test.html')).href);
 await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady);
 const refs=await page.evaluate(theme=>{
  document.body.classList.toggle('dark-theme',theme==='dark');apiKeyInput.value='synthetic-no-paid-service';nodes=[];links=[];nodeId=1;
  const image=color=>{const c=document.createElement('canvas');c.width=32;c.height=24;c.getContext('2d').fillStyle=color;c.getContext('2d').fillRect(0,0,32,24);return c.toDataURL();};
  window.refs=[image('#f00'),image('#00f')];window.g=createNode('generator',0,0,{model:'gpt-image-2.6-flare',prompt:'按图1构图、图2颜色重绘',imageOutputFormat:'svg',count:1,_deferRender:true});render({skipSave:true});centerOnNode(g.id);return refs;
 },theme);
 t.after(()=>assert.deepEqual(errors,[]));return{page,calls,refs};
}
test('actual upload plus linked image sends both files in order to SVG edits; saves, reopens and exports exact vector',async t=>{
 const{page,calls,refs}=await fixture(t);
 await page.locator('.node.generator input[data-upload]').setInputFiles({name:'reference.png',mimeType:'image/png',buffer:Buffer.from(refs[0].split(',')[1],'base64')});
 await page.waitForFunction(()=>g.references.length===1);
 const uploaded=await page.evaluate(async()=>getLocalMedia(g.references[0].url));
 await page.evaluate(()=>{const n=createNode('image',-500,0,{references:[{url:refs[1],mediaType:'image'}],_deferRender:true});links.push({id:'qa-link',from:n.id,to:g.id});render({skipSave:true});centerOnNode(g.id);});
 await page.locator('.node.generator [data-generate]').click();await page.waitForFunction(()=>!wandouHasActiveTasks());
 assert.equal(calls.length,1);assert.match(calls[0].url,/\/images\/edits$/);const fields=calls[0].fields,obj=Object.fromEntries(fields);
 assert.equal(obj.output_format,'svg');assert.equal(obj.n,'1');assert.equal(fields.filter(([k])=>k==='image[]').length,2);
 assert.deepEqual(fields.filter(([k])=>k==='image[]').map(([,v])=>v.sha),[refs[1],uploaded].map(v=>sha(Buffer.from(v.split(',')[1],'base64'))));
 for(const key of ['resolution','response_format','stream','partial_images','output_compression'])assert.equal(obj[key],undefined);
 await page.evaluate(()=>saveCanvasState());await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true');
 const saved=await page.evaluate(async()=>{const n=nodes.find(n=>n.type==='result');let output;wandouShell={saveFileAs:async(name,bytes,mime)=>{output={name,bytes:Array.from(bytes),mime};return{success:true}}};await downloadNodeMedia(n);return{output,format:n.outputFormat,width:n.width};});
 assert.equal(saved.format,'svg');assert.equal(saved.width,96);assert.equal(Buffer.from(saved.output.bytes).toString(),svg);assert.equal(saved.output.mime,'image/svg+xml');assert.equal(calls.length,1);
});
test('missing one of two references stops before POST and preserves originals',async t=>{
 const{page,calls}=await fixture(t);const value=await page.evaluate(async()=>{g.references=[{url:refs[0]},{url:'https://missing.invalid/ref.png'}];await generateFromNode(g.id);return{refs:g.references.map(x=>x.url),errors:nodes.filter(x=>x.type==='result').map(x=>x.status),status:g.status};});
 assert.equal(calls.length,0);assert.equal(value.refs.length,2);assert.match(value.errors.join(' '),/参考图读取失败/);assert.match(value.status,/失败/);
});
test('invalid raster and more than sixteen refs are rejected, not silently skipped',async t=>{
 const{page,calls}=await fixture(t);const value=await page.evaluate(async()=>{let message='';try{await buildApiRequest(g,[{url:refs[0]},{url:'data:image/png;base64,AA=='}]);}catch(e){message=e.message;}return{message,limit:nativeSvgRequestError(g,Array(17).fill({url:refs[0]}))};});assert.match(value.message,/参考图读取失败/);assert.match(value.limit,/16/);assert.equal(calls.length,0);
});
test('SVG source reference becomes a PNG input while its vector original stays untouched',async t=>{
 const{page}=await fixture(t);const value=await page.evaluate(async svg=>{const source='data:image/svg+xml,'+encodeURIComponent(svg);const r=await buildApiRequest(g,[{url:source}]);const file=r.body.get('image[]');return{type:file.type,source,endpoint:r.forceGenerationEndpoint,format:r.body.get('output_format')};},svg);assert.equal(value.type,'image/png');assert.equal(decodeURIComponent(value.source.split(',')[1]),svg);assert.equal(value.endpoint,undefined);assert.equal(value.format,'svg');
});
test('SVG mask and markup fields preserve instructions; GIF still rejects markup',async t=>{
 const{page}=await fixture(t);const value=await page.evaluate(async()=>{const a=await buildApiRequest(g,[{url:refs[0],maskUrl:refs[1],maskWidth:32,maskHeight:24}]);const c=document.createElement('canvas');c.width=32;c.height=24;c.getContext('2d').fillRect(0,0,5,5);const markup={url:refs[0],markupUrl:c.toDataURL()};const error=imageGenerationOptionsError(g,[markup]);const b=await buildApiRequest(g,[markup]);return{mask:a.body.get('mask')?.type,prompt:a.body.get('prompt'),markup:b.body.get('markup')?.type,error,gif:imageGenerationOptionsError({...g,imageOutputFormat:'gif'},[markup])};});assert.equal(value.mask,'image/png');assert.match(value.prompt,/严格局部编辑/);assert.equal(value.markup,'image/png');assert.equal(value.error,'');assert.match(value.gif,/GIF/);
});
test('channel rejection sends one request and keeps visible error without PNG fallback',async t=>{
 const{page,calls}=await fixture(t,{reject:true});await page.evaluate(async()=>{g.references=[{url:refs[0]}];await generateFromNode(g.id);});assert.equal(calls.length,1);assert.match(await page.locator('.node.generator [data-generator-status]').textContent(),/失败/);assert.equal(await page.evaluate(()=>nodes.some(n=>n.type==='result'&&n.fullUrl)),false);
});
test('transparent PNG toggle cannot inject PNG instructions into SVG edits',async t=>{
 const{page}=await fixture(t);const value=await page.evaluate(async()=>{g.transparentBackground=true;const r=await buildApiRequest(g,[{url:refs[0]}]);return Object.fromEntries([...r.body.entries()].filter(([,v])=>typeof v==='string'));});assert.equal(value.output_format,'svg');assert.equal(value.background,undefined);assert.doesNotMatch(value.prompt,/Alpha|PNG|棋盘格/);assert.match(value.prompt,/按图1/);
});
test('duplicate clicks and stop do not attach late SVG reference edit response',async t=>{
 const{page,calls}=await fixture(t,{hold:true});await page.evaluate(()=>{g.references=[{url:refs[0]}];window.pending=[generateFromNode(g.id),generateFromNode(g.id)];});await page.waitForFunction(()=>wandouHasActiveTasks());while(!page.releaseResponse)await new Promise(r=>setTimeout(r,20));assert.equal(calls.length,1);await page.evaluate(()=>stopCanvasImageTask(g.id));page.releaseResponse();await page.evaluate(()=>Promise.all(pending));assert.equal(await page.evaluate(()=>nodes.some(n=>n.type==='result'&&n.fullUrl)),false);
});
for(const width of [1024,1440])for(const theme of ['light','dark'])test(`compact references and hidden redundant messages ${width} ${theme}`,async t=>{
 const{page}=await fixture(t,{width,theme});await page.evaluate(()=>{g.references=[{url:refs[0]}];render({skipSave:true});centerOnNode(g.id);setNodeStatus(g.id,'正在生成，已创建效果图窗口...');});
 assert.equal(await page.locator('.node.generator [data-resolution-hint]').isVisible(),false);assert.equal(await page.locator('[data-generator-status]').isVisible(),false);
 const metrics=await page.locator('.generator-reference-field .thumb').first().evaluate(el=>({width:parseFloat(getComputedStyle(el).width),height:parseFloat(getComputedStyle(el).height)}));assert.ok(metrics.width<=72);assert.ok(metrics.height<=68);
 await page.evaluate(()=>setNodeStatus(g.id,'生成失败：测试错误'));assert.equal(await page.locator('[data-generator-status]').isVisible(),true);
 await page.locator('.generator-reference-field .thumb').first().click();await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'关闭',exact:true}).waitFor({state:'hidden'});
 const qa=path.resolve(__dirname,'../../qa');fs.mkdirSync(qa,{recursive:true});await page.screenshot({path:path.join(qa,`compact-${width}-${theme}.png`)});
});
