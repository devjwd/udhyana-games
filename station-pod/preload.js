const {ipcRenderer,contextBridge}=require('electron');
contextBridge.exposeInMainWorld('pod',{subscribe:fn=>ipcRenderer.on('snapshot',(_,s)=>fn(s))});
