// Shapes and handwriting drawn with the real XP-Pen on the real board (2 Dec 2026).
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import { recognize, recognizeMulti } from '../../src/renderer/engine/recognize';

const fx = JSON.parse(fs.readFileSync(new URL('../fixtures/real-pen-strokes.json', import.meta.url), 'utf8'));
const P = (a: number[][]) => a.map(([x, y]) => ({ x, y }));

describe('real pen: shapes', () => {
  it('circles that start with a curl inside', () => {
    for (const [i, c] of fx.circles.entries()) expect(recognize(P(c))?.kind, `circle ${i}`).toBe('ellipse');
  });
  it('a box that starts with a little tick', () => {
    for (const b of fx.boxes) expect(['rect', 'poly']).toContain(recognize(P(b))?.kind);
  });
  it('slanted boxes with a tail', () => {
    for (const [i, b] of fx.slantedBoxes.entries()) {
      const r = recognize(P(b));
      expect(r?.kind === 'rect' || (r?.kind === 'poly' && r.points.length === 4), `box ${i}: ${r?.kind}`).toBe(true);
    }
  });
  it('a box drawn in two strokes', () => {
    for (const parts of fx.multiStrokeBoxes) {
      const r = recognizeMulti(parts.map(P));
      expect(r?.kind === 'rect' || (r?.kind === 'poly' && r.points.length === 4), `got ${r?.kind}`).toBe(true);
    }
  });
});

describe('real pen: handwriting is never turned into a shape', () => {
  it('cursive words stay ink', () => {
    for (const [i, w] of fx.handwriting.entries()) expect(recognize(P(w)), `word ${i}`).toBeNull();
  });
});
