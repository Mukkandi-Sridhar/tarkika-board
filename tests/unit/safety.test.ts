import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { migrateBoard, repairFarShapes, hasSaneCoords, emptyBoard, type Shape } from '../../src/shared/model';
import { Store } from '../../src/renderer/engine/store';
import { visibleColor } from '../../src/renderer/engine/render';

const quad = (id: string, x: number): Shape => ({ id, type: 'poly', points: [x, 0, x + 100, 0, x + 100, 80, x, 80], closed: true, arrow: false, color: '#fff', size: 3 });
const ink = (id: string, x: number): Shape => ({ id, type: 'ink', points: [x, 10, 0.5, x + 20, 30, 0.5], color: '#fff', size: 4, highlighter: false, simulated: false });

describe('stranded items (corrupted pen positions)', () => {
  it('brings far-away shapes back next to the board, keeping each group together', () => {
    const shapes = [ink('a', 0), ink('b', 500), quad('far1', -107309578818), ink('far2', -53654785851), ink('far3', -53654785801)];
    const { shapes: out, moved } = repairFarShapes(shapes);
    expect(moved).toBe(3);
    expect(out.every(hasSaneCoords)).toBe(true);
    const f2 = out.find((s) => s.id === 'far2') as { points: number[] };
    const f3 = out.find((s) => s.id === 'far3') as { points: number[] };
    expect(f3.points[0] - f2.points[0]).toBeCloseTo(50, 0); // still 50 apart, as written
    expect(f2.points[0]).toBeGreaterThan(500); // to the right of the rest
  });

  it('the store refuses a shape moved to an absurd place', () => {
    const s = new Store(emptyBoard('board01abc', 'T'));
    s.apply([{ t: 'add', shape: ink('a', 0), index: 0 }]);
    s.apply([{ t: 'replace', shape: ink('a', -1e11) }]);
    expect((s.get('a') as { points: number[] }).points[0]).toBe(0);
    s.apply([{ t: 'add', shape: ink('b', NaN), index: 1 }]);
    expect(s.size).toBe(1);
  });

  it("repairs the teacher's real board (2 Dec 2026), if it is on this Mac", () => {
    const dir = path.join(os.homedir(), 'Documents/Tarkika Board/Boards');
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const { doc } = migrateBoard(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
      expect(doc.shapes.every(hasSaneCoords), f).toBe(true);
      expect(doc.shapes.every((s) => (s.type === 'ink' ? s.points.every((v, i) => i % 3 === 2 || Math.abs(v) < 5e7) : true)), f).toBe(true);
    }
  });
});

describe('colours are always visible', () => {
  it('near-black shows as white on the dark board, near-white as black on the white board', () => {
    expect(visibleColor('#1d1d1f', 'dark')).toBe('#f5f5f7');
    expect(visibleColor('#000000', 'dark')).toBe('#f5f5f7');
    expect(visibleColor('#f5f5f7', 'light')).toBe('#1d1d1f');
  });
  it('real colours are kept', () => {
    for (const c of ['#2997ff', '#ff453a', '#30d158', '#ffd60a']) {
      expect(visibleColor(c, 'dark')).toBe(c);
      expect(visibleColor(c, 'light')).toBe(c);
    }
    expect(visibleColor('#1d1d1f', 'light')).toBe('#1d1d1f');
  });
});
