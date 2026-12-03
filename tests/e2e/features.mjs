// End-to-end checks for v0.2 features on the real app: diagrams, sticky arrows, slides + presenting
// with the audience window, code and math blocks, handwriting → text, and PDF import.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.join(root, 'tests/e2e/out');
fs.mkdirSync(out, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-f-'));
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-f-ud-'));
let failures = 0;
const check = (c, m) => {
  console.log(`${c ? '  ✓' : '  ✗'} ${m}`);
  if (!c) failures++;
};
const B = (win, fn, arg) => win.evaluate(fn, arg);

const app = await electron.launch({ args: [root], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
try {
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForFunction(() => !!window.__tkbBoard);
  await win.waitForTimeout(400);
  const box = await win.locator('.tkb-overlay').boundingBox();
  const toScreen = (p) => B(win, (q) => window.__tkbBoard.worldToScreen(q.x, q.y), p).then((s) => ({ x: box.x + s.x, y: box.y + s.y }));

  // 0. A fresh board shows one calm hint; "?" opens the shortcuts sheet and Esc closes it.
  check((await win.locator('.empty-hint').count()) === 1, 'an empty board shows the "Start writing" hint');
  await win.keyboard.press('Shift+Slash');
  await win.waitForTimeout(200);
  const sheetRows = await win.locator('.sheet-row').count();
  check(sheetRows > 30, `? opens the shortcuts sheet (${sheetRows} rows)`);
  check(/⇧⌘Z/.test(await win.locator('.sheet').innerText()), 'shortcuts are shown with Mac symbols (⇧⌘Z)');
  await win.screenshot({ path: path.join(out, 'shortcuts.png') });
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  check((await win.locator('.sheet').count()) === 0, 'Esc closes the shortcuts sheet');
  await win.locator('.toolrail .tool').first().hover();
  await win.waitForTimeout(500);
  await win.screenshot({ path: path.join(out, 'tooltip.png') });

  // 1. Diagram kit.
  await win.getByRole('button', { name: 'Diagrams' }).click();
  await win.locator('.diagram-card', { hasText: 'Encoder–decoder' }).click();
  await win.waitForTimeout(300);
  const d = await B(win, () => {
    const all = window.__tkbBoard.store.all();
    return { rects: all.filter((s) => s.type === 'rect').length, arrows: all.filter((s) => s.type === 'arrow' && s.start && s.end).length };
  });
  check(d.rects === 5 && d.arrows === 4, `Encoder–decoder diagram inserted with 4 attached arrows (got ${d.rects} boxes, ${d.arrows} arrows)`);

  // 2. Move a box by dragging: its arrows follow.
  await win.keyboard.press('Escape');
  const target = await B(win, () => {
    const r = window.__tkbBoard.store.all().find((s) => s.type === 'rect' && s.w > 200 && s.h > 150);
    const a = window.__tkbBoard.store.all().find((s) => s.type === 'arrow' && (s.start === r.id || s.end === r.id));
    return { r, a };
  });
  await win.keyboard.press('v');
  const from = await toScreen({ x: target.r.x + 10, y: target.r.y + 10 });
  await win.mouse.move(from.x, from.y);
  await win.mouse.down();
  await win.mouse.move(from.x + 5, from.y + 150, { steps: 12 });
  await win.mouse.up();
  const moved = await B(win, (id) => window.__tkbBoard.store.get(id), target.a.id);
  check(moved.y1 !== target.a.y1 || moved.y2 !== target.a.y2, 'dragging a box makes its attached arrow follow');
  await win.keyboard.press('Meta+z');

  // 3. Arrow tool between two boxes.
  const rects = await B(win, () => window.__tkbBoard.store.all().filter((s) => s.type === 'rect').slice(0, 2));
  await win.keyboard.press('a');
  const p1 = await toScreen({ x: rects[0].x + rects[0].w / 2, y: rects[0].y + rects[0].h / 2 });
  const p2 = await toScreen({ x: rects[1].x + rects[1].w / 2, y: rects[1].y + rects[1].h / 2 });
  await win.mouse.move(p1.x, p1.y);
  await win.mouse.down();
  await win.mouse.move(p2.x, p2.y, { steps: 10 });
  await win.mouse.up();
  const last = await B(win, () => window.__tkbBoard.store.all().at(-1));
  check(last.type === 'arrow' && last.start === rects[0].id && last.end === rects[1].id, 'arrow tool connects two boxes');

  // 4. Code block.
  await win.keyboard.press('Escape');
  await win.keyboard.press('Meta+Shift+c');
  await win.locator('.code-editor textarea').waitFor();
  await win.locator('.code-editor textarea').fill('import torch\nx = torch.randn(3, 4)  # random\nprint(x.shape)');
  await win.keyboard.press('Escape');
  const code = await B(win, () => window.__tkbBoard.store.all().find((s) => s.type === 'code'));
  check(code?.code.startsWith('import torch') && code.lang === 'python', 'code block inserted with Python highlighting');

  // 5. Math block.
  await win.keyboard.press('Meta+Shift+m');
  await win.getByRole('button', { name: 'Attention', exact: true }).click();
  await win.getByRole('button', { name: 'Insert', exact: true }).click();
  const math = await B(win, () => window.__tkbBoard.store.all().find((s) => s.type === 'math'));
  check(math?.tex.includes('softmax'), 'math formula inserted from a snippet');

  // 6. Handwriting → text: write HELLO with the pen, then press K.
  await win.keyboard.press('p');
  await B(win, () => {
    const b = window.__tkbBoard;
    b.setCamera({ x: 0, y: 5000, z: 1 });
  });
  await win.waitForTimeout(100);
  const ox = box.x + 120, oy = box.y + 200, s = 80;
  const strokes = [
    [[0, 0], [0, 1]], [[0, 0.5], [0.5, 0.5]], [[0.5, 0], [0.5, 1]], // H
    [[0.8, 0], [0.8, 1]], [[0.8, 0], [1.25, 0]], [[0.8, 0.5], [1.2, 0.5]], [[0.8, 1], [1.25, 1]], // E
    [[1.55, 0], [1.55, 1], [1.95, 1]], // L
    [[2.25, 0], [2.25, 1], [2.65, 1]], // L
  ];
  const ring = Array.from({ length: 25 }, (_, i) => [3.15 + 0.25 * Math.cos((i / 24) * Math.PI * 2 - Math.PI / 2), 0.5 + 0.5 * Math.sin((i / 24) * Math.PI * 2 - Math.PI / 2)]);
  strokes.push(ring); // O
  for (const st of strokes) {
    await win.mouse.move(ox + st[0][0] * s, oy + st[0][1] * s);
    await win.mouse.down();
    for (const [x, y] of st.slice(1)) await win.mouse.move(ox + x * s, oy + y * s, { steps: 6 });
    await win.mouse.up();
  }
  await win.keyboard.press('k');
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text' && s.y > 4000), null, { timeout: 20000 }).catch(() => {});
  const words = await B(win, () => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 4000).map((s) => s.text).join(' '));
  check(/hello/i.test(words), `handwriting converted to typed text (read: “${words}”)`);
  if (!/hello/i.test(words)) console.log((await B(win, () => window.__tkbBoard.traceLog.slice(-25))).join('\n'));
  if (!/hello/i.test(words)) console.log('    debug:', JSON.stringify(await B(win, () => window.__tkbBoard.store.all().slice(-12).map((s) => [s.type, Math.round(s.y ?? s.points?.[1] ?? 0), s.text ?? '']))), await win.locator('.toast').allTextContents());
  const inkLeft = await B(win, () => window.__tkbBoard.store.all().filter((s) => s.type === 'ink').length);
  check(inkLeft === 0, 'the converted ink is replaced by the text');
  await win.screenshot({ path: path.join(out, 'handwriting.png') });

  // 7. PDF import as slides.
  const pdf = path.join(dataDir, 'sample.pdf');
  execFileSync('python3', ['-c', `import fitz,sys\nd=fitz.open()\nfor i in range(3):\n  p=d.new_page(width=595,height=842)\n  p.insert_text((72,120),f"Slide page {i+1}",fontsize=36)\nd.save(sys.argv[1])`, pdf]);
  const imp = await B(win, async (f) => {
    const r = await window.tkb.native.importPdf(f);
    if (r && 'pages' in r) window.__tkbBoard.placePdfPages(r.name, r.pages, true);
    return r && ('pages' in r ? r.pages.length : r.error);
  }, pdf);
  check(imp === 3, `PDF imported: 3 pages (got ${imp})`);
  const slides = await B(win, () => window.__tkbBoard.slides().length);
  check(slides === 3, 'each PDF page became a slide');

  // 8. Slides + presenting with the audience window.
  await win.keyboard.press('Escape');
  await win.getByRole('button', { name: /Open Stage/ }).click();
  const stage = await app.waitForEvent('window');
  await stage.waitForFunction(() => !!window.__tkbStage && !document.querySelector('.stage-wait'), null, { timeout: 10000 });
  await win.waitForTimeout(400);
  await win.keyboard.press('Meta+Enter');
  await win.waitForTimeout(700);
  check(await win.locator('.presenter-view').isVisible(), 'presenter view shows (timer, next slide, notes)');
  const st1 = await B(stage, () => window.__tkbStage.debugInfo().presentBox);
  check(!!st1, 'audience window shows only the current slide');
  await win.keyboard.press('n');
  await win.waitForTimeout(700);
  const pres = await B(win, () => window.__tkbBoard.ui.presenting);
  const st2 = await B(stage, () => window.__tkbStage.debugInfo().presentBox);
  check(pres === 1 && st2 && st2.y > st1.y, 'N goes to the next slide on both screens');
  await stage.screenshot({ path: path.join(out, 'stage-presenting.png') });
  await win.screenshot({ path: path.join(out, 'presenter-presenting.png') });
  check(!(await stage.locator('.presenter-view, .library').count()), 'audience never sees notes, timer or library');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(300);
  check((await B(win, () => window.__tkbBoard.ui.presenting)) === null, 'Esc ends the presentation');

  // 9. Overview screenshot with the diagrams panel.
  await B(win, () => window.__tkbBoard.zoomFitToggle());
  await win.getByRole('button', { name: 'Slides' }).click();
  await win.waitForTimeout(900);
  await win.screenshot({ path: path.join(out, 'overview.png') });
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(ud, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll feature checks passed');
process.exit(failures ? 1 : 0);
