import { describe, expect, it } from 'vitest';
import { recognize } from '../../src/renderer/engine/recognize';
import type { Pt } from '../../src/renderer/engine/geometry';

// Deterministic "hand wobble" so tests never flake.
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
}

function circle(cx: number, cy: number, rx: number, ry: number, wobble: number, seed = 1, overshoot = 0.05): Pt[] {
  const r = rng(seed);
  const pts: Pt[] = [];
  const n = 80;
  for (let i = 0; i <= n * (1 + overshoot); i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + r() * wobble;
    pts.push({ x: cx + Math.cos(a) * rx * k, y: cy + Math.sin(a) * ry * k });
  }
  return pts;
}

function polyline(corners: Pt[], wobble: number, seed = 2, close = true): Pt[] {
  const r = rng(seed);
  const pts: Pt[] = [];
  const cs = close ? [...corners, corners[0]] : corners;
  for (let i = 1; i < cs.length; i++) {
    const a = cs[i - 1],
      b = cs[i];
    for (let t = 0; t < 1; t += 0.05) pts.push({ x: a.x + (b.x - a.x) * t + r() * wobble, y: a.y + (b.y - a.y) * t + r() * wobble });
  }
  pts.push({ ...cs[cs.length - 1] });
  return pts;
}

describe('smart shapes', () => {
  it('turns a wobbly circle into a perfect circle', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = recognize(circle(200, 200, 100, 96, 0.08, seed));
      expect(r?.kind, `seed ${seed}`).toBe('ellipse');
      if (r?.kind === 'ellipse') expect(r.w).toBeCloseTo(r.h, 5);
    }
  });

  it('keeps an oval as an ellipse (not a circle)', () => {
    const r = recognize(circle(0, 0, 160, 80, 0.05));
    expect(r?.kind).toBe('ellipse');
    if (r?.kind === 'ellipse') expect(r.w / r.h).toBeGreaterThan(1.6);
  });

  it('turns a rough box into an aligned rectangle', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = recognize(
        polyline(
          [
            { x: 0, y: 0 },
            { x: 300, y: 4 },
            { x: 296, y: 150 },
            { x: 3, y: 146 },
          ],
          6,
          seed,
        ),
      );
      expect(r?.kind, `seed ${seed}`).toBe('rect');
    }
  });

  it('makes a near-square a square', () => {
    const r = recognize(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 200, y: 0 },
          { x: 200, y: 190 },
          { x: 0, y: 190 },
        ],
        3,
      ),
    );
    expect(r?.kind).toBe('rect');
    if (r?.kind === 'rect') expect(r.w).toBeCloseTo(r.h, 5);
  });

  it('recognises a triangle', () => {
    const r = recognize(
      polyline(
        [
          { x: 100, y: 0 },
          { x: 200, y: 170 },
          { x: 0, y: 170 },
        ],
        4,
      ),
    );
    expect(r?.kind).toBe('poly');
    if (r?.kind === 'poly') expect(r.name).toBe('triangle');
  });

  it('recognises a diamond', () => {
    const r = recognize(
      polyline(
        [
          { x: 100, y: 0 },
          { x: 200, y: 100 },
          { x: 100, y: 200 },
          { x: 0, y: 100 },
        ],
        3,
      ),
    );
    expect(r?.kind).toBe('poly');
    if (r?.kind === 'poly') expect(r.name).toBe('diamond');
  });

  it('straightens and snaps a nearly horizontal line', () => {
    const r = recognize(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 400, y: 12 },
        ],
        2,
        3,
        false,
      ),
    );
    expect(r?.kind).toBe('line');
    if (r?.kind === 'line') expect(Math.abs(r.b.y - r.a.y)).toBeLessThan(0.001);
  });

  it('leaves handwriting alone', () => {
    // A zig-zag "w"-like scribble: open, not straight.
    const pts = polyline(
      [
        { x: 0, y: 0 },
        { x: 20, y: 60 },
        { x: 40, y: 10 },
        { x: 60, y: 60 },
        { x: 80, y: 0 },
      ],
      1,
      4,
      false,
    );
    expect(recognize(pts)).toBeNull();
  });

  it('ignores tiny dots', () => {
    expect(
      recognize([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
        { x: 1, y: -1 },
      ]),
    ).toBeNull();
  });

  it('is stricter in automatic mode', () => {
    const sloppy = circle(0, 0, 100, 100, 0.25, 7);
    expect(recognize(sloppy, { strict: true })).toBeNull();
  });
});

describe('hand-drawn circles the way hands draw them', () => {
  const turns = (k: number, hook = false) => {
    const pts: { x: number; y: number }[] = [];
    if (hook) for (let i = 0; i < 6; i++) pts.push({ x: 60 + i * 4, y: 40 + i * 6 }); // a little hook where the pen lands
    const n = Math.round(60 * k);
    for (let i = 0; i <= n; i++) {
      const a = (i / 60) * Math.PI * 2;
      pts.push({ x: 100 * Math.cos(a), y: 92 * Math.sin(a) });
    }
    return pts;
  };
  it('snaps a circle drawn round 1.4 times', () => expect(recognize(turns(1.4))?.kind).toBe('ellipse'));
  it('snaps a circle drawn round twice', () => expect(recognize(turns(2))?.kind).toBe('ellipse'));
  it('snaps a circle that starts with a hook', () => expect(recognize(turns(1.05, true))?.kind).toBe('ellipse'));
});
