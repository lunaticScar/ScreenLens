'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenlensSettings', {
  getState: () => ipcRenderer.invoke('settings:get'),
  updateConfig: (patch) => ipcRenderer.invoke('settings:update', patch),
  rebindShortcut: (accelerator) => ipcRenderer.invoke('shortcut:rebind', accelerator),
  checkChromeStatus: () => ipcRenderer.invoke('chrome:check-status'),
  repairNativeHost: () => ipcRenderer.invoke('native-host:repair'),
  openExtensionFolder: () => ipcRenderer.invoke('extension:open-folder'),
  triggerCapture: () => ipcRenderer.invoke('capture:trigger'),
  onStatusUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('status:update', listener);
    return () => ipcRenderer.removeListener('status:update', listener);
  },
});
