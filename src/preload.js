'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => { ipcRenderer.on(channel, (_, data) => fn(data)); };

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state'),
  saveSettings: (patch) => ipcRenderer.invoke('save-settings', patch),
  getBreak: () => ipcRenderer.invoke('break-info'),
  action: (name) => ipcRenderer.invoke('action', name),
  onTick: on('tick'),
  onState: on('state'),
  onBreakEnding: on('break-ending'),
});
