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
  const memberImages = new Set(["gemini-nano-banana-3", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"]);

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
    if (!active) return ["未上架", "会员目录已同步，此型号或规格未上架。可在设置中配置自带密钥，按原渠道使用。"];
    if (!member) return ["请登录", "会员目录已同步，请先登录会员账户。"];
    if (type==="image" && memberImages.has(id) && account && Number.isSafeInteger(version)) return ["已上架", "会员生图，支持多画幅与参考图，按成功交付张数扣豆。"];
    return ["未接通", "会员目录已同步，当前规格暂不可用。"];
  }

  function isMember() { return member === true && !!account; }
  function normalizeRatio(value) {
    const s = String(value || "1:1").trim().split(/\s+/)[0];
    return ["1:1","2:3","3:2","3:4","4:3","4:5","5:4","9:16","16:9","21:9"].includes(s) ? s : "1:1";
  }
  async function encodeRef(item) {
    const src = typeof item === "string" ? item : (item?.dataUrl || item?.url || item?.src || item?.preview || "");
    if (!src || !/^(?:data:image\/|wandou-media:\/\/|blob:|https?:)/i.test(src)) return null;
    try {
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
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      let out = canvas.toDataURL("image/jpeg", 0.84);
      if (out.length > 900000) out = canvas.toDataURL("image/jpeg", 0.68);
      return out;
    } catch { return null; }
  }

  function memberOrder(node) {
    if (!member || !account || !Number.isSafeInteger(version) || node.type !== "generator" ||
        !memberImages.has(imageId(node.model))) return null;
    const model = imageId(node.model), spec = String(node.resolution || "").toLowerCase();
    const row = catalog?.get(model);
    const price = row?.type==="image" && row.specs.find(s=>s.id===spec && s.enabled===true)?.beans;
    if (!Number.isSafeInteger(price) || price<=0) return null;
    return Object.freeze({account,version,model,spec,price});
  }
  function square(node) {
    return !node.autoSplit && !node.transparentBackground &&
      (!node.outputFormat || node.outputFormat.toLowerCase()==="png");
  }
  async function generate(quote,node) {
    const current = memberOrder(node);
    if (!current || !square(node) || Object.keys(current).some(k=>current[k]!==quote[k]))
      throw Error("会员报价或绘图参数已变化，未提交。");
    const refs = [];
    if (Array.isArray(node.references) && node.references.length) {
      for (const item of node.references.slice(0, 6)) {
        const encoded = await encodeRef(item);
        if (encoded) refs.push(encoded);
      }
    }
    const aspectRatio = normalizeRatio(node.ratio);
    const result = await window.wandouShell.generateMemberImage({...quote,prompt:node.prompt,aspectRatio,references:refs});
    if (!result?.url || result.spent!==quote.price) throw Error(result?.error || "未收到图片，请先核对原订单。");
    return result;
  }

  function paintPicker(host) {
    const {node, direct, video, caption, escape} = pickers.get(host);
    const channel = direct();
    const type = video ? "video" : "image";
    const ids = video
      ? (channel || !catalog ? video : video.filter(id => catalog.get(id)?.type === type))
      : (channel?.models.length ? channel.models : models(type));
    const describe = id => {
      if (!id) return ["", "请先选择模型。"];
      if (!channel) return availability(id, type, node.model === id ? node.resolution : "");
      if (channel.offline && !channel.models.length) return ["渠道离线", "未能读取自带密钥的渠道目录，且没有可用缓存。请检查密钥和网络后重试。"];
      if (!channel.models.includes(id)) return ["渠道未提供", "此型号不在自带密钥的渠道列表中。请检查设置或重新同步渠道。"];
      return channel.cached(id) ? ["渠道缓存", "上次渠道同步未成功，当前为本地缓存。"] : ["自带密钥", "按自带密钥对应的渠道使用，不扣豌豆。"];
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
    const { node, hasKey, model } = binding;
    // Logged-in members ALWAYS use the member bean flow; self-key only applies when logged out.
    if (!member && hasKey()) return "自带密钥不扣豆";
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
    if (node.type === "generator") return (price * count) + " 豆";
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
    const amount = quote(binding);
    const simple = binding.node.type === "generator" && /^\d+ 豆$/.test(amount);
    const price = simple ? amount : tier + amount;
    const label = button.querySelector(".test-generate-label") || button;
    if (binding.node.type === "generator") {
      const btnText = analyzing ? action : (working ? "正在生成" : "生成图片");
      if (label.textContent !== btnText) label.textContent = btnText;
      const badge = ensureBeanSlot(button);
      if (badge) {
        const badgeText = amount === "自带密钥不扣豆" ? "自带密钥" : price;
        if (badge.textContent !== badgeText) badge.textContent = badgeText;
        badge.dataset.mode = simple ? "beans" : amount === "自带密钥不扣豆" ? "self" : "info";
        badge.title = simple ? "本次预计消耗 " + price : price;
      }
    } else {
      const text = analyzing ? action : (working ? "正在生成" : action) + " · " + price;
      if (label.textContent !== text) label.textContent = text;
    }
    button.classList.toggle("generating", working || analyzing);
    button.disabled = working || analyzing;
    button.setAttribute("aria-busy", String(button.disabled));
    button.title = simple ? "生成图片（" + price + "）" : (action + " · " + price)
      + (tier ? "。按 8K 向渠道请求，长边不足 8192 像素时本地放大。" : "");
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
    }).catch(() => { catalog = null; member = false; account = version = undefined; }).finally(() => {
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
  window.WandouCanvasPricing = Object.freeze({bind, bindPicker, models, memberOrder, isMember, square, generate, availability, update, repaint, refresh, whenVisible});
})();
