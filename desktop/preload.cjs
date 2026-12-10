const { contextBridge, ipcRenderer } = require('electron');

const UPDATE_STATE_CHANNEL = 'tableforge:updates:state';

contextBridge.exposeInMainWorld('tableforgeDesktop', {
  platform: process.platform,
  isDesktop: true,
  theme: {
    get: () => ipcRenderer.invoke('tableforge:theme:get'),
    set: (preference) => ipcRenderer.invoke('tableforge:theme:set', preference),
  },
  updates: {
    getState: () => ipcRenderer.invoke('tableforge:updates:get'),
    check: () => ipcRenderer.invoke('tableforge:updates:check'),
    install: () => ipcRenderer.invoke('tableforge:updates:install'),
    dismiss: () => ipcRenderer.invoke('tableforge:updates:dismiss'),
    openReleasePage: () => ipcRenderer.invoke('tableforge:updates:open-release'),
    onState: (callback) => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on(UPDATE_STATE_CHANNEL, listener);
      return () => ipcRenderer.removeListener(UPDATE_STATE_CHANNEL, listener);
    },
  },
});
