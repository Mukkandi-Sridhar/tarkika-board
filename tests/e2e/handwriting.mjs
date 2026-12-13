// Handwriting → text on this computer (macOS: Apple Vision; Windows: the Windows ink recogniser).
// Feeds known pen strokes (Hershey single-line fonts) and checks the words come back:
//   1. Windows only: the helper itself (tkb-helper.exe serve), with an ink request of real strokes.
//   2. The app's "handwriting to text" on a set of words.
//   3. Auto-convert: pen events like a tablet sends, and the words turn into text by themselves.
//   node tests/e2e/handwriting.mjs        (after npm run build)
import { _electron as electron } from 'playwright';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { penStrokes } from '../handwriting/hershey.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let failures = 0;
const check = (c, m) => {
  console.log(`${c ? '  ✓' : '  ✗'} ${m}`);
  if (!c) failures++;
};
const loose = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');

const WORDS = [
  ['hello', 'futural'],
  ['teaching', 'futural'],
  ['attention', 'scripts'],
  ['vector', 'timesr'],
  ['token', 'futural'],
  ['learning rate', 'futural'],
  ['the cat sat', 'scripts'],
  ['network', 'timesr'],
];

/** Strokes as flat [x, y, x, y] in a picture's pixels, with a margin, plus the picture size. */
function inkRequest(text, fontName, size = 64, pad = 60) {
  const st = penStrokes([text], { font: fontName, size });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of st) for (let i = 0; i < s.length; i += 3) { x0 = Math.min(x0, s[i]); x1 = Math.max(x1, s[i]); y0 = Math.min(y0, s[i + 1]); y1 = Math.max(y1, s[i + 1]); }
  const strokes = st.map((s) => {
    const o = [];
    for (let i = 0; i < s.length; i += 3) o.push(+(s[i] - x0 + pad).toFixed(1), +(s[i + 1] - y0 + pad).toFixed(1));
    return o;
  });
  return { width: Math.ceil(x1 - x0 + 2 * pad), height: Math.ceil(y1 - y0 + 2 * pad), strokes };
}

// ── 1. The Windows helper on its own ──
if (process.platform === 'win32') {
  const exe = path.join(root, 'build', 'native', `win-${process.arch}`, 'tkb-helper.exe');
  check(fs.existsSync(exe), `the Windows helper is built (${path.relative(root, exe)})`);
  if (fs.existsSync(exe)) {
    const p = spawn(exe, ['serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = '';
    const waiting = new Map();
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => {
      buf += c;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        waiting.get(msg.id)?.(msg);
      }
    });
    let seq = 0;
    const ask = (req) =>
      new Promise((resolve) => {
        const id = ++seq;
        const t = setTimeout(() => resolve({ error: 'timed out' }), 60_000);
        waiting.set(id, (m) => (clearTimeout(t), resolve(m)));
        p.stdin.write(JSON.stringify({ id, ...req }) + '\n');
      });
    const r = await ask({ cmd: 'ink', ...inkRequest('hello', 'futural') });
    console.log('    helper answer:', JSON.stringify(r));
    const line = r.lines?.[0];
    check(Array.isArray(r.lines) && r.lines.length === 1, 'the helper answers one line for one written word');
    check(line && loose(line.text) === 'hello', `the helper reads the strokes of “hello” (read “${line?.text ?? r.error}”)`);
    check(line && line.box.length === 4 && line.box.every((v) => v >= 0 && v <= 1.01) && line.box[2] > 0.3, 'the line box is normalised to the picture');
    const two = await ask({ cmd: 'ink', ...(() => {
      const a = inkRequest('hello', 'futural'), b = inkRequest('world', 'futural');
      return { width: Math.max(a.width, b.width), height: a.height + b.height, strokes: [...a.strokes, ...b.strokes.map((s) => s.map((v, i) => (i % 2 ? v + a.height : v)))] };
    })() });
    check(two.lines?.length === 2 && loose(two.lines[0].text) === 'hello' && loose(two.lines[1].text) === 'world', `two written lines come back as two lines, top first (read ${JSON.stringify(two.lines?.map((l) => l.text) ?? two.error)})`);
    // A small circle or a tick is not a word: one-letter readings come back with a low score, so
    // auto-convert leaves them as ink (Apple's recogniser does the same with its own scores).
    const ring = Array.from({ length: 33 }, (_, i) => [100 + 22 * Math.cos((i / 32) * 2 * Math.PI), 100 + 22 * Math.sin((i / 32) * 2 * Math.PI)]).flat();
    const tick = [80, 100, 92, 116, 98, 124, 110, 104, 124, 80];
    for (const [name, stroke] of [['small circle', ring], ['tick', tick]]) {
      const d = await ask({ cmd: 'ink', width: 200, height: 200, strokes: [stroke.map((v) => +v.toFixed(1))] });
      const short = (d.lines ?? []).filter((l) => l.text.replace(/[^A-Za-z0-9]/g, '').length <= 1);
      console.log(`    ${name} read as ${JSON.stringify((d.lines ?? []).map((l) => [l.text, l.confidence]))}`);
      check(short.every((l) => l.confidence < 0.6), `a ${name} read as one letter gets a low score`);
    }
    p.stdin.end();
  }
}

// ── 2 and 3. The app ──
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-hwt-'));
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-hwt-ud-'));
const app = await electron.launch({ args: [root], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
try {
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForFunction(() => !!window.__tkbBoard, null, { timeout: 30000 });
  await win.waitForTimeout(5000); // recogniser warm-up, like a real start
  await win.evaluate(() => window.__tkbBoard.setAutoConvert(false));

  let right = 0;
  for (const [i, [text, fontName]] of WORDS.entries()) {
    const strokes = penStrokes([text], { font: fontName, size: 50 });
    const got = await win.evaluate(async ({ strokes, i }) => {
      const b = window.__tkbBoard;
      b.store.apply(b.store.all().map((s) => ({ t: 'remove', id: s.id })));
      const ids = strokes.map((_, k) => `hwt${i}s${k}`);
      b.store.apply(strokes.map((pts, k) => ({ t: 'add', shape: { id: ids[k], type: 'ink', points: pts.map((v, j) => (j % 3 === 0 ? v + 200 : j % 3 === 1 ? v + 300 : v)), color: '#f5f5f7', size: 4, highlighter: false, simulated: false }, index: k })));
      b.selection = new Set(ids);
      await b.convertHandwriting();
      return b.store.all().filter((s) => s.type === 'text').sort((a, c) => a.y - c.y || a.x - c.x).map((s) => s.text).join(' ');
    }, { strokes, i });
    const ok = loose(got) === loose(text);
    if (ok) right++;
    console.log(`    ${ok ? '✓' : '✗'} “${text}” (${fontName}) → “${got}”`);
  }
  check(right >= WORDS.length - 2, `handwriting to text reads the words (${right}/${WORDS.length} right)`);

  // Auto-convert: write “hello” with pen events and wait, pressing nothing.
  await win.evaluate(() => {
    const b = window.__tkbBoard;
    b.store.apply(b.store.all().map((s) => ({ t: 'remove', id: s.id })));
    b.clearSelection();
    b.setTool('pen'); // converting by hand leaves you in Select
    b.setAutoConvert(true);
  });
  const pen = penStrokes(['hello'], { font: 'futural', size: 50 }).map((s) => {
    const o = [];
    for (let k = 0; k < s.length; k += 3) o.push([s[k] + 160, s[k + 1] + 260]);
    return o;
  });
  await win.evaluate(async (list) => {
    const o = document.querySelector('.tkb-overlay');
    const r = o.getBoundingClientRect();
    const ev = (t, x, y) =>
      o.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 2, pointerType: 'pen', isPrimary: true, clientX: r.left + x, clientY: r.top + y, pressure: t === 'pointerup' ? 0 : 0.6, buttons: t === 'pointerup' ? 0 : 1 }));
    for (const st of list) {
      ev('pointerdown', st[0][0], st[0][1]);
      for (const [x, y] of st.slice(1)) {
        ev('pointermove', x, y);
        await new Promise((res) => setTimeout(res, 4));
      }
      ev('pointerup', st[st.length - 1][0], st[st.length - 1][1]);
      await new Promise((res) => setTimeout(res, 60));
    }
  }, pen);
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text'), null, { timeout: 15000 }).catch(() => {});
  const after = await win.evaluate(() => window.__tkbBoard.store.all().map((s) => ({ type: s.type, text: s.text })));
  const typed = after.filter((s) => s.type === 'text').map((s) => s.text).join(' ');
  if (loose(typed) !== 'hello') console.log('TRACE\n' + (await win.evaluate(() => window.__tkbBoard.traceLog.slice(-20))).join('\n'));
  check(loose(typed) === 'hello', `auto-convert turns written “hello” into text by itself (read “${typed}”)`);
  check(typed && !after.some((s) => s.type === 'ink'), 'the handwriting ink was replaced');
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(ud, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll handwriting checks passed');
process.exit(failures ? 1 : 0);
