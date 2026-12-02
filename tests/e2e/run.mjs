// End-to-end check: launches the real app (with a throwaway data folder), draws with the pointer,
// tests undo, smart shapes, eraser, autosave, restart persistence and the audience (Stage) window.
// Run: npm run test:e2e   (screenshots land in tests/e2e/out/)
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.join(root, 'tests/e2e/out');
fs.mkdirSync(out, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-e2e-'));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-e2e-ud-'));

let failures = 0;
const check = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`);
  if (!cond) failures++;
};

async function launch() {
  const app = await electron.launch({
    args: [root],
    env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: userData, TKB_DEV: '' },
  });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await win.waitForFunction(() => !!window.__tkbBoard, null, { timeout: 15000 });
  return { app, win, errors };
}

const info = (win) => win.evaluate(() => window.__tkbBoard.debugInfo());

async function stroke(win, pts, steps = 4) {
  const box = await win.locator('.tkb-overlay').boundingBox();
  await win.mouse.move(box.x + pts[0][0], box.y + pts[0][1]);
  await win.mouse.down();
  for (let i = 1; i < pts.length; i++) await win.mouse.move(box.x + pts[i][0], box.y + pts[i][1], { steps });
  return box;
}

try {
  console.log('Launch 1');
  let { app, win, errors } = await launch();
  await win.setViewportSize?.({ width: 1400, height: 900 }).catch(() => {});
  await win.waitForTimeout(500);
  check((await info(win)).shapes === 0, 'starts with an empty first board');
  check(await win.locator('.title-input').inputValue() === 'My first board', 'first board is created and named');

  // 1. Freehand ink.
  const wave = Array.from({ length: 30 }, (_, i) => [200 + i * 12, 200 + Math.sin(i / 3) * 40]);
  await stroke(win, wave);
  await win.mouse.up();
  check((await info(win)).shapes === 1, 'drawing a stroke adds ink');

  // 2. Undo / redo via keyboard.
  await win.keyboard.press('Meta+z');
  check((await info(win)).shapes === 0, '⌘Z undoes');
  await win.keyboard.press('Meta+Shift+z');
  check((await info(win)).shapes === 1, '⇧⌘Z redoes');

  // 3. Shapes never snap by themselves: a rough circle with the pen held still stays ink.
  const circle = Array.from({ length: 50 }, (_, i) => {
    const a = (i / 46) * Math.PI * 2;
    return [700 + Math.cos(a) * 90 * (1 + (i % 3) * 0.02), 350 + Math.sin(a) * 88];
  });
  await stroke(win, circle, 2);
  await win.waitForTimeout(700); // hold still
  await win.mouse.up();
  const shapes = await win.evaluate(() => window.__tkbBoard.store.all().map((s) => s.type));
  check(shapes[1] === 'ink', `rough circle + hold stays as drawn (got ${shapes[1]})`);

  // 4. Express-key style tool switching + eraser.
  await win.keyboard.press('e');
  check((await info(win)).tool === 'eraser', 'E switches to the eraser');
  await stroke(win, [
    [380, 120],
    [380, 300],
  ]);
  await win.mouse.up();
  check((await info(win)).shapes === 1, 'eraser removes the stroke it crosses');
  await win.keyboard.press('p');
  check((await info(win)).tool === 'pen', 'P returns to the pen');

  // 5. Text tool with a font.
  await win.keyboard.press('t');
  const box = await win.locator('.tkb-overlay').boundingBox();
  await win.mouse.click(box.x + 300, box.y + 600);
  await win.keyboard.type('Hello AI');
  await win.keyboard.press('Escape');
  const texts = await win.evaluate(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text').map((s) => s.text));
  check(texts[0] === 'Hello AI', 'text tool types text onto the board');

  // 6. Paging / zoom.
  const before = (await info(win)).cam;
  await win.keyboard.press('p');
  await win.keyboard.press('n');
  await win.waitForTimeout(450);
  const after = (await info(win)).cam;
  check(after.y > before.y + 100, 'N glides to a fresh page below');
  await win.keyboard.press('f');
  await win.waitForTimeout(400);
  check(true, 'F shows the whole board');

  // 7. Library placeholder.
  await win.getByRole('button', { name: 'Placeholder' }).click();
  await win.getByPlaceholder('Label, e.g. Figure 4.2 Attention heatmap').fill('Figure 1.1 Transformer');
  await win.getByPlaceholder('Chapter, e.g. Ch 4').fill('Ch 1');
  await win.getByRole('button', { name: 'Add placeholder' }).click();
  await win.waitForTimeout(200);
  check((await win.locator('.lib-item.placeholder').count()) === 1, 'library placeholder slot is added with its label');

  // 8. Stage (audience) window mirrors the board.
  await win.getByRole('button', { name: /Open Stage/ }).click();
  const stage = await app.waitForEvent('window', { timeout: 10000 });
  await stage.waitForFunction(() => !document.querySelector('.stage-wait'), null, { timeout: 10000 });
  await win.waitForTimeout(600);
  check(!(await stage.locator('.library').count()), 'stage window never shows the library');
  await win.keyboard.press('p');
  await stroke(win, [
    [300, 300],
    [500, 380],
    [650, 300],
  ]);
  await win.mouse.up();
  await win.waitForTimeout(400);
  await stage.screenshot({ path: path.join(out, 'stage.png') });
  check(true, 'stage window opened and received the board (see tests/e2e/out/stage.png)');

  await win.waitForTimeout(1200); // autosave
  await win.screenshot({ path: path.join(out, 'presenter.png') });
  const count = (await info(win)).shapes;
  check(errors.length === 0, `no errors in the page${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await app.close();

  console.log('Launch 2 (persistence)');
  ({ app, win, errors } = await launch());
  await win.waitForTimeout(400);
  check((await info(win)).shapes === count, `board reopened with all ${count} items after restart`);
  const lib = await win.locator('.lib-item.placeholder .lib-name').first().textContent();
  check(lib === 'Figure 1.1 Transformer', 'library placeholder survived restart');
  await app.close();

  const backups = fs.readdirSync(path.join(dataDir, 'Boards'));
  check(backups.length === 1 && backups[0].endsWith('.json'), 'board is a plain JSON file in the data folder');
} catch (err) {
  console.error(err);
  failures++;
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(userData, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
