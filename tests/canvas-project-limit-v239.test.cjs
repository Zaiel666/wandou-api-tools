'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('../desktop-client/node_modules/playwright');const app=path.resolve(__dirname,'../app');
async function fixture(t,{file='ai-node-canvas-test.html',theme='dark',width=1440,oldCount=0,hub=false}={}){
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width,height:800}}),page=await context.newPage(),network=[],errors=[];page.setDefaultTimeout(12000);
 await context.route('**/*',r=>{if(/^(file:|data:|blob:|about:)/.test(r.request().url()))return r.continue();network.push({method:r.request().method(),url:r.request().url()});return r.abort();});page.on('pageerror',e=>errors.push(e.message));
 await context.addInitScript(({theme,oldCount})=>{
  for(const key of ['ai-tools-theme','wd-theme'])localStorage.setItem(key,theme);
  if(oldCount&&!localStorage.getItem('qa-limit-seeded')){
   localStorage.setItem('qa-limit-seeded','1');const folder='qa-limit',projects=Array.from({length:oldCount},(_,i)=>({id:'retained-'+i,name:'旧项目'+i,createdAt:1000,updatedAt:2000,nodeCount:1}));
   localStorage.setItem('aiCanvasProjectsV1',JSON.stringify([{id:folder,name:'合成旧文件夹'}]));localStorage.setItem('aiCanvasStateV1:project-collection:'+folder,JSON.stringify(projects));localStorage.setItem('aiCanvasStateV1:active-project-collection:'+folder,projects[0].id);
   for(const p of projects)localStorage.setItem('aiCanvasStateV1:'+folder+':'+p.id,JSON.stringify({folderId:folder,projectId:p.id,savedAt:2000,nodes:[{id:p.id,type:'text',text:'保留原记录 '+p.id,title:p.name,x:10,y:10}],links:[],view:{x:0,y:0,zoom:1}}));
  }
 },{theme,oldCount});
 await page.goto(pathToFileURL(path.join(app,hub?'project-hub.html':file)).href+(hub?'':'?workspace=production&project=qa-limit'));
 if(!hub){
  await page.waitForFunction(()=>document.body.dataset.canvasReady==='true');
  // Modern decoration boots on a later timer and opens the collection itself.
  // Wait for its actual toolbar before deciding whether to toggle the collection.
  if(file==='ai-node-canvas-test.html')await page.locator('.test-canvas-toolbar').waitFor({state:'attached'});
  if(!await page.locator('#newProjectButton').isVisible())await page.locator('#projectHubButton').click();
 }
 return {page,context,network,errors};
}
for(const file of ['ai-node-canvas-test.html','ai-node-canvas.html'])for(const theme of ['dark','light'])for(const width of [1024,1440])test(`${file} ${theme} ${width}: actual new control stops at three and import cannot bypass it`,async t=>{
 const {page,network,errors}=await fixture(t,{file,theme,width});assert.equal(await page.evaluate(()=>projects.length),1);
 await page.locator('#newProjectButton').click();await page.waitForFunction(()=>projects.length===2);
 if(!await page.locator('#newProjectButton').isVisible())await page.locator('#projectHubButton').click();await page.locator('#newProjectButton').dblclick({delay:35});await page.waitForFunction(()=>projects.length===3);
 assert.equal(await page.locator('#newProjectButton').isDisabled(),true);assert.equal(await page.locator('#projectCountHint').textContent(),'3/3');
 const before=await page.evaluate(()=>projects.map(p=>p.id));
 await page.evaluate(async()=>{await createProject();const f=new File([JSON.stringify({format:'wandou-node-project',project:{name:'不得绕过'},canvas:{nodes:[],links:[]}})],'synthetic.json',{type:'application/json'});await importProjectFile(f);});
 assert.deepEqual(await page.evaluate(()=>projects.map(p=>p.id)),before);assert.equal((await page.evaluate(()=>window.wandouSaveBeforeClose())).success,true);
 await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true');assert.deepEqual(await page.evaluate(()=>projects.map(p=>p.id)),before);assert.equal(await page.locator('#newProjectButton').isDisabled(),true);
 assert.deepEqual(errors,[]);assert.ok(network.every(r=>r.method==='GET'),'No generation/write requests');
});
for(const file of ['ai-node-canvas-test.html','ai-node-canvas.html'])test(file+': older four-project folder keeps every project and can switch/reopen',async t=>{
 const {page,network,errors}=await fixture(t,{file,oldCount:4,width:1024});assert.equal(await page.evaluate(()=>projects.length),4);assert.equal(await page.locator('#newProjectButton').isDisabled(),true);
 await page.locator('[data-project-name="retained-3"]').click();await page.waitForFunction(()=>activeProjectId==='retained-3'&&!canvasRecoveryBlocked);assert.equal(await page.evaluate(()=>nodes[0].text),'保留原记录 retained-3');
 assert.equal((await page.evaluate(()=>window.wandouSaveBeforeClose())).success,true);await page.reload();await page.waitForFunction(()=>document.body.dataset.canvasReady==='true');assert.deepEqual(await page.evaluate(()=>projects.map(p=>p.id)),['retained-0','retained-1','retained-2','retained-3']);assert.equal(await page.evaluate(()=>nodes[0].text),'保留原记录 retained-3');assert.deepEqual(errors,[]);assert.ok(network.every(r=>r.method==='GET'));
});
test('external project folders can exceed three and open the selected new folder',async t=>{
 const {page,context,network,errors}=await fixture(t,{hub:true});await page.waitForFunction(()=>typeof projects!=='undefined');const before=await page.evaluate(()=>projects.length);
 for(let i=0;i<4;i++){await page.locator('#newProject').click();await page.waitForFunction(n=>projects.length===n,before+i+1);await page.locator('h1').click();}
 assert.equal(await page.locator('#newProject').isDisabled(),false);const folder=await page.evaluate(()=>activeProjectId);
 const created=context.waitForEvent('page');await page.locator('#openCanvas').click();const canvas=await created;await canvas.waitForFunction(()=>document.body.dataset.canvasReady==='true');assert.equal(await canvas.evaluate(()=>currentFolderId),folder);assert.equal(await canvas.evaluate(()=>projects.length),1);
 assert.deepEqual(errors,[]);assert.ok(network.every(r=>r.method==='GET'));
});
for(const file of ['ai-node-canvas-test.html','ai-node-canvas.html'])test(file+': pending import and new-project actions cannot race beyond three',async t=>{
 const {page,errors}=await fixture(t,{file});await page.locator('#newProjectButton').click();await page.waitForFunction(()=>projects.length===2);
 await page.evaluate(()=>{window.qaPendingImport=importProjectFile({name:'held.json',text:()=>new Promise(resolve=>{window.qaReleaseImport=()=>resolve(JSON.stringify({format:'wandou-node-project',project:{name:'导入验证'},canvas:{nodes:[{id:100,type:'text',text:'synthetic-import',x:0,y:0}],links:[]}}));})});});
 await page.waitForFunction(()=>typeof window.qaReleaseImport==='function');
 await page.evaluate(()=>{window.qaPendingNew=createProject();});await page.evaluate(()=>window.qaReleaseImport());
 await page.evaluate(()=>Promise.all([window.qaPendingImport,window.qaPendingNew]));assert.equal(await page.evaluate(()=>projects.length),3);assert.equal(new Set(await page.evaluate(()=>projects.map(p=>p.id))).size,3);assert.equal((await page.evaluate(()=>window.wandouSaveBeforeClose())).success,true);assert.deepEqual(errors,[]);
});
