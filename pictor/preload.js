// Safe bridge between the UI and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),

  openImage: () => ipcRenderer.invoke('dialog:open-image'),
  readClipboardImage: () => ipcRenderer.invoke('clipboard:read-image'),
  saveBytes: (opts) => ipcRenderer.invoke('dialog:save-bytes', opts),
  savePDF: (opts) => ipcRenderer.invoke('dialog:save-pdf', opts),
  savePDFPages: (opts) => ipcRenderer.invoke('dialog:save-pdf-pages', opts),

  saveProject: (opts) => ipcRenderer.invoke('project:save', opts),
  openProject: (opts) => ipcRenderer.invoke('project:open', opts),
  removeRecent: (fp, kind) => ipcRenderer.invoke('recent:remove', fp, kind),
  fileExists: (fp) => ipcRenderer.invoke('file:exists', fp),
  syncStat: (fp) => ipcRenderer.invoke('sync:stat', fp),
  syncLock: (opts) => ipcRenderer.invoke('sync:lock', opts),
  syncReadLock: (fp) => ipcRenderer.invoke('sync:readLock', fp),
  pendingOpen: () => ipcRenderer.invoke('app:pending-open'),
  onOpenPath: (cb) => ipcRenderer.on('app:open-path', (_e, p) => cb(p)),
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },

  mediaSession: () => ipcRenderer.invoke('media:session'),
  pickMedia: (opts) => ipcRenderer.invoke('media:pick', opts),
  addMediaPath: (opts) => ipcRenderer.invoke('media:addPath', opts),
  addMediaData: (opts) => ipcRenderer.invoke('media:addData', opts),
  mediaDataURL: (opts) => ipcRenderer.invoke('media:dataURL', opts),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),

  listBackgrounds: () => ipcRenderer.invoke('bg:list'),
  addBackground: () => ipcRenderer.invoke('bg:add'),
  removeBackground: (id) => ipcRenderer.invoke('bg:remove', id),

  startEyedropper: () => ipcRenderer.invoke('eyedropper:start'),
  getShot: () => ipcRenderer.invoke('eyedropper:get-shot'),
  sendEyedropperResult: (value) => ipcRenderer.send('eyedropper:result', value),

  onCloseRequest: (cb) => ipcRenderer.on('app:close-request', () => cb()),
  confirmClose: () => ipcRenderer.send('app:confirm-close'),
});
