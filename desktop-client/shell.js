const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const homeUrl = params.get("home");
const version = params.get("version") || "";
const preloadUrl = new URL("./preload.js", location.href).href;
const inactiveCanvasSuspendDelayMs = 120000;

const $ = (id) => document.getElementById(id);
const tabList = $("tabList");
const views = $("views");
const brandButton = $("brandButton");
const brandText = $("brandText");
const backButton = $("backButton");
const forwardButton = $("forwardButton");
const noticeButton = $("noticeButton");
const noticeDot = noticeButton.querySelector(".notice-dot");
const updateBadge = $("updateBadge");
const versionText = $("versionText");
const dialogOverlay = $("dialogOverlay");
const dialogVersion = $("dialogVersion");
const dialogNotes = $("dialogNotes");
const dialogCancel = $("dialogCancel");
const dialogDownload = $("dialogDownload");
const closeDialogOverlay = $("closeDialogOverlay");
const closeDialogStatus = $("closeDialogStatus");
const closeDialogLocation = $("closeDialogLocation");
const closeDialogCancel = $("closeDialogCancel");
const closeDialogConfirm = $("closeDialogConfirm");
const closeDialogForce = $("closeDialogForce");
const desktopToast = $("desktopToast");

versionText.textContent = version ? `v${version}` : "";

const tabs = new Map();
let activeId = "";
let tabSequence = 0;
let updateInfo = null;
let clientConfig = {};
let toastTimer = 0;
let closeInProgress = false;
let closeAttempt = 0;
let closeRequestId = 0;
let updateStarted = false;
let canvasBackupDirectory = "";
let desktopThemeRevision = -1;

function applyDesktopTheme(state) {
  if (!state || !Number.isSafeInteger(state.revision) || state.revision < desktopThemeRevision) return;
  if (state.theme !== "light" && state.theme !== "dark") return;
  desktopThemeRevision = state.revision;
  document.documentElement.dataset.theme = state.theme;
}

window.wandouShell?.onThemeChanged(applyDesktopTheme);
window.wandouShell?.getTheme().then(applyDesktopTheme).catch(() => {});

function clearTabSuspendTimer(tab) {
  if (!tab?.suspendTimer) return;
  clearTimeout(tab.suspendTimer);
  tab.suspendTimer = 0;
}

function notifyTabActivity(tab, active) {
  if (!tab?.view || !tab.domReady || tab.suspended || safeWebviewCall(tab.view, "isLoading", true)) return;
  try { tab.view.executeJavaScript(
    `typeof window.wandouSetDesktopTabActive === "function" ? window.wandouSetDesktopTabActive(${active ? "true" : "false"}) : null`,
    true
  ).catch(() => null); } catch (_error) { /* Navigation may detach the guest between checks. */ }
}

async function suspendInactiveCanvasTab(tab) {
  clearTabSuspendTimer(tab);
  if (!tab || tab.id === activeId || tab.suspended || tab.suspending || !isNodeCanvasTab(tab)) return;
  tab.suspending = true;
  try {
    const result = await tab.view.executeJavaScript(`(async () => {
      if (typeof window.wandouPrepareTabSuspend !== "function") return { safe: false, reason: "unsupported" };
      return window.wandouPrepareTabSuspend();
    })()`, true);
    if (!result?.safe || tab.id === activeId) return;
    tab.lastSaveResult = {
      success: true,
      supported: true,
      backupPath: result.backupPath || "",
      savedAt: result.savedAt || Date.now()
    };
    tab.suspended = true;
    tab.resumeUrl = tab.url;
    tab.button.classList.add("suspended");
    tab.view.src = "about:blank";
  } catch (_error) {
    // 保存或校验失败时保持页面原样，不做任何卸载。
  } finally {
    tab.suspending = false;
  }
}

function scheduleTabSuspend(tab) {
  clearTabSuspendTimer(tab);
  if (!tab || tab.pinned || tab.id === activeId || tab.suspended || !isNodeCanvasTab(tab)) return;
  tab.suspendTimer = window.setTimeout(() => suspendInactiveCanvasTab(tab), inactiveCanvasSuspendDelayMs);
}

function normalizedUrl(url) {
  try {
    const parsed = new URL(url, homeUrl);
    if (parsed.protocol === 'file:' && (/\/image-annotation-studio\.html$/i.test(parsed.pathname)
      || /\/point-edit-preview\/ai-node-canvas-test\.html$/i.test(parsed.pathname))) {
      parsed.pathname = parsed.pathname.replace(/(?:point-edit-preview\/)?(?:image-annotation-studio|ai-node-canvas-test)\.html$/i, 'ai-node-canvas-test.html');
      parsed.search = '?workspace=production&studio=annotation';
    }
    if (parsed.protocol === 'file:' && /\/ai-node-canvas(?:-v2)?\.html$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/ai-node-canvas(?:-v2)?\.html$/i, 'ai-node-canvas-test.html');
      parsed.searchParams.set('workspace', 'production');
    }
    return parsed.href;
  } catch (_error) { return url; }
}

function tabIdentity(url) {
  try {
    const parsed = new URL(normalizedUrl(url), homeUrl);
    if (parsed.protocol === 'file:' && /\/ai-node-canvas(?:-v2|-test)?\.html$/i.test(parsed.pathname)) {
      // `project` is the folder identity; its canvas maintains the inner project
      // selection. Redirects and display-only query options must not fork it.
      const directory = parsed.pathname.slice(0, parsed.pathname.lastIndexOf('/') + 1).toLowerCase();
      if (parsed.searchParams.get('studio') === 'ps') return JSON.stringify(['ps-studio', parsed.host.toLowerCase(), directory]);
      if (parsed.searchParams.get('studio') === 'annotation') {
        return JSON.stringify(['annotation-studio', parsed.host.toLowerCase(), directory]);
      }
      const isolatedTest = /\/ai-node-canvas-test\.html$/i.test(parsed.pathname)
        && !/(?:^|[?&])workspace=production(?:&|$)/.test(parsed.search);
      return JSON.stringify(['canvas', parsed.host.toLowerCase(), directory, isolatedTest ? 'test' : 'production', parsed.searchParams.get('project') || '']);
    }
    return parsed.href;
  } catch (_error) { return String(url || ''); }
}

function showToast(message, error = false) {
  clearTimeout(toastTimer);
  desktopToast.textContent = message;
  desktopToast.classList.toggle("error", error);
  desktopToast.hidden = false;
  toastTimer = window.setTimeout(() => { desktopToast.hidden = true; }, 2600);
}

// Re-present the existing guest surface. This keeps the document, input state
// and pending work intact, unlike navigating away and loading the page again.
function presentCanvas(tab) {
  if (!tab || !isNodeCanvasTab(tab) || tab.id !== activeId || !tab.domReady || tab.suspended || tab.presentFrame) return;
  const view = tab.view;
  const hadFocus = document.activeElement === view;
  view.classList.add("refresh-surface");
  tab.presentFrame = requestAnimationFrame(() => {
    tab.presentFrame = requestAnimationFrame(() => {
      view.classList.remove("refresh-surface");
      tab.presentFrame = 0;
      if (hadFocus && tab.id === activeId && document.hasFocus() && document.activeElement === document.body) view.focus();
    });
  });
}

function recoverTabView(tab, reason = "页面异常") {
  if (!tab?.view || tab.suspended || tab.recovering) return;
  tab.recoveryAttempts = (tab.recoveryAttempts || 0) + 1;
  if (tab.recoveryAttempts > 2) {
    showToast(`${tab.title}${reason}，已停止自动重试；请关闭该标签后重新打开。`, true);
    return;
  }
  tab.recovering = true;
  tab.button.classList.add("loading");
  showToast(`${tab.title}${reason}，正在自动恢复（${tab.recoveryAttempts}/2）…`, true);
  tab.recoveryTimer = window.setTimeout(() => {
    tab.recoveryTimer = 0;
    if (!tabs.has(tab.id) || tab.suspended) { tab.recovering = false; return; }
    try {
      if (isNodeCanvasTab(tab) && safeWebviewCall(tab.view, "getURL", "") === "about:blank") {
        tab.view.loadURL(tab.resumeUrl || tab.url).catch(() => {
          if (tabs.has(tab.id) && !tab.suspended) recoverTabView(tab, "重新打开失败");
        });
      } else tab.view.reloadIgnoringCache();
    } catch (_error) {
      tab.view.src = tab.resumeUrl || tab.url;
    } finally {
      tab.recovering = false;
    }
  }, 700);
}

function createTabButton(tab, closable) {
  const button = document.createElement("button");
  button.className = "tab";
  button.classList.toggle("home-tab", tab.pinned);
  button.type = "button";
  button.dataset.tabId = tab.id;
  button.setAttribute("role", "tab");

  const label = document.createElement("span");
  label.className = "tab-label";
  label.textContent = tab.title;
  button.append(label);

  if (closable) {
    const close = document.createElement("span");
    close.className = "tab-close";
    close.setAttribute("role", "button");
    close.setAttribute("aria-label", "关闭标签");
    close.title = "关闭标签";
    close.textContent = "×";
    button.append(close);
  }

  button.addEventListener("click", (event) => {
    if (event.target.closest(".tab-close")) closeTab(tab.id);
    else activateTab(tab.id);
  });
  return button;
}

function forwardImageTransfer(tab,url) {
  const target = new URL(url);
  if(target.searchParams.get('studio') !== 'annotation' || !/^#take-[0-9a-f-]{36}$/i.test(target.hash)) return;
  tab.imageTransfers ||= [];
  tab.imageTransfers.push(target.hash);
  deliverImageTransfers(tab);
}
function deliverImageTransfers(tab) {
  if(!tab.domReady || tab.suspended || !tab.imageTransfers?.length) return;
  if(!safeWebviewCall(tab.view, 'getURL', '').includes('studio=annotation')) return;
  for(const token of tab.imageTransfers.splice(0)){
    tab.view.executeJavaScript('window.dispatchEvent(new CustomEvent("wandou-point-transfer",{detail:'+JSON.stringify(token)+'}))').catch(()=>showToast('图片发送中断，请回到节点重试',true));
  }
}
function openTab({ url, title = "新标签页", pinned = false }) {
  if (!url) return null;
  const targetUrl = normalizedUrl(url);
  const identity = tabIdentity(targetUrl);
  const existing = [...tabs.values()].find((tab) => tab.identity === identity || tabIdentity(tab.url) === identity);
  if (existing) {
    if (title && existing.title !== title) {
      existing.title = title;
      existing.button.querySelector(".tab-label").textContent = title;
    }
    activateTab(existing.id);
    forwardImageTransfer(existing,targetUrl);
    return existing;
  }

  const id = `tab-${++tabSequence}`;
  const view = document.createElement("webview");
  view.className = "view active";
  view.dataset.tabId = id;
  if (new URL(url, location.href).protocol === 'file:') view.setAttribute("preload", preloadUrl);
  view.setAttribute("webpreferences", "contextIsolation=yes, sandbox=yes");
  view.src = targetUrl;

  const tab = {
    id,
    url: targetUrl,
    identity,
    resumeUrl: targetUrl,
    title,
    pinned,
    view,
    button: null,
    suspended: false,
    suspending: false,
    suspendTimer: 0,
    lastSaveResult: null,
    recoveryAttempts: 0,
    recovering: false,
    domReady: false
  };
  tab.button = createTabButton(tab, !pinned);
  tabs.set(id, tab);
  tabList.append(tab.button);
  views.append(view);

  view.addEventListener("did-navigate", (event) => {
    if (isNodeCanvasTab(tab) && (event.url === "about:blank" || event.url.startsWith("chrome-error:"))) return;
    tab.url = event.url;
    tab.identity = tabIdentity(event.url);
    tab.resumeUrl = event.url;
    updateNavigation();
  });
  view.addEventListener("did-navigate-in-page", (event) => {
    if (event.url === "about:blank" && isNodeCanvasTab(tab)) return;
    tab.url = event.url;
    tab.identity = tabIdentity(event.url);
    updateNavigation();
  });
  view.addEventListener("page-title-updated", (event) => {
    const isCanvasTab = isNodeCanvasTab(tab);
    if (tab.title === "新标签页" || tab.title === "豌豆AI" || (isCanvasTab && event.title && event.title !== "豌豆AI节点画布")) {
      tab.title = event.title || tab.title;
      tab.button.querySelector(".tab-label").textContent = tab.title;
    }
  });
  view.addEventListener("did-start-loading", () => tab.button.classList.add("loading"));
  view.addEventListener("did-stop-loading", () => {
    tab.button.classList.remove("loading");
    if (isNodeCanvasTab(tab) && !tab.suspended && safeWebviewCall(view, "getURL", "") === "about:blank") {
      recoverTabView(tab, "恢复时停在空白页");
      return;
    }
    if (tab.needsPresentation && tab.domReady) {
      tab.needsPresentation = false;
      presentCanvas(tab);
    }
    notifyTabActivity(tab, tab.id === activeId);
  });
  view.addEventListener("dom-ready", () => {
    if (isNodeCanvasTab(tab) && safeWebviewCall(view, "getURL", "") === "about:blank") return;
    tab.domReady = true;
    deliverImageTransfers(tab);
    tab.needsPresentation = true;
    notifyTabActivity(tab, tab.id === activeId);
    updateNavigation();
  });
  view.addEventListener("did-finish-load", () => {
    const current = safeWebviewCall(view, "getURL", "");
    if (!current || current === "about:blank" || current.startsWith("chrome-error:")) return;
    clearTimeout(tab.recoveryTimer);
    tab.recoveryAttempts = 0;
    tab.recovering = false;
  });
  view.addEventListener("did-start-navigation", (event) => {
    if (event.isMainFrame && !event.isInPlace) tab.domReady = false;
  });
  view.addEventListener("did-fail-load", (event) => {
    tab.button.classList.remove("loading");
    if (event.isMainFrame !== false && event.errorCode !== -3) recoverTabView(tab, "加载失败");
  });
  view.addEventListener("render-process-gone", () => recoverTabView(tab, "页面进程已退出"));
  view.addEventListener("unresponsive", () => {
    if (tab.id === activeId) showToast(`${tab.title}暂时没有响应，正在等待页面完成当前操作。`);
  });

  activateTab(id);
  return tab;
}

function activateTab(id) {
  if (!tabs.has(id)) return;
  const alreadyActive = activeId === id;
  activeId = id;
  for (const tab of tabs.values()) {
    const active = tab.id === id;
    clearTabSuspendTimer(tab);
    tab.button.classList.toggle("active", active);
    tab.button.setAttribute("aria-selected", String(active));
    tab.button.title = active && isNodeCanvasTab(tab) ? "再点一次重新显示画布，保留当前编辑" : tab.title;
    tab.view.classList.toggle("active", active);
  }
  // Finish selecting every view before communicating with guest renderers.
  // A guest may detach during a redirect or while a background tab resumes.
  for (const tab of tabs.values()) {
    const active = tab.id === id;
    if (!active) {
      notifyTabActivity(tab, false);
      scheduleTabSuspend(tab);
    }
  }
  const tab = tabs.get(id);
  if (tab.suspended) {
    tab.suspended = false;
    tab.button.classList.remove("suspended");
    tab.view.src = tab.resumeUrl || tab.url;
  } else {
    notifyTabActivity(tab, true);
    if (alreadyActive) presentCanvas(tab);
  }
  tab.button.scrollIntoView({ block: "nearest", inline: "nearest" });
  brandText.textContent = "首页";
  brandButton.title = "返回首页";
  brandButton.classList.toggle("active", tab.pinned);
  brandButton.setAttribute("aria-current", tab.pinned ? "page" : "false");
  updateNavigation();
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) presentCanvas(tabs.get(activeId));
});
window.addEventListener("focus", () => presentCanvas(tabs.get(activeId)));

function isNodeCanvasTab(tab) {
  try { return /\/ai-node-canvas(?:-v2|-test)?\.html$/i.test(new URL(tab?.url || "").pathname); }
  catch (_error) { return false; }
}

async function saveTabBeforeClose(tab) {
  const base = { tabId: tab?.id || "", tabTitle: tab?.title || "未命名标签" };
  if (tab?.suspended && tab.lastSaveResult?.success) {
    return { ...base, ...tab.lastSaveResult };
  }
  if (!tab?.view) return { ...base, success: true, supported: false };
  if (!tab.domReady || safeWebviewCall(tab.view, "isLoading", true)) {
    return { ...base, success: false, supported: true, error: "页面仍在加载，尚未确认保存状态" };
  }
  try {
    const saveTask = tab.pendingCloseSave || (tab.pendingCloseSave = tab.view.executeJavaScript(`(async () => {
      if (typeof window.wandouSaveBeforeClose === "function") {
        const result = await window.wandouSaveBeforeClose();
        if (result && typeof result === "object") return { supported: true, ...result };
        return { supported: true, success: result === true };
      }
      return { supported: false, success: true };
    })()`, true).catch((error) => ({
      supported: true,
      success: false,
      error: error?.message || "保存调用失败"
    })).finally(() => { tab.pendingCloseSave = null; }));
    let polling = false;
    const progressTimer = setInterval(async () => {
      if (polling || !tab.domReady) return;
      polling = true;
      try {
        const progress = await tab.view.executeJavaScript('window.wandouSaveProgress || null');
        if (!progress) return;
        const detail = progress.phase === 'snapshot' ? '正在写入并校验本地项目快照'
          : progress.phase === 'error' ? progress.error
          : `正在保存节点 ${progress.completed || 0}/${progress.total || 0}${progress.mediaTotal ? ` · 当前媒体 ${(progress.mediaWritten / 1048576).toFixed(1)}/${(progress.mediaTotal / 1048576).toFixed(1)} MB` : ''}`;
        if (closeInProgress) closeDialogStatus.textContent = `${tab.title}：${detail}。可取消关闭，保存会继续。`;
        if (updateStarted) dialogNotes.textContent = `${tab.title}：${detail}`;
        if (!closeInProgress && !updateStarted && tab.closing) showToast(`${tab.title}：${detail}`);
      } catch (_error) {} finally { polling = false; }
    }, 750);
    try {
      const result = await withShellCloseTimeout(saveTask, 120000, '保存暂未完成，可继续等待、重试或选择仍然退出');
      if (/^https?:/i.test(tab.url || '') && !result?.supported) {
        return { ...base, supported: true, success: false, error: '外部页面不能由软件确认保存，请完成页面保存后选择仍然退出' };
      }
      if (isNodeCanvasTab(tab) && !result?.supported) {
        return { ...base, supported: true, success: false, error: "画布尚未准备好保存，请等待页面加载完成后重试" };
      }
      return { ...base, ...result };
    }
    finally { clearInterval(progressTimer); }
  } catch (error) {
    return {
      ...base,
      supported: true,
      success: false,
      error: error?.message || "保存调用失败"
    };
  }
}

async function saveAllOpenWorkflows() {
  const results = [];
  for (const tab of tabs.values()) {
    results.push(await saveTabBeforeClose(tab));
  }
  const failures = results.filter((result) => result.supported && !result.success);
  const saved = results.filter((result) => result.supported && result.success);
  return {
    success: failures.length === 0,
    results,
    failures,
    saved,
    backupPath: saved.find((result) => result.backupPath)?.backupPath || canvasBackupDirectory
  };
}

async function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab || tab.pinned || tab.closing) return;
  tab.closing = true;
  clearTabSuspendTimer(tab);
  const saveResult = await saveTabBeforeClose(tab);
  tab.closing = false;
  if (saveResult.supported && !saveResult.success) {
    const reason = saveResult.error ? `：${saveResult.error}` : "";
    showToast(`${tab.title || "当前标签"}保存失败，标签没有关闭${reason}`, true);
    return;
  }
  const order = [...tabs.keys()];
  const index = order.indexOf(id);
  tab.view.remove();
  tab.button.remove();
  tabs.delete(id);
  if (activeId === id) activateTab(order[index - 1] || order[index + 1] || [...tabs.keys()][0]);
}

function activeView() { return tabs.get(activeId)?.view || null; }

function safeWebviewCall(view, method, fallback = false) {
  try { return view && typeof view[method] === "function" ? view[method]() : fallback; }
  catch (_error) { return fallback; }
}

function updateNavigation() {
  const view = activeView();
  backButton.disabled = !safeWebviewCall(view, "canGoBack");
  forwardButton.disabled = !safeWebviewCall(view, "canGoForward");
}

async function openAnnouncement() {
  const homeTab = [...tabs.values()].find((tab) => tab.pinned);
  if (!homeTab) return;
  activateTab(homeTab.id);
  try {
    const opened = await homeTab.view.executeJavaScript(`(() => {
      const items = [...document.querySelectorAll("button, a")];
      const target = items.find((item) => (item.textContent || "").trim().includes("公告"));
      if (target) { target.click(); return true; }
      return false;
    })()`, true);
    if (opened && clientConfig.announcementVersion) {
      localStorage.setItem("wandou-announcement-seen", clientConfig.announcementVersion);
      noticeButton.classList.remove("has-unread");
      noticeDot.hidden = true;
    }
  } catch (_error) {
    showToast("请在首页打开公告");
  }
}

function showUpdateDialog() {
  if ((!updateInfo?.available && !updateInfo?.manualRequired) || updateStarted) return;
  const manual=Boolean(updateInfo.manualRequired);
  $('dialogTitle').textContent=manual?'安装更新说明':'发现新版本';
  dialogVersion.textContent=updateInfo.latestVersion?`当前 ${updateInfo.currentVersion} · 目标 ${updateInfo.latestVersion}`:`当前 ${updateInfo.currentVersion}`;
  dialogDownload.textContent=manual?'打开官方下载页':'立即更新';
  dialogDownload.disabled=false;dialogCancel.disabled=false;
  const location=canvasBackupDirectory?`\n\n工作流备份位置：\n${canvasBackupDirectory}`:'';
  dialogNotes.textContent=manual?`${updateInfo.manualReason||'请通过官方安装器更新。'}\n\n打开下载页不会退出软件。安装前请保存并退出，并选择原软件目录。`:`${updateInfo.notes||'新版本已经准备好。'}\n\n更新前会保存并校验当前工作流，保存失败时不会更新。${location}`;
  dialogOverlay.hidden=false;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function refreshUpdateInfo({ retries = 0 } = {}) {
  let result = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      result = await window.wandouShell?.checkForUpdates();
    } catch (error) {
      result = { available: false, error: error.message || "检查更新失败" };
    }
    if (!result?.error || result?.retryable === false || attempt === retries) break;
    await wait(1500 * (attempt + 1));
  }
  updateInfo = result;
  updateBadge.hidden = !(updateInfo?.available || updateInfo?.manualRequired);
  const badgeLabel=updateBadge.querySelector('span:last-child');
  if(badgeLabel)badgeLabel.textContent=updateInfo?.available?'发现新版本':'更新说明';
  return updateInfo;
}

async function checkForUpdatesManually() {
  if (updateStarted) return;
  versionText.disabled = true;
  showToast("正在检查更新…");
  try {
    await refreshUpdateInfo({ retries: 2 });
    if (updateInfo?.available || updateInfo?.manualRequired) showUpdateDialog();
    else if (updateInfo?.error) showToast(`暂时无法检查更新：${updateInfo.error}`, true);
    else showToast(`当前 v${version || updateInfo?.currentVersion || ""} 已是最新版本`);
  } finally {
    versionText.disabled = false;
  }
}

async function openFreshUpdateDialog() {
  if (updateStarted) return;
  versionText.disabled = true;
  showToast("正在检查更新…");
  try {
    await refreshUpdateInfo({ retries: 2 });
    if (updateInfo?.available || updateInfo?.manualRequired) showUpdateDialog();
    else if (updateInfo?.error) showToast(`暂时无法检查更新：${updateInfo.error}`, true);
    else showToast(`当前 v${version || updateInfo?.currentVersion || ""} 已是最新版本`);
  } finally {
    versionText.disabled = false;
  }
}

async function refreshClientState() {
  try {
    clientConfig = await window.wandouShell?.getClientConfig() || {};
    const seen = localStorage.getItem("wandou-announcement-seen");
    const unread = Boolean(clientConfig.announcementVersion && seen !== clientConfig.announcementVersion);
    noticeButton.classList.toggle("has-unread", unread);
    noticeDot.hidden = !unread;
  } catch (_error) {
    noticeButton.classList.remove("has-unread");
    noticeDot.hidden = true;
  }
  await refreshUpdateInfo();
}

async function initializeClientState() {
  try {
    const backupInfo = await window.wandouShell?.getCanvasBackupDirectory();
    canvasBackupDirectory = backupInfo?.directory || "";
  } catch (_error) {
    canvasBackupDirectory = "";
  }
  await refreshClientState();
  if (updateInfo?.error) await refreshUpdateInfo({ retries: 2 });
  if (updateInfo?.available) showUpdateDialog();
}

function withShellCloseTimeout(task, timeoutMs, message) {
  let timer;
  return Promise.race([Promise.resolve(task), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })]).finally(() => clearTimeout(timer));
}

function showCloseDialog(payload = {}) {
  if (closeInProgress) return;
  closeRequestId = payload.requestId || closeRequestId;
  closeInProgress = false;
  closeDialogStatus.textContent = "关闭前会完整保存并校验所有节点工作流；文件多时会显示进度，写入完成后再关闭。";
  closeDialogLocation.textContent = canvasBackupDirectory
    ? `工作流备份位置：\n${canvasBackupDirectory}`
    : "工作流保存在软件数据目录的 canvas-backups 文件夹中。";
  closeDialogCancel.disabled = false;
  closeDialogConfirm.disabled = false;
  closeDialogConfirm.textContent = "保存并关闭";
  closeDialogForce.disabled = false;
  closeDialogOverlay.hidden = false;
  closeDialogCancel.focus?.();
  void saveAllAndClose();
}

async function saveAllAndClose() {
  if (closeInProgress) return;
  const attempt = ++closeAttempt;
  closeInProgress = true;
  closeDialogCancel.disabled = false;
  closeDialogConfirm.disabled = true;
  closeDialogConfirm.textContent = "正在保存…";
  closeDialogStatus.textContent = "正在逐个保存并核对节点工作流；您可以取消关闭，让保存继续完成。";
  window.wandouShell?.closeState?.({ requestId: closeRequestId, phase: 'saving' });
  try {
  const saveReport = await saveAllOpenWorkflows();
  if (attempt !== closeAttempt) return;
  if (!saveReport.success) {
    const failedNames = saveReport.failures.map((item) => `${item.tabTitle}${item.error ? `（${item.error}）` : ""}`).join("、") || "当前工作流";
    closeInProgress = false;
    closeDialogCancel.disabled = false;
    closeDialogConfirm.disabled = false;
    closeDialogConfirm.textContent = "重新保存";
    closeDialogStatus.textContent = `保存校验失败：${failedNames}。软件没有关闭，请检查页面后重试。`;
    showToast("工作流没有保存成功，已停止关闭", true);
    window.wandouShell?.closeState?.({ requestId: closeRequestId, phase: 'failed' });
    return;
  }
  closeDialogStatus.textContent = `已验证保存 ${saveReport.saved.length} 个工作流，正在关闭软件…`;
  closeDialogCancel.disabled = true;
  if (saveReport.backupPath) closeDialogLocation.textContent = `本次备份：\n${saveReport.backupPath}`;
  closeDialogConfirm.textContent = "正在关闭…";
  const closed = await withShellCloseTimeout(window.wandouShell?.confirmClose({
    requestId: closeRequestId,
    saveVerified: true,
    verifiedAt: Date.now(),
    savedWorkflowCount: saveReport.saved.length
  }), 10000, '关闭请求暂未响应，请重新关闭或选择仍然退出');
  if (attempt !== closeAttempt) return;
  if (closed !== true) {
    closeInProgress = false;
    closeDialogCancel.disabled = false;
    closeDialogConfirm.disabled = false;
    closeDialogConfirm.textContent = "重新保存";
    closeDialogStatus.textContent = typeof closed?.error === 'string' ? closed.error : "关闭前保存凭证已失效，请重新保存。";
    window.wandouShell?.closeState?.({ requestId: closeRequestId, phase: 'failed' });
  }
  } catch (error) {
    if (attempt !== closeAttempt) return;
    closeDialogStatus.textContent = `未能完成关闭：${error?.message || '保存或关闭调用失败'}。可重新保存或选择仍然退出。`;
    window.wandouShell?.closeState?.({ requestId: closeRequestId, phase: 'failed' });
  } finally {
    if (attempt === closeAttempt) {
      closeInProgress = false;
      closeDialogCancel.disabled = false;
      closeDialogConfirm.disabled = false;
      closeDialogConfirm.textContent = '重新保存并关闭';
    }
  }
}

brandButton.addEventListener("click", () => {
  const homeTab = [...tabs.values()].find((tab) => tab.pinned);
  if (homeTab) activateTab(homeTab.id);
});
backButton.addEventListener("click", () => {
  const view = activeView();
  if (safeWebviewCall(view, "canGoBack")) view.goBack();
});
forwardButton.addEventListener("click", () => {
  const view = activeView();
  if (safeWebviewCall(view, "canGoForward")) view.goForward();
});
noticeButton.addEventListener("click", openAnnouncement);
updateBadge.addEventListener("click", openFreshUpdateDialog);
versionText.addEventListener("click", checkForUpdatesManually);
dialogCancel.addEventListener("click", async () => {
  if (!updateStarted) { dialogOverlay.hidden = true; return; }
  dialogCancel.disabled = true;
  try {
    const cancelled = await window.wandouShell?.cancelUpdateDownload();
    if (updateStarted) dialogNotes.textContent = cancelled ? '正在取消下载，请稍候…' : '已进入校验或安装准备，请稍候。';
  } catch { if (updateStarted) dialogNotes.textContent = '取消请求未完成，请等待当前操作结束。'; }
});
dialogDownload.addEventListener("click", async () => {
  if (updateStarted) return;
  if (updateInfo?.manualRequired) {
    dialogDownload.disabled = true;
    try {
      const result = await window.wandouShell?.openUpdateDownloads();
      if (!result?.success) showToast('无法打开官方下载页，请稍后重试', true);
    } catch { showToast('无法打开官方下载页，请稍后重试', true); }
    finally { dialogDownload.disabled = false; }
    return;
  }
  if (!updateInfo?.available) return;
  updateStarted = true;
  document.body.classList.add("update-in-progress");
  dialogCancel.disabled = true;
  dialogDownload.disabled = true;
  dialogDownload.textContent = "正在保存…";
  dialogNotes.textContent = "正在强制保存并校验本地项目和生成记录，请不要关闭软件。";
  const saveReport = await saveAllOpenWorkflows();
  if (!saveReport.success) {
    const failedNames = saveReport.failures.map((item) => `${item.tabTitle}${item.error ? `（${item.error}）` : ""}`).join("、") || "当前工作流";
    updateStarted = false;
    document.body.classList.remove("update-in-progress");
    dialogCancel.disabled = false;
    dialogDownload.disabled = false;
    dialogDownload.textContent = "重新保存并更新";
    dialogNotes.textContent = `工作流保存校验失败：${failedNames}。\n更新已经停止，旧版本和原数据均未覆盖。`;
    showToast("保存失败，已停止更新", true);
    return;
  }
  dialogDownload.textContent = "正在下载…";
  const savedLocation = saveReport.backupPath || canvasBackupDirectory;
  dialogNotes.textContent = `已验证保存 ${saveReport.saved.length} 个工作流。${savedLocation ? `\n备份位置：${savedLocation}` : ""}\n\n正在从 GitHub 安全下载新版本，请不要关闭软件。`;
  const result = await window.wandouShell?.startUpdate({
    ...updateInfo,
    saveVerified: true,
    saveVerifiedAt: Date.now(),
    savedWorkflowCount: saveReport.saved.length
  });
  if (!result?.started) {
    updateStarted = false;
    document.body.classList.remove("update-in-progress");
    dialogCancel.disabled = false;
    dialogCancel.textContent = "稍后再说";
    dialogDownload.disabled = false;
    dialogDownload.textContent = "重新更新";
    dialogNotes.textContent = result?.error || "更新失败，请稍后重试。";
  }
});
dialogOverlay.addEventListener("click", (event) => {
  if (!updateStarted && event.target === dialogOverlay) dialogOverlay.hidden = true;
});
closeDialogCancel.addEventListener("click", () => {
  closeAttempt += 1;
  closeInProgress = false;
  closeDialogConfirm.disabled = false;
  closeDialogOverlay.hidden = true;
  window.wandouShell?.cancelClose();
});
closeDialogConfirm.addEventListener("click", saveAllAndClose);
closeDialogOverlay.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !closeDialogCancel.disabled) { event.preventDefault(); closeDialogCancel.click(); return; }
  if (event.key !== 'Tab') return;
  const buttons = [closeDialogCancel, closeDialogForce, closeDialogConfirm].filter(button => !button.disabled);
  if (!buttons.length) return;
  const index = buttons.indexOf(document.activeElement);
  const next = event.shiftKey ? (index <= 0 ? buttons.length - 1 : index - 1) : (index + 1) % buttons.length;
  event.preventDefault(); buttons[next].focus();
});
closeDialogForce.addEventListener('click', async () => {
  if (closeDialogForce.disabled) return;
  closeAttempt += 1;
  closeInProgress = false;
  closeDialogForce.disabled = true;
  try {
    const closed = await window.wandouShell?.forceClose?.();
    if (!closed) closeDialogStatus.textContent = '尚未退出。可继续保存，或等待当前更新、迁移结束后再次关闭。';
  } catch (error) {
    closeDialogStatus.textContent = `退出请求未完成：${error?.message || '请再次点击窗口关闭按钮'}`;
  } finally {
    closeDialogForce.disabled = false;
    closeDialogConfirm.disabled = false;
    closeDialogCancel.disabled = false;
    window.wandouShell?.closeState?.({ requestId: closeRequestId, phase: 'failed' });
  }
});

window.wandouShell?.onOpenTab((payload) => openTab(payload));
window.wandouShell?.onCloseRequested(showCloseDialog);
window.wandouShell?.markReady();
window.wandouShell?.onDownloadResult((payload) => {
  const name = payload?.filename ? `：${payload.filename}` : "";
  showToast(payload?.success ? `下载完成${name}` : `下载失败${name}`, !payload?.success);
});
window.wandouShell?.onUpdateStatus((payload) => {
  dialogNotes.textContent = payload?.message || "正在更新…";
  if (payload?.state === "downloading") { dialogCancel.disabled = false; dialogCancel.textContent = "取消下载"; }
  if (payload?.state === "checking") { dialogCancel.disabled = true; dialogCancel.textContent = "稍后再说"; }
  if (payload?.state === "ready") dialogDownload.textContent = "准备安装…";
  if (payload?.state === "error") {
    updateStarted = false;
    document.body.classList.remove("update-in-progress");
    dialogCancel.disabled = false;
    dialogCancel.textContent = "稍后再说";
    dialogDownload.disabled = false;
    dialogDownload.textContent = "重新更新";
  }
});
window.wandouShell?.onGuestRendererGone((payload) => {
  const tab = [...tabs.values()].find((item) => {
    try { return item.view?.getWebContentsId?.() === payload?.id; } catch (_error) { return false; }
  });
  if (tab) recoverTabView(tab, "页面进程已退出");
});

openTab({ url: homeUrl, title: "首页", pinned: true });
initializeClientState();
setInterval(refreshUpdateInfo, 30 * 60 * 1000);
window.addEventListener("online", () => refreshUpdateInfo({ retries: 1 }));
