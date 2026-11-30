const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const{pathToFileURL}=require('node:url'),{chromium}=require('../desktop-client/node_modules/playwright');
const qa=path.resolve(__dirname,'../../qa');let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});});after(()=>browser?.close());
const picker=(page,field)=>page.locator('[data-image-option-picker="'+field+'"]');
async function fit(page){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await page.evaluate(()=>{view.zoom=Math.min(.95,(innerHeight-100)/document.querySelector('.node.generator').offsetHeight);applyCanvasTransform();const r=document.querySelector('.node.generator').getBoundingClientRect();view.x+=innerWidth/2+60-r.width/2-r.left;view.y+=40-r.top;applyCanvasTransform();});}
for(const width of [1024,1440])for(const theme of ['light','dark'])test(`paired quality controls and clean animated refine ${width} ${theme}`,async t=>{
 const context=await browser.newContext({viewport:{width,height:800}});t.after(()=>context.close());const page=await context.newPage(),errors=[],posts=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route(/^https?:/,r=>{if(r.request().method()==='POST')posts.push(r.request().url());return r.abort();});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../app/ai-node-canvas-test.html')).href);await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady);
 await page.evaluate(theme=>{WandouTheme.set(theme);setAssistantOpen(false,false);nodes=[];links=[];nodeId=1;window.qaNode=createNode('generator',0,0,{model:'gpt-image-2.6-sunburst',prompt:'合成测试',ratio:'9:16 竖屏',resolution:'1K',count:1,_deferRender:true});render({skipSave:true});},theme);await fit(page);
 const q=picker(page,'imageQuality'),c=picker(page,'imageComplexity');
 const layout=await page.evaluate(()=>{const rect=field=>document.querySelector('[data-image-option-picker='+field+']').getBoundingClientRect().toJSON();return{q:rect('imageQuality'),c:rect('imageComplexity')};});
 assert.ok(Math.abs(layout.q.top-layout.c.top)<1);assert.ok(layout.q.right<layout.c.left);assert.ok(Math.abs(layout.q.width-layout.c.width)<1);assert.ok(layout.q.left>=0&&layout.c.right<=width);
 for(const [field,value]of [['imageQuality','low'],['imageComplexity','medium']]){const p=picker(page,field);await p.locator('.node-select-trigger').click();await p.locator('[role=listbox]').evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished));});const rect=await p.locator('[role=listbox]').boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=800);await p.locator('[data-resolution-value='+value+']').click();}
 assert.deepEqual(await page.evaluate(()=>[qaNode.imageQuality,qaNode.imageComplexity,qaNode.resolution]),['low','medium','1K']);
 const refine=page.locator('.test-refine-button');await refine.hover();
 assert.equal(await refine.evaluate(b=>getComputedStyle(b,'::after').content),'none');
 await page.mouse.move(width-10,790);
 // Sample the existing color animation at known points, without adding new motion.
 const samples=await refine.evaluate(async b=>{const animation=b.getAnimations().find(a=>a.animationName?.startsWith('refine-color-cycle'));if(!animation)throw Error('missing color cycle');animation.pause();const result=[];for(const time of [0,1120,2176]){animation.currentTime=time;await new Promise(r=>requestAnimationFrame(r));const s=getComputedStyle(b);result.push({color:s.color,background:s.backgroundColor,icon:getComputedStyle(b.querySelector('svg')).stroke,label:getComputedStyle(b.querySelector('.test-refine-letter')).color});}animation.play();return result;});
 assert.equal(new Set(samples.map(s=>s.color)).size,3);assert.equal(new Set(samples.map(s=>s.background)).size,3);for(const s of samples){assert.equal(s.color,s.icon);assert.equal(s.color,s.label);}
 await fit(page);const clip=await page.locator('.node.generator').evaluate(el=>{const r=el.getBoundingClientRect(),top=el.querySelector('.prompt-corner-tools').getBoundingClientRect().top;return{x:r.x+4,y:top-7,width:r.width-8,height:Math.min(r.bottom-top+7,innerHeight-top-7)};});
 await page.screenshot({path:path.join(qa,`paired-${width}-${theme}.png`),clip,animations:'disabled'});
 // A single-quality model keeps its original full-width layout.
 await page.evaluate(()=>{qaNode.model='GPT-image-2';render({skipSave:true});});assert.equal(await c.count(),0);assert.equal(await page.locator('.wd-generation-options').evaluate(el=>getComputedStyle(el).display),'block');
 await page.evaluate(()=>{qaNode.model='gpt-image-2.6-sunburst';render({skipSave:true});});await fit(page);
 await page.locator('[data-image-format=svg]').click();await fit(page);assert.equal(await q.locator('.node-select-trigger span').first().textContent(),'低');assert.equal(await c.locator('.node-select-trigger span').first().textContent(),'中');
 assert.ok(await page.evaluate(()=>saveCanvasState()));await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&apiInitialConfigReady&&nodes.some(n=>n.type==='generator'));
 assert.deepEqual(await page.evaluate(()=>{const n=nodes.find(n=>n.type==='generator');return[n.imageQuality,n.imageComplexity,n.imageOutputFormat]}),['low','medium','svg']);
 await page.evaluate(()=>{setAssistantOpen(false,false);window.qaNode=nodes.find(n=>n.type==='generator');qaNode.prompt='';render({skipSave:true});});await fit(page);await refine.click();assert.equal(await page.evaluate(()=>!!qaNode.promptRefineOpen),false);
 await page.locator('.node.generator textarea[data-field=prompt]').fill('合成测试：一只猫');await refine.click();assert.equal(await page.evaluate(()=>qaNode.promptRefineOpen),true);assert.equal(await refine.evaluate(b=>b.classList.contains('test-refine-activated')),true);
 assert.deepEqual(errors,[]);assert.deepEqual(posts,[]);
});
