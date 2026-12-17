'use strict';
// Drošais tilts starp saskarni un diska piekļuvi. Saskarne neredz Node, tikai šīs funkcijas.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(channel, ...args) {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

contextBridge.exposeInMainWorld('cuerator', {
  call,
  on(channel, fn) {
    const allowed = ['disk:changed', 'media:updated', 'intake:progress', 'menu:rescan', 'menu:home', 'menu:undo', 'menu:redo', 'app:willClose', 'delivery:progress', 'publish:progress', 'publish:authorSync', 'update:status'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
  flushed() { ipcRenderer.send('app:flushed'); },
  pathForFile(file) {
    try { return webUtils.getPathForFile(file); } catch { return null; }
  },
});
