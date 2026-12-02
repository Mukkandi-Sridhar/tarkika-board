// Minimal Electron entry used only by make-icon.mjs to render the icon.
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true });
  w.loadURL('about:blank');
});
