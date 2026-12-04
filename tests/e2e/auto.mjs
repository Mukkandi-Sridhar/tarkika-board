// Auto-convert and double-tap checks on the real app, with pen events like the XP-Pen driver sends.
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-a-')),
  ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-a-ud-'));
let failures = 0;
const check = (c, m) => {
  console.log(`${c ? '  ✓' : '  ✗'} ${m}`);
  if (!c) failures++;
};
const app = await electron.launch({ args: ['.'], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => !!window.__tkbBoard);
  await win.waitForTimeout(4500); // recogniser warm-up, like a real start
  const B = (fn, a) => win.evaluate(fn, a);
  const shapes = () => B(() => window.__tkbBoard.store.all().map((s) => ({ type: s.type, text: s.text, id: s.id })));

  // Pen strokes as the tablet sends them (one stroke = down, moves, up).
  const strokes = (list) =>
    B(async (list) => {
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
    }, list);
  const line = (x1, y1, x2, y2, n = 8) => Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  const poly = (...pts) => pts.flatMap((p, i) => (i === 0 ? [p] : line(pts[i - 1][0], pts[i - 1][1], p[0], p[1]).slice(1)));
  const ring = (cx, cy, rx, ry, n = 40) => Array.from({ length: n + 3 }, (_, i) => [cx + rx * Math.cos((i / n) * 2 * Math.PI - Math.PI / 2), cy + ry * Math.sin((i / n) * 2 * Math.PI - Math.PI / 2)]);
  const HELLO = (ox, oy, s) => [
    poly([ox, oy], [ox, oy + s]), poly([ox, oy + s / 2], [ox + s / 2, oy + s / 2]), poly([ox + s / 2, oy], [ox + s / 2, oy + s]),
    poly([ox + 0.8 * s, oy], [ox + 0.8 * s, oy + s]), poly([ox + 0.8 * s, oy], [ox + 1.25 * s, oy]), poly([ox + 0.8 * s, oy + s / 2], [ox + 1.2 * s, oy + s / 2]), poly([ox + 0.8 * s, oy + s], [ox + 1.25 * s, oy + s]),
    poly([ox + 1.55 * s, oy], [ox + 1.55 * s, oy + s], [ox + 1.95 * s, oy + s]),
    poly([ox + 2.25 * s, oy], [ox + 2.25 * s, oy + s], [ox + 2.65 * s, oy + s]),
    ring(ox + 3.15 * s, oy + s / 2, s / 4, s / 2, 24),
  ];

  check(await B(() => window.__tkbBoard.ui.autoConvert), 'auto-convert is on by default');

  // 1. Writing converts by itself after a short pause; you stay in pen mode. (Size checks at "same as writing".)
  await B(() => window.__tkbBoard.setTextScale(1));
  await strokes(HELLO(120, 120, 60));
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text'), null, { timeout: 8000 }).catch(() => {});
  let all = await shapes();
  const t1 = all.find((s) => s.type === 'text');
  if (!(t1 && /hello/i.test(t1.text))) console.log('TRACE\n' + (await B(() => window.__tkbBoard.traceLog.slice(-20))).join('\n'));
  check(t1 && /hello/i.test(t1.text), `writing became text with no button press (read “${t1?.text ?? ''}”)`);
  check(!all.some((s) => s.type === 'ink'), 'the handwriting ink was replaced');
  check((await B(() => window.__tkbBoard.ui.tool)) === 'pen', 'still in pen mode after converting (keep writing)');
  // The typed text covers the same area as the handwriting (written 60 tall, 120,120 → about 310 wide).
  if (t1) {
    const g = await B((id) => window.__tkbBoard.glyphBoxOf(id), t1.id);
    const ink = await B(() => { const b = window.__tkbBoard; const a = b.screenToWorld(120, 120), c = b.screenToWorld(120 + 3.4 * 60, 180); return { minX: a.x, minY: a.y, maxX: c.x, maxY: c.y }; });
    const h = g.maxY - g.minY, ih = ink.maxY - ink.minY;
    check(h <= ih * 1.02 && h >= ih * 0.75, `converted text is about the writing's height, never bigger (${h.toFixed(0)} vs ${ih.toFixed(0)})`);
    check(Math.abs((g.minY + g.maxY) / 2 - (ink.minY + ink.maxY) / 2) < ih * 0.15 && Math.abs(g.minX - ink.minX) < ih * 0.25, 'converted text sits centred on the writing');
    check(g.maxX - g.minX <= (ink.maxX - ink.minX) * 1.15, `converted text is not wider than the writing (${(g.maxX - g.minX).toFixed(0)} vs ${(ink.maxX - ink.minX).toFixed(0)})`);
  }

  await B(() => window.__tkbBoard.setTextScale(1));

  // 1-. While "Did you mean" is showing, writing across it still reaches the board.
  const altsBar = win.locator('.alts .muted').first();
  if (await altsBar.isVisible().catch(() => false)) {
    const bb = await altsBar.boundingBox();
    const inkN = (await shapes()).filter((s) => s.type === 'ink').length;
    await win.keyboard.press('p');
    await win.mouse.move(bb.x + 2, bb.y + bb.height / 2);
    await win.mouse.down();
    await win.mouse.move(bb.x + bb.width - 2, bb.y + bb.height / 2 + 4, { steps: 8 });
    await win.mouse.up();
    const inkN2 = (await shapes()).filter((s) => s.type === 'ink').length;
    check(inkN2 === inkN + 1, 'writing across the “Did you mean” bar still draws on the board');
    await win.keyboard.press('Meta+z');
  } else check(false, '“Did you mean” bar was expected after converting HELLO');

  // 1a. Writing slowly like a teacher: a word, a thinking pause (it converts), more words to the right,
  //     then a new line underneath, resting the pen at the end of letters. The sentence is read again
  //     as a whole, and no letter turns into a straight line.
  await B(() => window.__tkbBoard.setCamera({ x: 0, y: 20000, z: 1 }));
  const rest = (list) =>
    B(async (list) => {
      const o = document.querySelector('.tkb-overlay');
      const r = o.getBoundingClientRect();
      const ev = (t, x, y) => o.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 2, pointerType: 'pen', isPrimary: true, clientX: r.left + x, clientY: r.top + y, pressure: t === 'pointerup' ? 0 : 0.6, buttons: t === 'pointerup' ? 0 : 1 }));
      for (const st of list) {
        ev('pointerdown', st[0][0], st[0][1]);
        for (const [x, y] of st.slice(1)) {
          ev('pointermove', x, y);
          await new Promise((res) => setTimeout(res, 4));
        }
        await new Promise((res) => setTimeout(res, 650)); // the pen rests at the end of the stroke
        ev('pointerup', st[st.length - 1][0], st[st.length - 1][1]);
        await new Promise((res) => setTimeout(res, 60));
      }
    }, list);
  const sz = 70, X = 100, Y = 120;
  await rest(HELLO(X, Y, sz));
  // Thinking pause: "HELLO" converts (wait for it rather than a fixed time).
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text' && s.y > 19900), null, { timeout: 10000 }).catch(() => {});
  const hello1 = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 19900).map((s) => ({ id: s.id, x: s.x, y: s.y, fontSize: s.fontSize, text: s.text }))[0]);
  const TEN = (x0, y0, s0) => [
    poly([x0, y0], [x0 + s0 * 0.6, y0]), poly([x0 + s0 * 0.3, y0], [x0 + s0 * 0.3, y0 + s0]),
    poly([x0 + 0.8 * s0, y0], [x0 + 0.8 * s0, y0 + s0]), poly([x0 + 0.8 * s0, y0], [x0 + 1.25 * s0, y0]), poly([x0 + 0.8 * s0, y0 + s0 / 2], [x0 + 1.2 * s0, y0 + s0 / 2]), poly([x0 + 0.8 * s0, y0 + s0], [x0 + 1.25 * s0, y0 + s0]),
    poly([x0 + 1.55 * s0, y0 + s0], [x0 + 1.55 * s0, y0], [x0 + 2.05 * s0, y0 + s0], [x0 + 2.05 * s0, y0]),
  ];
  await rest(TEN(X + 3.4 * sz + 0.9 * sz, Y, sz)); // next word on the same line
  await win.waitForTimeout(2600);
  const line1 = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 19900).map((s) => s.text));
  const polys = await B(() => window.__tkbBoard.store.all().filter((s) => (s.type === 'poly' || s.type === 'ellipse' || s.type === 'rect') && ((s.points?.[1] ?? s.y) > 19900)).length);
  if (!(line1.length === 1 && /hello\s*ten/i.test(line1[0]))) console.log((await B(() => window.__tkbBoard.traceLog.slice(-30))).join('\n'));
  check(line1.length === 1 && /hello\s*ten/i.test(line1[0]), `the next word on the line is added to the typed line (“${line1.join(' | ')}”)`);
  const hello2 = await B((id) => window.__tkbBoard.store.get(id), hello1?.id);
  check(!!hello2 && hello2.x === hello1.x && hello2.y === hello1.y && hello2.fontSize === hello1.fontSize && hello2.text.startsWith(hello1.text), `the words already typed keep their place, size and spelling (“${hello1?.text}” → “${hello2?.text}”)`);
  check(polys === 0, `resting the pen on letters never makes straight lines or shapes (${polys})`);
  await rest(HELLO(X, Y + sz * 1.9, sz)); // the next line, underneath
  await win.waitForTimeout(2800);
  const both = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 19900).sort((a, b) => a.y - b.y).map((s) => s.text));
  check(both.length === 2 && /hello\s*ten/i.test(both[0]) && /hello/i.test(both[1]), `the next line is its own line and the first line is untouched (${both.join(' | ')})`);
  const sizes = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 19900).map((s) => Math.round(s.fontSize)));
  check(Math.max(...sizes) <= Math.min(...sizes) * 1.25, `lines of one sentence get a consistent size (${sizes.join(', ')})`);

  // 1b. Finishing a word after it converted: the late letter is added, the typed part never changes.
  await B(() => window.__tkbBoard.setCamera({ x: 0, y: 3000, z: 1 }));
  const H4 = HELLO(120, 120, 60);
  await strokes(H4.slice(0, 9)); // H E L L
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text' && s.y > 2900 && s.y < 4500), null, { timeout: 8000 }).catch(() => {});
  const first = (await shapes()).filter((s) => s.type === 'text').map((s) => s.text).pop();
  await strokes(H4.slice(9)); // O, written a moment later
  await win.waitForTimeout(3500);
  let late = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 2900 && s.y < 4500).map((s) => s.text));
  if (!(late.length === 1 && late[0].length > (first ?? '').length)) console.log((await B(() => window.__tkbBoard.traceLog.slice(-12))).join('\n'));
  check(late.length === 1 && !!first && late[0].startsWith(first) && late[0].length > first.length, `a letter written after a pause is added; the typed part is unchanged (“${first}” → “${late.join(' | ')}”)`);

  // 1c. Crossing a T after the word converted.
  await B(() => window.__tkbBoard.setCamera({ x: 0, y: 6000, z: 1 }));
  const s0 = 70, x0 = 150, y0 = 200;
  await strokes([
    poly([x0 + s0 * 0.3, y0], [x0 + s0 * 0.3, y0 + s0]), // T without its bar
    poly([x0 + 0.8 * s0, y0], [x0 + 0.8 * s0, y0 + s0]), poly([x0 + 0.8 * s0, y0], [x0 + 1.25 * s0, y0]), poly([x0 + 0.8 * s0, y0 + s0 / 2], [x0 + 1.2 * s0, y0 + s0 / 2]), poly([x0 + 0.8 * s0, y0 + s0], [x0 + 1.25 * s0, y0 + s0]), // E
    poly([x0 + 1.55 * s0, y0 + s0], [x0 + 1.55 * s0, y0], [x0 + 2.05 * s0, y0 + s0], [x0 + 2.05 * s0, y0]), // N
  ]);
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text' && s.y > 5900 && s.y < 7500), null, { timeout: 8000 }).catch(() => {});
  const before2 = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 5900 && s.y < 7500).map((s) => s.text).join(' '));
  await strokes([poly([x0, y0], [x0 + s0 * 0.6, y0])]); // cross the T
  await win.waitForTimeout(3500);
  late = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y > 5900 && s.y < 7500).map((s) => s.text));
  const strays = await B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'ink' && s.points[1] > 5900 && s.points[1] < 7500).length);
  check(late.length === 1 && late[0] === before2 && strays === 0, `a late T-cross is taken in: the typed word does not change and no stray line is left (“${before2}” → “${late.join(' | ')}”, ${strays} loose strokes)`);

  // 1d. Underlining a converted word keeps the underline as a line.
  await strokes([poly([x0 - 10, y0 + s0 + 18], [x0 + 2.3 * s0, y0 + s0 + 18])]);
  await win.waitForTimeout(3500);
  const after3 = await B(() => window.__tkbBoard.store.all().filter((s) => { const y = s.points ? s.points[1] : s.y; return y > 5900 && y < 7500; }).map((s) => s.type + (s.text ? ':' + s.text : '')));
  check(after3.some((t) => t.startsWith('text:')) && after3.some((t) => t === 'ink' || t === 'poly'), `an underline stays an underline (${after3.join(', ')})`);
  await B(() => window.__tkbBoard.setCamera({ x: -200, y: -150, z: 1 }));

  // 1e. Real strokes from the XP-Pen: a circle that starts with a curl, and a box drawn in two strokes.
  const fx = JSON.parse(fs.readFileSync('tests/fixtures/real-pen-strokes.json', 'utf8'));
  const place = (strokesIn, cx, cy, size) => {
    const pts = strokesIn.flat();
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), k = size / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
    return strokesIn.map((st) => st.map(([x, y]) => [cx + (x - x0) * k, cy + (y - y0) * k]));
  };
  await B(() => window.__tkbBoard.setCamera({ x: 0, y: 9000, z: 1 }));
  await strokes(place([fx.circles[0]], 200, 150, 220));
  await win.waitForTimeout(2600);
  await strokes(place(fx.multiStrokeBoxes[0], 600, 150, 260));
  await win.waitForTimeout(2600);
  const realShapes = await B(() => window.__tkbBoard.store.all().filter((s) => ((s.y ?? s.points?.[1] ?? 0) > 8900 && (s.y ?? s.points?.[1] ?? 0) < 10500)).map((s) => s.type));
  check(!realShapes.some((t) => t === 'ellipse' || t === 'rect' || t === 'poly' || t === 'line' || t === 'arrow'), `your real circle and box stay exactly as drawn (${realShapes.join(', ')})`);
  check(realShapes.filter((t) => t === 'ink').length === 3, `all 3 of those strokes are still ink (${realShapes.join(', ')})`);

  // 1f. Big handwriting (letters 120 px tall, like on a small tablet) stays letters, not boxes.
  await B(() => window.__tkbBoard.setCamera({ x: 0, y: 12000, z: 1 }));
  await strokes(HELLO(100, 150, 120));
  await win.waitForFunction(() => window.__tkbBoard.store.all().some((s) => s.type === 'text' && s.y > 11900 && s.y < 13500), null, { timeout: 8000 }).catch(() => {});
  const bigW = await B(() => window.__tkbBoard.store.all().filter((s) => ((s.y ?? s.points?.[1] ?? 0) > 11900 && (s.y ?? s.points?.[1] ?? 0) < 13500)).map((s) => s.type + (s.text ? ':' + s.text : '')));
  check(bigW.some((t) => /text:hello/i.test(t)) && !bigW.some((t) => t === 'rect' || t === 'poly' || t === 'ellipse'), `big writing becomes text, no shapes (${bigW.join(', ')})`);
  await B(() => window.__tkbBoard.setCamera({ x: -200, y: -150, z: 1 }));

  // 2. Shapes never snap by themselves: a big circle and a long straight line stay ink.
  await strokes([ring(700, 300, 90, 85), poly([500, 560], [900, 560])]);
  await win.waitForTimeout(2600);
  all = await shapes();
  check(!all.some((s) => ['ellipse', 'rect', 'poly', 'line', 'arrow'].includes(s.type)), `a big circle and a straight line stay as drawn (${[...new Set(all.map((s) => s.type))].join(', ')})`);

  // 3. Writing with a circle drawn around it: the word converts, the circle stays.
  await strokes([...HELLO(150, 420, 50), ring(235, 445, 150, 70)]);
  await win.waitForTimeout(4500);
  const mainTexts = () => B(() => window.__tkbBoard.store.all().filter((s) => s.type === 'text' && s.y < 2000).map((s) => s.text));
  const texts = await mainTexts();
  all = await shapes();
  check(texts.length === 2, `the encircled word converted too (${texts.join(' | ')})`);
  check(all.some((s) => s.type === 'ink' || s.type === 'ellipse'), 'the circle around the word was kept');

  // 4. A drawing (big strokes) stays ink.
  const before = (await shapes()).length;
  await strokes([poly([900, 450], [1000, 650], [1100, 450]), poly([880, 700], [1120, 700])]);
  await win.waitForTimeout(4000);
  all = await shapes();
  const mt = await mainTexts();
  check(mt.length === 2 && all.length >= before + 1, `a drawing is not turned into text (texts: ${mt.join(' | ')})`);

  // 5. Turning auto off keeps handwriting as ink.
  await win.keyboard.press('Shift+k');
  check(!(await B(() => window.__tkbBoard.ui.autoConvert)), '⇧K turns auto-convert off');
  await strokes(HELLO(500, 650, 50));
  await win.waitForTimeout(2500);
  all = await shapes();
  const mt2 = await mainTexts();
  check(mt2.length === 2, `with auto off, writing stays ink until you press K (texts: ${mt2.join(' | ')})`);
  await win.keyboard.press('Shift+k');

  // 6. Double-tap / double-click the board → pen mode, from any tool, without erasing anything.
  await win.keyboard.press('v');
  const box = await win.locator('.tkb-overlay').boundingBox();
  await win.mouse.dblclick(box.x + 600, box.y + 150);
  check((await B(() => window.__tkbBoard.ui.tool)) === 'pen', 'double-click on the board with Select → pen');
  await win.keyboard.press('e');
  const inkBefore = (await shapes()).filter((s) => s.type === 'ink').length;
  const target = await B(() => {
    const b = window.__tkbBoard;
    const vp = b.viewport();
    const s = b.store.all().find((x) => x.type === 'ink' && x.points[0] > vp.minX + 20 && x.points[0] < vp.maxX - 300 && x.points[1] > vp.minY + 60 && x.points[1] < vp.maxY - 120);
    return b.worldToScreen(s.points[0], s.points[1]);
  });
  await win.mouse.dblclick(box.x + target.x, box.y + target.y);
  const inkAfter = (await shapes()).filter((s) => s.type === 'ink').length;
  const tl = await B(() => window.__tkbBoard.ui.tool);
  check(tl === 'pen', `double-tap with the eraser → pen (tool: ${tl})`);
  check(inkAfter === inkBefore, `double-tapping with the eraser does not erase (${inkBefore} → ${inkAfter})`);
  // 7. In pen mode a double-tap switches to Select and leaves no dots.
  const count0 = (await shapes()).length;
  await win.mouse.dblclick(box.x + 650, box.y + 560);
  await win.waitForTimeout(200);
  const tl2 = await B(() => window.__tkbBoard.ui.tool);
  check(tl2 === 'select', `double-tap in pen mode → Select (tool: ${tl2})`);
  check((await shapes()).length === count0, 'the double-tap left no dots on the board');
  await win.mouse.dblclick(box.x + 650, box.y + 560);
  check((await B(() => window.__tkbBoard.ui.tool)) === 'pen', 'double-tap again → back to Pen');
  // 8. Real pen double-taps wobble: each tap moves a few pixels and the second lands a little off.
  const penTaps = (taps) =>
    B(async (taps) => {
      const o = document.querySelector('.tkb-overlay');
      const r = o.getBoundingClientRect();
      const ev = (t, x, y) => o.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 3, pointerType: 'pen', isPrimary: true, clientX: r.left + x, clientY: r.top + y, pressure: t === 'pointerup' ? 0 : 0.5, buttons: t === 'pointerup' ? 0 : 1 }));
      for (const [x, y] of taps) {
        ev('pointerdown', x, y);
        ev('pointermove', x + 2, y + 2);
        ev('pointermove', x + 3, y + 1);
        await new Promise((res) => setTimeout(res, 70));
        ev('pointerup', x + 3, y + 1);
        await new Promise((res) => setTimeout(res, 110));
      }
    }, taps);
  await win.keyboard.press('p');
  const n0 = (await shapes()).length;
  await penTaps([[700, 620], [706, 625]]);
  check((await B(() => window.__tkbBoard.ui.tool)) === 'select', 'a wobbly pen double-tap in pen mode → Select');
  check((await shapes()).length === n0, 'and leaves no dots');
  await penTaps([[700, 620], [708, 614]]);
  check((await B(() => window.__tkbBoard.ui.tool)) === 'pen', 'a wobbly pen double-tap in Select → Pen');
  await penTaps([[400, 640], [400, 668]]); // a colon written on purpose: two dots 28 px apart
  check((await B(() => window.__tkbBoard.ui.tool)) === 'pen', 'writing two dots (a colon) does not switch tools');
  await win.screenshot({ path: 'tests/e2e/out/auto.png' });
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(ud, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll auto-convert checks passed');
process.exit(failures ? 1 : 0);
