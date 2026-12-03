const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('../desktop-client/node_modules/playwright');
let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});});
after(async()=>browser?.close());
async function open(file){
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  await page.route(/^https?:/,r=>r.abort());
  await page.goto(pathToFileURL(path.join(process.env.WANDOU_TEST_APP_ROOT||path.resolve(__dirname,'../app'),file)).href);
  await page.waitForFunction(()=>document.body.dataset.canvasReady==='true');
  return page;
}
for(const file of ['ai-node-canvas.html','ai-node-canvas-test.html'])test(file+' preserves alpha and only removes verified outpainting gutters',async()=>{
  const page=await open(file);
  try{
    const result=await page.evaluate(async()=>{
      function surface(w,h,color){
        const c=document.createElement('canvas');c.width=w;c.height=h;
        const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,w,h);return c;
      }
      const original=surface(100,80,'rgba(30,90,180,.5)');
      const data=original.toDataURL(),file=new File([await (await fetch(data)).blob()],'alpha.png',{type:'image/png'});
      const upload=await imageFileToReference(file);
      const direct=await imageFileToReference(file,true);
      async function compose(returned,ref=original){
        const info={},raw=returned.toDataURL(),url=await composeOutpaintImage(raw,{url:ref.toDataURL()},'150x80','horizontal',50,null,info);
        const {image,release}=await loadCanvasImage(url);
        try{
          const c=surface(image.naturalWidth,image.naturalHeight,'transparent'),ctx=c.getContext('2d');ctx.drawImage(image,0,0);
          return {size:[c.width,c.height],same:url===raw,center:[...ctx.getImageData(75,40,1,1).data],left:[...ctx.getImageData(0,40,1,1).data],info};
        }finally{release();}
      }
      const cutout=surface(150,80,'#a94231'),ctx=cutout.getContext('2d');ctx.clearRect(25,0,100,80);
      const missing=await compose(cutout);ctx.drawImage(original,25,0);const matching=await compose(cutout);
      const opaque=surface(100,80,'#12557a'),letter=surface(150,120,'white'),lc=letter.getContext('2d');
      lc.fillStyle='#338050';lc.fillRect(0,20,150,80);lc.drawImage(opaque,25,20);
      const cleaned=await compose(letter,opaque);
      const unrelated=await compose(letter,surface(100,80,'red'));
      lc.fillStyle='black';lc.fillRect(15,3,1,1);const signed=await compose(letter,opaque);
      const fractional=outpaintPlacement({x:1,y:1,originalWidth:1,originalHeight:1,targetWidth:2,targetHeight:2},{width:3,height:3});
      return {upload:upload.url===data && direct.url===data,thumb:!!upload.previewUrl,missing,matching,cleaned,unrelated,signed,fractional,meta:resultMetaHtml({width:3840,height:2161,resolutionProcessing:'local-upscale',outputAdjustment:{nonNative:true}})};
    });
    assert.equal(result.upload,true);assert.equal(result.thumb,true);
    for(const r of [result.missing,result.matching]){assert.equal(r.center[3],128);assert.equal(r.info.sourcePreserved,true);}
    assert.deepEqual(result.cleaned.size,[150,80]);assert.deepEqual(result.cleaned.left,[51,128,80,255]);assert.deepEqual(result.cleaned.center,[18,85,122,255]);
    for(const r of [result.unrelated,result.signed]){assert.equal(r.same,true);assert.equal(r.info.reason,'ratio');}
    assert.deepEqual(result.fractional,{x:2,y:2,width:1,height:1});
    assert.match(result.meta,/3840×2161/);assert.doesNotMatch(result.meta,/非原生/);
  }finally{await page.close();}
});
for(const file of ['ai-node-canvas.html','ai-node-canvas-test.html'])test(file+' falls back to a readable original when the stored thumbnail is missing',async()=>{
  const page=await open(file);
  try{
    await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=64;c.height=48;c.getContext('2d').fillRect(0,0,64,48);
      const url=c.toDataURL();
      nodes=[];links=[];nodeId=1;view={x:30,y:30,zoom:1};
      createNode('image',50,50,{references:[{url,previewUrl:'indexed-media:missing-thumb-fixture',width:64,height:48,mediaType:'image'}]});
      render({skipSave:true});
    });
    await page.waitForFunction(()=>canvas.querySelector('.thumb img[data-photo-ref]')?.naturalWidth===64);
    assert.equal(await page.locator('.thumb .canvas-media-retry').count(),0);
  }finally{await page.close();}
});
test('overview displays stored upload and result after pan, zoom and full restoration',async()=>{
  const page=await open('ai-node-canvas-test.html');
  try{
    await page.waitForFunction(()=>document.body.dataset.testReady==='true');
    await page.evaluate(()=>{
      nodes=[];links=[];nodeId=1;selectedNodeId=null;boxSelectedIds=[];view={x:24,y:24,zoom:.2};
      const c=document.createElement('canvas');c.width=1400;c.height=700;
      const ctx=c.getContext('2d');ctx.fillStyle='#17875a';ctx.fillRect(0,0,1400,700);
      window.qaOriginal=c.toDataURL();const read=getLocalMedia;
      getLocalMedia=async value=>value==='indexed-media:qa-photo'?qaOriginal:read(value);
      const stored='indexed-media:qa-photo';
      createNode('image',50,120,{_deferRender:true,frameWidth:320,references:[{width:1400,height:700,url:stored,mediaType:'image'}]});
      createNode('result',475,120,{_deferRender:true,frameWidth:320,width:1400,height:700,mediaType:'image',mediaUrl:stored,fullUrl:stored});
      for(let i=0;i<100;i++)createNode('result',8000+i*360,200,{_deferRender:true,mediaType:'image',fullUrl:stored,width:1400,height:700,mediaUrl:stored});
      links=[{from:'node-1',to:'node-2'}];selectedNodeId=null;render({skipSave:true});
    });
    const thumbs=()=>page.waitForFunction(()=>['node-1','node-2'].every(id=>{
      const img=canvas.querySelector('[data-id="'+id+'"] .viewport-node-preview');
      return img?.naturalWidth===320 && img.getBoundingClientRect().height>10;
    }));
    await thumbs();
    await page.evaluate(()=>{view.x=-7000;applyCanvasTransform();});
    await page.waitForFunction(()=>canvas.querySelector('[data-id="node-1"]').dataset.viewportReason==='outside');
    await page.evaluate(()=>{canvasWrap.classList.add('is-panning');view.x=24;applyCanvasTransform();});
    await thumbs();
    await page.evaluate(()=>{canvasWrap.classList.remove('is-panning');view.zoom=.8;applyCanvasTransform();});
    await page.waitForFunction(()=>canvas.querySelector('[data-id="node-1"] .thumb img')?.naturalWidth>0);
    assert.equal(await page.evaluate(()=>nodes[0].references[0].url),'indexed-media:qa-photo');
    assert.equal(await page.evaluate(()=>nodes[1].fullUrl),'indexed-media:qa-photo');
  }finally{await page.close();}
});

test('large photo canvas keeps crossing wires, offscreen selection and restored project identities',async()=>{
  const page=await open('ai-node-canvas-test.html');
  try {
    await page.waitForFunction(()=>document.body.dataset.testReady==='true');
    await page.evaluate(()=>{
      nodes=[];links=[];nodeId=1;selectedNodeId=null;boxSelectedIds=[];view={x:20,y:20,zoom:.8};
      const c=document.createElement('canvas');c.width=48;c.height=32;c.getContext('2d').fillRect(0,0,48,32);
      const url=c.toDataURL();
      for(let i=0;i<2050;i++)createNode('result',(i%50)*400,Math.floor(i/50)*300,{_deferRender:true,mediaType:'image',width:48,height:32,previewUrl:url,mediaUrl:url,fullUrl:url});
      links=[{from:'node-1',to:'node-2050'}];selectedNodeId=null;render({skipSave:true});
    });
    const wire=()=>page.waitForFunction(()=>Boolean(lines.querySelector('.line-path[data-to="node-2050"]')?.getAttribute('d')));
    await wire();
    assert.ok(await page.locator('#canvas .node').count()<180);
    const old=await page.evaluate(()=>getPortCenter('node-2050','in'));assert.ok(old.x>10000);
    await page.evaluate(()=>{selectAllCanvasNodes();});
    await page.waitForFunction(()=>boxSelectedIds.length===2050 && parseFloat(selectionFrame.style.width)>10000);
    await page.evaluate(()=>{
      clearBoxSelection();nodes=nodes.map(node=>({...node}));view={x:-4000,y:-2600,zoom:.75};render({skipSave:true});centerOnNode('node-2050');
    });
    await page.waitForFunction(()=>canvas.querySelector('[data-id="node-2050"] .preview img')?.naturalWidth===48);
    await wire();
    assert.equal(await page.evaluate(()=>WandouCanvasViewport.elementFor(nodes.at(-1)).isConnected),true);
    assert.equal(await page.evaluate(()=>nodes[0].fullUrl===nodes.at(-1).fullUrl),true);
    assert.equal(await page.evaluate(()=>saveCanvasState()),true);
    await page.addInitScript(()=>{
      window.earlyPhotos=0;
      const append=Element.prototype.appendChild;
      Element.prototype.appendChild=function(child){
        if(this.id==='canvas'&&child.classList?.contains('node')&&!window.WandouCanvasViewport)window.earlyPhotos++;
        return append.call(this,child);
      };
    });
    await page.reload();
    await page.waitForFunction(()=>nodes.length===2050 && document.body.dataset.testReady==='true');
    await page.waitForFunction(()=>canvas.querySelector('.node .preview img')?.naturalWidth>0);
    assert.equal(await page.evaluate(()=>earlyPhotos),0);
    assert.ok(await page.locator('#canvas .node').count()<180);
  } finally {await page.close();}
});
