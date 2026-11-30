const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('../desktop-client/node_modules/playwright');
const qa=path.resolve(__dirname,'../../qa');let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});});
after(()=>browser?.close());
async function fixture(t,width,theme){
 const context=await browser.newContext({viewport:{width,height:800}});t.after(()=>context.close());
 await context.route(/^https?:/,route=>route.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(__dirname,'../app/ai-node-canvas-test.html')).href);
 await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady);
 await page.evaluate(theme=>{WandouTheme.set(theme);nodes=[];links=[];nodeId=1;window.qaNode=createNode('generator',0,0,{model:'GPT-image-2',prompt:'合成测试',ratio:'9:16 竖屏',resolution:'1K',count:2,_deferRender:true});render({skipSave:true});},theme);
 await fit(page);return{page,errors};
}
async function fit(page){await page.evaluate(()=>{const el=document.querySelector('.node.generator');view.zoom=Math.min(.95,(innerHeight-100)/el.offsetHeight);applyCanvasTransform();const r=el.getBoundingClientRect();view.x+=innerWidth/2-40-r.width/2-r.left;view.y+=40-r.top;applyCanvasTransform();});}
const picker=(page,field)=>page.locator('[data-image-option-picker="'+field+'"]');
async function choose(page,field,value){await picker(page,field).locator('.node-select-trigger').click();await picker(page,field).locator('[data-resolution-value="'+value+'"]').click();}
for(const width of [1024,1440])for(const theme of ['light','dark'])test(`themed quality picker and independent resolution ${width} ${theme}`,async t=>{
 const {page,errors}=await fixture(t,width,theme);
 const before=await page.evaluate(async()=>JSON.parse((await buildApiRequest(qaNode,[])).body));
 assert.equal(await page.locator('select[data-image-option="imageQuality"]').isVisible(),false);
 assert.equal(await page.locator('.resolution-row > label').textContent(),'分辨率');
 const quality=picker(page,'imageQuality');await quality.locator('.node-select-trigger').click();
 assert.equal(await quality.locator('[role=option][aria-selected=true]').textContent(),'高');
 const metrics=await quality.locator('[role=listbox]').evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,bg:s.backgroundColor,fg:s.color,expected:getComputedStyle(document.querySelector('.node.generator')).backgroundColor};});
 assert.ok(metrics.left>=0&&metrics.right<=width&&metrics.top>=0&&metrics.bottom<=800,JSON.stringify(metrics));
 assert.equal(metrics.bg,metrics.expected);assert.notEqual(metrics.bg,metrics.fg);
 await page.screenshot({path:path.join(qa,`quality-${width}-${theme}.png`)});
 await quality.locator('[data-resolution-value=low]').click();
 const low=await page.evaluate(async()=>({quality:qaNode.imageQuality,resolution:qaNode.resolution,count:qaNode.count,request:JSON.parse((await buildApiRequest(qaNode,[])).body)}));
 assert.equal(low.quality,'low');assert.equal(low.resolution,'1K');assert.equal(low.count,2);assert.equal(low.request.quality,'low');assert.equal(low.request.size,before.size);
 await page.getByRole('button',{name:'生成分辨率',exact:true}).click();
 await page.locator('.resolution-row [data-resolution-value="2K"]').click();
 const larger=await page.evaluate(async()=>({resolution:qaNode.resolution,request:JSON.parse((await buildApiRequest(qaNode,[])).body)}));
 assert.equal(larger.resolution,'2K');assert.equal(larger.request.quality,'low');assert.notEqual(larger.request.size,before.size);
 // Keyboard navigation, commit after rerender, Escape and outside dismissal.
 const trigger=quality.locator('.node-select-trigger');await trigger.focus();await trigger.press('ArrowDown');await page.keyboard.press('End');await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>qaNode.imageQuality),'high');assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
 await trigger.click();await page.keyboard.press('Escape');assert.equal(await trigger.getAttribute('aria-expanded'),'false');
 await trigger.click();await page.getByRole('button',{name:'生成分辨率',exact:true}).click();assert.equal(await trigger.getAttribute('aria-expanded'),'false');await page.keyboard.press('Escape');
 await trigger.click();await page.locator('.node.generator textarea[data-field=prompt]').click();assert.equal(await trigger.getAttribute('aria-expanded'),'false');
 await choose(page,'imageQuality','medium');assert.ok(await page.evaluate(()=>saveCanvasState()));
 await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady&&nodes.some(n=>n.type==='generator'));
 assert.deepEqual(await page.evaluate(()=>{const n=nodes.find(n=>n.type==='generator');return[n.imageQuality,n.resolution,n.count]}),['medium','2K',2]);
 assert.equal(await quality.locator('.node-select-trigger span').first().textContent(),'中');assert.deepEqual(errors,[]);
});
for(const theme of ['light','dark'])test(`SVG and GIF quality/complexity share canvas menus ${theme}`,async t=>{
 const {page,errors}=await fixture(t,1024,theme);
 await page.evaluate(()=>{qaNode.model='gpt-image-2.6-flare';render({skipSave:true});});await fit(page);
 await page.locator('[data-image-format=svg]').click();await fit(page);
 await choose(page,'imageQuality','low');await choose(page,'imageComplexity','medium');
 const svg=await page.evaluate(async()=>JSON.parse((await buildApiRequest(qaNode,[])).body));assert.equal(svg.quality,'low');assert.equal(svg.complexity,'medium');assert.equal(svg.output_format,'svg');assert.equal(svg.n,1);
 await picker(page,'imageComplexity').locator('.node-select-trigger').click();await page.screenshot({path:path.join(qa,`svg-${theme}.png`)});await page.keyboard.press('Escape');
 await page.locator('[data-image-format=gif]').click();await fit(page);await choose(page,'imageQuality','high');
 const gif=await page.evaluate(async()=>JSON.parse((await buildApiRequest(qaNode,[])).body));assert.equal(gif.output_format,'gif');assert.equal(gif.quality,'high');assert.equal(gif.complexity,'medium');assert.equal(gif.size,'auto');assert.equal(gif.resolution,undefined);assert.equal(gif.n,1);
 assert.equal(await page.locator('.resolution-row').isVisible(),false);
 // Busy controls must keep the original disabled state; no click dispatch.
 const disabled=await page.evaluate(()=>{const host=document.createElement('section');host.className='node';host.dataset.id='disabled';const n={type:'generator',model:'gpt-image-2.6-flare'};host.innerHTML=WandouImageOptions.render(n,{disabled:true});document.body.append(host);let changes=0;host.addEventListener('change',()=>changes++);host.querySelectorAll('select').forEach(s=>WandouCanvasTestUI.compactResolution(s.closest('.form-row'),'[data-image-option='+s.dataset.imageOption+']',s.getAttribute('aria-label'),s));const b=host.querySelector('.node-select-trigger');b.click();const result={disabled:b.disabled,expanded:b.getAttribute('aria-expanded'),changes};host.remove();return result;});
 assert.deepEqual(disabled,{disabled:true,expanded:'false',changes:0});assert.deepEqual(errors,[]);
});
