const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('barlume', {
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  settingsGet: () => ipcRenderer.invoke('settings:get'),
  settingsSet: (patch) => ipcRenderer.invoke('settings:set', patch),
  windowSetPosition: (preset) => ipcRenderer.invoke('window:setPosition', preset),
  shortcutsGet: () => ipcRenderer.invoke('shortcuts:get'),
  shortcutsSet: (next) => ipcRenderer.invoke('shortcuts:set', next),
  shortcutsCapture: (on) => ipcRenderer.invoke('shortcuts:capture', on),
  quitApp: () => ipcRenderer.send('app:quit'),
  ask: (payload) => ipcRenderer.send('ask', payload),
  cancelAsk: () => ipcRenderer.invoke('ask:cancel'),
  watchToggle: () => ipcRenderer.invoke('watch:toggle'),
  watchState: () => ipcRenderer.invoke('watch:state'),
  signalLogGet: () => ipcRenderer.invoke('signalLog:get'),
  setIgnoreMouse: (v) => ipcRenderer.send('mouse:ignore', v),
  openPane: (url) => ipcRenderer.send('open-pane', url),
  log: (msg) => ipcRenderer.send('log', msg),
  strategyList: () => ipcRenderer.invoke('strategy:list'),
  strategySave: (fields) => ipcRenderer.invoke('strategy:save', fields),
  strategyDelete: (id) => ipcRenderer.invoke('strategy:delete', id),
  strategyToggle: (id) => ipcRenderer.invoke('strategy:toggle', id),
  tradeLogGet: () => ipcRenderer.invoke('tradeLog:get'),
  on: (channel, cb) => {
    const allowed = ['capture:state', 'llm:start', 'llm:token', 'llm:done', 'llm:error', 'status', 'overlay:scroll', 'overlay:focus-input', 'overlay:panic', 'shortcuts:changed', 'trade:log'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  }
});
