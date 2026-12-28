const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld('wandouDirectorNative', {
  convertBlend(file, requestId) {
    const source = webUtils.getPathForFile(file);
    if (!source) return Promise.resolve({success:false,error:'请选择本机磁盘上的 Blender 文件。'});
    return ipcRenderer.invoke('director:convert-blend', {source, requestId});
  },
  cancel(requestId) { ipcRenderer.send('director:cancel-blend', {requestId}); }
});

contextBridge.exposeInMainWorld("wandouDesktopTabs", {
  open: (url, title) => ipcRenderer.send("desktop:open-tab", { url, title })
});

// API 请求在主进程中执行，避免 file:// 页面被 Chromium 的 CORS 策略拦截。
contextBridge.exposeInMainWorld("wandouDesktopApi", {
  fetch: (url, request, requestId) => ipcRenderer.invoke("desktop:api-fetch", { url, request, requestId }),
  cancel: (requestId) => ipcRenderer.send("desktop:api-fetch-cancel", { requestId })
});

contextBridge.exposeInMainWorld("wandouShell", {
  onOpenTab: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("shell:open-tab", handler);
    return () => ipcRenderer.removeListener("shell:open-tab", handler);
  },
  onCloseRequested: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("desktop:request-close", handler);
    return () => ipcRenderer.removeListener("desktop:request-close", handler);
  },
  onDownloadResult: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("desktop:download-result", handler);
    return () => ipcRenderer.removeListener("desktop:download-result", handler);
  },
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("desktop:update-status", handler);
    return () => ipcRenderer.removeListener("desktop:update-status", handler);
  },
  onGuestRendererGone: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("desktop:guest-renderer-gone", handler);
    return () => ipcRenderer.removeListener("desktop:guest-renderer-gone", handler);
  },
  confirmClose: (verification) => ipcRenderer.invoke("desktop:confirm-close", verification),
  closeState: (payload) => ipcRenderer.send('desktop:close-state', payload),
  forceClose: () => ipcRenderer.invoke('desktop:force-close'),
  cancelClose: () => ipcRenderer.send("desktop:cancel-close"),
  markReady: () => ipcRenderer.send("desktop:shell-ready"),
  setTheme: (theme) => ipcRenderer.send("desktop:set-theme", theme),
  getTheme: () => ipcRenderer.invoke("desktop:get-theme"),
  onThemeChanged: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("desktop:theme-changed", handler);
    return () => ipcRenderer.removeListener("desktop:theme-changed", handler);
  },
  getClientConfig: () => ipcRenderer.invoke("desktop:get-client-config"),
  homeReady: () => ipcRenderer.send("desktop:home-ready"),
  requestStudioUpdate: version => ipcRenderer.invoke("desktop:request-studio-update", version),
  onStudioUpdateClick: callback => ipcRenderer.on("desktop:studio-update-click", (_event,version)=>callback(version)),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check-for-updates"),
  startUpdate: (updateInfo) => ipcRenderer.invoke("desktop:start-update", updateInfo),
  cancelUpdateDownload: () => ipcRenderer.invoke("desktop:cancel-update-download"),
  openUpdateDownloads: () => ipcRenderer.invoke("desktop:open-update-downloads"),
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
  openLocalPortal: (kind) => ipcRenderer.invoke("desktop:open-local-portal", kind),
  getPreviewAccount: () => ipcRenderer.invoke("desktop:preview-account"),
  generateMemberImage: input => ipcRenderer.invoke("desktop:canvas-order",input),
  callMemberText: input => ipcRenderer.invoke("desktop:canvas-text",input),
  getCanvasPricing: () => ipcRenderer.invoke("desktop:canvas-pricing"),
  sendWorkspace: value => ipcRenderer.invoke("desktop:workspace-send", value),
  takeWorkspace: token => ipcRenderer.invoke("desktop:workspace-take", token),
  finishWorkspace: (token,ok) => ipcRenderer.invoke("desktop:workspace-finish", token, ok),
  webTabAction: (id, action) => ipcRenderer.invoke("desktop:web-tab-action", id, action),
  openCanvasPreview: id => ipcRenderer.invoke("desktop:open-canvas-preview", id),
  getSaveDirectory: () => ipcRenderer.invoke("desktop:get-save-directory"),
  chooseSaveDirectory: () => ipcRenderer.invoke("desktop:choose-save-directory"),
  createSaveDirectory: (folderName) => ipcRenderer.invoke("desktop:create-save-directory", { folderName }),
  writeSaveFile: (filename, bytes, folderName = "") => ipcRenderer.invoke("desktop:write-save-file", { filename, bytes, folderName }),
  saveFileAs: (filename, bytes, mimeType = "") => ipcRenderer.invoke("desktop:save-file-as", { filename, bytes, mimeType }),
  copyImage: (bytes) => ipcRenderer.invoke("desktop:copy-image", { bytes }),
  writeCanvasBackup: (payload) => ipcRenderer.invoke("desktop:write-canvas-backup", payload),
  readCanvasBackups: (payload) => ipcRenderer.invoke("desktop:read-canvas-backups", payload),
  hasCanvasMedia: (payload) => ipcRenderer.invoke("desktop:has-canvas-media", payload),
  writeCanvasMedia: (payload) => ipcRenderer.invoke("desktop:write-canvas-media", payload),
  writeCanvasMediaChunk: (payload) => ipcRenderer.invoke("desktop:write-canvas-media-chunk", payload),
  readCanvasMedia: (payload) => ipcRenderer.invoke("desktop:read-canvas-media", payload),
  getCanvasMediaUrl: (payload) => ipcRenderer.invoke("desktop:get-canvas-media-url", payload),
  getProjectStorageInfo: () => ipcRenderer.invoke("desktop:get-project-storage-info"),
  getStorageUsage: () => ipcRenderer.invoke("desktop:get-storage-usage"),
  clearNetworkCache: () => ipcRenderer.invoke("desktop:clear-network-cache"),
  chooseProjectStorageDirectory: (options = {}) => ipcRenderer.invoke("desktop:choose-project-storage-directory", options),
  requestProjectStorageMigration: (payload) => ipcRenderer.invoke("desktop:request-project-storage-migration", payload),
  onProjectStorageProgress: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("desktop:project-storage-progress", handler);
    return () => ipcRenderer.removeListener("desktop:project-storage-progress", handler);
  },
  getCanvasMediaLocation: (ref) => ipcRenderer.invoke("desktop:get-canvas-media-location", { ref }),
  showCanvasMediaInFolder: (ref) => ipcRenderer.invoke("desktop:show-canvas-media-in-folder", { ref }),
  deleteCanvasMedia: (ref) => ipcRenderer.invoke("desktop:delete-canvas-media", { ref }),
  writeExportArtifact: (payload) => ipcRenderer.invoke("desktop:write-export-artifact", payload),
  readExportArtifact: (payload) => ipcRenderer.invoke("desktop:read-export-artifact", payload),
  getLocalDataConfig: () => ipcRenderer.invoke("desktop:get-local-data-config"),
  writeLocalData: (payload) => ipcRenderer.invoke("desktop:write-local-data", payload),
  readLocalData: (payload) => ipcRenderer.invoke("desktop:read-local-data", payload),
  readProjectHubState: () => ipcRenderer.invoke("desktop:read-project-hub-state"),
  folderProject: action => ipcRenderer.invoke("desktop:folder-project", action),
  projectVersions: action => ipcRenderer.invoke("desktop:project-versions", action),
  writeProjectHubState: (state) => ipcRenderer.invoke("desktop:write-project-hub-state", { state }),
  listSkills: (options = {}) => ipcRenderer.invoke("desktop:list-skills", options),
  onlineSkillCatalog: refresh => ipcRenderer.invoke("desktop:online-skill-catalog", refresh),
  speechModel: action => ipcRenderer.invoke('desktop:speech-model', action),
  onSpeechProgress: callback => {
    const receive = (_event, data) => callback(data);
    ipcRenderer.on('desktop:speech-progress', receive);
    return () => ipcRenderer.removeListener('desktop:speech-progress', receive);
  },
  meigenCatalog: (since = 0) => ipcRenderer.invoke("desktop:meigen-catalog", since),
  onlineSkillAction: (action, name) => ipcRenderer.invoke("desktop:online-skill-action", action, name),
  readSkill: (id) => ipcRenderer.invoke("desktop:read-skill", { id }),
  importSkill: () => ipcRenderer.invoke("desktop:import-skill"),
  deleteSkill: (id) => ipcRenderer.invoke("desktop:delete-skill", { id }),
  openSkillDirectory: () => ipcRenderer.invoke("desktop:open-skill-directory"),
  getCanvasBackupDirectory: () => ipcRenderer.invoke("desktop:get-canvas-backup-directory")
});
