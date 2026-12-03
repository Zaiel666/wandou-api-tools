const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

for(const file of ['ai-node-canvas.html','ai-node-canvas-test.html']){
  test(file+' saves the edit typed while an older snapshot is queued',async t=>{
    const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
    t.after(()=>browser.close());
    const page=await browser.newPage();await page.route(/^https?:/,r=>r.abort());
    const app=process.env.WANDOU_TEST_APP_ROOT||path.resolve(__dirname,'../app');
    await page.goto(pathToFileURL(path.join(app,file)).href+'?workspace=production');
    await page.waitForFunction(()=>document.body.dataset.canvasReady==='true'&&!isRestoring);
    if(file.includes('-test'))await page.waitForFunction(()=>document.body.dataset.testReady==='true');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const seen=await page.evaluate(async()=>{
      const node=createNode('keyword',60,60,{promptReverseMode:'text',prompt:'initial',_deferRender:true});
      render({skipSave:true});await saveCanvasState();
      let release,entered;
      const gate=new Promise(resolve=>{release=resolve;});
      const started=new Promise(resolve=>{entered=resolve;});
      const actual=writeCanvasStateBackup;
      const snapshots=[];
      writeCanvasStateBackup=async function(state,...args){
        const value=state.nodes.find(n=>n.id===node.id)?.prompt;snapshots.push(value);
        if(value==='first'){entered();await gate;}
        return actual(state,...args);
      };
      // Control only the latest edit's timer so a slow IndexedDB transaction
      // cannot allow it to fire before the older queued save actually starts.
      const originalSet=window.setTimeout, originalClear=window.clearTimeout;
      const editTimer=-707;
      let tick, cancelled=false;
      window.setTimeout=function(callback,delay,...args){
        if(callback===saveCanvasState && delay===137){tick=callback;return editTimer;}
        return originalSet.call(this,callback,delay,...args);
      };
      window.clearTimeout=function(id){
        if(id===editTimer){cancelled=true;return;}
        return originalClear.call(this,id);
      };
      try{
        node.prompt='first';const first=saveCanvasState();await started;
        node.prompt='queued';const queued=saveCanvasState();
        node.prompt='newest edit';scheduleCanvasSave(137);
        release();await Promise.all([first,queued]);
        const lost=cancelled;
        if(!lost)await tick();
        await canvasSaveQueue;
        const stored=await readCanvasStateBackup();
        return {lost,snapshots,value:stored?.nodes.find(n=>n.id===node.id)?.prompt};
      }finally{
        release();writeCanvasStateBackup=actual;
        window.setTimeout=originalSet;window.clearTimeout=originalClear;
      }
    });
    assert.deepEqual(seen,{lost:false,snapshots:['first','queued','newest edit'],value:'newest edit'});
  });
}
