'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (path, content) => ipcRenderer.invoke('file:save', { path, content }),
  saveFileAs: (content, suggestedName) =>
    ipcRenderer.invoke('file:saveAs', { content, name: suggestedName }),
  exportPng: (dataUrl, suggestedName) =>
    ipcRenderer.invoke('file:exportPng', { dataUrl, name: suggestedName }),
  confirmDiscard: (name) => ipcRenderer.invoke('app:confirmDiscard', name),
  setDirty: (dirty) => ipcRenderer.send('app:setDirty', !!dirty),
  closeWindow: () => ipcRenderer.send('app:close'),
  onMenu: (cb) => {
    ipcRenderer.on('menu', (_e, command) => cb(command));
  },
  onOpenFile: (cb) => {
    ipcRenderer.on('open-file', (_e, payload) => cb(payload));
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
  platform: process.platform,
});
