// Tarkika Board — main process: windows, file access, the presenter → audience (stage) link.
import { app, BrowserWindow, ClipboardItem, Menu, clipboard, dialog, ipcMain, nativeImage, net, protocol, screen, session, shell } from 'electron';
import * as zlib from 'node:zlib';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Storage, atomicWrite, readJson, extToMime } from './storage';
import { Library } from './library';
import { TextFixer } from './textfix';

let fixer: TextFixer | null = null;
/** English word list (bundled), plus the AI vocabulary (loaded once, on first use). */
function textFixer(): TextFixer {
  if (!fixer) {
    let words = new Set<string>();
    // The English word list ships with the app (same on every system); the macOS one is a fallback.
    const bundled = app.isPackaged ? path.join(process.resourcesPath, 'words-en.txt.gz') : path.join(app.getAppPath(), 'resources', 'words-en.txt.gz');
    try {
      const text = fs.existsSync(bundled) ? zlib.gunzipSync(fs.readFileSync(bundled)).toString('utf8') : fs.readFileSync('/usr/share/dict/words', 'utf8');
      words = new Set(text.split('\n').map((w) => w.trim().toLowerCase()).filter(Boolean));
    } catch {
      /* no word list: ordinary words are left alone, only AI vocabulary is fixed */
    }
    fixer = new TextFixer(words);
  }
  return fixer;
}
import type { BoardDoc } from '../shared/model';
import { newId } from '../shared/model';
import type { StageMessage } from '../shared/api';

const isDev = process.env.TKB_DEV === '1';
const DEV_URL = 'http://localhost:5199';

// Tests run with their own throwaway folders.
if (process.env.TKB_USER_DATA) app.setPath('userData', process.env.TKB_USER_DATA);

// Only one copy of the app at a time, so two windows can never write the same board.
// A second launch (e.g. a double-click on the icon) only brings the first window forward: it exits at
// once, before it creates a window, starts the helper or touches the data folder.
const isPrimary = app.requestSingleInstanceLock();
if (!isPrimary) app.exit(0);

protocol.registerSchemesAsPrivileged([{ scheme: 'tkb', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

const dataRoot = process.env.TKB_DATA_DIR || path.join(app.getPath('documents'), 'Tarkika Board');
let storage: Storage;
let library: Library;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');


/** Path of the bundled native helper (handwriting recognition, PDF rendering). */
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const HELPER_MISSING = isMac
  ? 'The native helper is missing. Run: sh native/build.sh'
  : isWin
    ? 'Handwriting reading is not available on this system: the Windows helper is missing (build it with npm run build:native and the .NET 8 SDK). Everything else works.'
    : 'Handwriting reading and PDF import are not available on this system yet (they use the macOS helper). Everything else works.';
const PDF_UNAVAILABLE = 'PDF import is not available on this system yet (it uses the macOS helper). Everything else works.';

function helperPath(): string {
  if (isWin) {
    // Development builds keep one helper per arch (build/native/win-x64, win-arm64); installers ship this PC's one.
    return app.isPackaged ? path.join(process.resourcesPath, 'tkb-helper.exe') : path.join(app.getAppPath(), 'build', 'native', `win-${process.arch}`, 'tkb-helper.exe');
  }
  return app.isPackaged ? path.join(process.resourcesPath, 'tkb-helper') : path.join(app.getAppPath(), 'build', 'native', 'tkb-helper');
}

/** Pen strokes for the Windows ink recogniser, in the pixels of the picture sent with them. */
interface InkRequest {
  width: number;
  height: number;
  strokes: number[][];
}

function validInk(ink: unknown): InkRequest | undefined {
  const i = ink as InkRequest | undefined;
  if (!i || !(i.width > 0) || !(i.height > 0) || !Array.isArray(i.strokes)) return undefined;
  return { width: Number(i.width), height: Number(i.height), strokes: i.strokes.filter((s) => Array.isArray(s)).map((s) => s.map(Number)) };
}

function runHelper(args: string[], timeoutMs: number): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const exe = helperPath();
    if (!fs.existsSync(exe)) return resolve({ error: HELPER_MISSING });
    execFile(exe, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      try {
        const out = JSON.parse(String(stdout).trim().split('\n').pop() || '{}');
        resolve(out);
      } catch {
        resolve({ error: err ? (err.killed ? 'Timed out' : err.message) : 'No answer from the helper' });
      }
    });
  });
}

// ── Handwriting reader: one helper process stays running so the recogniser (Apple's or Windows') stays loaded ──
let reader: ChildProcess | null = null;
let readerBuf = '';
let readerSeq = 0;
const readerWaiting = new Map<number, (r: Record<string, unknown>) => void>();

function startReader(): ChildProcess | null {
  if (reader && reader.exitCode === null && !reader.killed) return reader;
  const exe = helperPath();
  if (!fs.existsSync(exe)) return null;
  // windowsHide: the Windows helper is a console program; without it Windows opens an empty console window.
  const p = spawn(exe, ['serve'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  readerBuf = '';
  // Writing to a reader that just died must never crash the app; the waiting request gets an error instead.
  p.stdin?.on('error', () => p.kill());
  p.stdout?.setEncoding('utf8');
  p.stdout?.on('data', (chunk: string) => {
    readerBuf += chunk;
    let nl: number;
    while ((nl = readerBuf.indexOf('\n')) >= 0) {
      const line = readerBuf.slice(0, nl);
      readerBuf = readerBuf.slice(nl + 1);
      try {
        const msg = JSON.parse(line) as Record<string, unknown>;
        const done = readerWaiting.get(Number(msg.id));
        if (done) {
          readerWaiting.delete(Number(msg.id));
          done(msg);
        }
      } catch {
        /* ignore a broken line */
      }
    }
  });
  const fail = () => {
    reader = null;
    for (const [, done] of readerWaiting) done({ error: 'The handwriting reader stopped; please try again.' });
    readerWaiting.clear();
  };
  p.on('exit', fail);
  p.on('error', fail);
  reader = p;
  return p;
}

/**
 * Reads handwriting. macOS reads the picture (Apple Vision). Windows reads the pen strokes themselves with
 * the Windows ink recogniser (the picture is passed along in case this PC has no recogniser installed).
 */
function readImage(file: string, timeoutMs = 30_000, ink?: InkRequest): Promise<Record<string, unknown>> {
  const p = startReader();
  if (!p?.stdin) {
    // Fall back to a one-off run.
    if (!ink) return runHelper(['ocr', file], timeoutMs);
    const req = path.join(path.dirname(file), 'ink.json');
    fs.writeFileSync(req, JSON.stringify({ path: file, ...ink }));
    return runHelper(['ink', req], timeoutMs);
  }
  const id = ++readerSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      readerWaiting.delete(id);
      p.kill(); // a stuck reader is replaced on the next request
      resolve({ error: 'Timed out' });
    }, timeoutMs);
    readerWaiting.set(id, (r) => {
      clearTimeout(timer);
      resolve(r);
    });
    p.stdin!.write(JSON.stringify(ink ? { id, cmd: 'ink', path: file, ...ink } : { id, cmd: 'ocr', path: file }) + '\n');
  });
}

app.on('will-quit', () => reader?.kill());

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

let presenter: BrowserWindow | null = null;
let stage: BrowserWindow | null = null;
let quitting = false;

function readSettings(): Record<string, unknown> {
  try {
    const s = readJson(settingsFile());
    return s && typeof s === 'object' ? (s as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
function writeSettings(values: Record<string, unknown>): void {
  atomicWrite(settingsFile(), JSON.stringify({ ...readSettings(), ...values }, null, 2));
}

const appPage = (): string => (isDev ? `${DEV_URL}/` : pathToFileURL(path.join(__dirname, '../../dist/index.html')).href);

function rendererUrl(query: string): string {
  return `${appPage()}?${query}`;
}

function hardenWindow(win: BrowserWindow): void {
  // Never navigate away from the app's own page or open other windows from inside it. (A file dropped
  // outside the board would otherwise replace the app with that file, on your screen and on the Stage.)
  win.webContents.on('will-navigate', (e, url) => {
    if (url.split(/[?#]/)[0] !== appPage()) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}

const webPrefs = (stageMode: boolean): Electron.WebPreferences => ({
  preload: path.join(__dirname, '../preload/preload.js'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  spellcheck: false,
  backgroundThrottling: false,
  additionalArguments: stageMode ? ['--tkb-stage'] : [],
});

function createPresenter(): void {
  const s = readSettings();
  const b = s.presenterBounds as Electron.Rectangle | undefined;
  presenter = new BrowserWindow({
    width: 1400,
    height: 900,
    ...(b && isOnScreen(b) ? b : {}),
    minWidth: 900,
    minHeight: 600,
    title: 'Tarkika Board',
    backgroundColor: '#1d1d1f',
    // Mac: traffic lights sit in the top bar. Windows/Linux: the system draws min/max/close over the top bar.
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 14 } }
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#1d1d1f', symbolColor: '#f5f5f7', height: 47 }, autoHideMenuBar: true }),
    show: false,
    webPreferences: webPrefs(false),
  });
  // Best effort only: macOS 15+ meeting apps (ScreenCaptureKit) ignore this. The reliable way is sharing the Stage window.
  presenter.setContentProtection(s.protectPresenter !== false);
  hardenWindow(presenter);
  presenter.once('ready-to-show', () => presenter?.show());
  presenter.on('close', (e) => {
    if (presenter) writeSettings({ presenterBounds: presenter.getBounds() });
    if (!quitting) {
      // Flush unsaved work before the window goes away.
      e.preventDefault();
      void flushAndQuit();
    }
  });
  presenter.on('closed', () => {
    presenter = null;
    stage?.close();
  });
  void presenter.loadURL(rendererUrl('mode=presenter'));
}

function isOnScreen(r: Electron.Rectangle): boolean {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return r.x < a.x + a.width - 100 && r.x + r.width > a.x + 100 && r.y < a.y + a.height - 100 && r.y + r.height > a.y;
  });
}

/** Size of the presenter's board area (px); the Stage window keeps this shape. */
let boardSize: { w: number; h: number } | null = null;
let stageRatio = 0;

function keepStageShape(): void {
  if (!stage || !boardSize || boardSize.w < 50 || boardSize.h < 50) return;
  const r = boardSize.w / boardSize.h;
  if (Math.abs(r - stageRatio) < 0.002) return;
  stageRatio = r;
  // Resizing the Stage window keeps the same shape as your board, so it always shows exactly what you see.
  stage.setAspectRatio(r);
  const [cw, ch] = stage.getContentSize();
  const w = Math.round(Math.min(cw, ch * r));
  stage.setContentSize(w, Math.round(w / r));
}

function openStage(): void {
  if (stage) {
    stage.show();
    stage.focus();
    return;
  }
  const displays = screen.getAllDisplays();
  const presenterDisplay = presenter ? screen.getDisplayMatching(presenter.getBounds()) : screen.getPrimaryDisplay();
  const other = displays.find((d) => d.id !== presenterDisplay.id);
  const area = (other ?? presenterDisplay).workArea;
  // Start at the same size as your board area (smaller if the screen is smaller), same shape.
  const bw = boardSize?.w ?? 1280,
    bh = boardSize?.h ?? 760;
  const k = Math.min(1, (area.width - 80) / bw, (area.height - 80) / bh);
  stageRatio = 0;
  stage = new BrowserWindow({
    x: area.x + 40,
    y: area.y + 40,
    width: Math.round(bw * k),
    height: Math.round(bh * k),
    useContentSize: true,
    title: 'Tarkika Board — Stage (share this window)',
    backgroundColor: '#000000',
    show: false,
    webPreferences: webPrefs(true),
  });
  hardenWindow(stage);
  stage.once('ready-to-show', () => {
    stage?.show();
    keepStageShape();
  });
  stage.on('closed', () => {
    stage = null;
    presenter?.webContents.send('stage:state', false);
  });
  void stage.loadURL(rendererUrl('mode=stage'));
  presenter?.webContents.send('stage:state', true);
}

let flushing = false;
async function flushAndQuit(): Promise<void> {
  if (flushing) return;
  flushing = true;
  if (presenter && !presenter.isDestroyed()) {
    // Ask the board to save now; give it at most 4 seconds so the app can never hang on quit.
    await Promise.race([
      new Promise<void>((resolve) => {
        ipcMain.once('app:flushed', () => resolve());
        presenter?.webContents.send('app:flush');
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 4000)),
    ]);
  }
  quitting = true;
  app.quit();
}

function registerIpc(): void {
  const fromPresenter = (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => presenter && e.sender === presenter.webContents;

  ipcMain.handle('boards:list', () => storage.listBoards());
  ipcMain.handle('boards:load', (_e, id: string) => {
    const r = storage.loadBoard(id);
    writeSettings({ lastBoard: id });
    return r;
  });
  ipcMain.handle('boards:create', (_e, title: string) => {
    const doc = storage.createBoard(newId(), String(title || 'Untitled board').slice(0, 200));
    writeSettings({ lastBoard: doc.id });
    return doc;
  });
  ipcMain.handle('boards:save', (e, doc: BoardDoc) => {
    if (!fromPresenter(e)) return { ok: false, error: 'Only the presenter window can save' };
    try {
      storage.saveBoard(doc);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  ipcMain.handle('boards:remove', (_e, id: string) => {
    storage.removeBoard(id);
    return true;
  });
  ipcMain.handle('boards:last', () => {
    const id = readSettings().lastBoard;
    return typeof id === 'string' && fs.existsSync(path.join(storage.boardsDir, `${id}.json`)) ? id : null;
  });

  ipcMain.handle('assets:put', (_e, bytes: ArrayBuffer, mime: string) => ({ name: storage.putAsset(new Uint8Array(bytes), mime) }));
  ipcMain.handle('assets:readClipboardImage', async () => {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = (await item.getType(type)) as Blob;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      try {
        return { name: storage.putAsset(bytes, type) };
      } catch {
        // Unusual image type: convert to PNG first.
        const img = nativeImage.createFromBuffer(Buffer.from(bytes));
        if (!img.isEmpty()) return { name: storage.putAsset(img.toPNG(), 'image/png') };
      }
    }
    return null;
  });
  ipcMain.handle('assets:writeClipboardImage', async (_e, name: string) => {
    const p = storage.assetPath(name);
    if (!p || !fs.existsSync(p)) return false;
    const img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return false;
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })]);
    return true;
  });

  ipcMain.handle('native:ocr', async (_e, png: ArrayBuffer, ink?: InkRequest) => {
    const dir = tempDir('tkb-ocr-');
    try {
      const file = path.join(dir, 'ink.png');
      fs.writeFileSync(file, Buffer.from(png));
      const r = await readImage(file, 30_000, isWin ? validInk(ink) : undefined);
      if (Array.isArray(r.lines)) {
        const f = textFixer();
        r.lines = (r.lines as { text: string; alternatives?: string[] }[]).map((l) => ({ ...l, ...f.improve({ text: l.text, alternatives: l.alternatives ?? [] }) }));
      }
      return r;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  ipcMain.handle('native:importPdf', async (_e, given: string | null) => {
    let file = given;
    if (!file) {
      const r = await dialog.showOpenDialog(presenter!, { title: 'Import a PDF', properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    if (!/\.pdf$/i.test(file) || !fs.existsSync(file)) return { error: 'That is not a PDF file.' };
    if (!isMac) return { error: PDF_UNAVAILABLE };
    const dir = tempDir('tkb-pdf-');
    try {
      const out = await runHelper(['pdf', file, dir, '144', '400'], 600_000);
      if (out.error) return { error: String(out.error) };
      const pages = (out.pages as { file: string; pointWidth: number; pointHeight: number }[]).map((p) => ({
        asset: storage.putAsset(fs.readFileSync(path.join(dir, p.file)), 'image/png'),
        pointWidth: p.pointWidth,
        pointHeight: p.pointHeight,
      }));
      return { name: path.basename(file, path.extname(file)), total: Number(out.total) || pages.length, pages };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  ipcMain.handle('library:get', () => library.read());
  ipcMain.handle('library:import', async () => {
    const r = await dialog.showOpenDialog(presenter!, {
      title: 'Add images to the library',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
    });
    return r.canceled ? library.read() : library.importFiles(r.filePaths);
  });
  ipcMain.handle('library:placeholder', (_e, title: string, chapter: string) => library.addPlaceholder(String(title), String(chapter)));
  ipcMain.handle('library:update', (_e, id: string, patch) => library.update(id, patch));
  ipcMain.handle('library:fill', async (_e, id: string, bytes: ArrayBuffer | null, mime: string | null) => {
    if (bytes && mime) return library.fill(id, new Uint8Array(bytes), mime);
    const r = await dialog.showOpenDialog(presenter!, {
      title: 'Choose the image for this slot',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
    });
    if (r.canceled || !r.filePaths[0]) return library.read();
    const f = r.filePaths[0];
    return library.fill(id, fs.readFileSync(f), extToMime(path.extname(f)) ?? 'image/png');
  });
  ipcMain.handle('library:remove', (_e, id: string) => library.remove(id));
  ipcMain.handle('library:toAsset', (_e, id: string) => {
    const it = library.read().items.find((i) => i.id === id);
    if (!it?.file) return null;
    const p = library.imagePath(it.file);
    if (!p || !fs.existsSync(p)) return null;
    return { name: storage.putAsset(fs.readFileSync(p), extToMime(path.extname(p)) ?? 'image/png') };
  });
  ipcMain.handle('library:reveal', () => shell.openPath(library.dir));

  ipcMain.handle('settings:get', () => readSettings());
  ipcMain.handle('settings:set', (_e, v: Record<string, unknown>) => writeSettings(v));

  ipcMain.handle('stage:open', () => openStage());
  ipcMain.handle('stage:close', () => stage?.close());
  ipcMain.handle('stage:isOpen', () => !!stage);
  ipcMain.on('stage:send', (e, msg: StageMessage) => {
    if (!fromPresenter(e)) return;
    if (msg.kind === 'view') boardSize = { w: msg.pxW, h: msg.pxH };
    if (msg.kind === 'view' && stage && !stage.isDestroyed()) keepStageShape();
    if (stage && !stage.isDestroyed()) stage.webContents.send('stage:msg', msg);
  });
  ipcMain.on('stage:ready', () => presenter?.webContents.send('stage:requestSnapshot'));

  ipcMain.handle('app:dataFolder', () => dataRoot);
  ipcMain.handle('app:revealData', () => shell.openPath(dataRoot));
  ipcMain.handle('app:exportPng', async (_e, dataUrl: string, title: string) => {
    const r = await dialog.showSaveDialog(presenter!, {
      defaultPath: `${String(title).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'board'}.png`,
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (r.canceled || !r.filePath) return false;
    const b64 = String(dataUrl).replace(/^data:image\/png;base64,/, '');
    atomicWrite(r.filePath, Buffer.from(b64, 'base64'));
    return true;
  });
}

function buildMenu(): void {
  const send = (action: string) => () => presenter?.webContents.send('menu:action', action);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: 'appMenu' as const }] : []),
      {
        label: 'File',
        submenu: [
          { label: 'New Board', accelerator: 'CmdOrCtrl+N', click: send('board.new') },
          { label: 'Open Board…', accelerator: 'CmdOrCtrl+O', click: send('board.open') },
          { type: 'separator' },
          { label: 'Import PDF…', accelerator: 'CmdOrCtrl+Shift+I', click: send('import.pdf') },
          { label: 'Export as PNG…', accelerator: 'CmdOrCtrl+Shift+E', click: send('board.exportPng') },
          { label: isMac ? 'Show Data Folder in Finder' : 'Show Data Folder', click: () => void shell.openPath(dataRoot) },
          { type: 'separator' },
          { role: 'close' },
          ...(isMac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const }]),
        ],
      },
      {
        label: 'Edit',
        submenu: [
          // On Windows/Linux the page handles these keys itself (so a text box keeps its own undo and select
          // all); the menu only shows them. On a Mac the menu always gets them first, and the page decides.
          { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: isMac, click: send('undo') },
          { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', registerAccelerator: isMac, click: send('redo') },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', registerAccelerator: isMac, click: send('duplicate') },
          { label: 'Select All', accelerator: 'CmdOrCtrl+A', registerAccelerator: isMac, click: send('selectAll') },
        ],
      },
      {
        label: 'View',
        submenu: [
          { label: 'Open Stage Window (for sharing)', accelerator: 'CmdOrCtrl+Alt+S', click: () => openStage() },
          { label: 'Hide / Show Library', accelerator: 'CmdOrCtrl+Alt+L', click: send('library.toggle') },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          ...(isDev ? [{ role: 'toggleDevTools' as const }, { role: 'reload' as const }] : []),
        ],
      },
      { role: 'windowMenu' },
    ]),
  );
}

app.on('second-instance', () => {
  if (presenter) {
    if (presenter.isMinimized()) presenter.restore();
    presenter.focus();
  }
});

app.on('before-quit', (e) => {
  if (!quitting) {
    e.preventDefault();
    void flushAndQuit();
  }
});

app.on('window-all-closed', () => {
  if (quitting) app.quit();
});

app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
});

void app.whenReady().then(() => {
  if (!isPrimary) return;
  // The app never needs camera, microphone, location or notifications: refuse every permission request.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  storage = new Storage(dataRoot);
  library = new Library(storage.libraryDir);

  // tkb://asset/<name> and tkb://library/<file> serve images from the data folder only.
  protocol.handle('tkb', async (req) => {
    const u = new URL(req.url);
    const name = decodeURIComponent(u.pathname.replace(/^\//, ''));
    const p = u.host === 'asset' ? storage.assetPath(name) : u.host === 'library' ? library.imagePath(name) : null;
    if (!p || !fs.existsSync(p)) return new Response('Not found', { status: 404 });
    // Images are the app's own files; allowing CORS lets the board read them back for thumbnails and PNG export.
    const r = await net.fetch(pathToFileURL(p).href);
    const headers = new Headers(r.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cache-Control', 'max-age=31536000, immutable');
    return new Response(r.body, { status: r.status, headers });
  });

  registerIpc();
  buildMenu();
  createPresenter();
  // Load the handwriting model in the background so the first conversion in class is quick.
  setTimeout(() => {
    const dir = tempDir('tkb-warm-');
    const file = path.join(dir, 'warm.png');
    const img = nativeImage.createEmpty().resize({ width: 1, height: 1 });
    fs.writeFileSync(file, img.isEmpty() ? Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a1c90000000049454e44ae426082', 'hex') : img.toPNG());
    void readImage(file, 60_000).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
  }, 4000);
  app.on('activate', () => {
    if (!presenter) createPresenter();
  });
});
