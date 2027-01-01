'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenlensOverlay', {
  onInit: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('capture:init', listener);
    return () => ipcRenderer.removeListener('capture:init', listener);
  },
  commitCapture: (rect) => ipcRenderer.invoke('capture:commit', rect),
  copyOnly: (rect) => ipcRenderer.invoke('capture:copy-only', rect),
  extractText: (rect) => ipcRenderer.invoke('capture:extract-text', rect),
  copyText: (text) => ipcRenderer.invoke('clipboard:write-text', text),
  cancel: () => ipcRenderer.send('capture:cancel'),
});
