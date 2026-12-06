const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../app/ai-node-canvas-test.html'),'utf8');
function recovery(studio=true){
 const start=html.indexOf('    function chooseCanvasRecoveryState('),end=html.indexOf('    async function readDesktopCanvasBackups(',start);
 return vm.runInNewContext(html.slice(start,end)+'\nchooseCanvasRecoveryState',{isAnnotationStudio:studio,currentFolderId:'wandou-annotation-studio-v1',activeProjectId:'p',canvasStateSavedAt:s=>Number(s?.savedAt)||0,isMeaningfulCanvasState:s=>!!s.nodes?.length,isSeedCanvasState:()=>false});
}
test('legacy untouched studio blank restores only with complete matching identity and no non-empty recovery',()=>{
 const empty={folderId:'wandou-annotation-studio-v1',projectId:'p',nodes:[],links:[],nodeId:1,savedAt:200,view:{x:0,y:0,zoom:1}};
 assert.equal(recovery()([empty]).intentionalResetAt,200);
 assert.equal(recovery(false)([empty]),null);
 const populated={...empty,savedAt:100,nodes:[{id:'original'}],nodeId:2};assert.equal(recovery()([empty,populated]),populated);
 for(const patch of [{folderId:'other'},{projectId:'other'},{links:[{from:1,to:2}]},{nodeId:2},{savedAt:0},{view:{x:0,y:0,zoom:0}},{nodes:null}])assert.equal(recovery()([{...empty,...patch}]),null);
 assert.equal(Object.hasOwn(empty,'intentionalResetAt'),false,'Do not mutate saved evidence');
});
function ownerFunction(nodes){
  const start=html.indexOf('    function annotationStudioReferences(');
  const end=html.indexOf('    function generatorAnnotationItems(',start);
  assert.ok(start>0&&end>start);
  return vm.runInNewContext(html.slice(start,end)+'\nannotationStudioReferences',{
    nodes,collectReferenceItems:items=>items.flatMap(n=>n.references||[])
  });
}
function fixture(){return Array.from({length:6},(_,i)=>[
  {id:'image'+i,type:'image',annotationStudio:true,annotationGeneratorId:'editor'+i,references:[{url:'original'+i,comments:[{text:'requirement'+i}]}]},
  {id:'editor'+i,type:'generator',annotationSourceId:'image'+i,references:[{url:'object'+i}]}
]).flat();}
test('six images keep their own original, requirement and object reference in request order',()=>{
  const nodes=fixture(),refs=ownerFunction(nodes);
  for(let i=0;i<6;i++){
    const result=refs(nodes[i*2+1]);
    assert.deepEqual(Array.from(result,r=>r.url),['original'+i,'object'+i]);
    assert.equal(result[0].comments[0].text,'requirement'+i);
  }
});
test('removed, wrongly typed or re-owned original cannot silently edit a different image',()=>{
  for(const mutate of [n=>n.splice(2,1),n=>n[2].type='result',n=>n[2].annotationGeneratorId='editor0',n=>n[2].annotationStudio=false]){
    const nodes=fixture(),editor=nodes[3];mutate(nodes);
    assert.equal(ownerFunction(nodes)(editor).length,0);
  }
});
test('old preview launch and restored canvas addresses both resolve to the new studio',()=>{
  for(const name of ['image-annotation-studio.html','ai-node-canvas-test.html']){
    const text=fs.readFileSync(path.join(__dirname,'../app/point-edit-preview',name),'utf8');
    const script=text.match(/<script>([\s\S]*?)<\/script>/)[1];let destination;
    vm.runInNewContext(script,{URL,location:{href:'file:///synthetic/app/point-edit-preview/'+name,replace:v=>destination=v}});
    assert.equal(destination,'file:///synthetic/app/image-annotation-studio.html');
  }
});
test('studio aliases share one tab identity, separate from ordinary canvas and remote pages',()=>{
  const shell=fs.readFileSync(path.join(__dirname,'../desktop-client/shell.js'),'utf8');
  const functions=shell.slice(shell.indexOf('function normalizedUrl('),shell.indexOf('function showToast('));
  const {normalizedUrl,tabIdentity}=vm.runInNewContext(functions+'\n({normalizedUrl,tabIdentity})',{URL,homeUrl:'file:///synthetic/app/homepage-test.html'});
  const canonical='file:///synthetic/app/ai-node-canvas-test.html?workspace=production&studio=annotation';
  const aliases=['image-annotation-studio.html','point-edit-preview/image-annotation-studio.html','point-edit-preview/ai-node-canvas-test.html?workspace=production&studio=annotation'];
  for(const alias of aliases){assert.equal(normalizedUrl(alias),canonical);assert.equal(tabIdentity(alias),tabIdentity(canonical));}
  assert.equal(tabIdentity(canonical+'&project=ignored'),tabIdentity(canonical));
  assert.notEqual(tabIdentity(canonical),tabIdentity('ai-node-canvas-test.html?workspace=production'));
  assert.equal(tabIdentity('ai-node-canvas-v2.html?project=one'),tabIdentity('ai-node-canvas-test.html?workspace=production&project=one'));
  assert.notEqual(tabIdentity('ai-node-canvas-v2.html?project=one'),tabIdentity('ai-node-canvas-v2.html?project=two'));
  const remote='https://example.test/image-annotation-studio.html';assert.equal(normalizedUrl(remote),remote);assert.equal(tabIdentity(remote),remote);
});
