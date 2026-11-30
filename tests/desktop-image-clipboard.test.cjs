'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{pathToFileURL}=require('node:url');
const main=fs.readFileSync(path.resolve(__dirname,'../desktop-client/main.js'),'utf8');
const start=main.indexOf('handleDesktop("desktop:copy-image",'),end=main.indexOf('\nconst canvasBackupGuard',start);assert.ok(start>=0&&end>start);
const createPolicy=require('../desktop-client/ipc-policy.cjs');
function harness({write=async()=>{},empty=false,png=Buffer.from('normalized PNG')}={}){
 const root=path.resolve(__dirname,'../app'),localUrl=pathToFileURL(path.join(root,'ai-node-canvas-test.html')).href,frame={url:localUrl},event={senderFrame:frame,sender:{mainFrame:frame}},calls=[];let handler;
 const policy=createPolicy({appRoot:()=>root,shellFile:path.resolve(__dirname,'../desktop-client/shell.html'),shellContents:()=>null});
 const context={Buffer,Blob,Uint8Array,MAX_CLIPBOARD_IMAGE_BYTES:64*1024*1024,isLocalAppPage:url=>url===localUrl,handleDesktop:(channel,fn)=>policy.handle({handle:(_,fn)=>handler=fn},channel,fn),nativeImage:{createFromBuffer:bytes=>{calls.push({decode:bytes.length});return{isEmpty:()=>empty,toPNG:()=>png};}},ClipboardItem:class{constructor(items){this.items=items;}},clipboard:{write:async items=>{calls.push({items});return write(items);}}};
 vm.runInNewContext(main.slice(start,end),context);return{calls,event,invoke:(bytes,ev=event)=>handler(ev,{bytes})};
}
test('desktop copy waits for asynchronous OS commit and sends only normalized PNG',async()=>{
 let done;const h=harness({write:()=>new Promise(r=>done=r)});let settled=false;const pending=h.invoke([1,2,3]).then(r=>{settled=true;return r;});await new Promise(setImmediate);assert.equal(settled,false);assert.equal(h.calls.length,2);
 const items=h.calls[1].items;assert.equal(items.length,1);assert.deepEqual(Object.keys(items[0].items),['image/png']);const blob=items[0].items['image/png'];assert.equal(blob.type,'image/png');assert.equal(await blob.text(),'normalized PNG');done();assert.equal((await pending).success,true);
});
test('clipboard permission or OS failure is returned instead of false success',async()=>{const h=harness({write:async()=>{throw Error('系统剪贴板暂时不可用');}});const r=await h.invoke([1]);assert.equal(r.success,false);assert.equal(r.error,'系统剪贴板暂时不可用');});
test('empty input does not decode or write',async()=>{const h=harness();assert.equal((await h.invoke([])).success,false);assert.equal(h.calls.length,0);});
test('malformed decoded image does not replace clipboard',async()=>{const h=harness({empty:true});assert.equal((await h.invoke([1])).success,false);assert.equal(h.calls.length,1);});
test('oversized input rejected before decoding',async()=>{const h=harness();assert.equal((await h.invoke(Buffer.alloc(64*1024*1024+1))).success,false);assert.equal(h.calls.length,0);});
test('oversized normalized PNG rejected before writing',async()=>{const h=harness({png:{length:64*1024*1024+1}});assert.equal((await h.invoke([1])).success,false);assert.equal(h.calls.length,1);});
test('untrusted URL cannot decode or write clipboard',async()=>{const h=harness(),frame={url:'https://example.invalid/canvas.html'};const r=await h.invoke([1],{senderFrame:frame,sender:{mainFrame:frame}});assert.equal(r.success,false);assert.equal(h.calls.length,0);});
test('local child frame cannot decode or write clipboard',async()=>{const h=harness(),frame={...h.event.senderFrame};const r=await h.invoke([1],{senderFrame:frame,sender:h.event.sender});assert.equal(r.success,false);assert.equal(h.calls.length,0);});
