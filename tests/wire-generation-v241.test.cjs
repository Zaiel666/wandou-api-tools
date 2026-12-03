const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('../desktop-client/node_modules/playwright');

async function open(t, modern) {
  const browser = await chromium.launch({headless:true, chromiumSandbox:true, executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1440, height:900}});
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route(/^https?:/, route => route.abort());
  const app = process.env.WANDOU_TEST_APP_ROOT || path.resolve(__dirname, '../app');
  await page.goto(pathToFileURL(path.join(app, modern ? 'ai-node-canvas-test.html' : 'ai-node-canvas.html')).href);
  await page.waitForFunction(modern => document.body.dataset.canvasReady === 'true' && (!modern || document.body.dataset.testReady === 'true'), modern);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => {
    document.querySelector('.app').classList.remove('assistant-open');
    nodes = []; links = [];
    function image(color) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, 40, 40);
      return canvas.toDataURL();
    }
    const [a, b, preview] = ['red','blue','pink'].map(image);
    const comments = Array.from({length:6}, (_,i) => ({id:'note-'+i, shape:'rect', x:.1,y:.1,w:.2,h:.2,text:'原图批注'+i+'全文'.repeat(60)}));
    const src = createNode('result',0,270,{mediaType:'image', fullUrl:a, mediaUrl:a, previewUrl:preview, references:[{url:a, mediaType:'image', width:40,height:40, comments}], width:40,height:40,frameWidth:160,_deferRender:true});
    const gen = createNode('generator',790,0,{prompt:'按图1与图2绘制',model:'gpt-image-2.6-flare',references:[{url:b,mediaType:'image'}],_deferRender:true});
    window.qa = {a,b,preview,src:src.id,gen:gen.id};
    render({skipSave:true}); connectNodes(src.id,gen.id);
    view = {x:40,y:15,zoom:.7}; applyCanvasTransform(); drawLinks();
  });
  return page;
}

for (const modern of [true,false]) {
  const label = modern ? 'modern' : 'compatibility';
  test(label+' prompt box and request keep reference order across edits, deletion and model choice', async t=>{
    const page=await open(t,modern);
    const state=await page.evaluate(()=>{
      const src=nodes.find(n=>n.id===qa.src), gen=nodes.find(n=>n.id===qa.gen);
      const comment=(id,text)=>({id,text,shape:'rect',x:.1,y:.2,w:.3,h:.2});
      src.references[0].comments=[comment('a','移动蓝点'),comment('b','保留边框')];
      gen.references[0].comments=[comment('c','换成紫色')];gen.prompt='';
      const rows=()=>[...document.querySelectorAll('[data-id="'+gen.id+'"] .annotated-prompt .generator-annotation-item')]
        .map(e=>[e.firstElementChild.textContent,e.lastElementChild.textContent]);
      render();const first=rows();
      src.references[0].comments[0].text='左移蓝点';src.references[0].comments.pop();render();const edited=rows();
      src.references[0].comments=[];render();const secondOnly=generatorReferenceItems(gen);
      const multi=applyGeneratorAnnotationMask(gen,secondOnly);
      const sources=multi.map(r=>r.url);
      const prompt=generatorPromptWithAnnotations(gen,'',multi);
      const annotated=secondOnly[1];
      const nano={...gen,model:'gemini-nano-banana-2.1'};
      const explicit={...annotated,maskUrl:'real-mask'};
      return {first,edited,sameOrder:sources[0]===qa.a&&sources[1]===qa.b,
        prompt,secondMasked:multi.some(r=>r.maskUrl),auto:!!applyGeneratorAnnotationMask(nano,[annotated])[0].maskUrl,
        manual:applyGeneratorAnnotationMask(nano,[explicit])[0].maskUrl,promptValue:gen.prompt};
    });
    assert.deepEqual(state.first,[['图1 · 1','移动蓝点'],['图1 · 2','保留边框'],['图2 · 1','换成紫色']]);
    assert.deepEqual(state.edited,[['图1 · 1','左移蓝点'],['图2 · 1','换成紫色']]);
    assert.ok(state.sameOrder);assert.match(state.prompt,/图2 黄色批注1.*换成紫色/);
    assert.equal(state.secondMasked,false);assert.equal(state.auto,false);assert.equal(state.manual,'real-mask');assert.equal(state.promptValue,'');
  });
  test(label+' real hover and click at three zoom levels, inline annotations and saved disconnection', async t => {
    const page = await open(t, modern);
    const details = page.locator('.annotated-prompt');
    const checkPort = () => page.waitForFunction(() => {
      const path = document.querySelector('.canvas-wire .line-path');
      const end = path.getPointAtLength(path.getTotalLength());
      const port = getPortCenter(qa.gen,'in');
      return Math.hypot(end.x-port.x,end.y-port.y) < 2;
    });
    assert.equal(await details.locator('textarea[data-field="prompt"]').count(), 1);
    assert.equal(await details.locator('.generator-annotation-item').first().isVisible(), true);
    assert.equal(await details.locator('.generator-annotation-text').count(), 6);
    assert.ok(await details.locator('.generator-annotation-list').evaluate(e => e.scrollHeight > e.clientHeight && e.clientHeight <= 160));
    await checkPort();
    for (const zoom of [.35,.7,1]) {
      await page.evaluate(zoom => {
        connectNodes(qa.src,qa.gen);
        view.zoom=zoom; applyCanvasTransform(); drawLinks();
      }, zoom);
      if (modern && zoom === .7) await page.locator('[data-tool="pan"]').click();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const point = await page.locator('.canvas-wire .line-path').evaluate(p => {
        const point = p.getPointAtLength(p.getTotalLength()*.34).matrixTransform(p.getScreenCTM());
        return {x:point.x, y:point.y+5};
      });
      await page.mouse.move(point.x, point.y-35);
      await page.mouse.move(point.x, point.y);
      await page.waitForFunction(({x,y}) => !!document.elementFromPoint(x,y)?.closest('.line-cut'), point);
      await page.mouse.click(point.x, point.y);
      await page.waitForFunction(() => links.length === 0);
      assert.deepEqual(await page.evaluate(() => ({
        refs:generatorReferenceItems(nodes.find(n => n.id===qa.gen)).map(r => r.url), own:qa.b,
        stillHasSource:nodes.some(n => n.id===qa.src), markedPorts:document.querySelectorAll('.port.connected').length
      })).then(x => [x.refs.length,x.refs[0]===x.own,x.stillHasSource,x.markedPorts]),[1,true,true,0]);
      assert.equal(await details.count(), 0);
      await page.evaluate(() => undoCanvas());
      await page.waitForFunction(() => links.some(e=>e.from===qa.src && e.to===qa.gen));
    }
    await page.locator('.line-cut').focus(); await page.keyboard.press('Enter');
    await page.evaluate(() => saveCanvasState());
    await page.reload(); await page.waitForFunction(() => document.body.dataset.canvasReady==='true');
    assert.deepEqual(await page.evaluate(() => [links.length,nodes.length,generatorReferenceItems(nodes.find(n=>n.type==='generator')).length]),[0,2,1]);
  });

  test(label+' reference bytes, numbering, live editors and in-flight annotations', async t => {
    const page = await open(t, modern);
    const result = await page.evaluate(async () => {
      const g=nodes.find(n=>n.id===qa.gen), src=nodes.find(n=>n.id===qa.src);
      const second=createNode('image',0,0,{references:[{url:qa.b,mediaType:'image'}],_deferRender:true});
      connectNodes(second.id,g.id); connectNodes(src.id,g.id);
      const frozen=collectReferenceItems([...getInputMediaList(g.id),g]);
      const before=generatorReferenceItems(g);
      const request=await buildApiRequest({...g,_apiTargetSize:'1024x1024'},frozen);
      const files=[...request.body.values()].filter(x=>x instanceof File);
      const uploaded=await Promise.all(files.map(file=>new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(file)})));
      const wait=Promise.withResolvers();
      const pending=wait.promise.then(()=>generatorPromptWithAnnotations(g,g.prompt,frozen));
      src.references[0].comments[0].text='后来编辑的批注'; disconnectLink(src.id,g.id);
      wait.resolve();
      const prompt=await pending;
      g.references=Array.from({length:9},(_,i)=>({url:'https://example.invalid/image-'+i+'.png'}));
      return {shown:before.map(x=>x.url), sent:uploaded, expected:[qa.a,qa.b], owner:before[0]===src.references[0],
        prompt, visible:generatorReferenceItems(g).length, submitted:collectReferenceItems([...getInputMediaList(g.id),g]).length};
    });
    assert.deepEqual(result.shown,result.expected); assert.deepEqual(result.sent,result.expected);
    assert.equal(result.owner,true); assert.match(result.prompt,/原图批注0/); assert.doesNotMatch(result.prompt,/后来编辑/);
    assert.equal(result.visible,10); assert.equal(result.submitted,10);
  });

  test(label+' cutting one of two incoming wires leaves the other wire connected', async t => {
    const page = await open(t, modern);
    const ids = await page.evaluate(() => {
      const second = createNode('image', 50,660,{references:[{url:qa.b}],_deferRender:true});
      render({skipSave:true});
      connectNodes(second.id,qa.gen);
      return {first:qa.src, second:second.id, target:qa.gen};
    });
    const wire = page.locator('.line-path[data-from="'+ids.first+'"]');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const point = await wire.evaluate(p => {
      const at = p.getPointAtLength(p.getTotalLength()*.38).matrixTransform(p.getScreenCTM());
      return {x:at.x,y:at.y};
    });
    await page.mouse.move(point.x,point.y);
    await page.waitForFunction(({x,y})=>!!document.elementFromPoint(x,y)?.closest('.line-cut'),point);
    await page.mouse.click(point.x,point.y);
    await page.waitForFunction(() => links.length === 1);
    assert.deepEqual(await page.evaluate(()=>links.map(e=>[e.from,e.to])),[[ids.second,ids.target]]);
    assert.equal(await page.locator('[data-id="'+ids.target+'"] .port.in.connected').count(),1);
  });

  test(label+' Generate keeps the selected images and comments while skill preparation is pending', async t => {
    const page = await open(t, modern);
    await page.waitForFunction(() => apiInitialConfigReady);
    await page.evaluate(() => {
      apiKeyInput.value = 'synthetic-never-sent';
      const g = nodes.find(n => n.id === qa.gen);
      g.skillId = 'synthetic';
      g.count = 1;
      window.skillGate = Promise.withResolvers();
      applySelectedSkillForGeneration = async () => { window.preparing = true; await skillGate.promise; };
      callApi = async request => {
        window.submitted = {prompt:request.prompt, refs:request.references.map(r => r.url)};
        throw new Error('synthetic channel rejection');
      };
    });
    await page.locator('[data-id="'+ await page.evaluate(() => qa.gen) +'"] [data-generate]').click();
    await page.waitForFunction(() => window.preparing);
    const expected = await page.evaluate(() => {
      const src = nodes.find(n => n.id === qa.src);
      src.references[0].comments[0].text = '修改后的批注';
      disconnectLink(qa.src, qa.gen);
      skillGate.resolve();
      return [qa.a, qa.b];
    });
    await page.waitForFunction(() => window.submitted);
    const submitted = await page.evaluate(() => window.submitted);
    assert.deepEqual(submitted.refs.slice(0,2), expected);
    assert.match(submitted.prompt, /原图批注0/);
    assert.doesNotMatch(submitted.prompt, /修改后的批注/);
  });

  test(label+' old results with a separate thumbnail keep editable metadata on the original after reopening', async t => {
    const page = await open(t, modern);
    const initial = await page.evaluate(async () => {
      const g = nodes.find(n => n.id === qa.gen), src = nodes.find(n => n.id === qa.src);
      const original = document.createElement('canvas');
      original.width = 800; original.height = 600;
      original.getContext('2d').fillRect(0,0,800,600);
      src.fullUrl = original.toDataURL(); src.width = 800; src.height = 600;
      src.mediaUrl = qa.preview;
      src.references = [{url:qa.preview,width:40,height:40,comments:[{text:'已有批注'}]}];
      const ref = generatorReferenceItems(g)[0];
      const attached = src.references.includes(ref);
      ref.comments = [...ref.comments, {text:'新增批注'}];
      const collected = collectReferenceItems([...getInputMediaList(g.id),g]);
      await ensureReferenceDimensions(collected);
      const request = await buildApiRequest({...g,_apiTargetSize:'1024x1024'},applyGeneratorAnnotationMask(g,collected));
      const fileSize = async file => {
        const image = await createImageBitmap(file);
        const size = [image.width,image.height]; image.close(); return size;
      };
      const imageSize = await fileSize(request.body.get('image'));
      const maskSize = await fileSize(request.body.get('mask'));
      await saveCanvasState();
      return [attached, ref.url === src.fullUrl, ref.comments.length,imageSize,maskSize];
    });
    assert.deepEqual(initial, [true,true,2,[800,600],[800,600]]);
    await page.reload();
    await page.waitForFunction(() => document.body.dataset.canvasReady === 'true');
    const saved = await page.evaluate(() => {
      const g = nodes.find(n => n.type === 'generator'), src = nodes.find(n => n.type === 'result');
      const refs = collectReferenceItems([...getInputMediaList(g.id),g]);
      return [refs.length, refs[0].url === src.fullUrl, refs[0].comments.map(c => c.text)];
    });
    assert.deepEqual(saved, [2,true,['已有批注','新增批注']]);
  });
}
