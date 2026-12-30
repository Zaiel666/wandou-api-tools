// Member jobs use a session-bound quote. Self-key jobs stay on their original channel.
// Keep prices out of project files and never send prompts, keys or artwork to the price bridge.
(() => {
  "use strict";
  const bindings = new WeakMap();
  const pickers = new WeakMap();
  const selector = "button[data-canvas-quote]";
  const interval = 60_000;
  let catalog, pending, timer, checked = 0, member = false, account, version;

  // A published catalog and a user's authenticated provider list are different sources.
  // Catalog ids are never copied to the arrays that grant direct request eligibility.
  function models(type) {
    if (!catalog) return type === "text" ? WandouDrawingCatalog.draftText : WandouDrawingCatalog.draftImages;
    return Array.from(catalog.values()).filter(row => row.type === type).map(row => row.id);
  }

  const imageId = model => window.WandouImageCapabilities.isBanana3(model) ? "gemini-nano-banana-3" : model;
  const memberImages = new Set(["gemini-nano-banana-3", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "seedream-5.5"]);
  const memberImageNodeTypes = new Set(["generator", "outpaint", "png", "style", "upscale"]);

  function availability(model, type, resolution) {
    if (!model) return ["", "请先选择模型。"];
    if (!catalog) return pending && !checked
      ? ["读取中", "正在读取会员模型目录，请稍后再试。"]
      : ["目录离线", "会员服务未连接，当前仅能查看本地型号。请检查网络，恢复连接后会自动重试。"];
    const id = imageId(model);
    const row = catalog.get(id);
    if (row?.type !== type) return ["目录外", "已保留原项目型号，当前会员目录中没有此型号。请另选模型。"];
    const tier = String(resolution || "").toLowerCase();
    const active = row.specs.some(s => s.enabled && (!tier || s.id === tier || (id !== "gemini-nano-banana-3" && s.id === "default")));
    if (!active) return ["未上架", "会员目录已同步，此型号或规格暂未上架。"];
    if (!member) return ["请登录", "会员目录已同步，请先登录会员账户。"];
    if (type==="image" && memberImages.has(id) && account && Number.isSafeInteger(version)) return ["已上架", "会员生图，支持多画幅与参考图，按成功交付张数扣豆。"];
    if (type==="text" && active && account && Number.isSafeInteger(version)) return ["已上架", "会员对话，按实际消耗词元（Tokens）扣豆。"];
    return ["未接通", "会员目录已同步，当前规格暂不可用。"];
  }

  function publishedTextModels() {
    if (!catalog) return [];
    const list = [];
    for (const row of catalog.values()) {
      if (row.type !== "text") continue;
      const spec = row.specs.find(s => s.enabled === true);
      if (spec) list.push({ id: row.id, name: row.name || row.id, family: row.family || "", rates: spec.rates || null });
    }
    return list;
  }

  function isMember() { return member === true && !!account; }
  function requestGeometry(node) {
    const selected = String(node.ratio || "").trim().split(/\s+/)[0];
    const custom = selected === "自定义尺寸";
    const preset = !["style","outpaint","png","upscale"].includes(node.type) &&
      /^([1-9]\d{0,4}):([1-9]\d{0,4})$/.exec(selected);
    const first = node.references?.[0];
    const target = /^([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(node._targetSize || "");
    const w = Number(preset?.[1] || (custom && node.customWidth) || target?.[1] || first?.width || 1);
    const h = Number(preset?.[2] || (custom && node.customHeight) || target?.[2] || first?.height || 1);
    if (![w,h].every(v => Number.isInteger(v) && v > 0 && v <= 99999)) throw Error("画幅参数无效，未提交。");
    let a=w, b=h;
    while (b) [a,b]=[b,a%b];
    const size=w+"x"+h;
    let ratio=preset ? selected : (w/a)+":"+(h/a);
    if (!preset && !custom) {
      const caps=window.WandouImageCapabilities;
      const ratios=caps.resolve(imageId(node.model)).ratios || ["1:1","16:9","9:16","4:3","3:4","3:2","2:3","4:5","5:4","21:9"];
      const nearest=caps.closestRatio(size,ratios);
      const [rw,rh]=nearest.split(":").map(Number);
      if (Math.abs(w*rh/(h*rw)-1)<0.015) ratio=nearest;
    }
    return {ratio,size,custom};
  }
  function imageOptions(node,quote,geometry,format) {
    if (!quote.model.startsWith("gpt-image-2.6-")) return {};
    const caps = window.WandouImageCapabilities;
    const fields = window.WandouImageOptions?.requestFields({...node,model:quote.model}) || {};
    const options = {quality:fields.quality || "high"};
    if (fields.complexity) options.complexity=fields.complexity;
    if (format === "gif") {
      options.frame_count=fields.frame_count ?? Number(node.gifFrameCount ?? 9);
      options.frame_duration_ms=fields.frame_duration_ms ?? Number(node.gifFrameDurationMs ?? 200);
    } else {
      options.size=geometry.custom ? caps.gptSize(geometry.size)
        : caps.nativeSize(quote.model,quote.spec.toUpperCase(),geometry.size);
      if (format === "png" && node.transparentBackground) options.background="transparent";
    }
    return {options};
  }
  async function encodeRef(item) {
    let src = typeof item === "string" ? item : (item?.dataUrl || item?.url || item?.src || item?.preview || "");
    try {
      if (typeof src !== "string") return null;
      if (src.startsWith("indexed-media:")) src = await window.WandouMediaUrls?.toDataUrl(src);
      if (!src || !/^(?:data:image\/|wandou-media:\/\/|blob:|https?:)/i.test(src)) return null;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = src;
      await img.decode();
      const maxEdge = 1024;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!item?.memberEditPng) {ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);}
      ctx.drawImage(img, 0, 0, w, h);
      if (item?.memberEditPng) return canvas.toDataURL("image/png");
      let out = canvas.toDataURL("image/jpeg", 0.84);
      if (out.length > 900000) out = canvas.toDataURL("image/jpeg", 0.68);
      return /^data:image\/(?:jpeg|png);base64,.+/i.test(out) ? out : null;
    } catch { return null; }
  }
  async function encodeReferences(references, limit) {
    if (references == null) return [];
    if (!Array.isArray(references)) throw Error("参考图列表无法读取，未提交。");
    if (references.length > limit) throw Error("最多支持 " + limit + " 张参考图，请减少后再提交。");
    const refs = [];
    for (const [index,item] of references.slice().entries()) {
      const encoded = await encodeRef(item);
      if (!encoded) throw Error("第 " + (index + 1) + " 张参考图读取失败，未提交。");
      refs.push(encoded);
    }
    return refs;
  }

  function memberOrder(node) {
    if (!member || !account || !Number.isSafeInteger(version) || !memberImageNodeTypes.has(node.type) ||
        !memberImages.has(imageId(node.model))) return null;
    const model = imageId(node.model), spec = model==="seedream-5.5" ? "default" : String(node.resolution || "2k").toLowerCase();
    const row = catalog?.get(model);
    const price = row?.type==="image" && row.specs.find(s=>s.id===spec && s.enabled===true)?.beans;
    if (!Number.isSafeInteger(price) || price<=0) return null;
    return Object.freeze({account,version,model,spec,price});
  }
  function square(node) {
    const fmt = String(node.imageOutputFormat || node.outputFormat || "png").toLowerCase();
    return ["png", "svg", "psd", "gif"].includes(fmt);
  }
  // A plain reference is an input, not an instruction to resize the output.
  // Keep explicit edits, fixed-size frame sequences and format tools separate.
  function usesOriginalImage(node) {
    return (node?.type === "generator" || node?.type === "style" || (node?.type === "png" && !node.transparentBackground)) && memberImages.has(imageId(node.model))
      && String(node.imageOutputFormat || node.outputFormat || "png").toLowerCase() === "png"
      && !node.annotationStudio && !node._lockOutputSize
      && !(Array.isArray(node.references) && node.references.some(ref => ref?.maskUrl || ref?.maskSelectionUrl));
  }
  async function generate(quote,node,signal) {
    function checkQuote() {
      const current = memberOrder(node);
      if (!current || !square(node) || Object.keys(current).some(k=>current[k]!==quote?.[k]))
        throw Error("会员报价或绘图参数已变化，未提交。");
    }
    checkQuote();
    signal?.throwIfAborted();
    if (quote.model==="seedream-5.5" && node.references?.length) throw Error("该模型当前只支持文生图，请切换支持参考图的模型，未提交。");
    const prepared = await window.WandouMemberEdits.prepare(node,signal);
    signal?.throwIfAborted();
    const refs = await encodeReferences(prepared.references, 6);
    const geometry = requestGeometry(node);
    const aspectRatio = geometry.ratio;
    const rawFmt = String(node.imageOutputFormat || node.outputFormat || "png").toLowerCase();
    const outputFormat = ["svg", "psd", "gif"].includes(rawFmt) ? rawFmt : "png";
    let prompt=prepared.prompt || (outputFormat === "psd" ? "split image into editable background and foreground layers" : "");
    if (outputFormat==="png" && node.transparentBackground) {
      prompt += node.type==="png"
        ? "\nIsolate the subject on a fully transparent background. If alpha is unavailable return only a white subject mask on solid black."
        : "\nReturn an isolated subject on a fully transparent background with real alpha.";
    }
    const payload={...quote,prompt,aspectRatio,references:refs,outputFormat,...imageOptions(node,quote,geometry,outputFormat)};
    checkQuote();
    signal?.throwIfAborted();
    if (typeof node._reserveMemberOrder === "function") {
      const prepared = await window.wandouShell.generateMemberImage({account:quote.account,prepare:true});
      if (!prepared?.ticket) throw Error(prepared?.error || "无法保存订单编号，未提交。");
      signal?.throwIfAborted();
      checkQuote();
      if (await node._reserveMemberOrder(prepared.ticket) === false)
        throw Error("无法在当前项目中保存订单编号，未提交。");
      payload.ticket = prepared.ticket;
      signal?.throwIfAborted();
      checkQuote();
    }
    node._onMemberDispatch?.();
    let result;
    try { result = await window.wandouShell.generateMemberImage(payload); } catch {}
    if (account!==quote.account || !member || (payload.ticket && result?.request && result.request!==payload.ticket)) {
      const error = Error("会员或订单已变化，请使用原会员账号查原单。");
      error.memberOrderNeedsReview = true;
      error.memberOrderRequest = payload.ticket || result?.request;
      throw error;
    }
    if ((!result?.url && !result?.layerFiles?.length) || result.spent!==quote.price) {
      const error=Error(result?.error || "未收到图片，请先核对原订单。");
      error.memberOrderNeedsReview=!!(result?.memberOrderNeedsReview || result?.spent || !result?.error);
      error.memberOrderReleased=result?.released===quote.price;
      error.memberOrderRequest=payload.ticket || result?.request;
      throw error;
    }
    return result;
  }
  async function recover(request) {
    const owner=account;
    let result;
    if (member && owner && request) {
      try { result=await window.wandouShell.generateMemberImage({account:owner,recover:request}); } catch {}
    }
    if (owner!==account || result?.request!==request) result=null;
    if (result?.spent>0 && (result.url || result.layerFiles?.length)) return result;
    const error=Error(!member || !owner || owner!==account ? "请使用原会员账号查原单。" :
      result?.error || "未能核对原订单，请稍后查原单。");
    error.memberOrderReleased=!!result?.released;
    error.memberOrderNeedsReview=!result?.released && !result?.notSubmitted;
    error.memberOrderRequest=request;
    throw error;
  }
  async function callText({prompt = "", system = "", references = [], signal} = {}) {
    signal?.throwIfAborted();
    if (!member || !account) throw Error("请先登录会员账号后再使用云端文本功能。");
    if (typeof window.wandouShell?.callMemberText !== "function") throw Error("当前客户端版本暂不支持会员云端文本，请更新客户端。");
    const originalAccount = account;
    const refs = await encodeReferences(references, 4);
    if (!member || account !== originalAccount) throw Error("登录账户已变化，未提交。");
    signal?.throwIfAborted();
    const res = await window.wandouShell.callMemberText({account, prompt: String(prompt || ""), system: String(system || ""), references: refs});
    signal?.throwIfAborted();
    if (!member || account !== originalAccount) throw Error("登录账户已变化，已停止显示上一账户的结果。");
    if (!res?.text) throw Error(res?.error || "云端文本模型暂时繁忙，请稍后再试。");
    return res.text;
  }

  function paintPicker(host) {
    const {node, video, caption, escape} = pickers.get(host);
    const type = video ? "video" : "image";
    const ids = video
      ? (!catalog ? video : video.filter(id => catalog.get(id)?.type === type))
      : models(type);
    const describe = id => {
      if (!id) return ["", "请先选择模型。"];
      return availability(id, type, node.model === id ? node.resolution : "");
    };
    const draw = id => {
      if (!id) return ids.length ? (video ? "选择视频模型" : "选择绘图模型") : "目录暂无模型";
      if (!video) return caption(id);
      const [badge, detail] = describe(id);
      return caption(id) + ' <small title="' + escape(detail) + '">' + badge + '</small>';
    };
    const trigger = host.querySelector("[data-node-select-toggle]");
    const menu = host.querySelector(".node-select-menu");
    const current = draw(node.model);
    const rows = ids.map(id => {
      const active = id === node.model;
      return '<button class="node-select-option' + (active ? ' active' : '') + '" data-node-model="' + escape(id)
        + '" type="button" role="option" aria-selected="' + active + '">' + draw(id)
        + (active ? '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 3 3 7-7"/></svg>' : '') + '</button>';
    }).join("");
    const state = pickers.get(host);
    if (state.current !== current) {
      trigger.innerHTML = current + '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg>';
      trigger.title = video ? describe(node.model)[1] : "";
      state.current = current;
    }
    trigger.disabled = !ids.length;
    if (state.rows !== rows) {
      const focused = menu.contains(document.activeElement) ? document.activeElement.dataset.nodeModel : null;
      const scrollTop = menu.scrollTop;
      menu.innerHTML = rows;
      menu.scrollTop = scrollTop;
      if (focused) (Array.from(menu.children).find(el => el.dataset.nodeModel === focused) || trigger).focus({preventScroll:true});
      state.rows = rows;
    }
  }

  function bindPicker(host, node, options) {
    pickers.set(host, {node,...options});
    if (Date.now() - checked >= interval) refresh();
    paintPicker(host);
  }

  function quote(binding) {
    const { node, model } = binding;
    // v3.1+ is pure-member mode: all generation goes through the member bean channel.
    if (!member) return "请登录会员";
    if (!node.model) return "请选择模型";
    if (!catalog) return pending ? "正在获取价格" : "价格暂不可用";
    const video = node.type === "video";
    const id = window.WandouImageCapabilities.isBanana3(model) ? "gemini-nano-banana-3" : model.toLowerCase();
    const row = catalog.get(id);
    const specs = row?.type === (video ? "video" : "image") ? row.specs : null;
    const tier = String(node.resolution || "").toLowerCase();
    // Banana prices are tier-specific. A partial catalog must never lend 8K a default fee.
    const spec = specs?.find(s => s.id === tier || (id !== "gemini-nano-banana-3" && specs.length === 1 && s.id === "default"));
    const price = spec?.beans;
    if (!Number.isSafeInteger(price) || price <= 0) return "会员暂未定价";
    const unit = video ? "条" : "张";
    const count = node.autoSplit && !video ? node.autoSplitPlan?.length : Number(node.count || 1);
    const single = "会员 " + price + " 豆/" + unit;
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(price * count)) return single;
    if (memberImageNodeTypes.has(node.type) || video) return (price * count) + " 豆";
    return single + " · 合计 " + (price * count) + " 豆";
  }

  function ensureBeanSlot(button) {
    if (!button || !button.parentElement) return null;
    let wrap = button.parentElement;
    if (!wrap.classList.contains("wd-gen-row")) {
      wrap = document.createElement("div");
      wrap.className = "wd-gen-row";
      button.before(wrap);
      wrap.append(button);
    }
    let badge = wrap.querySelector(":scope > .wd-gen-beans");
    if (!badge) {
      badge = document.createElement("div");
      badge.className = "wd-gen-beans";
      badge.setAttribute("aria-live", "polite");
      wrap.append(badge);
    }
    return badge;
  }

  function update(button) {
    const binding = bindings.get(button);
    if (!binding) return;
    const { action, busy, analyzing } = binding;
    const working = busy();
    const tier = binding.node.resolution === "8K" && window.WandouImageCapabilities.isBanana3(binding.model) ? "8K " : "";
    const review = !working && window.WandouMemberRecovery?.needed(binding.node);
    button.toggleAttribute("data-member-recovery", !!review);
    const amount = review ? "查原单" : quote(binding);
    const isSplitBeanNode = memberImageNodeTypes.has(binding.node.type) || binding.node.type === "video";
    const simple = isSplitBeanNode && /^\d+ 豆$/.test(amount);
    const price = simple || review ? amount : tier + amount;
    const label = button.querySelector(".test-generate-label") || button;
    if (isSplitBeanNode) {
      const baseAction = binding.node.type === "generator" ? "生成图片" : (action || "生成图片");
      const btnText = review ? "查原单" : analyzing ? action : (working ? "正在生成" : baseAction);
      if (label.textContent !== btnText) label.textContent = btnText;
      const badge = ensureBeanSlot(button);
      if (badge) {
        const badgeText = amount === "自带密钥不扣豆" ? "自带密钥" : price;
        if (simple) {
          const num = amount.replace(/\s*豆$/, "");
          if (badge.dataset.renderedNum !== num) {
            badge.dataset.renderedNum = num;
            badge.innerHTML = '<span class="wd-bean-num">' + num + '</span><span class="wd-bean-unit">豆</span>';
          }
        } else {
          delete badge.dataset.renderedNum;
          if (badge.textContent !== badgeText) badge.textContent = badgeText;
        }
        badge.dataset.mode = simple ? "beans" : amount === "自带密钥不扣豆" ? "self" : "info";
        badge.title = simple ? "本次预计消耗 " + price : price;
      }
    } else {
      const text = analyzing ? action : (working ? "正在生成" : action) + " · " + price;
      if (label.textContent !== text) label.textContent = text;
    }
    const isBusy = Boolean(working || analyzing);
    button.classList.toggle("generating", isBusy);
    button.disabled = isBusy;
    button.setAttribute("aria-busy", String(isBusy));
    const original8k = tier && isMember() && usesOriginalImage(binding.node);
    button.title = review ? "只查询原订单并恢复图片，不重新生成" : (simple ? "生成图片（" + price + "）" : (action + " · " + price))
      + (original8k ? "。按 8K 向渠道请求，实际尺寸以返回图片为准。"
        : tier && !simple ? "。按 8K 向渠道请求，长边不足 8192 像素时本地放大。" : "");
  }

  function repaint() {
    document.querySelectorAll(selector).forEach(update);
    document.querySelectorAll("[data-canvas-picker]").forEach(host => { if (pickers.has(host)) paintPicker(host); });
  }

  function refresh() {
    if (pending) return pending;
    clearTimeout(timer);
    const load = window.wandouShell?.getCanvasPricing;
    if (typeof load !== "function") return;
    pending = Promise.resolve().then(() => load()).then(data => {
      if (!Array.isArray(data?.models)) throw Error("报价不可用");
      member = data.member === true;
      account = member && data.account;
      version = Number(data.version);
      catalog = new Map(data.models.filter(row => typeof row?.id === "string" && row.id && Array.isArray(row.specs)).map(row => [row.id, row]));
    }).catch(() => {
      // Keep last known member session & catalog on transient network timeouts instead of falsely logging the user out.
      if (!catalog) { member = false; account = version = undefined; }
    }).finally(() => {
      checked = Date.now();
      pending = null;
      repaint();
      window.dispatchEvent(new Event("wandou-canvas-catalog"));
      timer = setTimeout(whenVisible, interval);
    });
    return pending;
  }

  function whenVisible() {
    if (!document.hidden && window.__wandouDesktopTabActive !== false && document.querySelector(selector + ", #assistantModelSelect")) refresh();
  }

  function bind(button, node, options) {
    bindings.set(button, {node, action: button.textContent.trim(), ...options});
    button.dataset.canvasQuote = "";
    if (Date.now() - checked >= interval) refresh();
    update(button);
  }

  window.addEventListener("focus", whenVisible);
  window.addEventListener("DOMContentLoaded", () => { if (!checked) whenVisible(); }, {once:true});
  window.addEventListener("online", whenVisible);
  document.addEventListener("visibilitychange", whenVisible);
  window.WandouCanvasPricing = Object.freeze({bind, bindPicker, models, publishedTextModels, memberOrder, isMember, square, usesOriginalImage, generate, recover, accountToken:()=>account, callText, availability, update, repaint, refresh, whenVisible});
})();
