// Groups the real leftover handwriting on a COPY of the user's board, reads each group,
// and draws ink (grey) with the fitted typed text (red) on top, to judge size by eye.
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
const src = path.join(os.homedir(), 'Documents/Tarkika Board');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-real-')), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-real-ud-'));
fs.cpSync(path.join(src, 'Boards'), path.join(d, 'Boards'), { recursive: true });
fs.cpSync(path.join(src, 'Assets'), path.join(d, 'Assets'), { recursive: true });
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ lastBoard: fs.readdirSync(path.join(d, 'Boards'))[0].replace('.json', '') }));
const app = await electron.launch({ args: ['.'], env: { ...process.env, TKB_DATA_DIR: d, TKB_USER_DATA: ud } });
const win = await app.firstWindow();
await win.waitForFunction(() => !!window.__tkbBoard);
await win.waitForTimeout(4500);
const out = await win.evaluate(async (mode) => {
  const b = window.__tkbBoard;
  const inks = b.store.all().filter((s) => s.type === 'ink');
  const box = (s) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < s.points.length; i += 3) { x0 = Math.min(x0, s.points[i]); y0 = Math.min(y0, s.points[i + 1]); x1 = Math.max(x1, s.points[i]); y1 = Math.max(y1, s.points[i + 1]); } return { x0, y0, x1, y1 }; };
  // simple clustering: strokes whose boxes come within 0.6 × median height of each other
  const bs = inks.map(box);
  const hs = bs.map((q) => q.y1 - q.y0).sort((a, c) => a - c);
  const groups = [];
  const used = new Set();
  for (let i = 0; i < inks.length; i++) {
    if (used.has(i)) continue;
    const g = [i]; used.add(i);
    for (let k = 0; k < g.length; k++) {
      const a = bs[g[k]]; const pad = Math.max(30, (a.y1 - a.y0) * 0.6);
      for (let j = 0; j < inks.length; j++) if (!used.has(j)) { const c = bs[j]; if (c.x0 < a.x1 + pad && c.x1 > a.x0 - pad && c.y0 < a.y1 + pad * 0.5 && c.y1 > a.y0 - pad * 0.5) { used.add(j); g.push(j); } }
    }
    if (g.length >= 3) groups.push(g);
  }
  const res = [];
  for (const g of groups) {
    const gi = g.map((i) => inks[i]);
    let lines = [];
    try { lines = await b.recognizeInk(gi); } catch (e) { lines = []; }
    // render overlay
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const i of g) { x0 = Math.min(x0, bs[i].x0); y0 = Math.min(y0, bs[i].y0); x1 = Math.max(x1, bs[i].x1); y1 = Math.max(y1, bs[i].y1); }
    const W = 700, k = Math.min(W / (x1 - x0 + 40), 400 / (y1 - y0 + 40));
    const c = document.createElement('canvas'); c.width = Math.ceil((x1 - x0 + 40) * k * 1.6); c.height = Math.ceil((y1 - y0 + 40) * k * 1.3);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#111'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(k, 0, 0, k, (20 - x0) * k, (20 - y0) * k);
    ctx.strokeStyle = '#888'; ctx.lineWidth = 3 / k; ctx.lineCap = 'round';
    for (const s of gi) { ctx.beginPath(); for (let i = 0; i < s.points.length; i += 3) (i ? ctx.lineTo : ctx.moveTo).call(ctx, s.points[i], s.points[i + 1]); ctx.stroke(); }
    const texts = b.debugFit(gi, lines, mode);
    for (const t of texts) { ctx.fillStyle = 'rgba(255,80,80,0.85)'; ctx.font = `${t.fontSize}px Inter`; ctx.textBaseline = 'top'; ctx.fillText(t.text, t.x, t.y + t.fontSize * 0.1); }
    res.push({ text: lines.map((l) => l.text).join(' / '), png: c.toDataURL('image/png'), sizes: texts.map((t) => Math.round(t.fontSize)) });
  }
  return res;
}, process.argv[2] || 'current');
fs.mkdirSync('library-build/real', { recursive: true });
out.forEach((r, i) => fs.writeFileSync(`library-build/real/overlay-${i}.png`, Buffer.from(r.png.split(',')[1], 'base64')));
console.log(out.map((r, i) => `${i}: ${r.text} sizes ${r.sizes}`).join('\n'));
await app.close();
fs.rmSync(d, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true });
