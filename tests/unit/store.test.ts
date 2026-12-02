import { describe, expect, it } from 'vitest';
import { Store } from '../../src/renderer/engine/store';
import { emptyBoard, type Shape } from '../../src/shared/model';
import { translateShape } from '../../src/renderer/engine/geometry';

const ink = (id: string, x = 0): Shape => ({ id, type: 'ink', points: [x, 0, 0.5, x + 10, 10, 0.5], color: '#fff', size: 4, highlighter: false, simulated: false });

describe('store & undo', () => {
  it('adds, removes, undoes and redoes', () => {
    const s = new Store(emptyBoard('board01', 'Test'));
    s.apply([{ t: 'add', shape: ink('a'), index: 0 }]);
    s.apply([{ t: 'add', shape: ink('b'), index: 1 }]);
    s.apply([{ t: 'remove', id: 'a' }]);
    expect(s.all().map((x) => x.id)).toEqual(['b']);
    s.undo();
    expect(s.all().map((x) => x.id)).toEqual(['a', 'b']); // restored at its original position
    s.undo();
    s.undo();
    expect(s.size).toBe(0);
    expect(s.canUndo()).toBe(false);
    s.redo();
    s.redo();
    s.redo();
    expect(s.all().map((x) => x.id)).toEqual(['b']);
  });

  it('groups a whole drag into one undo step', () => {
    const s = new Store(emptyBoard('board01', 'Test'));
    s.apply([{ t: 'add', shape: ink('a'), index: 0 }]);
    const orig = s.get('a')!;
    s.begin();
    for (let i = 1; i <= 50; i++) s.apply([{ t: 'replace', shape: translateShape(orig, i, 0) }]);
    s.commit();
    expect((s.get('a') as { points: number[] }).points[0]).toBe(50);
    s.undo();
    expect(s.get('a')).toEqual(orig);
    s.redo();
    expect((s.get('a') as { points: number[] }).points[0]).toBe(50);
  });

  it('undoes erasing several strokes in one step', () => {
    const s = new Store(emptyBoard('board01', 'Test'));
    s.apply(['a', 'b', 'c'].map((id, i) => ({ t: 'add' as const, shape: ink(id, i * 20), index: i })));
    s.begin();
    s.apply([{ t: 'remove', id: 'a' }]);
    s.apply([{ t: 'remove', id: 'c' }]);
    s.commit();
    expect(s.all().map((x) => x.id)).toEqual(['b']);
    s.undo();
    expect(s.all().map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('undo skips steps that no longer change anything, and redo never brings them back', () => {
    const s = new Store(emptyBoard('board01', 'Test'));
    s.apply([{ t: 'add', shape: ink('a'), index: 0 }]);
    s.apply([{ t: 'add', shape: ink('dot'), index: 1 }]);
    s.apply([{ t: 'remove', id: 'dot' }], { undoable: false }); // a cleaned-up tap dot
    expect(s.undo()).toBe(true); // skips the dot step, undoes 'a'
    expect(s.size).toBe(0);
    s.redo();
    expect(s.all().map((x) => x.id)).toEqual(['a']);
    expect(s.canRedo()).toBe(false);
  });

  it('a new change clears redo', () => {
    const s = new Store(emptyBoard('board01', 'Test'));
    s.apply([{ t: 'add', shape: ink('a'), index: 0 }]);
    s.undo();
    s.apply([{ t: 'add', shape: ink('b'), index: 0 }]);
    expect(s.canRedo()).toBe(false);
  });

  it('notifies listeners with the applied ops (used for the audience window)', () => {
    const s = new Store(emptyBoard('board01', 'Test'));
    const seen: string[] = [];
    s.subscribe((ops, src) => seen.push(`${src}:${ops.map((o) => o.t).join(',')}`));
    s.apply([{ t: 'add', shape: ink('a'), index: 0 }]);
    s.undo();
    expect(seen).toEqual(['user:add', 'undo:remove']);
  });

  it('remote ops replay produces the same board', () => {
    const a = new Store(emptyBoard('board01', 'Test'));
    const b = new Store(emptyBoard('board01', 'Test'));
    a.subscribe((ops) => b.applyRemote(JSON.parse(JSON.stringify(ops))));
    a.apply([{ t: 'add', shape: ink('a'), index: 0 }]);
    a.apply([{ t: 'add', shape: ink('b'), index: 1 }]);
    a.apply([{ t: 'remove', id: 'a' }]);
    a.undo();
    a.apply([{ t: 'meta', key: 'theme', value: 'light' }]);
    expect(b.toDoc().shapes).toEqual(a.toDoc().shapes);
    expect(b.doc.theme).toBe('light');
  });
});
