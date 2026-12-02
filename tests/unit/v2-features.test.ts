import { describe, expect, it } from 'vitest';
import { Store } from '../../src/renderer/engine/store';
import { deriveArrowOps, routeArrow } from '../../src/renderer/engine/connectors';
import { shapeBounds, translateShape, hitShape, attachPoint } from '../../src/renderer/engine/geometry';
import { tokenizeLine } from '../../src/renderer/engine/code';
import { renderTex, mathSize } from '../../src/renderer/engine/math';
import { DIAGRAMS } from '../../src/renderer/engine/diagrams';
import { emptyBoard, migrateBoard, SCHEMA_VERSION, type ArrowShape, type RectShape, type Shape } from '../../src/shared/model';

const bounds = (s: Shape) => shapeBounds(s);
const rect = (id: string, x: number, y: number): RectShape => ({ id, type: 'rect', x, y, w: 100, h: 60, color: '#fff', size: 2 });

function storeWithArrows() {
  const st = new Store(emptyBoard('board01abc', 'T'));
  st.derive = (ops, s) => deriveArrowOps(ops, s, bounds);
  st.apply([
    { t: 'add', shape: rect('a', 0, 0), index: 0 },
    { t: 'add', shape: rect('b', 400, 0), index: 1 },
  ]);
  const arrow: ArrowShape = { id: 'ar', type: 'arrow', x1: 0, y1: 0, x2: 0, y2: 0, start: 'a', end: 'b', heads: 'end', color: '#fff', size: 2 };
  st.apply([{ t: 'add', shape: arrow, index: 2 }]);
  return st;
}

describe('sticky arrows', () => {
  it('snaps a new attached arrow to the edges of its shapes', () => {
    const st = storeWithArrows();
    const a = st.get('ar') as ArrowShape;
    expect(a.x1).toBeGreaterThan(100); // leaves box a from its right edge
    expect(a.x2).toBeLessThan(400); // reaches box b at its left edge
    expect(a.y1).toBeCloseTo(30, 0);
  });

  it('follows a shape when it moves, in the same undo step', () => {
    const st = storeWithArrows();
    const before = st.get('ar') as ArrowShape;
    st.apply([{ t: 'replace', shape: translateShape(st.get('b')!, 0, 300) }]);
    const after = st.get('ar') as ArrowShape;
    expect(after.y2).toBeGreaterThan(200);
    st.undo();
    expect(st.get('ar')).toEqual(before);
  });

  it('lets go when an attached shape is deleted, and comes back on undo', () => {
    const st = storeWithArrows();
    st.apply([{ t: 'remove', id: 'b' }]);
    expect((st.get('ar') as ArrowShape).end).toBeUndefined();
    st.undo();
    expect((st.get('ar') as ArrowShape).end).toBe('b');
  });

  it('touches circles on their outline', () => {
    const c: Shape = { id: 'c', type: 'ellipse', x: 0, y: 0, w: 100, h: 100, color: '#fff', size: 2 };
    const p = attachPoint(c, shapeBounds(c), { x: 1000, y: 1000 }, 0);
    expect(Math.hypot(p.x - 50, p.y - 50)).toBeCloseTo(50 + 1, 0); // radius (+ half stroke in bounds)
  });

  it('routes a free arrow unchanged', () => {
    const a: ArrowShape = { id: 'x', type: 'arrow', x1: 1, y1: 2, x2: 3, y2: 4, heads: 'none', color: '#fff', size: 2 };
    expect(routeArrow(a, { get: () => undefined, all: () => [] }, bounds)).toMatchObject({ x1: 1, y1: 2, x2: 3, y2: 4 });
  });
});

describe('slides', () => {
  it('a slide is picked by its border or name, not by clicking inside it', () => {
    const f: Shape = { id: 'f', type: 'frame', x: 0, y: 0, w: 1600, h: 900, name: 'Slide 1', notes: '' };
    const b = shapeBounds(f);
    expect(hitShape(f, { x: 800, y: 450 }, 2, b)).toBe(false);
    expect(hitShape(f, { x: 800, y: 1 }, 2, b)).toBe(true);
    expect(hitShape(f, { x: 20, y: -20 }, 2, b)).toBe(true);
  });
});

describe('code blocks', () => {
  it('highlights Python keywords, strings, comments, numbers and calls', () => {
    const toks = tokenizeLine('def f(x): return print("hi", 42)  # done', 'python');
    const kinds = (k: string) => toks.filter((t) => t.kind === k).map((t) => t.text.trim());
    expect(kinds('kw')).toEqual(expect.arrayContaining(['def', 'return', 'print']));
    expect(kinds('str')).toEqual(['"hi"']);
    expect(kinds('num')).toEqual(['42']);
    expect(kinds('com')).toEqual(['# done']);
    expect(toks.map((t) => t.text).join('')).toBe('def f(x): return print("hi", 42)  # done');
  });
  it('plain text is not coloured', () => {
    expect(tokenizeLine('def x', 'text')).toEqual([{ text: 'def x', kind: 'plain' }]);
  });
});

describe('math', () => {
  it('renders the attention formula to SVG with a size', () => {
    const r = renderTex('\\mathrm{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V');
    expect(r.error).toBeNull();
    expect(r.svg).toMatch(/^<svg/);
    const m = mathSize({ tex: '\\frac{a}{b}', fontSize: 40 });
    expect(m.w).toBeGreaterThan(10);
    expect(m.h).toBeGreaterThan(40);
  });
  it('shows a mistake instead of crashing', () => {
    const r = renderTex('\\frac{a}{');
    expect(r.error).toBeTruthy();
    expect(r.svg).toMatch(/^<svg/);
  });
});

describe('diagram kit', () => {
  it('every diagram builds valid shapes whose arrows point at shapes in the same diagram', () => {
    for (const d of DIAGRAMS) {
      const shapes = d.build('dark');
      expect(shapes.length, d.id).toBeGreaterThan(3);
      const ids = new Set(shapes.map((s) => s.id));
      const { doc, dropped } = migrateBoard({ schema: SCHEMA_VERSION, id: 'board01abc', shapes });
      expect(dropped, d.id).toBe(0);
      for (const s of doc.shapes) if (s.type === 'arrow') for (const end of [s.start, s.end]) if (end) expect(ids.has(end), d.id).toBe(true);
    }
  });
});

describe('file format', () => {
  it('opens version-1 boards unchanged and saves as version 2', () => {
    const { doc } = migrateBoard({ schema: 1, id: 'board01abc', shapes: [rect('a', 0, 0)] });
    expect(doc.schema).toBe(2);
    expect(doc.shapes).toHaveLength(1);
  });
  it('validates the new shapes', () => {
    const { doc, dropped } = migrateBoard({
      schema: 2,
      id: 'board01abc',
      shapes: [
        { id: 'a', type: 'arrow', x1: 0, y1: 0, x2: 1, y2: 1, heads: 'end', color: '#fff', size: 2 },
        { id: 'f', type: 'frame', x: 0, y: 0, w: 10, h: 10, name: 'S', notes: '' },
        { id: 'c', type: 'code', x: 0, y: 0, code: 'x', lang: 'python', fontSize: 20 },
        { id: 'm', type: 'math', x: 0, y: 0, tex: 'x', fontSize: 20, color: '#fff' },
        { id: 'bad', type: 'code', x: 0, y: 0, code: 'x', lang: 'cobol', fontSize: 20 },
      ],
    });
    expect(doc.shapes.map((s) => s.id)).toEqual(['a', 'f', 'c', 'm']);
    expect(dropped).toBe(1);
  });
});
