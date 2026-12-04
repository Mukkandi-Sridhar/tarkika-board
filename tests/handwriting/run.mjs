// 200 handwriting cases → real pen strokes on the board → the app's own "handwriting to text".
// Styles come from single-line (pen-path) Hershey/EMS fonts: cursive, scripts, sans, serif, italic.
// Each case varies size, slant, hand shake, wobbly baseline, letter spacing, line thickness,
// sampling (pen speed), pressure and single/two lines. Report: tests/handwriting/out/report.md
//   node tests/handwriting/run.mjs [count]
import { _electron as electron } from 'playwright';
import { makeCase } from './hershey.mjs';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'tests/handwriting/out');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const COUNT = Number(process.argv[2]) || 200;

const norm = (t) => t.toLowerCase().replace(/[“”"’‘']/g, '').replace(/\s+/g, ' ').trim();
const loose = (t) => norm(t).replace(/[^a-z0-9]/g, '');
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const cases = Array.from({ length: COUNT }, (_, i) => makeCase(i));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-hw-'));
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-hw-ud-'));
const app = await electron.launch({ args: [root], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
const results = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => !!window.__tkbBoard);
  await win.waitForTimeout(5000); // let the recogniser warm up like in real use
  for (const c of cases) {
    const res = await win.evaluate(async ({ strokes, strokeSize, i }) => {
      const b = window.__tkbBoard;
      b.store.apply(b.store.all().map((s) => ({ t: 'remove', id: s.id })));
      const ids = strokes.map((pts, k) => `hw${String(i).padStart(4, '0')}s${String(k).padStart(4, '0')}`);
      b.store.apply(strokes.map((pts, k) => ({ t: 'add', shape: { id: ids[k], type: 'ink', points: pts, color: '#f5f5f7', size: strokeSize, highlighter: false, simulated: false }, index: k })));
      b.selection = new Set(ids);
      const t0 = performance.now();
      await b.convertHandwriting();
      const ms = performance.now() - t0;
      const textShapes = b.store.all().filter((s) => s.type === 'text').sort((a, c) => a.y - c.y || a.x - c.x);
      const texts = textShapes.map((s) => s.text);
      const inkLeft = b.store.all().filter((s) => s.type === 'ink').length;
      // Size check: the typed letters should cover the same height as the handwriting.
      let iy0 = Infinity, iy1 = -Infinity;
      for (const pts of strokes) for (let k = 1; k < pts.length; k += 3) { iy0 = Math.min(iy0, pts[k]); iy1 = Math.max(iy1, pts[k]); }
      let gy0 = Infinity, gy1 = -Infinity;
      for (const t of textShapes) { const g = b.glyphBoxOf(t.id); gy0 = Math.min(gy0, g.minY); gy1 = Math.max(gy1, g.maxY); }
      const sizeRatio = textShapes.length ? (gy1 - gy0) / (iy1 - iy0) : null;
      return { got: texts.join(' '), ms, inkLeft, sizeRatio };
    }, c);
    const ok = norm(res.got) === norm(c.expected);
    const okLoose = loose(res.got) === loose(c.expected);
    const cer = lev(loose(res.got), loose(c.expected)) / Math.max(1, loose(c.expected).length);
    results.push({ ...c, strokes: undefined, ...res, ok, okLoose, cer });
    if (!okLoose) {
      const img = await win.evaluate(({ strokes, strokeSize }) => {
        const inks = strokes.map((pts, k) => ({ id: 'dbg' + k, type: 'ink', points: pts, color: '#000', size: strokeSize, highlighter: false, simulated: false }));
        return window.__tkbBoard.renderInkForOcr(inks).canvas.toDataURL('image/png');
      }, c);
      fs.writeFileSync(path.join(out, `fail-${String(c.i).padStart(3, '0')}.png`), Buffer.from(img.split(',')[1], 'base64'));
    }
    process.stdout.write(okLoose ? '.' : 'x');
  }
} finally {
  await app.close().catch(() => {});
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(ud, { recursive: true, force: true });
}

const median = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : NaN; };
const pct = (n, d) => `${((100 * n) / Math.max(1, d)).toFixed(1)}%`;
const group = (key) => {
  const m = new Map();
  for (const r of results) {
    const k = typeof key === 'function' ? key(r) : r[key];
    const g = m.get(k) ?? { n: 0, ok: 0, cer: 0 };
    g.n++;
    g.ok += r.okLoose ? 1 : 0;
    g.cer += r.cer;
    m.set(k, g);
  }
  return [...m.entries()].map(([k, g]) => `| ${k} | ${g.n} | ${pct(g.ok, g.n)} | ${(100 * g.cer / g.n).toFixed(1)}% |`).join('\n');
};
const n = results.length;
const exact = results.filter((r) => r.ok).length;
const loosely = results.filter((r) => r.okLoose).length;
const cer = results.reduce((a, r) => a + r.cer, 0) / n;
const avgMs = results.reduce((a, r) => a + r.ms, 0) / n;
const failed = results.filter((r) => !r.okLoose);
const report = `# Handwriting → text: ${n} cases

- Words right (ignoring punctuation and case): **${loosely}/${n} (${pct(loosely, n)})**
- Exactly right (case and spaces): ${exact}/${n} (${pct(exact, n)})
- Character error rate: ${(cer * 100).toFixed(2)}%
- Average time per conversion: ${avgMs.toFixed(0)} ms
- Typed text height ÷ handwriting height: median ${median(results.map((r) => r.sizeRatio).filter((x) => x != null)).toFixed(2)}, range ${Math.min(...results.map((r) => r.sizeRatio ?? 1)).toFixed(2)}–${Math.max(...results.map((r) => r.sizeRatio ?? 1)).toFixed(2)} (1.00 = same size)
- Ink always replaced by text when read: ${results.every((r) => r.inkLeft === 0 || r.got === '') ? 'yes' : 'NO'}

## By pen style
| style | cases | right | char errors |
|---|---|---|---|
${group('font')}

## By writing size (board units)
| size | cases | right | char errors |
|---|---|---|---|
${group('size')}

## By slant
| slant | cases | right | char errors |
|---|---|---|---|
${group((r) => (Math.abs(r.slant) < 0.1 ? 'upright' : Math.abs(r.slant) < 0.2 ? 'some slant' : 'strong slant'))}

## By hand shake
| shake | cases | right | char errors |
|---|---|---|---|
${group((r) => (r.shake < 0.012 ? 'steady' : r.shake < 0.024 ? 'some shake' : 'shaky'))}

## Lines
| lines | cases | right | char errors |
|---|---|---|---|
${group('lines')}

## Misses (${failed.length})
| # | expected | read | style | size | slant | shake |
|---|---|---|---|---|---|---|
${failed.map((r) => `| ${r.i} | ${r.expected} | ${r.got || '(nothing)'} | ${r.font} | ${r.size} | ${r.slant} | ${r.shake} |`).join('\n')}
`;
fs.writeFileSync(path.join(out, 'report.md'), report);
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
console.log(`\n\n${loosely}/${n} right (${pct(loosely, n)}), exact ${exact}/${n}, CER ${(cer * 100).toFixed(2)}%, avg ${avgMs.toFixed(0)} ms → tests/handwriting/out/report.md`);
