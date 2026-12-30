const { app, BrowserWindow, ipcMain, Menu, shell, net, session, dialog, clipboard, ClipboardItem, nativeImage, protocol, webContents, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { pathToFileURL, fileURLToPath } = require("url");
const canvasMediaProtocol = require('./canvas-media-protocol.cjs')({ directory: canvasMediaRootDirectory });
protocol.registerSchemesAsPrivileged(['wandou-media','wandou-speech'].map(scheme=>({scheme,privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}})));
app.on('will-quit', () => { canvasMediaProtocol.dispose(); canvasStandardMedia.dispose(); });
require('./director-ipc.cjs')({app, ipcMain, getAppRoot});

const APP_NAME = "豌豆工作站";
// Do NOT disable proxy globally: the updater needs the system proxy to reach GitHub,
// while directCanvasSession / portalSession / applicationSession explicitly set direct mode.
const PORTABLE_RUNTIME_DIRECTORY = "程序文件";
const TRUSTED_WEB_APPS = new Set(["wandou-video-workbench.netlify.app"]);
const {portalOrigin,online:onlinePortal}=require('./update-v3.cjs');
const registrationLink = 'https://wandouwork.cn/v3/u01.html#register';
const ACCOUNT_REGISTRATION_URL = portalOrigin + '/v3/u01.html#register';
const CANVAS_API_HOSTS = new Set([
  "www.zayapi.top",
  "api.openai.com"
]);
const MAX_DESKTOP_API_RESPONSE_BYTES = 99 * 1024 * 1024;
const MAX_SKILL_INSTRUCTIONS_BYTES = 256 * 1024;
const MAX_CLIPBOARD_IMAGE_BYTES = 64 * 1024 * 1024;

let mainWindow = null;
const accountWindows = new Set();
let allowWindowClose = false;
let closePromptPending = false;
let shellReady = false;
let closeCoordinator = null;
let shutdownFinishing = false;
const { createCloseCoordinator, withTimeout: withCloseTimeout } = require('./close-coordinator.cjs');
let downloadListenerReady = false;
const activeDesktopExports = new Set();
async function trackDesktopExport(task) {
  if (updateInProgress || storageMigrationPreparing || storageOutageHandling) {
    return { success: false, error: '正在更新、迁移或恢复数据，请完成后再导出文件' };
  }
  const token = {};
  activeDesktopExports.add(token);
  try { return await task(); }
  finally { activeDesktopExports.delete(token); }
}
let updateInProgress = false;
let updateDownloadController = null;
let applicationSession = null;
let browserSessionInfo = null;
let applicationStorageReady = false;
let applicationStorageStarting = true;
function getApplicationSession() {
  if (!applicationSession) throw new Error('项目浏览器存储尚未准备好，请等待初始化完成');
  return applicationSession;
}
let installedSkillsCache = { savedAt: 0, items: [] };
const ipcPolicy = require('./ipc-policy.cjs')({ appRoot: getAppRoot, shellFile: path.join(__dirname, 'shell.html'), shellContents: () => mainWindow?.webContents });
const handleDesktop = (channel, handler) => ipcPolicy.handle(ipcMain, channel, handler);
const onDesktop = (channel, handler) => ipcPolicy.on(ipcMain, channel, handler);

// Keep small main-process preferences in the existing profile. Browser-stored
// API settings and workbench data use the verified project browser-session.
// The preview never opens a 2.x profile or inherits its API keys or update channel.
function defaultPreviewBase(){
  try{return require('./preview-root.cjs')({appData:app.getPath('appData')})}
  catch(error){
    dialog.showErrorBox('无法打开项目保存位置',error.code?'请检查保存磁盘的连接和写入权限，原项目未移动。':error.message);
    app.exit(1);
    throw error;
  }
}
const upgrade=require('./upgrade-library.cjs');
const override=process.env.WANDOU_TEST_USER_DATA_DIR;
const dataFile=path.join(path.dirname(process.execPath),'工作站数据位置.json');
const customBase=fs.existsSync(dataFile)?JSON.parse(fs.readFileSync(dataFile,'utf8')).root:null;
const legacyLaunch=path.basename(process.execPath)==='豌豆AI工具.exe' && path.basename(path.dirname(process.execPath))==='程序文件';
const previewBase = override || (legacyLaunch?path.dirname(process.execPath):customBase||defaultPreviewBase());
const upgradePlan=upgrade.plan({app,exe:legacyLaunch&&!override?fs.realpathSync.native(process.execPath):process.execPath,base:previewBase,testRoot:override});
const previewRoot=process.env.WANDOU_SIDE_REVIEW==='1'?path.join(previewBase,'独立试用'):upgradePlan.root;
const previewProfile = path.join(previewRoot, '偏好设置');
fs.mkdirSync(previewProfile, {recursive:true});
app.setPath('userData',previewProfile);
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.exit(0);
app.on('second-instance', () => { if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); } });
let storageMigrationPreparing = false;
let storageOutageHandling = false;
let storageProgressWindow = null;
const storageMediaTokens = new Map();
function reportProjectStorageProgress(state) {
  for (const contents of webContents.getAllWebContents()) {
    if (!contents.isDestroyed() && isTrustedThemePage(contents.getURL())) { try{contents.send('desktop:project-storage-progress',state);}catch(_error){/* A tab can close while progress is broadcast. */} }
  }
  if (storageProgressWindow && !storageProgressWindow.isDestroyed()) {
    const text = state.message + (state.totalBytes ? `\n${Math.round((state.completedBytes || 0)/1048576)} / ${Math.round(state.totalBytes/1048576)} MB` : '');
    storageProgressWindow.webContents.executeJavaScript(`document.querySelector('p').textContent=${JSON.stringify(text)}`).catch(()=>{});
  }
}
const projectInstallRoot = previewRoot;
const openProjectStorage = () => require('./project-storage.cjs')({
  legacyRoot: app.getPath('userData'), installRoot: projectInstallRoot,
  onProgress: reportProjectStorageProgress,
  isBrowserSessionActive: () => Boolean(applicationSession)
});
let projectStorage=openProjectStorage();
const browserSessionStorage = require('./browser-session-storage.cjs')({
  legacyProfileRoot: app.getPath('userData'),
  projectRoot: () => projectStorage.root(),
  assertInactive: async () => {
    if (!primaryInstance || !app.hasSingleInstanceLock() || applicationSession || mainWindow) throw new Error('浏览器存储正在使用，不能迁移或覆盖');
    return true;
  },
  onProgress: state => reportProjectStorageProgress({ phase: 'browser-session', message: '正在核对工作台与浏览器作品存储…', ...state })
});
const canvasMediaFiles = require('./canvas-media-files.cjs');
const canvasStandardMedia = require('./canvas-media-standard-store.cjs')({
  directory: canvasMediaRootDirectory,
  guardWrite: task => withProjectStorage('write', task),
  isBusy: () => Boolean(activeCanvasApiCount || storageMediaTokens.size || storageMigrationPreparing || updateInProgress)
});
const storageMaintenance = require('./storage-maintenance.cjs')({
  projectRoot: () => projectStorage.root(), profileRoot: () => app.getPath('userData'),
  sessionRoot: () => getApplicationSession().storagePath, session: getApplicationSession,
  isBusy: () => Boolean(activeCanvasApiCount || storageMediaTokens.size || storageMigrationPreparing || updateInProgress),
  confirmClear: async directory => {
    const result = await dialog.showMessageBox(mainWindow, { type:'question', title:'清理网络缓存', message:'仅清理可重新下载的浏览器网络缓存？', detail:`位置：${directory}\n项目、原图、备份、API 设置和工作台浏览器存储都会保留。缓存可由重新打开页面恢复。`, buttons:['取消','清理网络缓存'], defaultId:0, cancelId:0, noLink:true });
    return result.response === 1;
  }
});
async function withProjectStorage(kind, task) {
  try { return await projectStorage[kind](task); }
  catch (error) {
    const storageUnavailable=error.code==='PROJECT_STORAGE_UNAVAILABLE';
    if(storageUnavailable&&!storageOutageHandling)void handleProjectStorageOutage(error);
    return { success:false, error:error.message, storageUnavailable };
  }
}
async function handleProjectStorageOutage(error) {
  storageOutageHandling=true;
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.setEnabled(false);
  let message=error.message;
  while(true){
    const choice=await dialog.showMessageBox({type:'error',title:'项目数据盘已断开',message:'项目操作已暂停，原目录中的已保存数据不会被空画布覆盖。',detail:message+'\n重新启动会恢复最近成功保存的版本；当前尚未保存的编辑不会写入项目。',buttons:['重试连接并重新启动','退出'],defaultId:0,cancelId:1,noLink:true});
    if(choice.response!==0){allowWindowClose=true;app.quit();return;}
    try{await projectStorage.checkConnection();allowWindowClose=true;app.relaunch();app.quit();return;}
    catch(nextError){message=nextError.message;}
  }
}

let desktopThemeState = null;
function readDesktopTheme() {
  if (!desktopThemeState) {
    desktopThemeState = { theme: null, revision: 0 };
    try {
      const stored = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "ui-theme.json"), "utf8"));
      if (stored.theme === "light" || stored.theme === "dark") {
        desktopThemeState = { theme: stored.theme, revision: Number.isSafeInteger(stored.revision) && stored.revision > 0 ? stored.revision : 1 };
      }
    } catch (_error) { /* An existing install seeds its old preference from a local page. */ }
  }
  return { ...desktopThemeState };
}

function isTrustedThemePage(url) {
  if (isLocalAppPage(url)) return true;
  try {
    return new URL(url).protocol === "file:"
      && path.resolve(fileURLToPath(url)).toLowerCase() === path.resolve(__dirname, "shell.html").toLowerCase();
  } catch (_error) { return false; }
}

function setDesktopTheme(theme) {
  if (theme !== "light" && theme !== "dark") return;
  const previous = readDesktopTheme();
  if (previous.theme === theme) return;
  desktopThemeState = { theme, revision: previous.revision + 1 };
  const file = path.join(app.getPath("userData"), "ui-theme.json");
  const temporary = `${file}.tmp`;
  try {
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(desktopThemeState), "utf8");
    fs.renameSync(temporary, file);
  } catch (error) {
    console.warn("Unable to persist the desktop theme:", error.message);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    const dark = theme === "dark";
    mainWindow.setBackgroundColor(dark ? "#11131E" : "#F6F7F9");
    mainWindow.setTitleBarOverlay({ color: dark ? "#0B0E18" : "#ffffff", symbolColor: dark ? "#E6E8F0" : "#191B26", height: 40 });
  }
  for (const contents of webContents.getAllWebContents()) {
    if (!contents.isDestroyed() && isTrustedThemePage(contents.getURL())) {
      try { contents.send("desktop:theme-changed", readDesktopTheme()); } catch (_error) { /* A guest may close while broadcasting. */ }
    } else if (portalSession && !contents.isDestroyed() && contents.session === portalSession) {
      applyPortalTheme(contents);
    }
  }
}

function portableInstallContext() {
  const executableDirectory = path.dirname(process.execPath);
  // v1.0.69 起，真正的 Electron 运行文件位于“程序文件”中，外层仅保留
  // 启动器、网页版入口和说明。更新器必须替换外层目录，否则只会更新内部
  // 目录并丢失外层启动器，也无法兼容从旧版升级。
  if (path.basename(executableDirectory).toLowerCase() === PORTABLE_RUNTIME_DIRECTORY.toLowerCase()) {
    return {
      installDirectory: path.dirname(executableDirectory),
      executable: `${APP_NAME}.exe`
    };
  }
  return {
    installDirectory: executableDirectory,
    executable: path.basename(process.execPath)
  };
}

async function hasProtectedPortableData(directory) {
  try {
    const stat = await fs.promises.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return true;
    const real = await fs.promises.realpath(directory);
    if (path.resolve(real).toLowerCase() !== path.resolve(directory).toLowerCase()) return true;
    const children = await fs.promises.readdir(directory, { withFileTypes: true });
    return children.some(entry => entry.isSymbolicLink()
      || ['豌豆AI数据', '.wandou-project-storage.json', '.wandou-migration-manifest.json',
        'canvas-media', 'canvas-backups', 'local-data', 'export-artifacts', 'project-hub-state.json'].includes(entry.name)
      || entry.name.startsWith('.wandou-project-migration-'));
  } catch (_error) { return true; }
}

async function cleanupStalePortableInstallBackups() {
  // Historical backups can contain user files. Preserve them until a separate,
  // reviewed cleanup operation can establish ownership and a recovery path.
}

async function cleanupStalePortableUpdateStages() {
  // Never guess ownership from an old directory name, age, or marker file.
  // Protocol 2 cleans only the private stage created by that updater process.
}

function readClientConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "client-config.json"), "utf8"));
  } catch (_error) {
    return {};
  }
}

function compareVersions(left, right) {
  const a = String(left || "0").split(".").map((part) => Number(part) || 0);
  const b = String(right || "0").split(".").map((part) => Number(part) || 0);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return 1;
    if ((a[index] || 0) < (b[index] || 0)) return -1;
  }
  return 0;
}

function isSafeHttpsUrl(value) {
  try { return new URL(value).protocol === "https:"; } catch (_error) { return false; }
}

function isAllowedCanvasApiUrl(value, method = '') {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port || !CANVAS_API_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    if (parsed.hostname.toLowerCase() !== 'api.openai.com') return true;
    if (parsed.search || parsed.hash) return false;
    const route = parsed.pathname;
    if (route === '/v1/models') return !method || method === 'GET';
    return ['/v1/images/generations', '/v1/images/edits'].includes(route) && (!method || method === 'POST');
  } catch (_error) {
    return false;
  }
}

function isLocalAppPage(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "file:") return false;
    const root = path.resolve(getAppRoot()).toLowerCase();
    const target = path.resolve(fileURLToPath(parsed)).toLowerCase();
    return target === root || target.startsWith(`${root}${path.sep}`);
  } catch (_error) {
    return false;
  }
}

function apiRequestHeaders(input) {
  const allowed = new Set(["accept", "authorization", "content-type"]);
  const headers = {};
  if (!input || typeof input !== "object") return headers;
  for (const [name, value] of Object.entries(input)) {
    const normalized = String(name).toLowerCase();
    if (allowed.has(normalized) && typeof value === "string") headers[normalized] = value;
  }
  return headers;
}

function apiRequestBody(payload) {
  const body = payload?.body;
  if (!body) return undefined;
  if (body.kind === "text") return String(body.value || "");
  if (body.kind !== "form" || !Array.isArray(body.entries)) throw new Error("不支持的 API 请求内容");

  const form = new FormData();
  let totalBytes = 0;
  for (const entry of body.entries) {
    const name = String(entry?.name || "");
    if (!name) continue;
    if (entry.kind === "file") {
      const data = entry.data instanceof ArrayBuffer ? Buffer.from(entry.data) : Buffer.alloc(0);
      totalBytes += data.length;
      if (totalBytes > 64 * 1024 * 1024) throw new Error("上传图片总大小超过 64 MB");
      form.append(name, new Blob([data], { type: String(entry.type || "application/octet-stream") }), String(entry.filename || "image.png"));
    } else {
      form.append(name, String(entry?.value || ""));
    }
  }
  return form;
}

function saveDirectoryConfigPath() {
  return path.join(app.getPath("userData"), "save-directory.json");
}

function readSavedDirectory() {
  try {
    const value = JSON.parse(fs.readFileSync(saveDirectoryConfigPath(), "utf8"));
    const directory = String(value.directory || "").trim();
    return directory && fs.existsSync(directory) && fs.statSync(directory).isDirectory() ? directory : "";
  } catch (_error) {
    return "";
  }
}

function storeSavedDirectory(directory) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(saveDirectoryConfigPath(), JSON.stringify({ directory }, null, 2), "utf8");
}

function safeOutputName(filename) {
  const cleaned = path.basename(String(filename || "output.bin")).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
  return cleaned || "output.bin";
}

function safeOutputFolderName(folderName) {
  const cleaned = path.basename(String(folderName || "")).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/^\.+$/, "").slice(0, 120);
  return cleaned || "";
}

function uniqueOutputPath(directory, filename) {
  const parsed = path.parse(safeOutputName(filename));
  let candidate = path.join(directory, `${parsed.name}${parsed.ext}`);
  for (let index = 2; fs.existsSync(candidate) && index < 1000; index += 1) {
    candidate = path.join(directory, `${parsed.name}-${index}${parsed.ext}`);
  }
  return candidate;
}

function safeCanvasBackupId(value, fallback) {
  const cleaned = String(value || "").replace(/[^0-9A-Za-z_-]/g, "_").slice(0, 100);
  return cleaned || fallback;
}

function canvasBackupRootDirectory() {
  return path.join(projectStorage.root(), "canvas-backups");
}

function canvasMediaRootDirectory() {
  return path.join(projectStorage.root(), "canvas-media");
}

function localDataRootDirectory() {
  return path.join(projectStorage.root(), "local-data");
}

function safeLocalDataPath(value) {
  const normalized = String(value || "").replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (!parts.length || parts.some((part) => part === "." || part === ".." || !/^[0-9A-Za-z._-]{1,180}$/.test(part))) return "";
  const root = path.resolve(localDataRootDirectory());
  const destination = path.resolve(root, ...parts);
  return destination.startsWith(`${root}${path.sep}`) ? destination : "";
}

async function writeLocalData(payload = {}) {
  const destination = safeLocalDataPath(payload.path);
  if (!destination) return { success: false, error: "Invalid local data path" };
  try {
    await fs.promises.mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.${process.pid}-${Date.now()}.tmp`;
    await fs.promises.writeFile(temporary, String(payload.value ?? ""), "utf8");
    await fs.promises.rename(temporary, destination);
    return { success: true, path: destination };
  } catch (error) {
    return { success: false, error: error.message, path: destination };
  }
}

async function readLocalData(payload = {}) {
  const source = safeLocalDataPath(payload.path);
  if (!source) return { success: false, error: "Invalid local data path" };
  try {
    return { success: true, value: await fs.promises.readFile(source, "utf8"), path: source };
  } catch (error) {
    if (error?.code === "ENOENT") return { success: true, missing: true, value: null, path: source };
    return { success: false, error: error.message, path: source };
  }
}

function projectHubStatePath() {
  return path.join(projectStorage.root(), "project-hub-state.json");
}

function exportArtifactPath(id) {
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) throw new Error("Invalid export artifact id");
  return path.join(projectStorage.root(), "export-artifacts", `${id}.bin`);
}

async function writeExportArtifact(payload = {}) {
  let temporary;
  try {
    const destination = exportArtifactPath(payload.id);
    const bytes = Buffer.from(payload.bytes);
    if (!bytes.length || crypto.createHash("sha256").update(bytes).digest("hex") !== payload.id) {
      throw new Error("Export artifact checksum mismatch");
    }
    await fs.promises.mkdir(path.dirname(destination), { recursive:true });
    temporary = `${destination}.${crypto.randomBytes(8).toString("hex")}.tmp`;
    await fs.promises.writeFile(temporary, bytes, { flag:"wx" });
    await fs.promises.rename(temporary, destination);
    return {success:true};
  } catch (error) {
    return {success:false, error:error.message};
  } finally {
    // Only our exact temporary file is removed; completed exports are retained.
    if (temporary) await fs.promises.unlink(temporary).catch(() => {});
  }
}

async function readExportArtifact(payload = {}) {
  try {
    const bytes = await fs.promises.readFile(exportArtifactPath(payload.id));
    if (crypto.createHash("sha256").update(bytes).digest("hex") !== payload.id) throw new Error("导出文件校验失败");
    return {success:true, bytes};
  } catch (error) {
    return {success:false, error:error.code === "ENOENT" ? "本地导出文件不存在，请在原设备中下载或重新生成" : error.message};
  }
}

async function readProjectHubState() {
  try {
    const state = JSON.parse(await fs.promises.readFile(projectHubStatePath(), "utf8"));
    if (!state || !Array.isArray(state.projects)) throw new Error("Invalid project hub state");
    return { success: true, state, path: projectHubStatePath() };
  } catch (error) {
    if (error?.code === "ENOENT") return { success: true, missing: true, state: null, path: projectHubStatePath() };
    return { success: false, error: error.message, path: projectHubStatePath() };
  }
}

async function writeProjectHubState(payload = {}) {
  const state = payload.state;
  if (!state || !Array.isArray(state.projects)) return { success: false, error: "Invalid project hub state" };
  const serialized = JSON.stringify({
    format: "wandou-project-hub",
    version: 1,
    savedAt: Number(state.savedAt) || Date.now(),
    projects: state.projects,
    selectedProjectId: String(state.selectedProjectId || ""),
    activeProjectId: String(state.activeProjectId || "")
  }, null, 2);
  if (Buffer.byteLength(serialized, "utf8") > 4 * 1024 * 1024) {
    return { success: false, error: "项目文件夹清单异常，超过 4 MB" };
  }
  try {
    await fs.promises.mkdir(projectStorage.root(), { recursive: true });
    const destination = projectHubStatePath();
    const temporary = `${destination}.${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.tmp`;
    await fs.promises.writeFile(temporary, serialized, "utf8");
    await fs.promises.rename(temporary, destination).catch(async (error) => {
      if (!fs.existsSync(destination)) throw error;
      await fs.promises.copyFile(temporary, destination);
      await fs.promises.unlink(temporary).catch(() => {});
    });
    return { success: true, path: destination, savedAt: state.savedAt };
  } catch (error) {
    return { success: false, error: error.message, path: projectHubStatePath() };
  }
}

function canvasMediaPath(id) {
  return path.join(canvasMediaRootDirectory(), `${safeCanvasBackupId(id, "invalid-media")}.data`);
}

function skillRoots() {
  const codexRoot = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  return [personalSkillRoot(), path.join(codexRoot, "skills"), path.join(codexRoot, "plugins", "cache")];
}

function personalSkillRoot() {
  return path.join(previewRoot, "skills");
}

function ensurePersonalSkillRoot() {
  const root = personalSkillRoot();
  fs.mkdirSync(root, { recursive: true });
  if (fs.lstatSync(root).isSymbolicLink()) throw new Error("应用 Skill 目录不能使用链接");
  return root;
}

function isPersonalSkillDirectory(instructionPath) {
  const root = path.resolve(personalSkillRoot());
  const directory = path.dirname(path.resolve(instructionPath));
  if (path.dirname(directory) !== root || path.basename(directory).startsWith(".")) return false;
  try {
    return !fs.lstatSync(root).isSymbolicLink() && !fs.lstatSync(directory).isSymbolicLink()
      && fs.lstatSync(path.join(directory, ".wandou-skill.json")).isFile();
  } catch { return false; }
}

function isDrawingSkill(skill) {
  const name = String(skill?.name || "").trim().toLowerCase();
  const exact = new Set(["imagegen", "banner-design", "design", "brand", "prompt-optimizer"]);
  if (exact.has(name)) return true;
  // Existing drawing skills remain available read-only. Only imports made by this preview are removable.
  if (isPersonalSkillDirectory(skill?.instructionPath || "")) return true;
  if (path.dirname(path.dirname(skill?.instructionPath || "")) !== path.resolve(skillRoots()[1])) return false;
  const searchable = `${name} ${skill?.description || ""}`;
  if (/(clone|website|browser|chrome|skyvern|context7|theme|brutalist|apple|fluid glass|codedrobe|security|vetter|ui-styling|ui-ux|design-system)/i.test(searchable)) return false;
  return /(image|photo|visual|design|banner|brand|poster|prompt|illustrat|drawing|绘图|生图|图像|图片|海报|设计|视觉|摄影|修图|提示词|关键词)/i.test(searchable);
}

function skillFrontmatter(markdown, fallbackName) {
  const header = String(markdown || "").match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  const fields = {};
  if (header) {
    for (const line of header[1].split(/\r?\n/)) {
      const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!match) continue;
      fields[match[1]] = match[2].trim().replace(/^(["'])(.*)\1$/, "$2");
    }
  }
  return {
    name: fields.name || fallbackName,
    description: fields.description || "已安装的本地 Skill"
  };
}

function collectInstalledSkills() {
  if (Date.now() - installedSkillsCache.savedAt < 10000 && installedSkillsCache.items.length) {
    return installedSkillsCache.items;
  }
  const found = [];
  const seen = new Set();
  const visit = (directory, depth = 0) => {
    if (depth > 7 || !fs.existsSync(directory)) return;
    let entries = [];
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch (_error) { return; }
    const skillFile = path.join(directory, "SKILL.md");
    if (fs.existsSync(skillFile)) {
      const resolved = path.resolve(skillFile);
      if (!seen.has(resolved)) {
        seen.add(resolved);
        try {
          const stat = fs.lstatSync(resolved);
          if (!stat.isFile() || stat.size > MAX_SKILL_INSTRUCTIONS_BYTES) return;
          const markdown = fs.readFileSync(resolved, "utf8");
          const meta = skillFrontmatter(markdown, path.basename(directory));
          found.push({
            id: crypto.createHash("sha256").update(resolved).digest("hex").slice(0, 20),
            name: meta.name,
            description: meta.description,
            directoryName: path.basename(directory),
            instructionPath: resolved
          });
        } catch (_error) {}
      }
      return;
    }
    entries.filter((entry) => entry.isDirectory()).forEach((entry) => visit(path.join(directory, entry.name), depth + 1));
  };
  skillRoots().forEach((root) => visit(root));
  const items = found.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  installedSkillsCache = { savedAt: Date.now(), items };
  return items;
}

function publicInstalledSkills() {
  const unique = new Map();
  for (const skill of collectInstalledSkills().filter(isDrawingSkill)) {
    const key = String(skill.name || skill.directoryName || "").trim().toLowerCase();
    if (!key || unique.has(key)) continue;
    const personal = isPersonalSkillDirectory(skill.instructionPath);
    unique.set(key, {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      directoryName: skill.directoryName,
      source: personal ? "个人" : "系统",
      canDelete: personal
    });
  }
  return [...unique.values()];
}

function readInstalledSkill(payload = {}) {
  const id = String(payload.id || "");
  const visibleIds = new Set(publicInstalledSkills().map((item) => item.id));
  const skill = visibleIds.has(id) ? collectInstalledSkills().find((item) => item.id === id) : null;
  if (!skill) return { success: false, error: "Skill 不存在或已卸载" };
  try {
    const stat = fs.lstatSync(skill.instructionPath);
    if (!stat.isFile()) return { success: false, error: "Skill 文件已更改，请刷新" };
    if (stat.size > MAX_SKILL_INSTRUCTIONS_BYTES) return { success: false, error: "Skill 规则文件过大" };
    return {
      success: true,
      skill: { id: skill.id, name: skill.name, description: skill.description, directoryName: skill.directoryName },
      instructions: fs.readFileSync(skill.instructionPath, "utf8")
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

function validateSkillDirectory(directory) {
  const source = path.resolve(directory || "");
  const instructions = path.join(source, "SKILL.md");
  if (!source || fs.lstatSync(source).isSymbolicLink() || !fs.existsSync(instructions) || !fs.lstatSync(instructions).isFile()) {
    throw new Error("所选文件夹不是有效 Skill：缺少 SKILL.md");
  }
  let files = 0;
  let bytes = 0;
  const visit = (current, depth = 0) => {
    if (depth > 8) throw new Error("Skill 文件夹层级过深");
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Skill 不能包含符号链接");
      if (entry.isDirectory()) {
        if ([".git", "node_modules"].includes(entry.name)) continue;
        visit(target, depth + 1);
      } else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(target).size;
        if (files > 500 || bytes > 24 * 1024 * 1024) throw new Error("Skill 文件过多或总体积超过 24MB");
      }
    }
  };
  visit(source);
  const markdown = fs.readFileSync(instructions, "utf8");
  if (Buffer.byteLength(markdown, "utf8") > MAX_SKILL_INSTRUCTIONS_BYTES) throw new Error("SKILL.md 超过 256KB");
  return { source, meta: skillFrontmatter(markdown, path.basename(source)) };
}

async function importPersonalSkill() {
  const choice = await dialog.showOpenDialog(mainWindow, {
    title: "选择包含 SKILL.md 的 Skill 文件夹",
    properties: ["openDirectory"]
  });
  if (choice.canceled || !choice.filePaths[0]) return { success: false, canceled: true };
  try {
    const { source, meta } = validateSkillDirectory(choice.filePaths[0]);
    const folderName = path.basename(source).replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]/g, "-").replace(/-+/g, "-").slice(0, 64);
    if (!folderName || folderName.startsWith(".") || folderName.endsWith(".")) throw new Error("Skill 文件夹名称无效");
    const destination = path.join(ensurePersonalSkillRoot(), folderName);
    const relative = path.relative(source, destination);
    if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative)) {
      throw new Error("不能将目录导入其自身");
    }
    const existing = publicInstalledSkills().find(s => s.name.trim().toLowerCase() === meta.name.trim().toLowerCase());
    const updating = existing?.canDelete === true && existing.directoryName === folderName;
    const owned = () => isPersonalSkillDirectory(path.join(destination, "SKILL.md"));
    if (updating && owned()) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type:"question", title:"更新本地 Skill", buttons:["取消","更新副本"], defaultId:0, cancelId:0,
        message:"确定更新当前正式版的「" + meta.name + "」？",
        detail:"将使用所选文件夹替换正式版中的旧副本。更新成功后旧副本移至回收站，原始文件夹不受影响。"
      });
      if (response !== 1) return {success:false,canceled:true};
      if (!owned()) throw new Error("原副本已更改，请重新打开列表");
    } else if (existing || fs.existsSync(destination)) {
      throw new Error("已有同名 Skill，不能覆盖其他目录的文件");
    }
    // Keep staging outside the scanned folders. A failed swap restores the previous directory.
    const staging = fs.mkdtempSync(path.join(previewRoot,".skill-import-"));
    const next = path.join(staging,"new"), previous = path.join(staging,"old");
    let changed = false, imported;
    try {
      fs.cpSync(source, next, {
        recursive:true, force:false, errorOnExist:true,
        filter: entry => ![".git","node_modules",".wandou-skill.json"].includes(path.basename(entry))
      });
      validateSkillDirectory(next);
      fs.writeFileSync(path.join(next, ".wandou-skill.json"), JSON.stringify({ importedAt: Date.now(), name: meta.name }), "utf8");
      if (updating) fs.renameSync(destination, previous);
      fs.renameSync(next, destination);
      changed = true;
      installedSkillsCache = { savedAt: 0, items: [] };
      imported = publicInstalledSkills().find(item => item.canDelete && item.directoryName===folderName);
      if (!imported) throw new Error("导入后未识别到该 Skill，已撤回本次副本");
    } catch (error) {
      installedSkillsCache = { savedAt:0, items:[] };
      if (changed) fs.renameSync(destination,next);
      if (fs.existsSync(previous)) fs.renameSync(previous,destination);
      fs.rmSync(staging,{recursive:true,force:true});
      throw error;
    }
    try {
      if (updating) await shell.trashItem(previous);
      fs.rmdirSync(staging);
    } catch {
      return {success:true,skill:imported,updated:updating,warning:"更新已完成，原副本仍保留在应用数据目录"};
    }
    return { success: true, skill: imported, updated:updating };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function deletePersonalSkill(payload = {}) {
  const id = String(payload.id || "");
  const skill = collectInstalledSkills().find((item) => item.id === id);
  if (!skill || !isDrawingSkill(skill)) return { success: false, error: "Skill 不存在或已隐藏" };
  if (!isPersonalSkillDirectory(skill.instructionPath)) return { success: false, error: "系统 Skill 不能删除" };
  try {
    await shell.trashItem(path.dirname(skill.instructionPath));
    installedSkillsCache = { savedAt: 0, items: [] };
    return { success: true, movedToTrash: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function openPersonalSkillDirectory() {
  try {
    const directory = ensurePersonalSkillRoot();
    const error = await shell.openPath(directory);
    return error ? { success: false, error } : { success: true, directory };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function hasCanvasMedia(payload = {}) {
  if (!canvasMediaFiles.validId(payload.id)) return { success: false, exists: false, error: 'Invalid media id' };
  const result = await canvasStandardMedia.read(payload.id);
  return { success: result.success || Boolean(result.missing), exists: Boolean(result.success), error: result.error };
}

async function writeCanvasMedia(payload = {}) {
  const id = payload.id;
  const value = typeof payload.value === "string" ? payload.value : "";
  if (!canvasMediaFiles.validId(id) || !value.startsWith("data:")) return { success: false, error: "Invalid canvas media" };
  if (id.startsWith('sha256-') && canvasMediaStorageId(value) !== id) return { success: false, error: '图片内容校验失败' };
  try {
    const destination = canvasMediaPath(id);
    await fs.promises.mkdir(canvasMediaRootDirectory(), { recursive: true });
    await canvasMediaFiles.realDirectory(canvasMediaRootDirectory());
    const published = await canvasMediaFiles.writeLegacy(canvasMediaRootDirectory(), id, value);
    const standardization = await canvasStandardMedia.ensure(id);
    // The exact compatibility copy is durable before acknowledging the reference.
    // A secondary format/space failure must never discard a generated result.
    return { success: true, path: standardization.success ? standardization.path : destination, deduplicated: !published.created, repaired: Boolean(published.repaired), storageFormat: standardization.success ? 'image-file' : 'data-url', standardization };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function readCanvasMedia(payload = {}) {
  return canvasStandardMedia.read(payload.id);
}

function canvasBackupDirectory(folderId, projectId) {
  return path.join(
    canvasBackupRootDirectory(),
    safeCanvasBackupId(folderId, "default-folder"),
    safeCanvasBackupId(projectId, "default-project")
  );
}

function canvasBackupFingerprint(state) {
  return require('./canvas-backup-guard.cjs').fingerprint(state);
}

const folderProjects = require('./folder-projects.cjs')(
  () => projectStorage.root(), readProjectHubState, async (directory, row, payload) => {
    const {folderId,projectId} = row;
    const savedAt = Date.now();
    const state = await compactEmbeddedCanvasMedia({
      nodes:payload.canvas.nodes, links:payload.canvas.links, nodeId:payload.canvas.nodeId,
      view:payload.canvas.view, folderId, projectId, savedAt, intentionalResetAt:savedAt
    });
    const destination = path.join(directory, '画布', folderId, projectId);
    await fs.promises.mkdir(destination,{recursive:true});
    await fs.promises.writeFile(path.join(destination, savedAt+'-'+crypto.randomBytes(4).toString('hex')+'.json'),
      JSON.stringify({format:'wandou-canvas-backup',version:1,folderId,projectId,savedAt,state}),{flag:'wx'});
    return state.nodes;
  }, {
    writeShortcut: process.platform==='win32' ? (file,details)=>shell.writeShortcutLink(file,'create',details) : null,
    guardWrite: fn=>projectStorage.write(fn)
  }
);

function containsEmbeddedCanvasMedia(value) {
  if (typeof value === "string") return value.startsWith("data:") && value.length > 1200000;
  if (Array.isArray(value)) return value.some(containsEmbeddedCanvasMedia);
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some(containsEmbeddedCanvasMedia);
}

function embeddedCanvasMediaPath(value, currentPath = "state") {
  if (typeof value === "string") {
    return value.startsWith("data:") && value.length > 1200000 ? currentPath : "";
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = embeddedCanvasMediaPath(value[index], `${currentPath}[${index}]`);
      if (found) return found;
    }
    return "";
  }
  if (!value || typeof value !== "object") return "";
  for (const [key, nested] of Object.entries(value)) {
    const found = embeddedCanvasMediaPath(nested, `${currentPath}.${key}`);
    if (found) return found;
  }
  return "";
}

function canvasMediaStorageId(value) {
  return `sha256-${crypto.createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

async function compactEmbeddedCanvasMedia(value, currentPath = "state", writes = new Map()) {
  if (typeof value === "string") {
    if (!value.startsWith("data:") || value.length <= 1200000) return value;
    const id = canvasMediaStorageId(value);
    if (!writes.has(id)) writes.set(id, writeCanvasMedia({ id, value }));
    const result = await writes.get(id);
    if (!result?.success) {
      throw new Error(`图片独立存储失败：${currentPath}${result?.error ? `（${result.error}）` : ""}`);
    }
    return `indexed-media:${id}`;
  }
  if (Array.isArray(value)) {
    const compact = [];
    for (let index = 0; index < value.length; index += 1) {
      compact.push(await compactEmbeddedCanvasMedia(value[index], `${currentPath}[${index}]`, writes));
    }
    return compact;
  }
  if (!value || typeof value !== "object") return value;
  const compact = {};
  for (const [key, nested] of Object.entries(value)) {
    compact[key] = await compactEmbeddedCanvasMedia(nested, `${currentPath}.${key}`, writes);
  }
  return compact;
}

async function writeCanvasBackup(payload = {}) {
  let state = payload.state;
  if (!state || !Array.isArray(state.nodes)) return { success: false, error: "Invalid canvas state" };
  const folderId = safeCanvasBackupId(payload.folderId, "default-folder");
  const projectId = safeCanvasBackupId(payload.projectId, "default-project");
  try {
    require('./canvas-backup-reader.cjs').validateEnvelope(
      { format: 'wandou-canvas-backup', version: 1, folderId, projectId, state },
      { folderId, projectId }, '1-00000000.json');
  } catch (error) {
    return { success: false, error: error.message, code: error.code };
  }
  try {
    // IPC already supplies a private snapshot. Most saves contain references
    // only, so avoid cloning the entire graph through a Promise per field.
    if (containsEmbeddedCanvasMedia(state)) {
      state = await compactEmbeddedCanvasMedia(state);
      if (containsEmbeddedCanvasMedia(state)) {
        const field = embeddedCanvasMediaPath(state);
        return { success: false, error: `图片仍未完成独立存储${field ? `：${field}` : ""}` };
      }
    }
  } catch (error) {
    return { success: false, error: error.message || "图片独立存储失败" };
  }
  try {
    const directory = await folderProjects.resolve(folderId,projectId) || canvasBackupDirectory(folderId, projectId);
    await fs.promises.mkdir(directory, { recursive: true });
    if ((await fs.promises.realpath(directory)).toLowerCase() !== path.resolve(directory).toLowerCase()) throw Error('项目路径已改变');
    const fingerprint = canvasBackupFingerprint(state);
    const fingerprintPath = path.join(directory, ".latest-backup.json");
    const latest = await latestCanvasBackupForGuard({ folderId, projectId });
    if (latest?.fingerprint === fingerprint) {
      folderProjects.indexImages(folderId,projectId,state.nodes);
      return { success: true, path: latest.path, savedAt: latest.savedAt, fingerprint, deduplicated: true };
    }
    // Renderer clocks can move backwards or repeat a millisecond. The committed
    // state and filename share a strictly increasing project revision timestamp,
    // including when an older application left a snapshot dated in the future.
    const savedAt = Math.max(Date.now(), Number(latest?.savedAt || 0) + 1);
    if (!Number.isSafeInteger(savedAt)) throw new Error("备份时间记录无效，已保留现有项目，请导出项目备份后重试");
    state = { ...state, savedAt };
    const serialized = JSON.stringify({ format: "wandou-canvas-backup", version: 1, folderId, projectId, savedAt, state });
    const suffix = crypto.randomBytes(4).toString("hex");
    const destination = path.join(directory, `${savedAt}-${suffix}.json`);
    const temporary = `${destination}.tmp`;
    const snapshotFile = await fs.promises.open(temporary, 'wx');
    try { await snapshotFile.writeFile(serialized, 'utf8'); await snapshotFile.sync(); }
    finally { await snapshotFile.close(); }
    await fs.promises.rename(temporary, destination);
    folderProjects.indexImages(folderId,projectId,state.nodes);
    const fingerprintTemporary = `${fingerprintPath}.${suffix}.tmp`;
    // The snapshot is already durable. Failure to update this optional hint or
    // prune old files must not report a failed commit and leave the guard stale.
    try {
      await fs.promises.writeFile(fingerprintTemporary, JSON.stringify({ fingerprint, path: destination, savedAt }), "utf8");
      await fs.promises.rename(fingerprintTemporary, fingerprintPath);
    } catch (_error) { await fs.promises.unlink(fingerprintTemporary).catch(() => {}); }
    try {
      const snapshots = (await fs.promises.readdir(directory, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && /^\d+-[0-9a-f]+\.json$/i.test(entry.name))
        .map((entry) => entry.name)
        .sort((left, right) => Number(right.split("-")[0]) - Number(left.split("-")[0]));
      for (const name of snapshots.slice(12)) {
        if (await require('./canvas-backup-reader.cjs').canPrune(directory, name)) {
          await fs.promises.unlink(path.join(directory, name)).catch(() => {});
        }
      }
    } catch (_error) { /* Keep older snapshots when cleanup is unavailable. */ }
    return { success: true, path: destination, savedAt, fingerprint };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function readCanvasBackupDirectory(directory, stateLimit = 3) {
  return require('./canvas-backup-reader.cjs').readDirectory(directory, stateLimit);
}

async function readCanvasBackups(payload = {}) {
  const folderId = safeCanvasBackupId(payload.folderId, "default-folder");
  try {
    if (payload.allProjects && payload.metadataOnly === true) {
      const catalog = await require('./canvas-backup-reader.cjs').readCatalog(path.join(canvasBackupRootDirectory(), folderId));
      return { success: !catalog.blocked, metadataOnly: true, ...catalog, states: [], projectStates: [], skippedLarge: 0,
        ...(catalog.blocked ? { code: 'BACKUP_EXISTING_UNREADABLE', error: '项目目录无法安全读取，已保留原文件，请检查存储后重试。' } : {}) };
    }
    if (payload.allProjects) {
      const folderDirectory = path.join(canvasBackupRootDirectory(), folderId);
      const projectDirectories = (await fs.promises.readdir(folderDirectory, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory());
      const states = [];
      const projectStates = [];
      const issues = [];
      let skippedLarge = 0;
      for (const entry of projectDirectories) {
        let result;
        try { result = await readCanvasBackupDirectory(path.join(folderDirectory, entry.name), 1); }
        catch (error) { result = { states: [], skippedLarge: 0, blocked: true,
          issues: [{ code: error.code || 'BACKUP_READ_FAILED' }] }; }
        if (result.issues.length) issues.push({ projectId: entry.name, blocked: result.blocked, snapshots: result.issues });
        states.push(...result.states);
        if (result.states.length) {
          projectStates.push({ projectId: entry.name, states: result.states });
        }
        skippedLarge += result.skippedLarge;
      }
      states.sort((left, right) => Number(right?.savedAt || 0) - Number(left?.savedAt || 0));
      projectStates.sort((left, right) =>
        Number(right.states[0]?.savedAt || 0) - Number(left.states[0]?.savedAt || 0)
      );
      const blocked = !states.length && issues.some(issue => issue.blocked);
      return { success: !blocked, states, projectStates, skippedLarge, issues,
        partial: issues.length > 0,
        ...(blocked ? { code: 'BACKUP_EXISTING_UNREADABLE', error: '项目备份无法安全读取，已保留原文件，请检查存储或从备份副本恢复。' } : {}) };
    }
    const projectId = safeCanvasBackupId(payload.projectId, "default-project");
    const named = await folderProjects.resolve(folderId,projectId);
    let result = named && await readCanvasBackupDirectory(named,3);
    if (!result || (!result.candidateCount && !result.blocked)) result = await readCanvasBackupDirectory(canvasBackupDirectory(folderId, projectId), 3);
    return { success: !result.blocked, ...result,
      ...(result.blocked ? { code: 'BACKUP_EXISTING_UNREADABLE', error: '项目备份无法安全读取，已保留原文件，请检查存储或从备份副本恢复。' } : {}) };
  } catch (error) {
    if (payload.allProjects && payload.metadataOnly === true) {
      return { success: error.code === 'ENOENT', metadataOnly: true, projects: [], states: [], projectStates: [], skippedLarge: 0,
        issues: error.code === 'ENOENT' ? [] : [{ code: error.code || 'BACKUP_READ_FAILED' }],
        ...(error.code === 'ENOENT' ? {} : { error: error.message, code: error.code || 'BACKUP_READ_FAILED' }) };
    }
    if (error.code === "ENOENT") return { success: true, states: [], skippedLarge: 0 };
    return { success: false, states: [], skippedLarge: 0, error: error.message };
  }
}

async function latestCanvasBackupForGuard(payload) {
  const reader = require('./canvas-backup-reader.cjs');
  const named = await folderProjects.resolve(payload.folderId,payload.projectId);
  const record = (named && await reader.latest(named)) || await reader.latest(canvasBackupDirectory(payload.folderId, payload.projectId));
  return record ? { path: record.path, savedAt: record.savedAt, fingerprint: canvasBackupFingerprint(record.state) } : null;
}

let updateDirectSession = null;
let updateProxySession = null;
let preferredUpdateRoute = 'direct';
async function getUpdateSessionByRoute(route) {
  if (route === 'direct') {
    if (!updateDirectSession) {
      updateDirectSession = session.fromPartition('wandou-v3-updater-direct', { cache: false });
      try { await updateDirectSession.setProxy({ mode: 'direct' }); } catch {}
    }
    return updateDirectSession;
  }
  if (!updateProxySession) {
    updateProxySession = session.fromPartition('wandou-v3-updater-proxy', { cache: false });
    try { await updateProxySession.setProxy({ mode: 'system' }); } catch {}
  }
  return updateProxySession;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const routes = preferredUpdateRoute === 'system' ? ['system', 'direct'] : ['direct', 'system'];
  const policy = require('./update-policy.cjs')(readClientConfig());
  const transport = require('./update-transport.cjs');
  let lastError;
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    try {
      const s = await getUpdateSessionByRoute(route);
      // Fast probe timeout on first route so fallback to proxy happens quickly instead of stalling 2 minutes
      const tryTimeout = i === 0 ? Math.min(timeoutMs, 8000) : timeoutMs;
      const res = await transport({ net, session: s, policy })(url, options, tryTimeout);
      preferredUpdateRoute = route;
      return res;
    } catch (err) {
      if (options.signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw lastError;
}

function normalizeUpdateInfo(release, currentVersion, assetName, checksumAssetName) {
  const latestVersion = String(release.tag_name || release.version || "").trim().replace(/^v/i, "");
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const packageAsset = assets.find((asset) => asset?.name === assetName);
  const checksumAsset = assets.find((asset) => asset?.name === checksumAssetName);
  const downloadUrl = String(packageAsset?.browser_download_url || release.downloadUrl || "").trim();
  const checksumUrl = String(checksumAsset?.browser_download_url || release.checksumUrl || "").trim();
  if (!latestVersion || !isSafeHttpsUrl(downloadUrl) || !isSafeHttpsUrl(checksumUrl)) {
    throw new Error("最新发布缺少版本号、更新包或 SHA256 校验文件");
  }
  return {
    available: compareVersions(latestVersion, currentVersion) > 0,
    configured: true,
    currentVersion,
    latestVersion,
    downloadUrl,
    checksumUrl,
    packageApiUrl: String(packageAsset?.url || "").trim(),
    checksumApiUrl: String(checksumAsset?.url || "").trim(),
    assetName,
    error: "",
    notes: String(release.body || release.notes || "新版本已经准备好，建议更新后继续使用。")
  };
}

const updateCacheDir = () => path.join(previewRoot, '更新缓存');
let updateTransfer = null;
let verifiedCache = null;
let cleanupQueue = Promise.resolve();

async function cacheDirectoryExists() {
  const info = await fs.promises.lstat(updateCacheDir()).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (info && (!info.isDirectory() || info.isSymbolicLink())) throw Error('更新缓存目录不可用');
  return Boolean(info);
}

async function cleanupStaleUpdateCaches(keepVersion = '', keepSha = '', patchSha = '') {
  try {
    const dir = updateCacheDir();
    if (await cacheDirectoryExists()) {
      const curVer = app.getVersion();
      for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
        // Never remove unrelated files, directories or links in this location.
        if (!entry.isFile()) continue;
        const patch = /^wandou-studio-(\d+\.\d+\.\d+)\.zip\.wdp(?:\.partial-([a-f0-9]{64})(?:\.json)?)?$/.exec(entry.name);
        if (patch) {
          if (patch[1]!==keepVersion || !patchSha || patch[2]!==patchSha)
            await fs.promises.unlink(path.join(dir, entry.name)).catch(()=>{});
          continue;
        }
        if (/^wandou-studio-\d+\.\d+\.\d+\.zip\.staging-[a-f0-9-]{36}$/.test(entry.name)) {
          await fs.promises.unlink(path.join(dir, entry.name)).catch(()=>{});
          continue;
        }
        const match = /^wandou-studio-(\d+\.\d+\.\d+)\.zip(?:\.partial(?:-([a-f0-9]{16}|[a-f0-9]{64})(?:\.json)?)?|\.sha256)?$/i.exec(entry.name);
        if (!match) continue;
        if (match[1] === keepVersion && compareVersions(keepVersion, curVer) > 0 &&
            (entry.name.endsWith('.zip') || match[2] === keepSha)) continue;
        await fs.promises.unlink(path.join(dir, entry.name)).catch(() => {});
      }
      if (!keepVersion) await fs.promises.rmdir(dir).catch(() => {});
    }
  } catch {}
  // Program backups belong to StudioUpdate's post-launch acknowledgement,
  // never to an update check or an in-progress download.
}

function queueCacheCleanup(version, sha, patchSha) {
  cleanupQueue = cleanupQueue.then(() => cleanupStaleUpdateCaches(version, sha, patchSha));
  return cleanupQueue;
}

async function getVerifiedCachedUpdate(version, sha) {
  if (!version || !sha || !await cacheDirectoryExists()) return '';
  const file = path.join(updateCacheDir(), 'wandou-studio-' + version + '.zip');
  const stat = await fs.promises.lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!stat) return '';
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error('更新缓存文件不可用');
  const stamp = [file, sha, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('|');
  if (verifiedCache?.stamp === stamp) return verifiedCache.promise;
  // Startup, the home page and the settings panel can check concurrently.
  // Read the whole cold ZIP only once, with a fresh hash for changed files.
  const promise = require('./update-download.cjs').sha256(file).then(actual => actual === sha ? file : '');
  verifiedCache = { stamp, promise };
  try { return await promise; }
  catch (error) {
    if (verifiedCache?.promise === promise) verifiedCache = null;
    throw error;
  }
}

function attachManualDownload(task) {
  task.manual = true;
  updateDownloadController = task.controller;
  sendUpdateStatus('正在下载新版本，可随时取消下载。', 'downloading', task.progress);
}

async function stopUpdateTransfer() {
  if (!updateTransfer) return;
  updateTransfer.controller.abort();
  await updateTransfer.promise.catch(() => {});
}

// Never modify running files. Rebuild the official ZIP in the cache and keep
// the existing save, checksum, backup, installer and rollback path intact.
async function tryStudioDelta(meta, task, destination) {
  const patch = meta.delta, signal = task.controller.signal;
  if (!patch || patch.from!==app.getVersion()) return false;
  const patchFile=destination+'.wdp';
  let downloaded=false;
  try {
    const baseDir=await fs.promises.realpath(path.dirname(process.execPath));
    const exeName=path.basename(process.execPath);
    const result=await downloadFileWithFallback(patch.url,patchFile,'',patch.sha256,signal,task,patch.bytes);
    downloaded=true;
    if (result.bytes!==patch.bytes) throw Error('差异包大小与清单不符');
    signal.throwIfAborted();
    task.progress={};
    if (task.manual) sendUpdateStatus('正在合并更新并校验文件，可随时取消。','downloading');
    await require('./update-delta.cjs').reconstruct({baseDir,exeName,patchFile,patchSha256:patch.sha256,
      sourceVersion:patch.from,targetVersion:meta.latestVersion,zipSha256:meta.sha256,destination,signal});
    return true;
  } catch(error) {
    signal.throwIfAborted();
    // Retain a resumable part on a temporary outage. Never turn a cancellation,
    // full disk or destination conflict into another large transfer.
    if (['ENOSPC','EEXIST','EACCES','EDQUOT'].includes(error.code) ||
        (error.name==='TransferError' && task.progress?.bytes>0 && task.persistPartial)) throw error;
    task.progress={};
    if (task.manual) sendUpdateStatus('差异更新不可用，正在下载完整更新包。','downloading');
    return false;
  } finally {
    if (downloaded) await fs.promises.unlink(patchFile).catch(()=>{});
  }
}

// Exactly one writer for the cache. A click takes over the active package,
// including its cancellation signal. Only the manual caller can start installation.
function studioTransfer(meta, packagePath = '') {
  const { latestVersion: version, sha256: sha } = meta;
  const current = updateTransfer;
  if (current && current.version === version && current.sha === sha && !current.controller.signal.aborted) {
    if (packagePath) {
      current.packagePath = packagePath;
      attachManualDownload(current);
    }
    return current.promise;
  }
  const previous = stopUpdateTransfer();
  const task = { version, sha, controller: new AbortController(), manual: Boolean(packagePath), packagePath, progress: {} };
  updateTransfer = task;
  const signal = task.controller.signal;
  task.promise = (async () => {
    await previous;
    signal.throwIfAborted();
    await queueCacheCleanup(version, sha, meta.delta?.sha256);
    signal.throwIfAborted();
    let destination;
    try {
      const cached = await getVerifiedCachedUpdate(version, sha);
      if (cached) return cached;
      const dir = updateCacheDir();
      await fs.promises.mkdir(dir, { recursive: true });
      await cacheDirectoryExists();
      await fs.promises.access(dir, fs.constants.W_OK);
      destination = path.join(dir, 'wandou-studio-' + version + '.zip');
      await fs.promises.unlink(destination).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      task.persistPartial = true;
    } catch (error) {
      // A read-only cache cannot prevent a manual download to an independent
      // staging directory. Never fall back after package bytes were requested.
      if (!task.packagePath) throw error;
      destination = task.packagePath;
    }
    if (packagePath || !task.persistPartial) {
      if (!meta.delta) {
        sendUpdateStatus('正在获取更新校验文件…');
        if (await fetchUpdateChecksum(meta, task.packagePath+'.sha256') !== sha) throw Error('下载校验与正式清单不符，更新已停止');
      }
      attachManualDownload(task);
    }
    signal.throwIfAborted();
    if (meta.delta && await tryStudioDelta(meta, task, destination)) return destination;
    signal.throwIfAborted();
    await downloadFileWithFallback(meta.downloadUrl, destination, meta.packageApiUrl, sha, signal, task);
    // The downloader verifies the on-disk file before publishing. Installation
    // separately hashes the copied ZIP before starting the updater.
    return destination;
  })().then(file => {
    if (signal.aborted) throw Error('更新下载已取消，原程序未被替换');
    if (!task.manual && !updateInProgress) {
      sendUpdateStatus('新版本 v' + version + ' 已在后台下载完成，可随时点击安装。', 'cached', {readyVersion:version});
    }
    return file;
  }).finally(() => {
    if (updateTransfer === task) updateTransfer = null;
  });
  return task.promise;
}

async function checkForUpdates() {
  const currentVersion=app.getVersion();
  if (!currentVersion.startsWith("2.")) {
    const info = await require('./update-v3.cjs').check({currentVersion,config:readClientConfig(),fetchManifest:fetchWithTimeout});
    if (app.isPackaged && !updateInProgress && info?.available && info.installable && info.sha256) {
      try {
        const meta = require('./update-v3.cjs').release(readClientConfig(), info);
        const ready = !updateTransfer && await getVerifiedCachedUpdate(meta.latestVersion, meta.sha256);
        if (ready) info.ready = true;
        else if (!updateInProgress) void studioTransfer(meta).catch(() => {});
      } catch { /* A cache error must not prevent discovery of an update. */ }
    } else if (!updateInProgress && info && !info.available && !info.error) {
      await stopUpdateTransfer();
      if (!updateInProgress && !updateTransfer) void queueCacheCleanup('', '');
    }
    void getHotUpdater().checkAndStage();
    return info;
  }
  const channel = require('./safe-update-channel.cjs');
  return channel.check({config:readClientConfig(),currentVersion:app.getVersion(),fetchJson:async(url,options={})=>{
    const response=await fetchWithTimeout(url,{cache:'no-store',headers:{'User-Agent':'WandouAI-Desktop-Updater','X-GitHub-Api-Version':'2022-11-28',Accept:options.asset?'application/octet-stream':'application/vnd.github+json'}});
    return channel.readJson(response);
  }});
}

async function downloadFile(url, destination) {
  const response = await getApplicationSession().fetch(url, {
    cache: "no-store",
    headers: { "User-Agent": "WandouAI-Desktop-Updater" }
  });
  if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.promises.writeFile(destination, buffer);
}

async function fetchUpdateChecksum(info, destination) {
  await downloadFileWithFallback(info.checksumUrl, destination, info.checksumApiUrl);
  return require('./update-download.cjs').checksum(await fs.promises.readFile(destination, 'utf8'), info.assetName);
}

async function downloadFileWithFallback(url, destination, fallbackUrl = '', expectedSha256 = '', signal = null, task = null, maxBytes=1024*1024*1024) {
  const sources = [...new Set([url,fallbackUrl].filter(isSafeHttpsUrl))];
  let lastError = Error('更新下载地址无效');
  for(const source of sources) {
    try {
      if (expectedSha256) {
        let lastProgressAt=0,lastAttempt=0;
        return await require('./update-resume.cjs').download({url:source,destination,expectedSha256,signal,
          maxBytes,
          persistPartial: task?.persistPartial === true,
          onProgress:progress=>{
            if (task) {
              task.progress = progress;
              if (!task.manual || signal.aborted) return;
            }
            const now=Date.now();
            if (now-lastProgressAt<1200 && progress.attempt===lastAttempt && progress.bytes!==progress.total) return;
            lastProgressAt=now;lastAttempt=progress.attempt;
            const received=(progress.bytes/1048576).toFixed(1),total=progress.total?` / ${(progress.total/1048576).toFixed(1)}`:'';
            try { sendUpdateStatus(`已下载 ${received}${total} MB${progress.attempt>1?'（继续下载）':''}`, 'downloading',progress); } catch { /* Status display must not cancel a valid download. */ }
          },
          fetchResponse:(target,request)=>fetchWithTimeout(target,{cache:'no-store',headers:{Accept:'application/octet-stream','User-Agent':'WandouAI-Desktop-Updater'},signal:request.signal,
            ...(request.start === null ? {} : {rangeStart:request.start,ifRange:request.etag})},120000)});
      }
      return await require('./update-download.cjs').download({url:source,destination,
        maxBytes:destination.endsWith('.sha256')?65536:1024*1024*1024,
        fetchResponse:target=>fetchWithTimeout(target,{cache:'no-store',headers:{Accept:'application/octet-stream','User-Agent':'WandouAI-Desktop-Updater'}},120000)});
    } catch(error) {if(signal?.aborted) throw Error('更新下载已取消，原程序未被替换');lastError=error;}
  }
  throw lastError;
}

function sendUpdateStatus(message, state = "working", progress = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("desktop:update-status", { message, state, bytes:progress.bytes, total:progress.total, readyVersion:progress.readyVersion });
}

async function startPortableUpdate(updateInfo) {
  const studio = app.getVersion().startsWith("3.");
  if (storageMigrationPreparing || storageOutageHandling || closePromptPending || shutdownFinishing)
    return {started:false,error:'请完成保存或恢复存储连接后再更新。'};
  if (updateInProgress) return { started: false, error: "更新正在进行中" };
  if (!app.isPackaged) return { started: false, error: "开发模式不执行覆盖更新" };
  updateInProgress = true;
  let handoffReadyPath = '';
  let workDir, packagePath;
  try {
    // The renderer may request a version, but can never supply install URLs or
    // manufacture a save receipt. Both are obtained again inside this process.
    const requestedVersion = updateInfo?.latestVersion;
    updateInfo = await checkForUpdates();
    if (!updateInfo.available || updateInfo.manualRequired || (studio ? !updateInfo.installable : updateInfo.updaterProtocol !== 2) || (requestedVersion && requestedVersion !== updateInfo.latestVersion)) throw Error('版本信息已变化或没有新版本，请重新检查更新');
    updateInfo = studio ? require('./update-v3.cjs').release(readClientConfig(),updateInfo)
      : require('./update-policy.cjs')(readClientConfig()).metadata(updateInfo);
    await verifyWorkflowsForUpdate();
    workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "wandou-ai-update-"));
    packagePath = path.join(workDir, updateInfo.assetName || "wandou-ai-tools-windows-x64.zip");
    const checksumPath = `${packagePath}.sha256`;
    let expected = studio && updateInfo.sha256 ? updateInfo.sha256 : '';
    if (expected) {
      const staged = await studioTransfer(updateInfo, packagePath);
      if (updateDownloadController?.signal.aborted) throw Error('更新下载已取消，原程序未被替换');
      if (updateInfo.delta) {
        sendUpdateStatus('正在核对正式发布文件…','checking');
        if (await fetchUpdateChecksum(updateInfo,checksumPath)!==expected) throw Error('发布文件与正式清单不符，已停止安装');
        if (updateDownloadController?.signal.aborted) throw Error('更新下载已取消，原程序未被替换');
      }
      updateDownloadController = null;
      sendUpdateStatus("正在校验更新文件…", "checking");
      if (staged !== packagePath) await fs.promises.copyFile(staged, packagePath, fs.constants.COPYFILE_EXCL);
    } else {
      if (studio) await stopUpdateTransfer();
      sendUpdateStatus("正在获取更新校验文件…");
      expected = await fetchUpdateChecksum(updateInfo, checksumPath);
      updateDownloadController = new AbortController();
      const downloadSignal = updateDownloadController.signal;
      sendUpdateStatus("正在下载新版本，可随时取消下载。", "downloading");
      await downloadFileWithFallback(updateInfo.downloadUrl, packagePath, updateInfo.packageApiUrl, expected, downloadSignal);
      if (downloadSignal.aborted) throw Error('更新下载已取消，原程序未被替换');
      updateDownloadController = null;
      sendUpdateStatus("正在校验更新文件…", "checking");
    }
    const actual = await require('./update-download.cjs').sha256(packagePath);
    if (!expected || actual !== expected) throw new Error("更新文件校验失败，已停止安装");
    // Downloads can take minutes; a new job may have started meanwhile.
    await verifyWorkflowsForUpdate();

    const sourceUpdater = path.join(process.resourcesPath, studio ? 'wandou-update.exe' : 'portable-updater.exe');
    const updaterPath = path.join(workDir, "portable-updater.exe");
    const readyPath = path.join(workDir, "updater-ready.txt");
    handoffReadyPath = readyPath;
    await fs.promises.copyFile(sourceUpdater, updaterPath);
    sendUpdateStatus("校验通过，正在准备备份。完成后将重新打开工作站。", "ready");

    const portableInstall = studio ? {
      installDirectory: fs.realpathSync.native(path.dirname(process.execPath)), executable:path.basename(process.execPath)
    } : portableInstallContext();
    const args = [
      "--install", portableInstall.installDirectory,
      "--package", packagePath,
      "--parent", String(process.pid),
      "--exe", portableInstall.executable,
      "--ready", readyPath,
      "--target", String(updateInfo.latestVersion || ""),
      "--protocol", studio ? "3" : "2",
      ...(studio ? ["--root",previewRoot,"--library",projectStorage.root()] : []),
      "--sha256", expected
    ];
    const child = spawn(updaterPath, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      // Never let the updater inherit the portable installation as its current
      // directory. Windows refuses to rename a directory while any process has
      // that directory as its working directory, which previously caused the
      // updater to restore and reopen the old version.
      cwd: workDir
    });

    await new Promise((resolve, reject) => {
      const startedAt = Date.now();
      let settled = false;
      let timer = null;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        child.removeAllListeners("error");
        child.removeAllListeners("exit");
        if (error) reject(error);
        else resolve();
      };
      child.once("error", (error) => finish(new Error(`无法启动更新程序：${error.message}`)));
      child.once("exit", (code) => {
        let detail = '';
        try {
          const receiptFile = readyPath + '.error.json';
          const stat = fs.lstatSync(receiptFile);
          if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 4096) {
            const receipt = JSON.parse(fs.readFileSync(receiptFile, 'utf8').replace(/^\uFEFF/, ''));
            if (typeof receipt.message === 'string') detail = receipt.message.slice(0, 300);
          }
        } catch { /* A diagnostic receipt cannot authorize or block validation. */ }
        finish(new Error(detail || `更新程序提前退出（代码 ${code ?? "未知"}），软件不会关闭`));
      });
      timer = setInterval(() => {
        if (fs.existsSync(readyPath)) return finish();
        if (Date.now() - startedAt > 120000) finish(new Error("更新程序 120 秒内没有完成文件检查，软件不会关闭，请查看更新日志"));
      }, 120);
    });

    // Preflight can take time. Require fresh durability before authorizing the
    // waiting updater; simply closing this parent must never count as consent.
    await verifyWorkflowsForUpdate();
    if (child.exitCode != null) throw Error('更新程序已退出，软件不会关闭');
    const commitPending = readyPath + '.commit.pending';
    await fs.promises.writeFile(commitPending, 'commit', {flag:'wx'});
    await fs.promises.link(commitPending, readyPath + '.commit');
    await fs.promises.unlink(commitPending);
    child.unref();
    allowWindowClose = true;
    setImmediate(() => app.quit());
    return { started: true };
  } catch (error) {
    updateDownloadController = null;
    if (handoffReadyPath) await fs.promises.writeFile(handoffReadyPath+'.cancel','cancel',{flag:'wx'}).catch(()=>{});
    else if (workDir && packagePath && path.dirname(packagePath) === workDir) {
      // No handoff started. Clean only this request's private staging files.
      const stat = await fs.promises.lstat(workDir).catch(() => null);
      if (stat?.isDirectory() && !stat.isSymbolicLink()) {
        for (const file of [packagePath, packagePath+'.sha256', path.join(workDir, 'portable-updater.exe')]) {
          await fs.promises.unlink(file).catch(() => {});
        }
        await fs.promises.rmdir(workDir).catch(() => {});
      }
    }
    updateInProgress = false;
    sendUpdateStatus(error.message || "更新失败", "error");
    return { started: false, error: error.message || "更新失败" };
  }
}

async function verifyWorkflowsForUpdate() {
  if (!mainWindow || mainWindow.isDestroyed() || activeCanvasApiCount || activeDesktopExports.size || storageMigrationPreparing) throw Error('仍有生成、导出或数据迁移任务，请完成后再更新');
  await projectStorage.checkConnection();
  const report = await withCloseTimeout(mainWindow.webContents.executeJavaScript('saveAllOpenWorkflows()', true), 120000, '更新前保存暂未完成，已停止本次更新。可等待保存完成后重试');
  if (!report?.success || activeCanvasApiCount || activeDesktopExports.size) throw Error('工作流尚未安全保存或仍在生成、导出，已停止更新');
}

const { createHotUpdater } = require('./hot-update.cjs');
let hotUpdaterInstance = null;
function getBundledAppRoot() {
  return app.isPackaged ? path.join(process.resourcesPath, "app") : path.resolve(__dirname, "..", "app");
}
function getHotUpdater() {
  if (!hotUpdaterInstance) {
    hotUpdaterInstance = createHotUpdater({
      userDataDir: app.getPath('userData'),
      bundledAppRoot: getBundledAppRoot(),
      shellVersion: app.getVersion(),
      portalFetch
    });
  }
  return hotUpdaterInstance;
}
let hotUpdateBootScheduled = false;
function getAppRoot() {
  try {
    if (app.isReady()) {
      if (!hotUpdateBootScheduled) {
        hotUpdateBootScheduled = true;
        setTimeout(() => { void getHotUpdater().cleanupOldDirs(); void getHotUpdater().checkAndStage(); }, 12000);
        setInterval(() => { void getHotUpdater().checkAndStage(); }, 30 * 60 * 1000);
      }
      return getHotUpdater().resolveAppRoot();
    }
    return getBundledAppRoot();
  } catch {
    return getBundledAppRoot();
  }
}
function getAppEntryUrl() { return pathToFileURL(path.join(getAppRoot(), "homepage-test.html")).href; }
function getIconPath() {
  const ico = path.join(getAppRoot(), "logo.ico");
  return fs.existsSync(ico) ? ico : path.join(getAppRoot(), "logo.png");
}

function isInternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "file:") {
      const root = path.resolve(getAppRoot()).toLowerCase();
      const target = path.resolve(fileURLToPath(parsed)).toLowerCase();
      return target === root || target.startsWith(`${root}${path.sep}`);
    }
    return parsed.protocol === "https:" && TRUSTED_WEB_APPS.has(parsed.hostname);
  } catch (_error) { return false; }
}

function titleForUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === "wandou-video-workbench.netlify.app") return "录音视频转文字";
    if (parsed.hostname === "www.zayapi.top" || parsed.hostname === "zayapi.top") return "商品中心";
    const names = {
      "index.html": "首页",
      "homepage-test.html": "首页",
      "ai-node-canvas-v2.html": "节点画布",
      "ai-node-canvas-test.html": "节点画布",
      "project-hub.html": "项目文件夹",
      "ai-node-canvas.html": "节点画布",
      "asset-library.html": "资产",
      "upscale-4k.html": "图片放大4K",
      "png-workflow.html": "抠图PNG工作流",
      "watermark-remove.html": "AI消除水印",
      "keyword-reverse.html": "关键词生成",
      "plain-to-pro.html": "白话转专业语言",
      "video-prompt-pro.html": "视频提示词",
      "prompt-mind-map.html": "文案转 XMind 思维导图"
    };
    return names[path.basename(parsed.pathname).toLowerCase()] || APP_NAME;
  } catch (_error) { return APP_NAME; }
}

function sendTab(url, title) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("shell:open-tab", { url, title: title || titleForUrl(url) });
}

function openAccountInBrowser() {
  void shell.openExternal(ACCOUNT_REGISTRATION_URL).catch(() => {
    dialog.showErrorBox(APP_NAME, '无法打开系统默认浏览器。可使用「复制注册网址」。');
  });
}

function showAccountContextMenu(owner, editable = false) {
  if (!owner || owner.isDestroyed()) return;
  const menuItems = [
    { label: '在软件新窗口打开', click: openAccountWindow },
    { label: '在默认浏览器打开', click: openAccountInBrowser },
    { label: '复制注册网址', async click() {
      try { await clipboard.writeText(ACCOUNT_REGISTRATION_URL); }
      catch { dialog.showErrorBox(APP_NAME, '无法复制注册网址，请重试或在浏览器地址栏复制。'); }
    } }
  ];
  if (editable) menuItems.unshift({role:'cut'}, {role:'copy'}, {role:'paste'}, {type:'separator'});
  Menu.buildFromTemplate(menuItems).popup({window:owner});
}

function openAccountWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const accountSession = getPortalSession();
  const window = new BrowserWindow({
    parent: mainWindow, title: APP_NAME + ' · 账户中心', width: 1050, height: 780, minWidth: 500, minHeight: 480,
    autoHideMenuBar: true,
    webPreferences: {session:accountSession, nodeIntegration:false, contextIsolation:true, sandbox:true, webviewTag:false}
  });
  accountWindows.add(window);
  window.once('closed', () => accountWindows.delete(window));
  const contents = window.webContents;
  contents.on('context-menu', (_event, params) => showAccountContextMenu(window, params.isEditable));
  configurePortalContents(contents);
  void window.loadURL(ACCOUNT_REGISTRATION_URL).catch(async () => {
    if(window.isDestroyed()) return;
    const {response} = await dialog.showMessageBox(window, {
      type:'warning', message:'当前网络无法在软件内打开账户中心。',
      buttons:['在默认浏览器打开','关闭'], defaultId:0, cancelId:1
    });
    if(response===0) openAccountInBrowser();
    if(!window.isDestroyed()) window.close();
  }).catch(() => {});
}

// The preview serves only member pages in a separate, memory-only session.
// Do not expand the general file / external URL policies to include loopback.
const portalTimeout=onlinePortal?18000:2500;
const portalPage = /^(?:u(?:0[1236789]|10)|d(?:06|07|18))$/;
function isPortalPage(raw) {
  try {
    const url = new URL(raw);
    const match = /^\/v3\/([a-z]\d\d)\.html$/.exec(url.pathname);
    return url.origin === portalOrigin && !url.username && !url.password && !!match && portalPage.test(match[1]);
  } catch { return false; }
}
let portalSession, portalRoute = 'proxy', portalRouteProbed = false;
function portalCookieBackupPath() {
  return path.join(app.getPath('userData'), 'portal-session.bin');
}
function savePortalSessionBackup(cookieObj) {
  try {
    if (!cookieObj?.value || !Number.isFinite(cookieObj.expirationDate) ||
        cookieObj.expirationDate <= Date.now()/1000 || !safeStorage.isEncryptionAvailable()) {
      clearPortalSessionBackup();
      return;
    }
    const payload = JSON.stringify({ value: cookieObj.value, expirationDate: cookieObj.expirationDate });
    const data = safeStorage.encryptString(payload);
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const file = portalCookieBackupPath();
    fs.writeFileSync(file + '.tmp', data, {mode:0o600});
    fs.renameSync(file + '.tmp', file);
  } catch {}
}
function clearPortalSessionBackup() {
  try { fs.unlinkSync(portalCookieBackupPath()); } catch {}
}
async function restorePortalSessionIfMissing(sess) {
  try {
    if (!onlinePortal) return;
    const existing = await sess.cookies.get({ url: portalOrigin, name: '__Host-wd_ai_session' });
    if (existing && existing.length && existing[0].value) {
      savePortalSessionBackup(existing[0]);
      return;
    }
    const file = portalCookieBackupPath();
    if (!fs.existsSync(file) || !safeStorage.isEncryptionAvailable()) return;
    const raw = fs.readFileSync(file);
    const text = safeStorage.decryptString(raw);
    const saved = JSON.parse(text);
    if (!saved?.value || !Number.isFinite(saved.expirationDate) || saved.expirationDate <= Date.now()/1000) {
      clearPortalSessionBackup();
      return;
    }
    await sess.cookies.set({
      url: portalOrigin,
      name: '__Host-wd_ai_session',
      value: saved.value,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      expirationDate: saved.expirationDate
    });
    await sess.cookies.flushStore();
  } catch {}
}
let portalRestorePromise = null;
async function switchPortalRoute(next) {
  if (!onlinePortal || !portalSession) return;
  if (portalRoute === next) return;
  portalRoute = next;
  try { await portalSession.setProxy({ mode: next === 'proxy' ? 'system' : 'direct' }); } catch {}
}
async function portalFetch(route, init = {}) {
  const s = getPortalSession();
  if (portalRestorePromise) await portalRestorePromise;
  const url = portalOrigin + route;
  if (!onlinePortal) return s.fetch(url, init);
  try {
    return await s.fetch(url, init);
  } catch (firstErr) {
    // Only reads and same-order lookups may change route. The order client owns confirmation recovery.
    if (init.signal?.aborted || (!['GET','HEAD'].includes((init.method || 'GET').toUpperCase()) &&
        route !== '/api/v3/canvas/status')) throw firstErr;
    const alt = portalRoute === 'direct' ? 'proxy' : 'direct';
    await switchPortalRoute(alt);
    try {
      return await s.fetch(url, { ...init, signal: init.signal || AbortSignal.timeout(portalTimeout) });
    } catch {
      throw firstErr;
    }
  }
}
function getPortalSession() {
  if (portalSession) return portalSession;
  portalSession = session.fromPartition('persist:wandou-v3-portal');
  if (onlinePortal) {
    // Prefer system proxy first (if user has proxy enabled, Cloudflare is 10x faster;
    // if no proxy is configured, Electron 'system' mode automatically goes direct!).
    portalSession.setProxy({ mode: 'system' }).catch(() => {});
    portalRestorePromise = restorePortalSessionIfMissing(portalSession).catch(() => {});
    portalSession.cookies.on('changed', (_event, cookie, cause, removed) => {
      if (cookie?.name !== '__Host-wd_ai_session') return;
      if (removed && ['explicit','expired','expired-overwrite'].includes(cause)) clearPortalSessionBackup();
      else if (!removed && cookie.value) savePortalSessionBackup(cookie);
      portalSession.cookies.flushStore().catch(() => {});
    });
    if (!portalRouteProbed) {
      portalRouteProbed = true;
      portalSession.fetch(portalOrigin + '/api/health', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
        .catch(() => switchPortalRoute('direct'));
    }
  }
  portalSession.setPermissionCheckHandler((_wc, name) => name === 'clipboard-sanitized-write');
  portalSession.setPermissionRequestHandler((_wc, name, respond) => respond(name === 'clipboard-sanitized-write'));
  portalSession.webRequest.onBeforeRequest((details, done) => {
    const permitted = details.resourceType === 'mainFrame' ? isPortalPage(details.url)
      : details.resourceType !== 'subFrame' && details.url.startsWith(portalOrigin + '/');
    done({cancel: !permitted});
  });
  return portalSession;
}

// The isolated webview's media query can disagree with the desktop. Set
// only a color attribute in an isolated world. No preload, accounts or IPC.
function applyPortalTheme(contents) {
  if (contents.isDestroyed() || contents.session !== portalSession || !isPortalPage(contents.getURL())) return;
  const value = readDesktopTheme().theme === 'dark' ? 'dark' : 'light';
  contents.executeJavaScriptInIsolatedWorld(101, [
    {code:'document.documentElement.dataset.desktopTheme="'+value+'"; void 0'}
  ]).catch(()=>{}); // A navigation replaces this document. dom-ready re-applies.
}

function configurePortalContents(contents) {
  const restrict = (event, url) => { if (!isPortalPage(url)) event.preventDefault(); };
  // The admin session belongs in the system browser, never in the member profile.
  function ownerHandoffAllowed() {
    const from = contents.getURL();
    return onlinePortal && portalOrigin === 'https://wandouwork.cn' && isPortalPage(from) &&
      new URL(from).pathname === '/v3/u01.html';
  }
  contents.on('will-navigate', (event, url) => {
    restrict(event, url);
    if (url !== portalOrigin + '/v3/a01.html' || !ownerHandoffAllowed()) return;
    void shell.openExternal('https://wandouwork.cn/admin').catch(() => {
      if (!contents.isDestroyed()) void dialog.showMessageBox({type:'warning',message:'请在默认浏览器打开 wandouwork.cn/admin 进行管理员验证。'});
    });
  });
  contents.on('will-redirect', restrict);
  contents.setWindowOpenHandler(() => ({action:'deny'}));
  contents.on('dom-ready', () => {
    applyPortalTheme(contents);
    if (ownerHandoffAllowed()) {
      void contents.executeJavaScriptInIsolatedWorld(101, [{code:'document.documentElement.dataset.adminHandoff="1"; void 0'}]).catch(()=>{});
    }
    // These two browser prototypes already draw a simulated desktop title bar.
    contents.insertCSS('body:is([data-page="d06"],[data-page="d18"]) > header { display:none !important; }').catch(() => {});
  });
}

function shareableWebUrl(raw) {
  const current = new URL(raw);
  const link = new URL(current.pathname, current.origin);
  if (link.origin !== current.origin || current.username || current.password) return '';
  if (isPortalPage(raw)) {
    const next = current.searchParams.get('next'), tab = current.searchParams.get('tab');
    if (current.pathname === '/v3/u01.html' && portalPage.test(next)) link.searchParams.set('next',next);
    if (current.pathname === '/v3/d06.html' && ['software','guide','blog'].includes(tab)) link.searchParams.set('tab',tab);
    if (['#register','#invoice'].includes(current.hash)) link.hash = current.hash;
  } else if (current.protocol !== 'https:' || current.port || !TRUSTED_WEB_APPS.has(current.hostname)) return '';
  return link.href;
}

const canvasPreviewFiles = new Set();
app.once('will-quit', () => {
  for (const file of canvasPreviewFiles) {
    try { fs.unlinkSync(file); fs.rmdirSync(path.dirname(file)); } catch {}
  }
});
// Accept only our own canvas view. Never accept a path or URL from a renderer.
handleDesktop('desktop:open-canvas-preview', async (event,id) => {
  const denied = {success:false};
  if (!Number.isSafeInteger(id) || event.sender !== mainWindow?.webContents) return denied;
  let dir, file;
  const cleanup = async () => {
    if (file) await fs.promises.unlink(file).then(()=>canvasPreviewFiles.delete(file),()=>{});
    if (dir) await fs.promises.rmdir(dir).catch(()=>{});
  };
  try {
    const guest = webContents.fromId(id);
    const canvas = new URL('./ai-node-canvas-test.html', getAppEntryUrl()).href;
    const valid = () => guest && !guest.isDestroyed() && guest.getType() === 'webview' &&
      guest.hostWebContents === event.sender && guest.getURL().split(/[?#]/,1)[0] === canvas;
    if (!valid()) return denied;
    const capture = await guest.capturePage();
    if (capture.isEmpty() || !valid()) return denied;
    dir = await fs.promises.mkdtemp(path.join(os.tmpdir(),'wandou-canvas-preview-'));
    file = path.join(dir, '画布预览.png');
    await fs.promises.writeFile(file,capture.toPNG(),{flag:'wx'});
    canvasPreviewFiles.add(file);
    if (await shell.openPath(file)) throw Error();
    const timer = setTimeout(cleanup, 10*60*1000);
    timer.unref();
    return {success:true};
  } catch { await cleanup(); return denied; }
});

handleDesktop('desktop:web-tab-action', async (_event, id, action) => {
  const denied = {success:false};
  if (!Number.isSafeInteger(id) || !['browser','copy'].includes(action)) return denied;
  try {
    const guest = webContents.fromId(id);
    if (!guest || guest.isDestroyed() || guest.getType() !== 'webview' ||
        !mainWindow || guest.hostWebContents !== mainWindow.webContents) return denied;
    const raw = guest.getURL();
    if (isPortalPage(raw) && guest.session !== portalSession) return denied;
    const url = shareableWebUrl(raw);
    if (!url) return denied;
    if (action === 'browser') await shell.openExternal(url);
    return {success:true, url};
  } catch { return denied; }
});

function configureWebContents(contents) {
  if (portalSession && contents.session === portalSession) return configurePortalContents(contents);
  contents.on('context-menu', (_event, params) => {
    if (params.linkURL === registrationLink && isLocalAppPage(contents.getURL())) {
      showAccountContextMenu(mainWindow);
    }
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) sendTab(url, titleForUrl(url));
    else if (isSafeHttpsUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (isInternalUrl(url) && isLocalAppPage(contents.getURL()) !== isLocalAppPage(url)) {
      event.preventDefault();
      sendTab(url, titleForUrl(url));
      return;
    }
    if (isInternalUrl(url)) return;
    event.preventDefault();
    if (isSafeHttpsUrl(url)) shell.openExternal(url);
  });
  // 画布图片很多时，最坏情况下 guest renderer 可能被系统终止。以前这里只会
  // 留下一张白页，用户只能在任务管理器里结束进程；现在由外层壳通知并恢复。
  contents.on("render-process-gone", (_event, details) => {
    const reason = details?.reason || "unknown";
    if (contents === mainWindow?.webContents) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reloadIgnoringCache();
      }, 800);
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("desktop:guest-renderer-gone", { id: contents.id, reason });
    }
  });
}

function configureDownloads() {
  if (downloadListenerReady) return;
  downloadListenerReady = true;
  getApplicationSession().on("will-download", (_event, item) => {
    let filename = '文件';
    try { filename = item.getFilename(); } catch (_) {}
    const notifyDownload = success => {
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desktop:download-result', { success, filename }); }
      catch (_) { /* A closed renderer cannot prevent download cleanup. */ }
    };
    if (updateInProgress || storageMigrationPreparing || storageOutageHandling) {
      _event.preventDefault();
      notifyDownload(false);
      return;
    }
    activeDesktopExports.add(item);
    item.once("done", (_doneEvent, state) => {
      activeDesktopExports.delete(item);
      notifyDownload(state === 'completed');
    });
  });
}

function createWindow() {
  if (!applicationStorageReady || !applicationSession) return false;
  allowWindowClose = false;
  closePromptPending = false;
  shellReady = false;
  shutdownFinishing = false;
  const initialDarkTheme = readDesktopTheme().theme === "dark";
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 930,
    minWidth: 980,
    minHeight: 680,
    show: false,
    backgroundColor: initialDarkTheme ? "#11131E" : "#F6F7F9",
    title: APP_NAME,
    icon: getIconPath(),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    titleBarOverlay: { color: initialDarkTheme ? "#0B0E18" : "#ffffff", symbolColor: initialDarkTheme ? "#E6E8F0" : "#191B26", height: 40 },
    webPreferences: {
      session: getApplicationSession(),
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false
    }
  });

  Menu.setApplicationMenu(null);
  configureWebContents(mainWindow.webContents);
  configureDownloads();
  mainWindow.webContents.on('will-attach-webview', (event, preferences, params) => {
    const portal = isPortalPage(params.src);
    if (!portal && !isInternalUrl(params.src)) { event.preventDefault(); return; }
    // A remote page never receives a bridge, even if shell markup is modified.
    if (isLocalAppPage(params.src)) preferences.preload = path.join(__dirname, 'preload.js');
    else delete preferences.preload;
    preferences.nodeIntegration = false;
    preferences.session = portal ? getPortalSession() : getApplicationSession();
    preferences.sandbox = true;
    preferences.contextIsolation = true;
    preferences.webviewTag = false;
  });
  mainWindow.webContents.on("did-attach-webview", (_event, contents) => configureWebContents(contents));

  closeCoordinator?.dispose();
  closeCoordinator = createCloseCoordinator({
    isCritical: () => updateInProgress || storageMigrationPreparing || storageOutageHandling,
    requestSave: payload => mainWindow.webContents.send('desktop:request-close', payload),
    recover: async ({ blocked }) => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      const choice = await dialog.showMessageBox(mainWindow, {
        type: 'warning', title: APP_NAME,
        message: blocked ? '正在保护数据，请等待当前操作结束' : '尚未完成保存，是否仍然退出？',
        detail: blocked ? '正在执行更新、数据迁移或数据盘恢复。不能在此阶段强制退出；操作结束后请再次关闭。'
          : '保存可能较慢、失败或页面没有响应。继续等待会保留当前编辑；仍然退出可能丢失最近未保存的修改，并中断生成、下载或导出任务。已保存的原文件不会被主动删除。',
        buttons: blocked ? ['继续等待'] : ['继续等待', '仍然退出'], defaultId: 0, cancelId: 0, noLink: true
      });
      return !blocked && choice.response === 1;
    },
    finish: finishConfirmedClose
  });
  mainWindow.on("close", (event) => {
    event.preventDefault();
    if (allowWindowClose) { finishConfirmedClose(); return; }
    closePromptPending = true;
    closeCoordinator.request();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  mainWindow.on("closed", () => {
    closeCoordinator?.dispose();
    for (const account of accountWindows) if (!account.isDestroyed()) account.destroy();
    mainWindow = null;
    allowWindowClose = false;
    closePromptPending = false;
    shellReady = false;
  });
  mainWindow.on("unresponsive", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    closePromptPending = true;
    closeCoordinator.request();
    void closeCoordinator.emergency();
  });

  mainWindow.loadFile(path.join(__dirname, "shell.html"), {
    query: { home: getAppEntryUrl(), version: app.getVersion(), theme: initialDarkTheme ? "dark" : "light" }
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (!process.env.WANDOU_TEST_USER_DATA_DIR) {
      void require('./folder-projects.cjs').firstUse({
        profile:previewProfile, install:path.dirname(app.getPath('exe')), root:projectStorage.root(),
        show:options=>dialog.showMessageBox(mainWindow,options)
      }).catch(()=>{ /* A failed reminder must not block local work. */ });
    }
  });
}

function finishConfirmedClose() {
  if (shutdownFinishing) return;
  shutdownFinishing = true;
  allowWindowClose = true;
  closePromptPending = false;
  closeCoordinator?.dispose();
  // Only reached after verified save, explicit native discard confirmation,
  // or an already-authorized update/migration handoff. Guest beforeunload must
  // not veto that decision or leave invisible renderer processes behind.
  try { applicationSession?.flushStorageData(); } catch (_) {}
  const exitTimer = setTimeout(() => app.exit(0), 5000);
  exitTimer.unref?.();
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy(); }
  catch (_) { /* The process exit deadline remains armed if a window has failed. */ }
  finally { try { app.quit(); } catch (_) { /* app.exit remains the fallback. */ } }
}

onDesktop("desktop:open-tab", (_event, payload = {}) => {
  if (isInternalUrl(payload.url)) {
    sendTab(payload.url, payload.title || titleForUrl(payload.url));
    return;
  }
  if (isSafeHttpsUrl(payload.url)) shell.openExternal(payload.url);
});
const activeCanvasApiRequests = new Map();
let activeCanvasApiCount = 0;
// API traffic has no browser cookies, persistent cache or system proxy. A
// connection reset never closes a parallel image stream or an unrelated tab.
let canvasRouteReady = null, canvasRouteDirty = false, canvasTraceId = 0;
let canvasLogWrite = Promise.resolve();
function canvasNetworkCode(error) {
  const text = String(error?.code || '') + ' ' + String(error?.message || '').slice(0, 300);
  return text.match(/\b(?:ERR_(?:CONNECTION_(?:RESET|CLOSED|ABORTED|REFUSED|TIMED_OUT)|TIMED_OUT|NETWORK_CHANGED|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CERT_DATE_INVALID|CERT_AUTHORITY_INVALID|SSL_PROTOCOL_ERROR|FAILED)|ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND)\b/)?.[0];
}
function recordCanvasNetwork(trace, code) {
  // Only fixed labels, local counters, timing and status. Never persist request
  // identifiers supplied by the page, URLs, response bodies or exception texts.
  const line = JSON.stringify({...trace, code, elapsedMs: Date.now() - trace.at}) + '\n';
  canvasLogWrite = canvasLogWrite.then(async () => {
    const file = path.join(app.getPath('userData'), 'canvas-network.jsonl');
    const size = await fs.promises.stat(file).then(info => info.size, () => 0);
    if (size + Buffer.byteLength(line) > 64 * 1024) await fs.promises.writeFile(file, line);
    else await fs.promises.appendFile(file, line);
  }).catch(() => {}); // Diagnostics must not prevent a request or a cancellation.
}
async function directCanvasSession(origin, signal, trace) {
  const api = session.fromPartition('wandou-v3-canvas-api', {cache:false});
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    let checkedSetup;
    try {
      if (!canvasRouteReady || (canvasRouteDirty && activeCanvasApiCount === 1)) {
        const reset = canvasRouteDirty && activeCanvasApiCount === 1;
        if (reset) canvasRouteDirty = false;
        const jobs = [api.setProxy({mode:'direct'})];
        if (reset) jobs.push(api.closeAllConnections(), api.clearHostResolverCache());
        const ready = withCloseTimeout(Promise.all(jobs), 1500, '设置直连超时');
        canvasRouteReady = ready;
        ready.catch(() => { if (canvasRouteReady === ready) canvasRouteReady = null; });
      }
      checkedSetup = canvasRouteReady;
      await checkedSetup;
      signal.throwIfAborted();
      const route = await withCloseTimeout(api.resolveProxy(origin), 1500, '检查直连超时');
      signal.throwIfAborted();
      if (route === 'DIRECT') return api;
    } catch { signal.throwIfAborted(); }
    // Reapply direct mode even while another stream is active. Only invalidate
    // the setup we checked, and defer closing sockets until no peers remain.
    if (canvasRouteReady === checkedSetup) canvasRouteReady = null;
    canvasRouteDirty = true;
    recordCanvasNetwork(trace,'DIRECT_CHECK_FAILED');
  }
  throw new Error('未能确认接口直连，未发送请求，请检查本地网络。');
}
async function fetchCanvasApi(url, options, trace) {
  const target = new URL(url);
  const canRepeat = options.method === 'GET' && !options.body && !target.search && !target.hash
    && /^\/v1\/(?:models|images\/tasks\/[a-zA-Z0-9_-]+)$/.test(target.pathname);
  for (let attempt = 0; ; attempt++) {
    trace.stage = 'route';
    const api = await directCanvasSession(target.origin, options.signal, trace);
    options.signal.throwIfAborted();
    trace.stage = 'waiting';
    trace.dispatched = true;
    try {
      return await api.fetch(url, options);
    } catch (error) {
      options.signal.throwIfAborted();
      const code = canvasNetworkCode(error);
      const transient = /^(?:ERR_(?:CONNECTION_(?:CLOSED|RESET|ABORTED|TIMED_OUT)|NETWORK_CHANGED|PROXY_CONNECTION_FAILED|TIMED_OUT)|ETIMEDOUT|ECONNRESET|EPIPE|EAI_AGAIN)$/.test(code);
      if (transient || code === 'ERR_NAME_NOT_RESOLVED' || code === 'ENOTFOUND') canvasRouteDirty = true;
      // Never retry a submitted generation, signed URL, HTTP response or body.
      if (!canRepeat || !transient || attempt) throw new Error(code || 'ERR_FAILED');
      recordCanvasNetwork(trace,code);
    }
  }
}
handleDesktop("desktop:api-fetch", async (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) throw new Error("仅本地工具页面可以调用 API 请求");
  if (updateInProgress) throw new Error('正在更新软件，请完成或取消更新后再生成');
  if (storageMigrationPreparing) throw new Error("正在准备迁移项目数据，请等待软件重新打开后再生成");
  const url = String(payload.url || "");
  if (!isAllowedCanvasApiUrl(url)) throw new Error("接口地址不在允许范围内");

  const request = payload.request || {};
  const method = String(request.method || "GET").toUpperCase();
  if (!/^(GET|POST)$/.test(method)) throw new Error("不支持的 API 请求方法");
  if (!isAllowedCanvasApiUrl(url, method)) throw new Error("此服务仅支持模型列表与图片生成、编辑接口");
  const requestId = String(payload.requestId || "");
  const requestKey = requestId ? `${event.sender.id}:${requestId}` : "";
  const controller = new AbortController();
  if (requestKey) activeCanvasApiRequests.set(requestKey, controller);
  activeCanvasApiCount += 1;
  const host = new URL(url).hostname;
  const trace = {id:++canvasTraceId, at:Date.now(), method, stage:'prepare', dispatched:false,
    channel: host === 'api.openai.com' ? 'official' : 'primary'};
  try {
    const response = await fetchCanvasApi(url, {
      method,
      headers: apiRequestHeaders(request.headers),
      body: apiRequestBody(request),
      credentials: 'omit',
      redirect: 'manual',
      signal: controller.signal
    }, trace);
    trace.status = response.status;
    trace.stage = 'response';
    // Never forward a credential-bearing request to a redirected destination.
    if (response.status >= 300 && response.status < 400) throw new Error('API 地址发生重定向，请检查所选服务；请求未自动转发');
    trace.stage = 'body';
    // Count actual response bytes while reading (Content-Length may be absent or
    // describe compressed bytes). Never read an unbounded body before checking.
    const chunks = [];
    let totalBytes = 0;
    const reader = response.body?.getReader();
    if (reader) {
      let complete = false;
      try {
        while (true) {
          controller.signal.throwIfAborted();
          const { done, value } = await reader.read();
          controller.signal.throwIfAborted();
          if (done) { complete = true; break; }
          totalBytes += value.byteLength;
          if (totalBytes > MAX_DESKTOP_API_RESPONSE_BYTES) {
            throw new Error("接口响应超过 99 MB，已停止接收；请在原渠道查看生成结果");
          }
          chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        }
      } catch (error) {
        controller.abort(error);
        throw error;
      } finally {
        if (!complete) reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    }
    controller.signal.throwIfAborted();
    const bytes = Buffer.concat(chunks, totalBytes);
    if (!response.ok) recordCanvasNetwork(trace, 'HTTP');
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
      bodyBase64: bytes.toString("base64")
    };
  } catch (error) {
    const code = canvasNetworkCode(error);
    if (trace.stage === 'body' && code) canvasRouteDirty = true;
    recordCanvasNetwork(trace, code || (error?.name === 'AbortError' ? 'CANCELLED' : 'FAILED'));
    if (code) throw new Error(code);
    throw error;
  } finally {
    activeCanvasApiCount -= 1;
    if (requestKey && activeCanvasApiRequests.get(requestKey) === controller) activeCanvasApiRequests.delete(requestKey);
  }
});
onDesktop("desktop:api-fetch-cancel", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return;
  const requestId = String(payload.requestId || "");
  if (!requestId) return;
  activeCanvasApiRequests.get(`${event.sender.id}:${requestId}`)?.abort();
});
handleDesktop("desktop:get-theme", () => readDesktopTheme());
onDesktop("desktop:set-theme", (event, theme) => {
  if (event.senderFrame !== event.sender.mainFrame || !isTrustedThemePage(event.senderFrame?.url || "")) return;
  setDesktopTheme(theme);
});
onDesktop("desktop:shell-ready", () => { shellReady = true; });
onDesktop("desktop:cancel-close", () => { closePromptPending = false; closeCoordinator?.cancel(); });
onDesktop('desktop:close-state', (_event, payload) => closeCoordinator?.state(payload));
handleDesktop('desktop:force-close', () => closeCoordinator?.emergency() || false);
handleDesktop("desktop:confirm-close", (_event, verification = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (activeDesktopExports.size) return { closed: false, error: '下载或另存为尚未完成，请完成或取消保存后重新关闭；也可以选择仍然退出。' };
  return closeCoordinator?.confirm(verification) || false;
});
handleDesktop("desktop:get-client-config", () => ({ ...readClientConfig(), version: app.getVersion(), name: APP_NAME }));
handleDesktop("desktop:check-for-updates", () => checkForUpdates());
handleDesktop("desktop:request-studio-update", (event, version) => {
  if(!shellReady || updateInProgress || !ipcPolicy.isLocal(event) ||
     event.senderFrame.url.split(/[?#]/)[0]!==getAppEntryUrl() ||
     event.sender.hostWebContents!==mainWindow.webContents || !/^3\.\d+\.\d+$/.test(version)) return false;
  mainWindow.webContents.send("desktop:studio-update-click", version);
  return true;
});
onDesktop("desktop:home-ready",event=>{
  if(!ipcPolicy.isShell(event))return;
  const ticket=process.env.WANDOU_UPDATE_TICKET;
  if(!/^[a-f0-9]{32}$/.test(ticket||''))return;
  delete process.env.WANDOU_UPDATE_TICKET;
  fs.promises.writeFile(path.join(os.tmpdir(),'wd-ready-'+ticket),app.getVersion(),{flag:'wx'}).catch(()=>{});
});
handleDesktop("desktop:start-update", (_event, updateInfo) => startPortableUpdate(updateInfo));
handleDesktop("desktop:cancel-update-download", () => {
  if (!updateDownloadController) return false;
  updateDownloadController.abort(Error('更新下载已取消，原程序未被替换'));
  return true;
});
handleDesktop("desktop:open-update-downloads", async () => {
  if (app.getVersion().startsWith("3.")) { await shell.openExternal("https://github.com/Zaiel666/wandou-api-tools/releases");return {success:true}; }
  const url=require('./safe-update-channel.cjs').urls(readClientConfig()).manual;
  await shell.openExternal(url);return {success:true};
});
handleDesktop("desktop:open-external", (_event, url) => {
  if (!isSafeHttpsUrl(url)) return false;
  shell.openExternal(url);
  return true;
});
// Only the local home tab can launch these preview pages. Never accept a
// URL from the renderer or give an HTTP page the desktop preload/session.
async function openLocalPortal(event, kind) {
  const pages = {member:'u01',account:'u02',balance:'u06', feedback:'d18', blog:'d06', notice:'d07'};
  const page = typeof kind === 'string' && Object.hasOwn(pages, kind) && pages[kind];
  if (!page || event.senderFrame.url.split(/[?#]/, 1)[0] !== getAppEntryUrl()) {
    return {success:false, error:'请从豌豆工作站首页打开会员服务。'};
  }
  const url = portalOrigin + '/v3/' + page + '.html';
  const offline = {success:false, error:onlinePortal?'暂时连不上豌豆会员网站，请检查网络后重试。':'本机内测服务未启动或未响应。请先启动会员服务，再重试。'};
  // This server accepts GET, not HEAD. A direct Node request never uses app
  // cookies, proxy credentials or browser history, and does not follow redirects.
  let response;
  try {
    response = await new Promise((resolve, reject) => {
      require(onlinePortal?'node:https':'node:http').get(url, {agent:false, signal:AbortSignal.timeout(portalTimeout)}, resolve).once('error', reject);
    });
    if (response.statusCode !== 200 || !/^text\/html(?:;|$)/i.test(response.headers['content-type'] || '')) return offline;
    let prefix = '';
    response.setEncoding('utf8');
    for await (const chunk of response) {
      prefix += chunk.slice(0, 1024 - prefix.length);
      if (prefix.includes('</title>') || prefix.length >= 1024) break;
    }
    if (!prefix.includes('<title>' + page.toUpperCase() + ' ') || !prefix.includes('</title>')) return offline;
  } catch { return offline; }
  finally { response?.destroy(); }
  try {
    const titles = {member:'会员中心',account:'会员首页',balance:'充值与咨询', feedback:'问题反馈与工单', blog:'博客与教程', notice:'公告通知'};
    sendTab(url, titles[kind]);
    return {success:true};
  } catch { return {success:false, error:'网页标签未能打开，请重试。'}; }
}
handleDesktop('desktop:open-local-portal', openLocalPortal);
function workspaceSource(event,canvas=false){
  if(!event.senderFrame||event.senderFrame!==event.sender.mainFrame)return false;
  const url=new URL(event.senderFrame.url);
  const match=canvas?new URL('./ai-node-canvas-test.html',getAppEntryUrl()).href:getAppEntryUrl();
  return url.href.split(/[?#]/,1)[0]===match&&(!canvas||url.searchParams.get('studio')!=='ps');
}
function trustedCanvas(event,allowStudioImage=false){
  if(!workspaceSource(event,true)){
    if(!event.senderFrame||event.senderFrame!==event.sender.mainFrame)return false;
    const url=new URL(event.senderFrame.url);
    if(allowStudioImage&&url.href.split('#',1)[0]===new URL('./ai-node-canvas-test.html?studio=ps',getAppEntryUrl()).href)return true;
    if(url.href.split(/[?#]/,1)[0]!==new URL('./ai-node-canvas.html',getAppEntryUrl()).href||url.searchParams.get('studio')==='ps')return false;
  }
  return true;
}
const runMemberImage=require('./canvas-orders.cjs')({
  root:()=>projectStorage.root(),
  send:(route,init)=>portalFetch(route,{
    ...init,headers:{...init.headers,Origin:portalOrigin}
  })
});
handleDesktop('desktop:canvas-order',async (event,input)=>{
  if(!trustedCanvas(event,true))return null;
  return runMemberImage(input);
});
handleDesktop('desktop:canvas-text',async (event,input)=>{
  if(!trustedCanvas(event))return {error:'未授权的画布调用。'};
  try{
    const {account,prompt='',system='',references=[]}=input||{};
    if(typeof account!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(account))return {error:'请先登录会员账号。'};
    const res=await portalFetch('/api/v3/canvas/text',{
      method:'POST',credentials:'include',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(65000),
      headers:{'content-type':'application/json','x-wandou-client':'account-lab','x-wandou-account':account,Origin:portalOrigin},
      body:JSON.stringify({prompt:String(prompt||'').slice(0,12000),system:String(system||'').slice(0,4000),references:Array.isArray(references)?references.slice(0,4):[]})
    });
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data?.text)return {error:data?.error||'云端文本模型暂时繁忙，请稍后再试。'};
    return {text:String(data.text)};
  }catch{return {error:'连接会员云端服务失败，请检查网络后重试。'}}
});
handleDesktop('desktop:canvas-pricing',async event=>{
  if(!trustedCanvas(event,true))return null;
  try{
    const res=await portalFetch('/v3/canvas-pricing.json',{
      headers:{'X-Wandou-Client':'account-lab'},credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(portalTimeout)
    });
    if(!res.ok||!res.headers.get('content-type')?.startsWith('application/json'))return null;
    const {member,version,models,account}=await res.json();
    if(!Array.isArray(models)||models.length>512)return null;
    return {member:member===true,...(member===true&&typeof account==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(account)?{account}:{}),version:String(version).slice(0,100),models:models.map(({id,type,specs,name})=>({
      id:String(id).slice(0,150),name:String(name||id).slice(0,150),type:String(type).slice(0,20),specs:specs.slice(0,128).map(({id,beans,enabled})=>({
        id:String(id).slice(0,100),beans:Number.isSafeInteger(beans)&&beans>=0?beans:null,enabled:enabled===true
      }))
    }))};
  }catch{return null}
});
handleDesktop('desktop:preview-account',async event=>{
  if(!workspaceSource(event))return null;
  async function get(route){
    const res=await portalFetch(route,{credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(portalTimeout)});
    if(res.status===401||res.status===403)return null;
    if(!res.ok)throw Error('Account service unavailable');
    const data=await res.json();
    if(!data||typeof data!=='object')throw Error('Invalid account response');
    return data;
  }
  let identity;
  try{
    const me=await get('/api/me');
    if(me===null||me.user===null)return null;
    const user=me.user;
    if(!user?.id||!user.email)throw Error('Incomplete identity');
    if(user.role!=='user')return null;
    identity={name:String(user.displayName||'').slice(0,36),email:String(user.email),avatar:typeof user.avatar==='string'&&user.avatar.startsWith('data:image/jpeg;base64,')?user.avatar:''};
    const wallet=await get('/api/v3/wallet?summary=1');
    if(wallet===null || (wallet.accountId && wallet.accountId!==user.id) ||
       (wallet.email && wallet.email!==user.email))return null;
    if(!wallet.email || !Number.isSafeInteger(wallet.available))throw Error('Incomplete balance');
    return {...identity,available:wallet.available};
  }catch{return identity ? {...identity,balanceUnavailable:true} : {unavailable:true}}
});
// Single-use, in-memory handoff. Only a local canvas can read the data.
const workspaceTransfers=new Map();
handleDesktop('desktop:workspace-send',async(event,value)=>{
  if(!workspaceSource(event)||workspaceTransfers.size>=2)return false;
  const {type,payload,project=''}=value||{};
  if(typeof payload!=='string'||typeof project!=='string'||!/^[-\w]{0,100}$/.test(project))return false;
  if(type==='prompt'){if(!payload.trim()||payload.length>32768)return false}
  else if(type!=='image'||payload.length>64*1024*1024||!/^data:image\/(png|jpeg|webp);base64,/i.test(payload))return false;
  const token=require('node:crypto').randomUUID();
  const target=new URL('./ai-node-canvas-test.html?workspace=production',getAppEntryUrl());
  if(project)target.searchParams.set('project',project);
  target.hash='workspace-'+token;
  return new Promise(resolve=>{
    const timer=setTimeout(()=>finish(false),45000);
    function finish(ok){clearTimeout(timer);workspaceTransfers.delete(token);resolve(ok===true)}
    workspaceTransfers.set(token,{type,payload,project,finish});
    sendTab(target.href,'节点画布');
  });
});
handleDesktop('desktop:workspace-take',(event,token)=>{
  const entry=workspaceTransfers.get(token);
  if(!entry||entry.owner||!workspaceSource(event,true))return null;
  const project=new URL(event.senderFrame.url).searchParams.get('project');
  if(entry.project&&entry.project!==project){entry.finish(false);return null}
  entry.owner=event.sender.id;
  const value={type:entry.type,payload:entry.payload};
  delete entry.payload;
  return value;
});
handleDesktop('desktop:workspace-finish',(event,token,ok)=>{
  const entry=workspaceTransfers.get(token);
  if(entry?.owner!==event.sender.id||!workspaceSource(event,true))return false;
  entry.finish(ok);
  return true;
});
handleDesktop("desktop:get-save-directory", () => {
  const directory = readSavedDirectory();
  return { directory, name: directory ? path.basename(directory) : "" };
});
handleDesktop("desktop:choose-save-directory", async () => {
  const current = readSavedDirectory();
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择生成文件保存位置",
    defaultPath: current || app.getPath("pictures"),
    properties: ["openDirectory", "createDirectory"]
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  const directory = result.filePaths[0];
  storeSavedDirectory(directory);
  return { canceled: false, directory, name: path.basename(directory) };
});
handleDesktop("desktop:create-save-directory", async (_event, payload = {}) => {
  const rootDirectory = readSavedDirectory();
  if (!rootDirectory) return { success: false, missingDirectory: true };
  const folderName = safeOutputFolderName(payload.folderName);
  if (!folderName) return { success: false, error: "无效的文件夹名称" };
  try {
    const directory = path.join(rootDirectory, folderName);
    await fs.promises.mkdir(directory, { recursive: true });
    return { success: true, directory, folderName };
  } catch (error) {
    return { success: false, error: error.message };
  }
});
handleDesktop("desktop:write-save-file", async (_event, payload = {}) => {
  return trackDesktopExport(async () => {
  const rootDirectory = readSavedDirectory();
  if (!rootDirectory) return { success: false, missingDirectory: true, error: "保存文件夹不存在，请重新选择保存位置" };
  try {
    const bytes = Buffer.from(payload.bytes || []);
    if (!bytes.length) return { success: false, error: "文件内容为空，未执行保存" };
    const folderName = safeOutputFolderName(payload.folderName);
    const directory = folderName ? path.join(rootDirectory, folderName) : rootDirectory;
    if (folderName) await fs.promises.mkdir(directory, { recursive: true });
    const destination = uniqueOutputPath(directory, payload.filename);
    await fs.promises.writeFile(destination, bytes);
    return { success: true, path: destination, filename: path.basename(destination) };
  } catch (error) {
    return { success: false, error: error.message };
  }
  });
});
const saveFileAs = require('./save-file-as.cjs')({
  showSaveDialog: options => dialog.showSaveDialog(mainWindow, options),
  defaultDirectory: () => readSavedDirectory() || app.getPath('pictures')
});
handleDesktop('desktop:save-file-as', (event, payload = {}) => {
  if (event.senderFrame !== event.sender.mainFrame || !isLocalAppPage(event.senderFrame?.url || '')) {
    return { success: false, error: '仅本地工具页面可以另存文件' };
  }
  return trackDesktopExport(() => saveFileAs(payload));
});
handleDesktop("desktop:copy-image", async (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) {
    return { success: false, error: "仅本地工具页面可以复制图片" };
  }
  try {
    const bytes = Buffer.from(payload.bytes || []);
    if (!bytes.length) return { success: false, error: "图片内容为空" };
    if (bytes.length > MAX_CLIPBOARD_IMAGE_BYTES) return { success: false, error: "图片过大，无法复制" };
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty()) return { success: false, error: "图片格式无法识别" };
    // Electron 44+ commits MIME-typed clipboard items asynchronously.
    // Return success only after the OS write completes; keep renderer input
    // restricted to decoded PNG pixels rather than arbitrary clipboard types.
    const png = image.toPNG();
    if (png.length > MAX_CLIPBOARD_IMAGE_BYTES) return { success: false, error: "图片过大，无法复制" };
    await clipboard.write([new ClipboardItem({
      "image/png": new Blob([new Uint8Array(png)], { type: "image/png" })
    })]);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});
const canvasBackupGuard = require('./canvas-backup-guard.cjs')({
  latest:latestCanvasBackupForGuard,
  write:writeCanvasBackup,
  keyFor:payload => canvasBackupDirectory(payload.folderId, payload.projectId)
});
const canvasBackupOwners = new Set();
function registerCanvasBackupOwner(sender) {
  if (!canvasBackupOwners.has(sender.id)) {
    const owner = sender.id;
    canvasBackupOwners.add(owner);
    sender.once('destroyed', () => { canvasBackupOwners.delete(owner); canvasBackupGuard.disposeOwner(owner); });
  }
  return sender.id;
}
handleDesktop("desktop:write-canvas-backup", (event, payload = {}) =>
  withProjectStorage('write', () => folderProjects.run(() => canvasBackupGuard.save(registerCanvasBackupOwner(event.sender), payload))));
handleDesktop("desktop:read-canvas-backups", async (event, payload = {}) => {
  const owner = registerCanvasBackupOwner(event.sender);
  const result = await withProjectStorage('read', () => folderProjects.run(() => readCanvasBackups(payload)));
  if (!event.sender.isDestroyed()) canvasBackupGuard.rememberRead(owner, payload, result);
  return result;
});
handleDesktop("desktop:has-canvas-media", (_event, payload = {}) => withProjectStorage('read', () => hasCanvasMedia(payload)));
handleDesktop("desktop:write-canvas-media", (_event, payload = {}) => withProjectStorage('write', () => writeCanvasMedia(payload)));
const canvasMediaWriter = require('./canvas-media-writer.cjs')({ directory: canvasMediaRootDirectory, destination: canvasMediaPath, onCommitted: id => canvasStandardMedia.ensure(id) });
const mediaWriterOwners = new Set();
handleDesktop("desktop:write-canvas-media-chunk", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地画布可以保存媒体" };
  const owner = event.sender.id;
  if (!mediaWriterOwners.has(owner)) {
    mediaWriterOwners.add(owner);
    event.sender.once('destroyed', () => {
      mediaWriterOwners.delete(owner);
      // Keep the storage gate until pending file operations and handles drain.
      void canvasMediaWriter.disposeOwner(owner).then(() => {
        for (const [token, tokenOwner] of storageMediaTokens) if (tokenOwner === owner) storageMediaTokens.delete(token);
      }).catch(() => { /* Retain the gate if disposal cannot be confirmed. */ });
    });
  }
  return withProjectStorage('write', async () => {
    const result = await canvasMediaWriter.write(owner, payload);
    if (payload.action === 'begin' && result.success) {
      if (event.sender.isDestroyed()) { await canvasMediaWriter.disposeOwner(owner); return {success:false,error:'媒体所属页面已关闭',code:'MEDIA_OWNER_DISPOSED'}; }
      storageMediaTokens.set(result.token,owner);
    }
    // A rejected overlapping request does not end the in-flight owner session.
    // Another renderer must not be able to clear its migration/save gate either.
    if (payload.token && storageMediaTokens.get(payload.token) === owner && !result.sessionRetained
      && (payload.action === 'commit' || payload.action === 'abort' || !result.success)) storageMediaTokens.delete(payload.token);
    return result;
  });
});
handleDesktop("desktop:read-canvas-media", (_event, payload = {}) => withProjectStorage('read', () => readCanvasMedia(payload)));
handleDesktop("desktop:get-canvas-media-url", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地页面可以读取图片" };
  return withProjectStorage('read', () => canvasMediaProtocol.getUrl(payload.id));
});
const canvasMediaLocation = require('./canvas-media-location.cjs')({
  directory: canvasMediaRootDirectory,
  getUrl: id => canvasMediaProtocol.getUrl(id),
  standardize: id => canvasStandardMedia.ensure(id),
  openPath: directory => shell.openPath(directory),
  showItemInFolder: file => shell.showItemInFolder(file)
});
function isCanvasMediaLocationCaller(event) {
  return event.senderFrame === event.sender.mainFrame && isLocalAppPage(event.senderFrame?.url || "");
}
handleDesktop("desktop:get-canvas-media-location", (event, payload = {}) => {
  if (!isCanvasMediaLocationCaller(event)) return { success: false, error: "仅本地资产页面可以查看原图位置" };
  return withProjectStorage('read', () => canvasMediaLocation.get(payload?.ref));
});
handleDesktop("desktop:show-canvas-media-in-folder", (event, payload = {}) => {
  if (!isCanvasMediaLocationCaller(event)) return { success: false, error: "仅本地资产页面可以打开原图位置" };
  return withProjectStorage('read', () => canvasMediaLocation.show(payload?.ref));
});
handleDesktop("desktop:delete-canvas-media", (event, payload = {}) => {
  if (!isCanvasMediaLocationCaller(event)) return { success: false, error: "仅本地资产页面可以删除原图文件" };
  return withProjectStorage('write', () => {
    const loc = canvasMediaLocation.get(payload?.ref);
    if (!loc?.success || !loc.filePath) return { success: false, error: loc?.error || "未找到对应的本地原图文件" };
    try {
      if (fs.existsSync(loc.filePath)) fs.unlinkSync(loc.filePath);
      return { success: true, filePath: loc.filePath };
    } catch (error) {
      return { success: false, error: error?.message || "本地文件删除失败" };
    }
  });
});
handleDesktop("desktop:write-export-artifact", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return {success:false, error:"仅本地工具页面可以保存导出文件"};
  return withProjectStorage('write', () => writeExportArtifact(payload));
});
handleDesktop("desktop:read-export-artifact", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return {success:false, error:"仅本地工具页面可以读取导出文件"};
  return withProjectStorage('read', () => readExportArtifact(payload));
});
handleDesktop("desktop:get-local-data-config", (event) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以读取本地存储配置" };
  return withProjectStorage('read', () => ({ success: true, mode: "disk", directory: localDataRootDirectory() }));
});
handleDesktop("desktop:write-local-data", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以写入本地数据" };
  return withProjectStorage('write', () => writeLocalData(payload));
});
handleDesktop("desktop:read-local-data", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以读取本地数据" };
  return withProjectStorage('read', () => readLocalData(payload));
});
handleDesktop("desktop:read-project-hub-state", (event) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以读取项目文件夹" };
  return withProjectStorage('read', async () => await folderProjects.existing() || readProjectHubState());
});
handleDesktop('desktop:folder-project', (_event, action) =>
  withProjectStorage('write', () => folderProjects.action(action)));
const projectVersions = require('./project-versions.cjs')({
  folders:folderProjects, legacy:canvasBackupDirectory, readMedia:readCanvasMedia, writeMedia:writeCanvasMedia
});
let savingVersion = false;
handleDesktop('desktop:project-versions', async (event, action) => {
  if (!workspaceSource(event) || typeof action?.id!=='string' || !/^[\w-]{1,100}$/.test(action.id))
    return {success:false,error:'请从工作台设置中选择项目。'};
  if (savingVersion) return {success:false,error:'备份或恢复仍在进行，请稍后刷新。'};
  if (action.op==='list') return withProjectStorage('read',()=>projectVersions(action));
  return trackDesktopExport(async()=>{
    savingVersion=true;
    try {
      // Flush only matching editors before taking the folder lock. A pending
      // editor save itself needs that lock. Restoring never mutates the source.
      if(action.op==='create') {
        const selected=JSON.stringify(action.id);
        const ok=await withCloseTimeout(mainWindow.webContents.executeJavaScript(
          '(async()=>{for(const tab of tabs.values()){'+
          'if(!isNodeCanvasTab(tab))continue;'+
          'const url=new URL(safeWebviewCall(tab.view,"getURL","")||tab.url);'+
          'if(url.searchParams.get("studio")==="ps")continue;'+
          'const id=url.searchParams.get("project");if(id&&id!=='+selected+')continue;'+
          'const r=await saveTabBeforeClose(tab);if(!r.success||!r.supported)return false;'+
          '}return true})()',true),120000,'画布保存超时');
        if(!ok) return {success:false,error:'画布尚未安全保存，请等待编辑或生成完成后再备份。'};
      }
      return await withProjectStorage('write',()=>projectVersions(action));
    } catch {
      return {success:false,error:'尚未确认画布保存完成，未创建备份。'};
    } finally { savingVersion=false; }
  });
});
handleDesktop("desktop:write-project-hub-state", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以保存项目文件夹" };
  return withProjectStorage('write', () => writeProjectHubState(payload));
});
const meigen = require('./meigen-sync.cjs')({previewRoot,offline:Boolean(process.env.WANDOU_TEST_USER_DATA_DIR)});
app.once('before-quit',()=>meigen.stop());
handleDesktop('desktop:meigen-catalog',async(event,since)=>{
  if (!workspaceSource(event)) return null;
  const snapshot=await meigen.read();
  return snapshot.syncedAt===since ? null : snapshot;
});
let onlineSkillLibrary;
function getOnlineSkillLibrary(){
  onlineSkillLibrary ??= require('./skill-online.cjs')({
    previewRoot,offline:Boolean(process.env.WANDOU_TEST_USER_DATA_DIR),
    installed:()=>{ installedSkillsCache={savedAt:0,items:[]};return publicInstalledSkills(); },
    confirm:async name=>{
      const result=await dialog.showMessageBox(mainWindow,{
        type:'question',buttons:['取消','下载规则'],defaultId:0,cancelId:0,title:'下载官方 Skill',
        message:'从 Anthropic 官方仓库导入「'+name+'」的文字规则？',
        detail:'只下载指定版本的 SKILL.md 和许可证，在校验后保存到 3.0技能目录。不安装脚本、工具、字体或模型。请先看原文，确认适用于你的创作。'
      });
      return result.response===1;
    }
  });
  return onlineSkillLibrary;
}
handleDesktop('desktop:online-skill-catalog',async(event,refresh)=>{
  if(!workspaceSource(event))return null;
  return getOnlineSkillLibrary().catalog(refresh===true);
});
handleDesktop('desktop:online-skill-action',async(event,action,name)=>{
  if(!workspaceSource(event))return {success:false,error:'请从工作台打开 Skill 管理'};
  const library=getOnlineSkillLibrary(),url=library.source(name);
  if(!url)return {success:false,error:'未找到此 Skill'};
  if(action==='source'){
    try {await shell.openExternal(url);return {success:true};}
    catch{return {success:false,error:'打开官方原文失败，请检查默认浏览器'}}
  }
  if(action!=='install')return {success:false,error:'此操作不可用'};
  const result=await library.install(name);
  if(result.success)installedSkillsCache={savedAt:0,items:[]};
  return result;
});
handleDesktop("desktop:list-skills", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return [];
  if (payload?.force) installedSkillsCache = { savedAt: 0, items: [] };
  return publicInstalledSkills();
});
handleDesktop("desktop:read-skill", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以读取 Skill" };
  return readInstalledSkill(payload);
});
handleDesktop("desktop:import-skill", (event) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以导入 Skill" };
  return importPersonalSkill();
});
handleDesktop("desktop:delete-skill", (event, payload = {}) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以删除 Skill" };
  return deletePersonalSkill(payload);
});
handleDesktop("desktop:open-skill-directory", (event) => {
  if (!isLocalAppPage(event.senderFrame?.url || "")) return { success: false, error: "仅本地工具页面可以打开 Skill 目录" };
  return openPersonalSkillDirectory();
});
handleDesktop("desktop:get-canvas-backup-directory", () => ({
  directory: canvasBackupRootDirectory()
}));

function isProjectStorageSettingsCaller(event) {
  if (event.senderFrame !== event.sender.mainFrame || !isLocalAppPage(event.senderFrame?.url || '')) return false;
  try { return ['index.html','homepage-test.html','asset-library.html','asset-library-test.html'].includes(path.basename(fileURLToPath(event.senderFrame.url)).toLowerCase()); }
  catch (_error) { return false; }
}
async function inspectStorageMigrationTabs() {
  if (!mainWindow || mainWindow.isDestroyed() || !shellReady) throw Error('页面尚未准备好，请稍后再试');
  if (activeCanvasApiCount || activeDesktopExports.size) throw Error('仍有生成、导出或识别请求正在运行，请完成后再迁移');
  const result = await withCloseTimeout(mainWindow.webContents.executeJavaScript(`(async()=>{
    for (const tab of tabs.values()) {
      if (tab.suspended) continue;
      let name='';try{name=new URL(tab.url).pathname.split('/').pop().toLowerCase()}catch{}
      if (!isNodeCanvasTab(tab)) {
        if (!['index.html','homepage-test.html','asset-library.html','asset-library-test.html'].includes(name)) return {success:false,error:'请先完成任务并关闭其他工具标签：'+(tab.title||name)};
        continue;
      }
      if (!tab.domReady || safeWebviewCall(tab.view,'isLoading',true)) return {success:false,error:'画布仍在加载，请稍后再试'};
      const state=await tab.view.executeJavaScript("({pending:(typeof nodes!=='undefined'&&nodes.some(n=>n.pending||n.promptRefineLoading))||(typeof psdJobs!=='undefined'&&psdJobs.size>0)||(typeof vectorJobs!=='undefined'&&vectorJobs.size>0)||(typeof audioJobs!=='undefined'&&audioJobs.size>0)||(typeof assistantSending!=='undefined'&&assistantSending)})");
      if (state.pending) return {success:false,error:'画布仍在生成或处理图片，请完成后再迁移：'+tab.title};
    }
    return {success:true};
  })()`), 60000, '页面状态检查暂未完成，已停止本次迁移。请等待页面恢复后重试');
  if (!result?.success) throw Error(result?.error || '无法确认所有画布状态，已停止迁移');
}
async function requestProjectStorageMigration(payload) {
  if (storageMigrationPreparing || updateInProgress) return {success:false,error:'正在执行其他保存或更新操作，请稍后重试'};
  storageMigrationPreparing=true;
  try {
    if (!mainWindow || mainWindow.isDestroyed()) throw Error('主窗口不可用');
    mainWindow.setEnabled(false);
    await inspectStorageMigrationTabs();
    reportProjectStorageProgress({phase:'saving',message:'正在保存并核对所有打开的画布…'});
    const report=await withCloseTimeout(mainWindow.webContents.executeJavaScript('saveAllOpenWorkflows()'), 120000, '迁移前保存暂未完成，已停止本次迁移。原数据目录未变');
    if (!report?.success) throw Error('画布保存未通过：'+(report?.failures||[]).map(item=>item.tabTitle+' '+(item.error||'')).join('；'));
    await inspectStorageMigrationTabs();
    if (storageMediaTokens.size) throw Error('原图仍在写入，请等待保存完成后再迁移');
    canvasStandardMedia.pause();
    await projectStorage.freeze();
    if (activeCanvasApiCount || storageMediaTokens.size || activeDesktopExports.size) throw Error('仍有后台任务或导出文件，请完成后重试');
    await projectStorage.prepare(payload);
    getApplicationSession().flushStorageData();
    reportProjectStorageProgress({phase:'restarting',message:'已保存，软件将重启并迁移。旧目录会完整保留。'});
    // After this point all project writers are frozen. Startup performs the copy
    // before any editing page exists; pagehide cannot race with the source copy.
    setTimeout(()=>{allowWindowClose=true;app.relaunch();app.quit();},250);
    return {success:true,restarting:true};
  } catch(error) {
    projectStorage.unfreeze();storageMigrationPreparing=false;canvasStandardMedia.resume();
    if(mainWindow&&!mainWindow.isDestroyed())mainWindow.setEnabled(true);
    reportProjectStorageProgress({phase:'error',message:error.message});
    return {success:false,error:error.message};
  }
}
handleDesktop('desktop:get-project-storage-info',async(event)=>{
  if(!isProjectStorageSettingsCaller(event))return{success:false,error:'仅本地存储设置可以查看项目目录'};
  return {...await projectStorage.info(),profileDirectory:app.getPath('userData'),
    browserSessionDirectory:applicationSession?.storagePath || '',
    browserSessionLegacyDirectory:app.getPath('userData'),
    browserSessionMigration:browserSessionInfo ? {migrated:Boolean(browserSessionInfo.migrated),resumed:Boolean(browserSessionInfo.resumed),files:browserSessionInfo.files,bytes:browserSessionInfo.bytes} : null,
    originalFiles:canvasStandardMedia.info()};
});
handleDesktop('desktop:get-storage-usage',(event)=>{
  if(!isProjectStorageSettingsCaller(event))return {success:false,error:'仅本地存储设置可以查看存储占用'};
  return withProjectStorage('read',()=>storageMaintenance.info());
});
handleDesktop('desktop:clear-network-cache',(event)=>{
  if(!isProjectStorageSettingsCaller(event))return {success:false,error:'仅本地存储设置可以清理网络缓存'};
  return storageMaintenance.clearCache();
});
handleDesktop('desktop:choose-project-storage-directory',async(event,payload={})=>{
  if(!isProjectStorageSettingsCaller(event))return{success:false,error:'仅本地存储设置可以选择项目目录'};
  try {
    if(payload?.useDefault===true)return await projectStorage.chooseDefault();
    const selected=await dialog.showOpenDialog(mainWindow,{title:'选择磁盘或父目录（将建立“豌豆AI数据”）',properties:['openDirectory','createDirectory']});
    if(selected.canceled||!selected.filePaths.length)return{success:false,canceled:true};
    return await projectStorage.choose(selected.filePaths[0]);
  }catch(error){return{success:false,error:error.message};}
});
handleDesktop('desktop:request-project-storage-migration',(event,payload={})=>{
  if(!isProjectStorageSettingsCaller(event))return{success:false,error:'仅本地存储设置可以迁移项目目录'};
  return requestProjectStorageMigration(payload);
});

app.whenReady().then(async () => {
  if(!primaryInstance)return;
  if(upgradePlan.legacy && previewRoot===upgradePlan.root){
    for(;;){
      try {
        let view;
        try{
          if(!fs.existsSync(path.join(previewProfile,'升级记录.json'))){
            view=await require('./setup-window.cjs')({busy:()=>true,call:()=>({upgrading:true})});
          }
          await upgrade.migrate(upgradePlan,{progress:message=>{
            const m=message.match(/(\d+) \/ (\d+)$/);
            const pct=m?Math.floor((message.includes('恢复')?50:0)+50*Number(m[1])/Number(m[2])):0;
            view?.update({message,pct})
          },link:shell});
        }finally{if(view&&!view.win.isDestroyed())view.win.destroy()}
        projectStorage=openProjectStorage();break;
      } catch(e) {
        const result=await dialog.showMessageBox({type:'error',title:'旧项目未迁移',message:'已保留旧项目，未打开空白工作台。',detail:e.message,buttons:['重试','退出'],defaultId:0,cancelId:1});
        if(result.response!==0){app.quit();return}
      }
    }
  }
  meigen.start();
  while(true){
    try{await projectStorage.prepareStartup();await projectStorage.available();break;}
    catch(error){const choice=await dialog.showMessageBox({type:'error',title:'项目存储目录不可用',message:error.message,buttons:['重试','退出'],defaultId:0,cancelId:1,noLink:true});if(choice.response!==0){app.quit();return;}}
  }
  // Even an in-memory BrowserWindow initializes Chromium's default storage on
  // Windows. Keep all webContents closed until the old browser library has been
  // copied and verified; otherwise its LevelDB LOCK files cannot be read.
  let migration;
  try{migration=await projectStorage.initialize();}
  catch(error){await dialog.showMessageBox({type:'error',title:'项目存储初始化失败',message:error.message,buttons:['退出']});app.quit();return;}
  if(migration?.success===false)await dialog.showMessageBox({type:'warning',title:'项目迁移未完成',message:'仍使用原目录，原数据没有删除。',detail:migration.error,buttons:['继续使用原目录']});
  while (true) {
    try {
      await projectStorage.available();
      browserSessionInfo = await browserSessionStorage.prepare();
      if (path.resolve(browserSessionInfo.sessionPath).toLowerCase() !== path.join(projectStorage.root(),'browser-session').toLowerCase()) throw new Error('浏览器存储不在已选择的受管项目目录');
      browserSessionInfo.indexedDbRecovery = await require('./indexeddb-startup-recovery.cjs').recover({
        sessionPath: browserSessionInfo.sessionPath,
        assertInactive: async () => {
          await projectStorage.available();
          if (!primaryInstance || !app.hasSingleInstanceLock() || applicationSession || webContents.getAllWebContents().length) throw new Error('工作台缓存正在使用，不能恢复');
          return true;
        }
      });
      applicationSession = session.fromPath(browserSessionInfo.sessionPath);
      if (path.resolve(applicationSession.storagePath) !== path.resolve(browserSessionInfo.sessionPath)) throw new Error('浏览器存储路径核验失败');
      break;
    } catch (error) {
      // A missing or unverified target is never replaced by a fresh defaultSession.
      // Once a session exists, restarting is required; do not re-import over it.
      const buttons=applicationSession ? ['退出'] : ['重试','退出'];
      const choice=await dialog.showMessageBox({type:'error',title:'工作台存储初始化失败',message:error.message,detail:'旧数据会保留，不会打开空白工作台。请恢复目标磁盘或写入权限后重试。',buttons,defaultId:0,cancelId:buttons.length-1,noLink:true});
      if(applicationSession || choice.response!==0){app.quit();return;}
    }
  }
  // Explicitly reset the project profile's route on each launch, including
  // reused profiles. A failed override must not lock users out of offline work.
  try {
    await withCloseTimeout(applicationSession.setProxy({mode:'direct'}), 1500, '设置工作台直连超时');
  } catch {
    console.warn('工作台网络配置未能重置，保留本次启动的直连设置。');
  }
  applicationSession.protocol.handle('wandou-media', request => canvasMediaProtocol.handle(request));
  const speech = require('./speech-model.cjs');
  const model = speech.createSpeechModel(process.env.WANDOU_TEST_USER_DATA_DIR
    ? {root:path.join(previewRoot,'speech-test')}
    : {fallbackRoot:path.join(process.env.LOCALAPPDATA || os.homedir(),'豌豆工作站','语音',speech.version)});
  applicationSession.protocol.handle('wandou-speech',require('./speech-bridge.cjs')({
    handleDesktop, trusted:workspaceSource, model, files:speech.files
  }));
  app.once('will-quit',()=>model.cancel());
  applicationStorageReady=true;
  applicationStorageStarting=false;
  createWindow();
  const originalFilesTimer = setTimeout(() => { void canvasStandardMedia.start(); }, 4000);
  originalFilesTimer.unref?.();
  if(storageProgressWindow&&!storageProgressWindow.isDestroyed())storageProgressWindow.destroy();storageProgressWindow=null;
  const testCloseDelay = Number(process.env.WANDOU_TEST_CLOSE_AFTER_MS || 0);
  if (Number.isInteger(testCloseDelay) && testCloseDelay >= 1000 && testCloseDelay <= 60000) {
    setTimeout(() => {
      // Packaged smoke tests use the normal close request, including renderer save
      // verification, instead of terminating the Electron process directly.
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.close();
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.executeJavaScript("document.getElementById('closeDialogConfirm')?.click()", true).catch(() => {});
        }
      }, 500);
    }, testCloseDelay);
  }
  const cleanupTimer = setTimeout(() => {
    cleanupStalePortableInstallBackups();
    cleanupStalePortableUpdateStages();
  }, 2500);
  cleanupTimer.unref?.();
  const completedStageTimer = setTimeout(() => { cleanupStalePortableUpdateStages(); }, 45 * 1000);
  completedStageTimer.unref?.();
  const stageCleanupTimer = setInterval(() => { cleanupStalePortableUpdateStages(); }, 10 * 60 * 1000);
  stageCleanupTimer.unref?.();
});
app.on('before-quit', () => {
  try { applicationSession?.flushStorageData(); } catch (_) {}
  try { portalSession?.cookies?.flushStore(); } catch (_) {}
  try { portalSession?.flushStorageData(); } catch (_) {}
});
app.on("window-all-closed", () => { if (!applicationStorageStarting && process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (applicationStorageReady && applicationSession && !storageMigrationPreparing && !storageOutageHandling && BrowserWindow.getAllWindows().length === 0) createWindow(); });
