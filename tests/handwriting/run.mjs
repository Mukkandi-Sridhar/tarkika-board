// 200 handwriting cases → real pen strokes on the board → the app's own "handwriting to text".
// Styles come from single-line (pen-path) Hershey/EMS fonts: cursive, scripts, sans, serif, italic.
// Each case varies size, slant, hand shake, wobbly baseline, letter spacing, line thickness,
// sampling (pen speed), pressure and single/two lines. Report: tests/handwriting/out/report.md
//   node tests/handwriting/run.mjs [count]
import { _electron as electron } from 'playwright';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const require = createRequire(import.meta.url);
const hershey = require('hersheytext');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.join(root, 'tests/handwriting/out');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const COUNT = Number(process.argv[2]) || 200;

const PHRASES = [
  'hello', 'attention', 'transformer', 'neural network', 'embedding', 'softmax', 'gradient descent', 'loss function',
  'learning rate', 'RAG pipeline', 'vector database', 'token', 'prompt', 'large language model', 'fine tuning', 'inference',
  'agent', 'tool call', 'context window', 'temperature', 'Hello AI', 'Ship Real AI', 'Tarkika', 'GPT', 'LLM',
  'batch size 32', 'epoch 10', 'accuracy 95%', 'x + y = z', 'f(x) = 2x + 1', 'Q K V', 'cosine similarity', 'chain of thought',
  'zero shot', 'few shot', 'overfitting', 'dropout', 'ReLU', 'sigmoid', 'weights and biases', 'training data', 'test set',
  'precision', 'recall', 'the cat sat on the mat', 'What is attention?', 'Why RAG works', 'Step 1: chunk', '2026', 'Mixed CASE words',
];
const FONTS = ['cursive', 'scripts', 'scriptc', 'futural', 'futuram', 'timesr', 'timesi', 'hershey_script_1', 'ems_felix', 'ems_allure', 'ems_readability', 'ems_nixish', 'hershey_sans_1'];

function rng(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** Parses "M x,y L x,y x,y ..." (Hershey) or "M x y L x y" (SVG) into strokes. */
function parse(d) {
  const strokes = [];
  let cur = null;
  const toks = d.match(/[ML]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let mode = 'M';
  const nums = [];
  const flush = () => {
    for (let i = 0; i + 1 < nums.length; i += 2) {
      if (mode === 'M' && i === 0) {
        cur = [];
        strokes.push(cur);
      }
      cur.push([nums[i], nums[i + 1]]);
    }
    nums.length = 0;
  };
  for (const t of toks) {
    if (t === 'M' || t === 'L') {
      flush();
      mode = t;
    } else nums.push(parseFloat(t));
  }
  flush();
  return strokes.filter((s) => s.length);
}

const fontCache = new Map();
function font(name) {
  if (fontCache.has(name)) return fontCache.get(name);
  const f = hershey.getFontData(name);
  const upm = f.type === 'svg' ? parseFloat(f.info['units-per-em']) : 0;
  const glyph = (ch) => {
    const g = f.getChar(ch);
    if (!g || !g.d) return null;
    let st = parse(g.d);
    if (f.type === 'svg') st = st.map((s) => s.map(([x, y]) => [x, upm - y]));
    if (!st.length) return null;
    const xs = st.flat().map((p) => p[0]);
    return { strokes: st, minX: Math.min(...xs), maxX: Math.max(...xs) };
  };
  const H = glyph('H');
  const ys = H.strokes.flat().map((p) => p[1]);
  const res = { glyph, capH: Math.max(...ys) - Math.min(...ys), base: Math.max(...ys) };
  fontCache.set(name, res);
  return res;
}

function supports(fontName, text) {
  const f = font(fontName);
  return [...text].every((c) => c === ' ' || f.glyph(c));
}

/** Builds pen strokes (x, y, pressure) in board units for one case. */
function makeCase(i) {
  const r = rng(1000 + i * 7919);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const twoLines = i % 10 === 9;
  const textLines = twoLines ? [PHRASES[i % 50], PHRASES[(i * 3 + 7) % 50]] : [PHRASES[i % 50]];
  let fontName = FONTS[(i * 7) % FONTS.length];
  for (let k = 0; k < FONTS.length && !textLines.every((t) => supports(fontName, t)); k++) fontName = FONTS[(i * 7 + k + 1) % FONTS.length];
  const f = font(fontName);
  const size = pick([18, 26, 36, 50, 70, 100, 140]); // cap height on the board
  const slant = (r() - 0.5) * 0.6;
  const shake = r() * 0.035; // hand shake, fraction of size
  const wobble = r() * 0.08; // baseline wave, fraction of size
  const spacing = 0.85 + r() * 0.5;
  const strokeSize = pick([2, 3, 4, 6, 9]);
  const step = size * (0.02 + r() * 0.1); // distance between pen samples (slow ↔ fast writing)
  const s = size / f.capH;
  const strokes = [];
  // Hand shake as real hands make it: a slow, smooth tremor (random sum of waves) plus tiny sensor noise.
  const waves = Array.from({ length: 3 }, () => ({ fx: (0.6 + r() * 2.4) / size, fy: (0.6 + r() * 2.4) / size, px: r() * 6.3, py: r() * 6.3 }));
  const tremor = (x, y) => waves.reduce((a, w) => [a[0] + Math.sin(x * w.fx * 6.3 + w.px + y * w.fy), a[1] + Math.cos(y * w.fy * 6.3 + w.py + x * w.fx)], [0, 0]).map((v) => (v / 3) * size * shake * 2);
  textLines.forEach((line, li) => {
    let x = 0;
    const oy = li * size * 1.9;
    for (const ch of line) {
      if (ch === ' ') {
        x += f.capH * 0.5 * spacing;
        continue;
      }
      const g = f.glyph(ch);
      if (!g) continue;
      for (const st of g.strokes) {
        const pts = [];
        for (let k = 0; k < st.length; k++) {
          const [gx, gy] = st[k];
          const seg = k === 0 ? [[gx, gy]] : [];
          if (k > 0) {
            const [px, py] = st[k - 1];
            const len = Math.hypot(gx - px, gy - py) * s;
            const n = Math.max(1, Math.ceil(len / step));
            for (let j = 1; j <= n; j++) seg.push([px + ((gx - px) * j) / n, py + ((gy - py) * j) / n]);
          }
          for (const [ux, uy] of seg) {
            const lx = (x + ux - g.minX) * s;
            const ly = (uy - f.base) * s;
            const [tx, ty] = tremor(lx, ly + oy);
            const noise = size * 0.004;
            const wx = lx - ly * slant + tx + (r() - 0.5) * noise;
            const wy = oy + ly + Math.sin(lx / (size * 2.2)) * size * wobble + ty + (r() - 0.5) * noise;
            pts.push(Math.round(wx * 100) / 100, Math.round(wy * 100) / 100, Math.round((0.35 + 0.5 * r()) * 1000) / 1000);
          }
        }
        if (pts.length >= 3) strokes.push(pts);
      }
      x += g.maxX - g.minX + f.capH * 0.18 * spacing;
    }
  });
  return {
    i,
    expected: textLines.join(' '),
    font: fontName,
    size,
    slant: +slant.toFixed(2),
    shake: +shake.toFixed(3),
    wobble: +wobble.toFixed(3),
    spacing: +spacing.toFixed(2),
    strokeSize,
    step: +step.toFixed(1),
    lines: textLines.length,
    strokes,
  };
}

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
