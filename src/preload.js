'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getRules: () => ipcRenderer.invoke('rules:get'),
  listDrives: () => ipcRenderer.invoke('drives:list'),
  isAdmin: () => ipcRenderer.invoke('app:isAdmin'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  startScan: (root) => ipcRenderer.invoke('scan:start', root),
  cancelScan: () => ipcRenderer.invoke('scan:cancel'),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p),
  trash: (paths) => ipcRenderer.invoke('file:trash', paths),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  relaunchAdmin: () => ipcRenderer.invoke('app:relaunchAdmin'),
  onProgress: (cb) => ipcRenderer.on('scan:progress', (_e, m) => cb(m)),
  onDone: (cb) => ipcRenderer.on('scan:done', (_e, m) => cb(m)),
  onError: (cb) => ipcRenderer.on('scan:error', (_e, m) => cb(m))
});
