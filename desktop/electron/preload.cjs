const { contextBridge, ipcRenderer } = require('electron');

const localToken = ipcRenderer.sendSync('app:getLocalToken') || '';

contextBridge.exposeInMainWorld('trophyhubDesktop', {
  backendUrl: 'http://127.0.0.1:18472',
  localToken,
  steamLoginPopup: () => ipcRenderer.invoke('steam:loginPopup'),
  clearSteamSession: () => ipcRenderer.invoke('steam:clearSession'),
  psnLoginPopup: () => ipcRenderer.invoke('psn:loginPopup'),
  savePsnSession: (payload) => ipcRenderer.invoke('psn:saveSession', payload),
  clearPsnSession: () => ipcRenderer.invoke('psn:clearSession'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  overlayGetConfig: () => ipcRenderer.invoke('overlay:getConfig'),
  overlayToggle: (forceState) => ipcRenderer.invoke('overlay:toggle', forceState),
  overlayUpdateConfig: (patch) => ipcRenderer.invoke('overlay:updateConfig', patch),
  onOverlayConfig: (cb) => {
    const handler = (_event, cfg) => cb(cfg);
    ipcRenderer.on('overlay:configChanged', handler);
    return () => ipcRenderer.removeListener('overlay:configChanged', handler);
  },
  updaterGetStatus: () => ipcRenderer.invoke('updater:getStatus'),
  updaterCheck: () => ipcRenderer.invoke('updater:check'),
  updaterStartDownload: () => ipcRenderer.invoke('updater:startDownload'),
  updaterInstallNow: () => ipcRenderer.invoke('updater:installNow'),
  onUpdaterStatus: (cb) => {
    const handler = (_event, st) => cb(st);
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  },
});
