// Launches the packaged .app (not the dev build) and checks it opens a board and draws.
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
const exe = path.resolve('release/mac-universal/Tarkika Board.app/Contents/MacOS/Tarkika Board');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-pkg-')), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-pkg-ud-'));
const app = await electron.launch({ executablePath: exe, env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
const win = await app.firstWindow();
const errors = []; win.on('pageerror', (e) => errors.push(e.message));
await win.waitForFunction(() => !!window.__tkbBoard, null, { timeout: 20000 });
const box = await win.locator('.tkb-overlay').boundingBox();
await win.mouse.move(box.x + 200, box.y + 200); await win.mouse.down();
await win.mouse.move(box.x + 500, box.y + 260, { steps: 20 }); await win.mouse.up();
const n = await win.evaluate(() => window.__tkbBoard.debugInfo().shapes);
// The bundled native helper: render a PDF page and read handwriting-style text.
const pdf = path.join(dataDir, 't.pdf');
(await import('node:child_process')).execFileSync('python3', ['-c', 'import fitz,sys\nd=fitz.open()\np=d.new_page()\np.insert_text((72,100),"hello world",fontsize=40)\nd.save(sys.argv[1])', pdf]);
const helper = await win.evaluate(async (f) => {
  const r = await window.tkb.native.importPdf(f);
  const c = document.createElement('canvas'); c.width = 600; c.height = 160;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 160); x.fillStyle = '#000'; x.font = '64px Caveat'; x.fillText('hello world', 30, 100);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  const o = await window.tkb.native.ocr(await blob.arrayBuffer());
  return { pages: r && r.pages ? r.pages.length : r, ocr: o.lines ? o.lines.map((l) => l.text).join(' ') : o.error };
}, pdf);
console.log('helper', helper);
const csp = await win.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? '');
await app.close();
fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true });
console.log(n === 1 && helper.pages === 1 && /hello/i.test(helper.ocr) && !errors.length && csp.includes("script-src 'self'") ? 'PACKAGED APP OK' : `FAILED shapes=${n} errors=${errors} csp=${!!csp}`);
