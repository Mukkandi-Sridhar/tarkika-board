// Robustness + latency checks on the real app:
//  - ink never gets stuck after a lost or mismatched pen-up event
//  - the Stage window mirrors the presenter's view exactly, also after resizing / full screen
//  - measures how long the app takes to show ink after each pen movement
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-r-')), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-r-ud-'));
let failures = 0;
const check = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };
const app = await electron.launch({ args: ['.'], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => !!window.__tkbBoard);
  await win.waitForTimeout(300);
  const count = () => win.evaluate(() => window.__tkbBoard.store.all().filter((s) => s.type === 'ink').length);

  // Synthetic pen events straight into the board, like the tablet driver sends them.
  const pen = (type, x, y, id, extra = {}) => win.evaluate(([type, x, y, id, extra]) => {
    const o = document.querySelector('.tkb-overlay');
    const r = o.getBoundingClientRect();
    o.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'pen', isPrimary: true, clientX: r.left + x, clientY: r.top + y, pressure: type === 'pointerup' ? 0 : 0.6, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, ...extra }));
  }, [type, x, y, id, extra]);
  const strokeWith = async (downId, upId, y) => {
    await pen('pointerdown', 100, y, downId);
    for (let i = 1; i <= 10; i++) await pen('pointermove', 100 + i * 15, y + (i % 2) * 6, downId);
    if (upId !== null) await pen('pointerup', 250, y, upId);
  };

  await strokeWith(1, 1, 100);
  check((await count()) === 1, 'normal pen stroke is drawn');
  await strokeWith(2, 99, 160); // pen-up arrives with a different id
  await strokeWith(3, 3, 220);
  check((await count()) === 3, `ink keeps working after a pen-up with a different id (${await count()} of 3 strokes)`);
  await strokeWith(4, null, 280); // pen-up lost entirely
  await strokeWith(5, 5, 340);
  check((await count()) === 5, `ink keeps working after a lost pen-up (${await count()} of 5 strokes)`);

  // A corrupted pen position in the middle of a drag must not throw a shape (or the view) far away.
  const moved = await win.evaluate(() => {
    const b = window.__tkbBoard;
    const o = document.querySelector('.tkb-overlay');
    const r = o.getBoundingClientRect();
    b.setTool('select');
    const s = b.store.all().find((x) => x.type === 'ink');
    const p = b.worldToScreen(s.points[0], s.points[1]);
    const ev = (t, x, y) => o.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 9, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, pressure: 0.5, buttons: t === 'pointerup' ? 0 : 1 }));
    ev('pointerdown', r.left + p.x, r.top + p.y);
    ev('pointermove', r.left + p.x + 5, r.top + p.y + 5);
    ev('pointermove', -1.07e11, r.top + p.y); // garbage from the driver
    ev('pointermove', r.left + p.x + 8, r.top + p.y + 6);
    ev('pointerup', r.left + p.x + 8, r.top + p.y + 6);
    const after = b.store.get(s.id);
    b.setTool('pen');
    return { dx: after.points[0] - s.points[0], cam: b.debugInfo().cam };
  });
  check(Math.abs(moved.dx) < 50 && Math.abs(moved.cam.x) < 1e6, `a garbage pen position mid-drag is ignored (moved ${moved.dx.toFixed(1)})`);

  // Latency: time from a pen movement to the ink being painted, with movements arriving every 4 ms
  // like a real tablet (XP-Pen reports roughly 200–266 times a second).
  const lat = await win.evaluate(async () => {
    const o = document.querySelector('.tkb-overlay');
    const r = o.getBoundingClientRect();
    const send = (type, x, y) => o.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'pen', isPrimary: true, clientX: r.left + x, clientY: r.top + y, pressure: 0.6, buttons: type === 'pointerup' ? 0 : 1 }));
    const b = window.__tkbBoard;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    send('pointerdown', 300, 400);
    const times = [];
    for (let i = 1; i <= 400; i++) {
      await sleep(4);
      const before = b.debugInfo().overlayFrames;
      const t0 = performance.now();
      send('pointermove', 300 + Math.cos(i / 9) * 120 + i * 0.6, 400 + Math.sin(i / 7) * 80);
      while (b.debugInfo().overlayFrames === before && performance.now() - t0 < 100) await sleep(0);
      times.push(performance.now() - t0);
    }
    send('pointerup', 500, 400);
    times.sort((a, c) => a - c);
    return { median: times[200], p95: times[380], max: times[399] };
  });
  console.log(`    ink latency inside the app: median ${lat.median.toFixed(2)} ms, 95% ${lat.p95.toFixed(2)} ms, max ${lat.max.toFixed(2)} ms`);
  check(lat.p95 < 8, 'ink is painted within 8 ms of the pen moving (95% of the time)');

  // Stage mirrors the presenter view exactly, before and after resizing.
  await win.getByRole('button', { name: /Open Stage/ }).click();
  const stage = await app.waitForEvent('window');
  await stage.waitForFunction(() => !!window.__tkbStage && !document.querySelector('.stage-wait'), null, { timeout: 10000 });
  await win.waitForTimeout(800);
  check((await stage.title()) === 'Tarkika Board — Stage', 'Stage window is named “Tarkika Board — Stage” for the meeting app’s window list');
  const views = async () => ({
    p: await win.evaluate(() => { const b = window.__tkbBoard; const v = b.viewport(); return v; }),
    s: await stage.evaluate(() => { const m = window.__tkbStage.debugInfo().mirror; return m && { minX: m.x, minY: m.y, maxX: m.x + m.w, maxY: m.y + m.h }; }),
  });
  const same = (v) => v.s && Math.abs(v.p.minX - v.s.minX) < 2 && Math.abs(v.p.minY - v.s.minY) < 2 && Math.abs(v.p.maxX - v.s.maxX) < 2 && Math.abs(v.p.maxY - v.s.maxY) < 2;
  const v0 = await views();
  if (!same(v0)) console.log('    debug views', JSON.stringify(v0));
  check(same(v0), 'Stage shows exactly the area you see');
  const sw = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('mode=stage'));
    w.setSize(700, 900);
    return true;
  });
  await win.waitForTimeout(900);
  check(sw && same(await views()), 'after resizing the Stage window it still shows exactly the same area');
  const vis = await stage.evaluate(() => window.__tkbStage.debugInfo());
  check(vis.shapes >= 5, 'Stage still shows the ink after resizing');
  await stage.screenshot({ path: 'tests/e2e/out/stage-resized.png' });
} catch (e) { console.error(e); failures++; }
finally {
  await app.close().catch(() => {});
  fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll robustness checks passed');
process.exit(failures ? 1 : 0);
