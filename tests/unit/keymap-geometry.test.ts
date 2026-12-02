import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYMAP, buildLookup, comboFromEvent, mergeKeymap, rebind } from '../../src/renderer/engine/keymap';
import { hitShape, scaleShape, shapeBounds, simplify, translateShape } from '../../src/renderer/engine/geometry';
import type { Shape } from '../../src/shared/model';

const ev = (code: string, key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  code,
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('keymap', () => {
  it('reads keys by physical code (works with any keyboard layout)', () => {
    expect(comboFromEvent(ev('KeyP', 'p'))).toBe('P');
    expect(comboFromEvent(ev('KeyZ', 'z', { metaKey: true, shiftKey: true }))).toBe('Mod+Shift+Z');
    expect(comboFromEvent(ev('Space', ' '))).toBe('Space');
    expect(comboFromEvent(ev('Digit3', '3'))).toBe('3');
    expect(comboFromEvent(ev('ShiftLeft', 'Shift'))).toBeNull();
  });

  it('every default combo maps to exactly one action', () => {
    const seen = new Map<string, string>();
    for (const [a, combos] of Object.entries(DEFAULT_KEYMAP)) for (const c of combos ?? []) {
      expect(seen.has(c), `${c} used by ${seen.get(c)} and ${a}`).toBe(false);
      seen.set(c, a);
    }
  });

  it('the suggested express keys all do something', () => {
    const l = buildLookup(DEFAULT_KEYMAP);
    for (const c of ['P', 'E', 'Mod+Z', 'Mod+Shift+Z', 'Space', 'N', 'L', 'F']) expect(l.get(c), c).toBeDefined();
  });

  it('rebinding moves a key from its old action', () => {
    const m = rebind(DEFAULT_KEYMAP, 'tool.laser', 'P');
    expect(m['tool.laser']).toEqual(['P']);
    expect(m['tool.pen']).toEqual([]);
  });

  it('ignores junk in saved settings', () => {
    const m = mergeKeymap({ 'tool.pen': ['Q'], bogus: ['X'], undo: 'notalist' });
    expect(m['tool.pen']).toEqual(['Q']);
    expect(m.undo).toEqual(DEFAULT_KEYMAP.undo);
    expect((m as Record<string, unknown>).bogus).toBeUndefined();
  });
});

describe('geometry', () => {
  const rect: Shape = { id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 50, color: '#fff', size: 4 };
  it('hits the outline of a rectangle, not its empty middle', () => {
    const b = shapeBounds(rect);
    expect(hitShape(rect, { x: 50, y: 1 }, 2, b)).toBe(true);
    expect(hitShape(rect, { x: 50, y: 25 }, 2, b)).toBe(false);
  });
  it('moves and scales shapes', () => {
    expect(translateShape(rect, 10, 5)).toMatchObject({ x: 10, y: 5 });
    expect(scaleShape(rect, 0, 0, 2, 2)).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
  });
  it('simplify keeps the corners of an L', () => {
    const pts = [];
    for (let i = 0; i <= 10; i++) pts.push({ x: i * 10, y: 0 });
    for (let i = 1; i <= 10; i++) pts.push({ x: 100, y: i * 10 });
    expect(simplify(pts, 1)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
  });
});
