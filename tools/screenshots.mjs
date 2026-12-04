// Makes the screenshots used in the README: node tools/screenshots.mjs  (after npm run build)
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/images');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-shots-'));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-shots-ud-'));
const app = await electron.launch({ args: [root], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: userData } });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => !!window.__tkbBoard);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 40, y: 40, width: 1600, height: 1000 }));
  await win.waitForTimeout(500);
  await win.waitForTimeout(600);
  const B = (fn, a) => win.evaluate(fn, a);
  await B(() => window.__tkbBoard.setAutoConvert(false));
  const box = await win.locator('.tkb-overlay').boundingBox();
  const at = (x, y) => ({ x: box.x + x, y: box.y + y });

  // A diagram, a formula and code, laid out from the diagram's real size.
  await B(() => window.__tkbBoard.insertDiagram('rag', { x: 0, y: 0 }));
  await win.keyboard.press('Meta+Shift+m');
  await win.getByRole('button', { name: 'Attention', exact: true }).click();
  await win.getByRole('button', { name: 'Insert', exact: true }).click();
  await win.keyboard.press('Meta+Shift+c');
  await win.locator('.code-editor textarea').waitFor();
  await win.locator('.code-editor textarea').fill('scores = q @ k.T / d ** 0.5\nweights = scores.softmax(-1)\nout = weights @ v');
  await win.keyboard.press('Escape');
  const layout = await B(() => {
    const b = window.__tkbBoard;
    const all = b.store.all();
    const parts = all.filter((s) => s.type !== 'math' && s.type !== 'code');
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of parts) {
      const xs = s.points ? s.points.filter((_, i) => i % 2 === 0) : [s.x, s.x + (s.w ?? 0)];
      const ys = s.points ? s.points.filter((_, i) => i % 2 === 1) : [s.y, s.y + (s.h ?? 0)];
      if (s.type === 'arrow') { xs.push(s.x1, s.x2); ys.push(s.y1, s.y2); }
      for (const x of xs) if (Number.isFinite(x)) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
      for (const y of ys) if (Number.isFinite(y)) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
    const m = all.find((s) => s.type === 'math'),
      c = all.find((s) => s.type === 'code');
    const right = maxX + 120;
    b.store.apply([
      { t: 'add', shape: { id: 'title000', type: 'text', x: minX, y: minY - 170, text: 'How RAG answers a question', font: 'inter', fontSize: 54, color: '#f5f5f7' }, index: 0 },
      { t: 'replace', shape: { ...m, x: right, y: minY } },
      { t: 'replace', shape: { ...c, x: right, y: minY + 230 } },
    ]);
    b.clearSelection();
    b.zoomFitToggle();
    return { minX, minY, maxX, maxY, right };
  });
  await win.waitForTimeout(700);
  const toScreen = (x, y) => B(([x, y]) => window.__tkbBoard.worldToScreen(x, y), [x, y]).then((p) => [box.x + p.x, box.y + p.y]);
  const stroke = async (worldPts) => {
    const pts = [];
    for (const [x, y] of worldPts) pts.push(await toScreen(x, y));
    await win.mouse.move(pts[0][0], pts[0][1]);
    await win.mouse.down();
    for (const p of pts.slice(1)) await win.mouse.move(p[0], p[1], { steps: 2 });
    await win.mouse.up();
  };
  // Pen ink on top, the way a teacher marks things up: a yellow underline and an orange loop.
  await win.keyboard.press('p');
  await B(() => { window.__tkbBoard.setColor('#ffd60a'); window.__tkbBoard.setSize(6); });
  const L = layout;
  await stroke(Array.from({ length: 36 }, (_, i) => [L.minX + i * 22, L.minY - 85 + Math.sin(i / 5) * 4]));
  await B(() => window.__tkbBoard.setColor('#ff9f0a'));
  await stroke(Array.from({ length: 66 }, (_, i) => { const a = (i / 60) * Math.PI * 2 - 0.5; return [L.right + 300 + Math.cos(a) * 350, L.minY + 55 + Math.sin(a) * 105]; }));
  await B(() => window.__tkbBoard.setAutoConvert(true));
  await win.getByRole('button', { name: 'Diagrams' }).click();
  await win.mouse.move(box.x + box.width - 60, box.y + box.height - 160);
  await win.waitForTimeout(800);
  await win.screenshot({ path: path.join(out, 'board.png') });

  // Shortcuts sheet.
  await win.keyboard.press('Shift+Slash');
  await win.waitForTimeout(300);
  await win.screenshot({ path: path.join(out, 'shortcuts.png') });
  await win.keyboard.press('Escape');
  console.log('screenshots written to docs/images');
} finally {
  await app.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(userData, { recursive: true, force: true });
}
