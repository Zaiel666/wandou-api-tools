const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {chromium} = require('../desktop-client/node_modules/playwright');

async function open(t, modern) {
  const browser = await chromium.launch({headless:true, chromiumSandbox:true, executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1500,height:960}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route(/^https?:/, route => route.abort());
  const root = process.env.WANDOU_TEST_APP_ROOT || path.resolve(__dirname,'../app');
  await page.goto(pathToFileURL(path.join(root, modern?'ai-node-canvas-test.html':'ai-node-canvas.html')).href);
  await ready(page,modern);
  return page;
}
async function ready(page,modern) {
  await page.waitForFunction(modern=>document.body.dataset.canvasReady==='true' && (!modern || document.body.dataset.testReady==='true'),modern);
}
async function begin(page, fail) {
  return page.evaluate(fail => {
    nodes=[]; links=[]; view={x:0,y:0,zoom:.8};
    const image = document.createElement('canvas');
    image.width=128; image.height=96;
    const ctx=image.getContext('2d');
    ctx.fillStyle='#448860'; ctx.fillRect(0,0,128,96);
    ctx.fillStyle='#da4589'; ctx.fillRect(12,13,61,35);
    const png=image.toDataURL();
    const bytes=Uint8Array.from(atob(png.split(',')[1]), c=>c.charCodeAt(0));
    const src=createNode('outpaint',10,50,{mediaUrl:png,width:128,height:96,references:[{url:png,mediaType:'image',width:128,height:96}],_deferRender:true});
    const result=createNode('result',600,100,{pending:true,mediaType:'image',title:'扩图接收测试',_deferRender:true});
    links.push({from:src.id,to:result.id});
    render({skipSave:true}); applyCanvasTransform();
    const url='https://media.example.invalid/one-time.png';
    const receipt=window.receipt={gets:0,posts:0,url,png,result,src,fail,gate:null};
    const normalFetch=window.fetch;
    window.fetch=async function(input, options) {
      if(String(input)!==url) return normalFetch.call(this,input,options);
      receipt.gets++;
      if(receipt.fail) return new Response('',{status:410});
      if(receipt.served) return new Response('',{status:410});
      receipt.served=true;
      return new Response(new ReadableStream({start(c){
        c.enqueue(bytes.slice(0,16)); receipt.gate=()=>{c.enqueue(bytes.slice(16));c.close();};
      }}),{headers:{'Content-Type':'application/octet-stream'}});
    };
    callApi=async()=>{receipt.posts++; return {url,mediaType:'image',fromApi:true};};
    receipt.finished=generateOneResult(src,result,0,'128x96');
    return result.id;
  },fail);
}
for(const modern of [true,false]) {
  const canvas=modern?'主画布':'兼容画布';
  test(canvas+' 慢速一次性链接只读一次，保存中可见，离线重开可解码',async t=>{
    const page=await open(t,modern);
    const id=await begin(page,false);
    await page.waitForFunction(()=>typeof receipt.gate==='function');
    const card=page.locator('[data-id="'+id+'"]');
    await card.getByText('正在接收图片',{exact:true}).waitFor({timeout:4000});
    assert.equal(await card.locator('img[data-canvas-media]').count(),0);
    const state=await page.evaluate(async()=>{
      const copy=await serializeNodeForStorage(receipt.result);
      return {url:copy.sourceUrl, marker:copy.receivingImageUrl, resumable:!!copy.imageReceiptError};
    });
    assert.equal(state.url,'https://media.example.invalid/one-time.png');assert.equal(state.marker,undefined);assert.ok(state.resumable);
    await new Promise(r=>setTimeout(r,9000));
    assert.ok(await card.getByText('正在接收图片',{exact:true}).isVisible());
    await page.evaluate(async()=>{receipt.gate(); await receipt.finished;await saveCanvasState();});
    const complete=await page.evaluate(async()=>{
      const r=receipt.result, stored=await serializeNodeForStorage(r);
      const pixels=await getImageDimensions(await getLocalMedia(r.fullUrl));
      return {gets:receipt.gets, posts:receipt.posts, source:(await getLocalMedia(stored.sourceUrl))===receipt.png,
        local:!/^https?:/.test(stored.fullUrl),pixels, error:r.imageReceiptError||'', receiving:!!r.receivingImageUrl};
    });
    assert.equal(complete.posts,1);assert.equal(complete.gets,1);assert.ok(complete.source);assert.ok(complete.local);
    assert.ok(complete.pixels.width>0 && complete.pixels.height>0);assert.equal(complete.error,'');assert.equal(complete.receiving,false);
    await page.reload();await ready(page,modern);
    const reopened=await page.evaluate(async id=>{
      const r=nodes.find(n=>n.id===id); if(!r)return null;
      const preview=await getImageDimensions(await getLocalMedia(r.previewUrl));
      const full=await getImageDimensions(await getLocalMedia(r.fullUrl));
      return {preview,full,local:!/^https?:/.test(r.fullUrl),receiving:!!r.receivingImageUrl};
    },id);
    assert.ok(reopened?.local);assert.ok(reopened.preview.width>0);assert.deepEqual(reopened.full,complete.pixels);assert.equal(reopened.receiving,false);
    await page.waitForFunction(id=>document.querySelector('[data-id="'+id+'"] .preview img')?.naturalWidth>0,id);
  });
  test(canvas+' 链接失效显示错误，按钮只取回原图且不重发生图',async t=>{
    const page=await open(t,modern);
    const id=await begin(page,true);
    await page.evaluate(()=>receipt.finished);
    const card=page.locator('[data-id="'+id+'"]');
    await card.getByText('图片未下载',{exact:true}).waitFor();
    assert.match(await card.innerText(),/HTTP 410/);
    assert.deepEqual(await page.evaluate(()=>[receipt.posts,receipt.gets]),[1,1]);
    await page.evaluate(()=>{receipt.fail=false;});
    await card.getByRole('button',{name:'重新下载接口原图'}).click();
    await page.waitForFunction(()=>typeof receipt.gate==='function');
    await page.evaluate(()=>receipt.gate());
    await page.waitForFunction(()=>!receipt.result.receivingImageUrl&&!receipt.result.imageReceiptError);
    const size=await page.evaluate(async()=>({gets:receipt.gets,posts:receipt.posts,pixels:await getImageDimensions(await getLocalMedia(receipt.result.fullUrl))}));
    assert.deepEqual(size,{gets:2,posts:1,pixels:{width:128,height:96}});
  });
}

for(const modern of [true,false]) {
  test((modern?'主画布':'兼容画布')+' 旧项目缩略图链接失效时优先显示本地结果',async t=>{
    const page=await open(t,modern);
    const id=await page.evaluate(()=>{
      nodes=[];links=[];view={x:0,y:0,zoom:.8};
      const canvas=document.createElement('canvas');canvas.width=90;canvas.height=64;
      const url=canvas.toDataURL(), expired='https://media.example.invalid/expired.jpg';
      const node=createNode('result',50,50,{mediaType:'image',previewUrl:expired,mediaUrl:url,fullUrl:url,width:90,height:64,_deferRender:true});
      render({skipSave:true}); applyCanvasTransform(); return node.id;
    });
    await page.waitForFunction(id=>document.querySelector('[data-id="'+id+'"] .preview img')?.naturalWidth===90,id);
  });
}
test('短暂 503 只重试下载，损坏的图片和用户取消均停止接收',async t=>{
  const page=await open(t,true);
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=c.height=10;
    const png=c.toDataURL();
    const ok=await(await fetch(png)).blob();
    const original=window.fetch;
    let mode='temporary', gets=0;
    window.fetch=async(input,opts)=>{
      if(String(input)!=='https://media.example.invalid/result')return original(input,opts);
      gets++;
      if(mode==='temporary')return gets===1?new Response('',{status:503}):new Response(ok);
      return new Response('truncated',{headers:{'content-type':'image/png'}});
    };
    const url='https://media.example.invalid/result';
    const recovered=await WandouMediaUrls.receiveRaster(url);
    const afterRetry=gets;mode='broken';
    let corrupt='',aborted='';
    try{await WandouMediaUrls.receiveRaster(url);}catch(e){corrupt=e.message;}
    const signal=AbortSignal.abort();try{await WandouMediaUrls.receiveRaster(url,signal);}catch(e){aborted=e.name;}
    return {exact:recovered===png,afterRetry,total:gets,corrupt,aborted};
  });
  assert.ok(result.exact);assert.equal(result.afterRetry,2);assert.equal(result.total,3);
  assert.match(result.corrupt,/解码/);assert.equal(result.aborted,'AbortError');
});
