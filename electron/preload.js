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
  pods: (action,arg) => ipcRenderer.invoke('pods:manage',action,arg),
  issuePodCode: (stationId) => ipcRenderer.invoke('terminal:issue-pod-code', stationId),
  bookingAction: (payload) => ipcRenderer.invoke('terminal:booking-action', payload),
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
  status: () => ipcRenderer.invoke('tv:status'),
  testStation: (params) => ipcRenderer.invoke('tv:test-station', params),
  removeStation: (id) => ipcRenderer.invoke('tv:remove-station', id),
  saveStation: (params) => ipcRenderer.invoke('tv:save-station', params),
  controlTv: (payload) => ipcRenderer.invoke('tv:control', payload),
});

