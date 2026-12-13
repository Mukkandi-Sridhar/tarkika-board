// Cross-platform launch check (runs on macOS and Windows in CI): the app opens, draws, saves and reopens.
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-launch-'));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-launch-ud-'));
let failures = 0;
const check = (c, m) => {
  console.log(`${c ? '  ✓' : '  ✗'} ${m}`);
  if (!c) failures++;
};
const env = { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: userData };

async function open() {
  const app = await electron.launch({ args: [root], env });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForFunction(() => !!window.__tkbBoard, null, { timeout: 30000 });
  return { app, win, errors };
}

try {
  let { app, win, errors } = await open();
  check(true, `the app opens on ${process.platform}`);
  await win.evaluate(() => window.__tkbBoard.setAutoConvert(false));
  const box = await win.locator('.tkb-overlay').boundingBox();
  await win.mouse.move(box.x + 200, box.y + 200);
  await win.mouse.down();
  for (let i = 1; i <= 20; i++) await win.mouse.move(box.x + 200 + i * 12, box.y + 200 + Math.sin(i / 3) * 40);
  await win.mouse.up();
  check((await win.evaluate(() => window.__tkbBoard.store.size)) === 1, 'drawing makes a stroke');
  await win.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  check((await win.evaluate(() => window.__tkbBoard.store.size)) === 0, 'undo removes it');
  await win.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z');
  // Menu Undo / Select All while typing in a text box act on the text box, not the board.
  await win.locator('.title-input').click();
  await win.keyboard.type(' x');
  for (const action of ['undo', 'selectAll']) await app.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()[0].webContents.send('menu:action', a), action);
  await win.waitForTimeout(200);
  const afterMenu = await win.evaluate(() => ({ shapes: window.__tkbBoard.store.size, selected: window.__tkbBoard.selection.size }));
  check(afterMenu.shapes === 1 && afterMenu.selected === 0, `menu Undo and Select All while typing leave the board alone (${JSON.stringify(afterMenu)})`);
  await win.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  // A file dropped outside the board (or any navigation) never replaces the app.
  const pageUrl = win.url();
  await win.evaluate((u) => { location.href = u; }, new URL('../../docs/images/board.png', import.meta.url).href).catch(() => {});
  await win.waitForTimeout(800);
  check(win.url() === pageUrl && (await win.evaluate(() => !!window.__tkbBoard)), 'the window cannot be navigated away to a file');
  await win.waitForTimeout(1500); // autosave
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await app.close();
  ({ app, win } = await open());
  check((await win.evaluate(() => window.__tkbBoard.store.size)) === 1, 'the stroke is still there after reopening');
  await app.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(userData, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll launch checks passed');
process.exit(failures ? 1 : 0);
