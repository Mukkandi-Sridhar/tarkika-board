// Renders the app icon (Tarkika kik mark on a white rounded square) to build/icon.png at 1024×1024.
// Uses the bundled Electron, so no extra tools are needed. Run: node build/make-icon.mjs
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs';
import * as path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '..');
const mark = fs
  .readFileSync(path.join(root, 'brand/kik-mark.svg'), 'utf8')
  // Brand book (1 Dec 2026): strokes are near-black; the ochre i-dot stays.
  .replace(/stroke:#003135/g, 'stroke:#1d1d1f')
  .replace(/\.tdot\{fill:#003135\}/g, '.tdot{fill:#1d1d1f}');

const html = `<!doctype html><html><body style="margin:0;width:1024px;height:1024px;background:transparent;display:grid;place-items:center">
<div style="width:824px;height:824px;border-radius:185px;background:#ffffff;display:grid;place-items:center;box-shadow:0 10px 24px rgba(0,0,0,.25), inset 0 0 0 1px rgba(0,0,0,.06)">
<div style="width:520px">${mark.replace('<svg ', '<svg width="520" ')}</div></div></body></html>`;

const tmp = path.join(here, '.icon.html');
fs.writeFileSync(tmp, html);
const app = await electron.launch({ args: [path.join(here, 'icon-shell.cjs')] });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1024, height: 1024 });
await win.goto('file://' + tmp);
await win.screenshot({ path: path.join(here, 'icon.png'), omitBackground: true });
await app.close();
fs.rmSync(tmp);
console.log('wrote build/icon.png');
