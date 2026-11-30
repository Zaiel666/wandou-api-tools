const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(root,'desktop-client/main.js'),'utf8');
const createPolicy=require('../desktop-client/ipc-policy.cjs'),LIMIT=99*1024*1024;
function fragment(from,to){const a=source.indexOf(from),b=source.indexOf(to,a+from.length);assert.ok(a>=0&&b>a);return source.slice(a,b);}
function bridge(fetch){
 const handlers=new Map(),events=new Map(),frame={url:pathToFileURL(path.join(root,'app/ai-node-canvas-test.html')).href},event={senderFrame:frame,sender:{id:9,mainFrame:frame}};
 const policy=createPolicy({appRoot:()=>path.join(root,'app'),shellFile:path.join(root,'desktop-client/shell.html'),shellContents:()=>null}),ipc={handle:(n,f)=>handlers.set(n,f),on:(n,f)=>events.set(n,f)};
 const context=vm.createContext({URL,Buffer,AbortController,updateInProgress:false,storageMigrationPreparing:false,isLocalAppPage:u=>u===frame.url,apiRequestHeaders:h=>h,apiRequestBody:r=>r.body,getApplicationSession:()=>({fetch}),handleDesktop:(n,f)=>policy.handle(ipc,n,f),onDesktop:(n,f)=>policy.on(ipc,n,f)});
 vm.runInContext(fragment('const CANVAS_API_HOSTS =','const MAX_SKILL_INSTRUCTIONS_BYTES')+fragment('function isAllowedCanvasApiUrl(','function isLocalAppPage(')+fragment('const activeCanvasApiRequests =','handleDesktop("desktop:get-theme"'),context);
 assert.equal(vm.runInContext('MAX_DESKTOP_API_RESPONSE_BYTES',context),LIMIT);
 return{context,event,call:(e=event)=>handlers.get('desktop:api-fetch')(e,{url:'https://www.zayapi.top/v1/images/generations',request:{method:'POST',body:'{}'},requestId:'fixture'}),cancel:()=>events.get('desktop:api-fetch-cancel')(event,{requestId:'fixture'}),idle:()=>{assert.equal(vm.runInContext('activeCanvasApiCount',context),0);assert.equal(vm.runInContext('activeCanvasApiRequests.size',context),0);}};
}
function streamFixture(total,{headers={},failAt=Infinity,waitAt=Infinity}={}){
 const state={requests:0,reads:0,cancels:0,bytes:0},digest=crypto.createHash('sha256');
 return{state,fetch:async(_url,request)=>{state.requests++;return{ok:true,status:200,statusText:'OK',headers:new Headers(headers),body:new ReadableStream({start(c){request.signal.addEventListener('abort',()=>c.error(request.signal.reason),{once:true});},pull(c){state.reads++;if(state.bytes>=failAt){c.error(Error('synthetic interrupted body'));return;}if(state.bytes>=waitAt)return new Promise(()=>{});if(state.bytes===total){c.close();return;}const size=Math.min(1024*1024,total-state.bytes),backing=new Uint8Array(size+16);backing.fill(state.reads%251,8,size+8);const value=backing.subarray(8,size+8);digest.update(value);state.bytes+=size;c.enqueue(value);},cancel(){state.cancels++;}},{highWaterMark:0})};},expected:()=>digest.digest('hex')};
}
test('99 MiB complete body survives desktop encoding with exact SHA and one request',async()=>{
 const f=streamFixture(LIMIT),b=bridge(f.fetch),r=await b.call();assert.equal(r.ok,true);const bytes=Buffer.from(r.bodyBase64,'base64');assert.equal(bytes.length,LIMIT);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),f.expected());assert.equal(f.state.requests,1);b.idle();
});
test('previous 32 MiB limit no longer rejects a larger inline response',async()=>{
 const f=streamFixture(33*1024*1024,{headers:{'content-length':'1'}}),b=bridge(f.fetch),r=await b.call();assert.equal(Buffer.from(r.bodyBase64,'base64').length,33*1024*1024);assert.equal(f.state.requests,1);b.idle();
});
test('99 MiB plus one is rejected during reading without retry or consuming the rest',async()=>{
 const f=streamFixture(LIMIT+10*1024*1024),b=bridge(f.fetch);await assert.rejects(b.call(),/超过 99 MB/);assert.equal(f.state.bytes,LIMIT+1024*1024);assert.equal(f.state.requests,1);b.idle();
 const exact=streamFixture(LIMIT+1),c=bridge(exact.fetch);await assert.rejects(c.call(),/超过 99 MB/);assert.equal(exact.state.bytes,LIMIT+1);assert.equal(exact.state.requests,1);c.idle();
});
test('unknown/compressed length uses actual bytes and response headers/status are preserved',async()=>{
 const b=bridge(async()=>new Response('provider failure',{status:429,headers:{'content-length':String(LIMIT+1),'x-request-id':'synthetic'}}));const r=await b.call();assert.equal(r.status,429);assert.equal(r.ok,false);assert.equal(Buffer.from(r.bodyBase64,'base64').toString(),'provider failure');assert.ok(r.headers.some(([n,v])=>n==='x-request-id'&&v==='synthetic'));b.idle();
});
test('body failure and cancellation release state, never returning partial response or retrying',async()=>{
 for(const cancel of [false,true]){const f=streamFixture(10*1024*1024,cancel?{waitAt:1024*1024}:{failAt:1024*1024}),b=bridge(f.fetch),pending=b.call();if(cancel){await new Promise(r=>setImmediate(r));b.cancel();}await assert.rejects(pending,cancel?/abort/i:/synthetic interrupted body/);assert.equal(f.state.requests,1);b.idle();}
});
test('empty body is valid; update/migration, remote pages and subframes cannot start requests',async()=>{
 let calls=0;const b=bridge(async()=>{calls++;return new Response(null,{status:204});});assert.equal((await b.call()).bodyBase64,'');
 for(const key of ['updateInProgress','storageMigrationPreparing']){b.context[key]=true;await assert.rejects(b.call(),/更新|迁移/);b.context[key]=false;}
 const remote={url:'https://example.invalid'};for(const e of [{senderFrame:remote,sender:{id:1,mainFrame:remote}},{...b.event,senderFrame:{...b.event.senderFrame}}])assert.equal((await b.call(e)).success,false);
 assert.equal(calls,1);b.idle();
});
