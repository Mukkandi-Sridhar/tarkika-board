// Exposes a small, typed API to the page. The page itself never gets Node or Electron access.
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { TkbApi, StageMessage } from '../shared/api';

const on = <T>(channel: string, cb: (v: T) => void) => {
  const h = (_e: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.removeListener(channel, h);
  };
};

let flushHandler: (() => Promise<void> | void) | null = null;
ipcRenderer.on('app:flush', async () => {
  try {
    await flushHandler?.();
  } finally {
    ipcRenderer.send('app:flushed');
  }
});

const api: TkbApi = {
  platform: process.platform,
  isStage: process.argv.includes('--tkb-stage'),
  boards: {
    list: () => ipcRenderer.invoke('boards:list'),
    load: (id) => ipcRenderer.invoke('boards:load', id),
    create: (title) => ipcRenderer.invoke('boards:create', title),
    save: (doc) => ipcRenderer.invoke('boards:save', doc),
    remove: (id) => ipcRenderer.invoke('boards:remove', id),
    lastOpened: () => ipcRenderer.invoke('boards:last'),
  },
  assets: {
    put: (bytes, mime) => ipcRenderer.invoke('assets:put', bytes, mime),
    readClipboardImage: () => ipcRenderer.invoke('assets:readClipboardImage'),
    writeClipboardImage: (asset) => ipcRenderer.invoke('assets:writeClipboardImage', asset),
  },
  native: {
    ocr: (png, ink) => ipcRenderer.invoke('native:ocr', png, ink),
    importPdf: (path) => ipcRenderer.invoke('native:importPdf', path),
    pathForFile: (file) => webUtils.getPathForFile(file),
  },
  library: {
    get: () => ipcRenderer.invoke('library:get'),
    importFiles: () => ipcRenderer.invoke('library:import'),
    addPlaceholder: (title, chapter) => ipcRenderer.invoke('library:placeholder', title, chapter),
    update: (id, patch) => ipcRenderer.invoke('library:update', id, patch),
    fill: (id, bytes, mime) => ipcRenderer.invoke('library:fill', id, bytes, mime),
    remove: (id) => ipcRenderer.invoke('library:remove', id),
    toAsset: (id) => ipcRenderer.invoke('library:toAsset', id),
    reveal: () => ipcRenderer.invoke('library:reveal'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (values) => ipcRenderer.invoke('settings:set', values),
  },
  stage: {
    open: () => ipcRenderer.invoke('stage:open'),
    close: () => ipcRenderer.invoke('stage:close'),
    isOpen: () => ipcRenderer.invoke('stage:isOpen'),
    send: (msg: StageMessage) => ipcRenderer.send('stage:send', msg),
    onMessage: (cb) => on<StageMessage>('stage:msg', cb),
    onRequestSnapshot: (cb) => on<void>('stage:requestSnapshot', cb),
    onStateChange: (cb) => on<boolean>('stage:state', cb),
    ready: () => ipcRenderer.send('stage:ready'),
  },
  app: {
    onBeforeQuit: (cb) => {
      // Only the current board's save runs on quit (opening another board replaces it).
      flushHandler = cb;
    },
    dataFolder: () => ipcRenderer.invoke('app:dataFolder'),
    revealData: () => ipcRenderer.invoke('app:revealData'),
    exportPng: (dataUrl, title) => ipcRenderer.invoke('app:exportPng', dataUrl, title),
  },
};

contextBridge.exposeInMainWorld('tkb', api);

// Menu actions (File › New Board, Edit › Undo, …) are forwarded to the page as DOM events.
ipcRenderer.on('menu:action', (_e, action: string) => {
  window.dispatchEvent(new CustomEvent('tkb-menu', { detail: action }));
});
