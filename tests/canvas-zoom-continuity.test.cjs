const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {chromium}=require('../desktop-client/node_modules/playwright');
test('wheel zoom preserves text nodes, bounds remounting, and shows entering nodes in both themes and widths',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'}),results=[];
 try{for(const width of [1024,1440])for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,r=>r.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname,'../app/ai-node-canvas-test.html')).href+'?workspace=production');await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&canvasTestStorage.getItem('test-layout-initialized')==='1');
  await page.evaluate(dark=>{
   document.body.classList.toggle('dark-theme',dark);nodes=[];links=[];nodeId=1;selectedNodeId=null;boxSelectedIds=[];view={x:60,y:70,zoom:.7};
   const c=document.createElement('canvas');c.width=256;c.height=128;c.getContext('2d').fillRect(0,0,128,128);const png=c.toDataURL();
   // Keep the editor mounted initially. Other nodes are finished images; this
   // avoids treating first-mount editor height/reference hydration as a zoom edit.
   for(let i=0;i<120;i++){createNode(i===0?'generator':'result',(i%12)*500,Math.floor(i/12)*650,{_deferRender:true,mediaUrl:i?png:'',fullUrl:i?png:'',previewUrl:i?png:'',width:256,height:128,prompt:'zoom regression '+i});if(i%12)links.push({from:nodes[i-1].id,to:nodes[i].id});}
   selectedNodeId=null;render({skipSave:true});
  },dark);
  await page.waitForTimeout(500);
  const start=await page.evaluate(()=>{
   window.zoomEvidence={mainText:zoomValue.firstChild,toolbarText:document.querySelector('[data-test-zoom]').firstChild,nodes:JSON.stringify(nodes),links:JSON.stringify(links),heavyDuringGesture:0,maxMountBatch:0,mountsDuringGesture:0,transforms:0,wheels:[]};window.addEventListener('wheel',e=>zoomEvidence.wheels.push({delta:e.deltaY,ctrl:e.ctrlKey,target:e.target.tagName,class:e.target.className}),true);
   new MutationObserver(records=>{if(!canvasWrap.classList.contains('is-zooming'))return;const count=records.filter(r=>r.target===canvas).reduce((sum,r)=>sum+[...r.addedNodes].filter(n=>n.nodeType===1&&n.matches('.node')).length,0);zoomEvidence.maxMountBatch=Math.max(zoomEvidence.maxMountBatch,count);zoomEvidence.mountsDuringGesture+=count;}).observe(canvas,{childList:true});
   const draw=drawLinks;drawLinks=function(...args){if(canvasWrap.classList.contains('is-zooming'))zoomEvidence.heavyDuringGesture++;return draw.apply(this,args);};const apply=applyCanvasTransform;applyCanvasTransform=function(...args){zoomEvidence.transforms++;return apply.apply(this,args);};return {...view};
  });
  // Ctrl explicitly zooms even when moving content puts an editor under the
  // pointer. Ordinary wheel correctly belongs to that editor's scroll area.
  const point=await page.evaluate(()=>{const r=canvasWrap.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};});
  await page.mouse.move(point.x,point.y);await page.keyboard.down('Control');for(let i=0;i<8;i++){await page.mouse.wheel(0,120);await page.waitForTimeout(35);}await page.keyboard.up('Control');
  await page.waitForFunction(()=>pendingWheelZoom===null&&!canvasWrap.classList.contains('is-zooming'));
  const zoomed=await page.evaluate(()=>({view:{...view},wheels:zoomEvidence.wheels,sameMain:zoomValue.firstChild===zoomEvidence.mainText,sameToolbar:document.querySelector('[data-test-zoom]').firstChild===zoomEvidence.toolbarText,draws:zoomEvidence.heavyDuringGesture,maxMountBatch:zoomEvidence.maxMountBatch,mountsDuringGesture:zoomEvidence.mountsDuringGesture,transforms:zoomEvidence.transforms,nodesSame:JSON.stringify(nodes)===zoomEvidence.nodes,linksSame:JSON.stringify(links)===zoomEvidence.links}));
  const changed=await page.evaluate(()=>{const old=JSON.parse(zoomEvidence.nodes);return nodes.flatMap((n,i)=>Object.keys(n).filter(k=>JSON.stringify(n[k])!==JSON.stringify(old[i][k])).map(k=>({id:n.id,key:k,before:old[i][k],after:n[k]})));});
  fs.writeFileSync(path.resolve(__dirname,`../../qa/zoom-ui-observed-${width}-${dark}-${Date.now()}.json`),JSON.stringify({start,zoomed,changed},null,2));
  assert.ok(Math.abs(zoomed.view.zoom-start.zoom*Math.exp(-.96))<1e-8);assert.equal(zoomed.sameMain,true);assert.equal(zoomed.sameToolbar,true);assert.ok(zoomed.maxMountBatch<=4);assert.ok(zoomed.mountsDuringGesture>0);assert.ok(zoomed.transforms>8);assert.equal(zoomed.nodesSame,true);assert.equal(zoomed.linksSame,true);
  await page.evaluate(()=>{canvasWrap.classList.add('is-panning');view={x:-5500,y:-5200,zoom:1};applyCanvasTransform();});
  await page.waitForFunction(()=>!canvas.querySelector('[data-id="node-108"]').classList.contains('viewport-placeholder'));
  assert.equal(await page.evaluate(()=>canvasWrap.classList.contains('is-panning')),true,'Entering nodes restore before a continuous pan ends');
  await page.evaluate(()=>canvasWrap.classList.remove('is-panning'));
  // Direct navigation must defeat the trailing wheel animation immediately.
  await page.evaluate(()=>{queueWheelZoom({deltaY:-120,deltaMode:0,clientX:500,clientY:400});view={x:20,y:30,zoom:1};applyCanvasTransform();});await page.waitForTimeout(100);assert.deepEqual(await page.evaluate(()=>({...view})),{x:20,y:30,zoom:1});
  await page.evaluate(()=>{centerOnNode('node-1');});await page.waitForFunction(()=>!canvas.querySelector('[data-id="node-1"]').classList.contains('viewport-placeholder'));
  const field=page.locator('[data-id="node-1"] textarea[data-field="prompt"]');await field.fill('zoom keeps editor working');await field.blur();assert.equal(await page.evaluate(()=>nodes[0].prompt),'zoom keeps editor working');
  await page.evaluate(()=>{drawLinks();});assert.equal(await page.evaluate(()=>[...lines.querySelectorAll('.line-path')].every(p=>p.getAttribute('d')===linkPathData(getPortCenter(p.dataset.from,'out'),getPortCenter(p.dataset.to,'in')))),true);
  assert.deepEqual(errors,[]);results.push({width,dark,...zoomed});await page.close();
 }fs.writeFileSync(path.resolve(__dirname,'../../qa/zoom-continuity.json'),JSON.stringify({success:true,results},null,2));}finally{await browser.close();}
});
