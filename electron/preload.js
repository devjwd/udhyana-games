/* eslint-disable @typescript-eslint/no-require-imports */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  printReceipt: (options) => ipcRenderer.invoke('print-receipt', options),
  openTvScreen: (options) => ipcRenderer.invoke('open-tv-screen', options),
});

contextBridge.exposeInMainWorld('terminalAPI', {
  searchMembers: (query) => ipcRenderer.invoke('terminal:search-members', query),
  fetchLiveState: () => ipcRenderer.invoke('terminal:fetch-live'),
  checkoutOrder: (orderPayload) => ipcRenderer.invoke('terminal:checkout', orderPayload),
  sessionAction: (action, payload) => ipcRenderer.invoke('terminal:session-action', { action, payload }),
  getConfig: () => ipcRenderer.invoke('terminal:get-config'),
  getLocalDbPath: () => ipcRenderer.invoke('terminal:get-local-db-path'),
  loadLocalState: () => ipcRenderer.invoke('terminal:load-local-state'),
  saveLocalState: (data) => ipcRenderer.invoke('terminal:save-local-state', data),
  loadAppState: () => ipcRenderer.invoke('terminal:load-app-state'),
  saveAppState: (data) => ipcRenderer.invoke('terminal:save-app-state', data),
  onTvStateUpdate: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('tv:state-updated', handler);
    return () => ipcRenderer.removeListener('tv:state-updated', handler);
  },
});

contextBridge.exposeInMainWorld('tvAPI', {
  getConfigs: () => ipcRenderer.invoke('tv:get-configs'),
  saveConfigs: (configs) => ipcRenderer.invoke('tv:save-configs', configs),
  saveStation: (params) => ipcRenderer.invoke('tv:save-station', params),
  controlTv: (payload) => ipcRenderer.invoke('tv:control', payload),
});

contextBridge.exposeInMainWorld('podMediaAPI', {
  playVideo: (params) => ipcRenderer.invoke('pod:play-video', params),
  stopVideo: (params) => ipcRenderer.invoke('pod:stop-video', params),
  getVideos: () => ipcRenderer.invoke('pod:get-videos'),
});
