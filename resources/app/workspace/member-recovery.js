// Shared by both canvas pages. The only network operation here is recovery of an
// existing member delivery. The source node can change while a request is away,
// so never reconstruct an order or rerun a generation from its current inputs.
(() => {
  "use strict";
  const pricing = window.WandouCanvasPricing;
  const active = new WeakMap(), indexCache = new WeakMap();
  const idPattern = /\b[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\b/;
  const notice = "订单待核实，点击「查原单」取回结果，不会重新生成。";
  const requestOf = n => n.memberOrderRequest || (n.memberOrderNeedsReview && String(n.status || "").match(idPattern)?.[0]);
  const reviewing = n => n?.memberOrderNeedsReview && !n.pending && (n.type === "psd" || n.type === "result" && !n.mediaUrl);

  // Reuse a single graph pass per render even for very large projects.
  function index(renderIndex) {
    if (renderIndex && indexCache.has(renderIndex)) return indexCache.get(renderIndex);
    const map = new Map(), unassigned = new Map();
    function add(id,n) {
      if (!map.has(id)) map.set(id,[]);
      map.get(id).push(n);
    }
    for (const n of nodes) {
      if (!reviewing(n)) continue;
      if (n.type === "psd") add(n.id,n);
      else if (n.memberOrderSource) add(n.memberOrderSource,n);
      else unassigned.set(n.id,n);
    }
    if (unassigned.size) for (const link of links) {
      const n = unassigned.get(link.to);
      if (n) add(link.from,n);
    }
    if (renderIndex) indexCache.set(renderIndex,map);
    return map;
  }
  const needed = n => !!n && (active.has(n) || index(activeCanvasRenderIndex).has(n.id));

  // The request ID must survive a process exit before the first paid send.
  async function reserve(n,source,request) {
    if (canvasRecoveryBlocked || isRestoring || !nodes.includes(n) || !nodes.includes(source)) return false;
    n.memberOrderRequest = request;
    n.memberOrderSource = source.id;
    return (await saveCanvasState()) === true && nodes.includes(n) && nodes.includes(source) && n.memberOrderRequest === request;
  }
  function clear(n) {
    delete n.memberOrderRequest;
    delete n.memberOrderSource;
    delete n.memberOrderNeedsReview;
  }
  function failed(n,error,received) {
    if (received || error?.memberOrderNeedsReview) {
      n.memberOrderNeedsReview = true;
      if (error?.memberOrderRequest) n.memberOrderRequest = error.memberOrderRequest;
      return;
    }
    clear(n);
    if (error?.memberOrderReleased) n.memberOrderReleased = true;
  }
  function loaded(n) {
    if ((n.type!=="result" && n.type!=="psd") || !requestOf(n)) return;
    if (n.type==="result" && n.mediaUrl) { clear(n); return; }
    n.memberOrderRequest=requestOf(n);
    n.memberOrderNeedsReview=true;
    n.status=notice;
  }
  function sourceStatus(pendingNodes) {
    return pendingNodes.some(n=>n.memberOrderNeedsReview) ? notice : "";
  }

  async function restore(n,source,current) {
    const request=requestOf(n);
    if (!request) {
      n.status="缺少原订单号，请在会员订单记录中核对。未重新生成。";
      return;
    }
    const valid=()=>current() && nodes.includes(n) && request===requestOf(n) && reviewing(n);
    let received=false;
    try {
      const response=await pricing.recover(request);
      if(!valid())return;
      received=true;
      if (response.layerFiles?.length) {
        const input=n.type==="psd"?psdSourceReference(n)?.url:undefined;
        await saveBanana3Layers(n,response.layerFiles,()=>{ if(!valid())throw Error(); },new AbortController().signal,undefined,input);
      } else {
        const url=response.url;
        // Recover the exact original, including mismatched sizes and formats.
        // Do not reapply a mask or an outpaint using a possibly edited source.
        const {width,height}=await getImageDimensions(url);
        if(!valid())return;
        const preview=await createPreviewImageUrl(url,320,true).catch(()=>"");
        if(!valid())return;
        const format=response.outputFormat || "png";
        Object.assign(n,{mediaType:"image",mediaUrl:url,sourceUrl:url,fullUrl:url,previewUrl:preview||url,
          apiReturned:true,memberOriginal:true,width,height,originalWidth:width,originalHeight:height,
          imageOutputFormat:format,outputFormat:format,mimeType:url.slice(5,url.indexOf(";")),resolutionProcessing:"native",
          references:[{url,mediaType:"image",width,height,name:n.title || "效果图"}]});
      }
      if (!current() || !nodes.includes(n)) return;
      clear(n);
      n.status="已从原订单恢复，未重新生成。";
    } catch(error) {
      if (!valid()) return;
      failed(n,error,received);
      n.status=received ? "原图读取失败，可再次查原单。" : String(error?.message || notice);
    }
  }

  function review(source, quiet=false) {
    if (!source) return;
    if (active.has(source)) return active.get(source);
    const list=index().get(source.id);
    if (!list?.length) return;
    const project=activeProjectId, folder=currentFolderId, account=pricing.accountToken();
    const current=()=>activeProjectId===project && currentFolderId===folder && nodes.includes(source)
      && account===pricing.accountToken() && !isRestoring && !canvasRecoveryBlocked;
    const job=(async()=>{
      if(!account || !current()){
        if(!quiet)showToast("请使用原会员账号查原单。");
        return;
      }
      if(!quiet)showToast("正在核对原订单，未重新生成。");
      for(const n of list) {
        if(!current())return;
        if (!nodes.includes(n) || !reviewing(n)) continue;
        await restore(n,source,current);
        if (!current())return;
        if(source!==n)source.status=sourceStatus(list) || n.status;
        render({skipSave:true});
        if(!await saveCanvasState() && current()){
          scheduleCanvasSave();
          if(!quiet)showToast("结果暂未写入，请保留画布并保存。","error");
        }
      }
      if(!quiet && current())showToast(source.status || "已完成原单核对。");
    })().catch(()=>{
      if(!quiet && current())showToast("原单暂时无法核对，未重新生成。","error");
    }).finally(()=>{
      active.delete(source);
      if (current()) pricing.repaint();
    });
    active.set(source,job);
    return job;
  }

  // Only retry deliveries present at open or when connectivity returns. No
  // continuous polling of orders which need a manual financial review.
  async function resume() {
    if(document.body?.dataset.canvasReady!=="true" || canvasRecoveryBlocked || isRestoring || !pricing.isMember())return;
    const p=activeProjectId, f=currentFolderId;
    const owners=new Map(nodes.map(n=>[n.id,n]));
    for(const id of index().keys()) {
      if (activeProjectId!==p || currentFolderId!==f) return;
      const owner=owners.get(id);
      if(owner && nodes.includes(owner))await review(owner,true);
    }
  }
  function ready(){
    if(pricing.isMember())void resume();
    else window.addEventListener("wandou-canvas-catalog",()=>void resume(),{once:true});
  }
  window.addEventListener("online",ready);
  window.WandouMemberRecovery=Object.freeze({needed,reserve,clear,failed,loaded,sourceStatus,review,ready});
})();
