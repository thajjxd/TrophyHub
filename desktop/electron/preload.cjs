const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('trophyhubDesktop', {
  backendUrl: 'http://127.0.0.1:18472',
  steamLoginPopup: () => ipcRenderer.invoke('steam:loginPopup'),
  clearSteamSession: () => ipcRenderer.invoke('steam:clearSession'),
  psnLoginPopup: () => ipcRenderer.invoke('psn:loginPopup'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  overlayGetConfig: () => ipcRenderer.invoke('overlay:getConfig'),
  overlayToggle: (forceState) => ipcRenderer.invoke('overlay:toggle', forceState),
  overlayUpdateConfig: (patch) => ipcRenderer.invoke('overlay:updateConfig', patch),
  onOverlayConfig: (cb) => {
    const handler = (_event, cfg) => cb(cfg);
    ipcRenderer.on('overlay:configChanged', handler);
    return () => ipcRenderer.removeListener('overlay:configChanged', handler);
  },
});
