// Real-looking pen strokes from single-line (pen-path) Hershey/EMS fonts, shared by the handwriting tests.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hershey = require('hersheytext');

export const PHRASES = [
  'hello', 'attention', 'transformer', 'neural network', 'embedding', 'softmax', 'gradient descent', 'loss function',
  'learning rate', 'RAG pipeline', 'vector database', 'token', 'prompt', 'large language model', 'fine tuning', 'inference',
  'agent', 'tool call', 'context window', 'temperature', 'Hello AI', 'Ship Real AI', 'Tarkika', 'GPT', 'LLM',
  'batch size 32', 'epoch 10', 'accuracy 95%', 'x + y = z', 'f(x) = 2x + 1', 'Q K V', 'cosine similarity', 'chain of thought',
  'zero shot', 'few shot', 'overfitting', 'dropout', 'ReLU', 'sigmoid', 'weights and biases', 'training data', 'test set',
  'precision', 'recall', 'the cat sat on the mat', 'What is attention?', 'Why RAG works', 'Step 1: chunk', '2026', 'Mixed CASE words',
];
export const FONTS = ['cursive', 'scripts', 'scriptc', 'futural', 'futuram', 'timesr', 'timesi', 'hershey_script_1', 'ems_felix', 'ems_allure', 'ems_readability', 'ems_nixish', 'hershey_sans_1'];

export function rng(seed) {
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
export function font(name) {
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

export function supports(fontName, text) {
  const f = font(fontName);
  return [...text].every((c) => c === ' ' || f.glyph(c));
}

/** Builds pen strokes (x, y, pressure) in board units for one case. */
export function makeCase(i) {
  const r = rng(1000 + i * 7919);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const twoLines = i % 10 === 9;
  const textLines = twoLines ? [PHRASES[i % 50], PHRASES[(i * 3 + 7) % 50]] : [PHRASES[i % 50]];
  let fontName = FONTS[(i * 7) % FONTS.length];
  for (let k = 0; k < FONTS.length && !textLines.every((t) => supports(fontName, t)); k++) fontName = FONTS[(i * 7 + k + 1) % FONTS.length];
  const size = pick([18, 26, 36, 50, 70, 100, 140]); // cap height on the board
  const slant = (r() - 0.5) * 0.6;
  const shake = r() * 0.035; // hand shake, fraction of size
  const wobble = r() * 0.08; // baseline wave, fraction of size
  const spacing = 0.85 + r() * 0.5;
  const strokeSize = pick([2, 3, 4, 6, 9]);
  const step = size * (0.02 + r() * 0.1); // distance between pen samples (slow ↔ fast writing)
  const strokes = penStrokes(textLines, { font: fontName, size, slant, shake, wobble, spacing, step, r });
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

/**
 * Pen strokes [x, y, pressure, ...] in board units for lines of text. size = cap height; slant, shake and
 * wobble are fractions of it; step = distance between pen samples; r = a random source (default: steady).
 */
export function penStrokes(textLines, { font: fontName, size, slant = 0, shake = 0, wobble = 0, spacing = 1, step = size * 0.05, r = rng(7) }) {
  const f = font(fontName);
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
  return strokes;
}
