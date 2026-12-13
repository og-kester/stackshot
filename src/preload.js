'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Minimal, explicit surface. Renderer is otherwise sandboxed.
contextBridge.exposeInMainWorld('stackshot', {
  // state / lifecycle
  onDeckState: (cb) => {
    const l = (_e, snap) => cb(snap);
    ipcRenderer.on('deck:state', l);
    return () => ipcRenderer.removeListener('deck:state', l);
  },
  requestState: () => ipcRenderer.send('deck:request'),
  flush: () => ipcRenderer.send('deck:flush'),

  // capture flow
  onFlash: (cb) => ipcRenderer.on('deck:flash', () => cb()),
  onToast: (cb) => ipcRenderer.on('deck:toast', (_e, msg) => cb(msg)),

  // drag bridge
  startDrag: (ids, mode) => ipcRenderer.send('drag:start', { ids, mode }),

  // config — single source of truth lives in constants.js, fetched once
  getConfig: () => ipcRenderer.sendSync('config:get'),

  // per-card actions
  removeItem: (id) => ipcRenderer.send('deck:remove', id),
  copyItem: (id) => ipcRenderer.send('deck:copy', id),

  // hit-testing: tell main when the pointer is over real UI (vs transparent)
  setInteractive: (v) => ipcRenderer.send('palette:interactive', v),
  pointer: (phase) => ipcRenderer.send('palette:pointer', phase),
  onExpanded: (cb) => ipcRenderer.on('palette:expanded', (_e, v) => cb(v)),
  collapse: () => ipcRenderer.send('palette:collapse'),
  showMenu: () => ipcRenderer.send('palette:contextmenu'),
  quit: () => ipcRenderer.send('app:quit'),

  // overlay (capture window) only
  sendRegion: (region) => ipcRenderer.invoke('capture:region', region).catch(() => {}),
  cancelCapture: () => ipcRenderer.invoke('capture:cancel').catch(() => {})
});
