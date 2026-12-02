// The board store: shapes in drawing order + undo/redo. Every change goes through apply(),
// which is what makes undo, autosave and the audience window all stay in sync. No DOM. Unit-tested.
import type { BoardDoc, Shape } from '../../shared/model';
import { hasSaneCoords } from '../../shared/model';

export type Op =
  | { t: 'add'; shape: Shape; index: number }
  | { t: 'remove'; id: string }
  | { t: 'replace'; shape: Shape }
  | { t: 'meta'; key: 'title' | 'theme' | 'background'; value: string };

interface Entry {
  forward: Op[];
  backward: Op[];
}

export type Listener = (ops: Op[], source: 'user' | 'undo' | 'redo' | 'remote') => void;

const HISTORY_LIMIT = 500;

export class Store {
  private shapes: Shape[] = [];
  private index = new Map<string, number>();
  doc: Omit<BoardDoc, 'shapes'>;
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private tx: Entry | null = null;
  private listeners = new Set<Listener>();
  /** Bumped on every change; renderers compare it to know when to redraw. */
  version = 0;

  /** Optional hook that adds follow-up ops to every user change (e.g. arrows following their shapes). */
  derive: ((ops: Op[], store: Store) => Op[]) | null = null;

  constructor(doc: BoardDoc) {
    const { shapes, ...meta } = doc;
    this.doc = meta;
    this.shapes = shapes.slice();
    this.reindex();
  }

  private reindex(from = 0): void {
    for (let i = from; i < this.shapes.length; i++) this.index.set(this.shapes[i].id, i);
  }

  all(): readonly Shape[] {
    return this.shapes;
  }
  get(id: string): Shape | undefined {
    const i = this.index.get(id);
    return i === undefined ? undefined : this.shapes[i];
  }
  indexOf(id: string): number {
    return this.index.get(id) ?? -1;
  }
  get size(): number {
    return this.shapes.length;
  }

  toDoc(): BoardDoc {
    return { ...this.doc, shapes: this.shapes.slice() };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Applies one op and returns its inverse. */
  private applyOne(op: Op): Op | null {
    // A shape placed absurdly far away (a corrupted pen position) is refused instead of breaking the board.
    if ((op.t === 'add' || op.t === 'replace') && !hasSaneCoords(op.shape)) return null;
    switch (op.t) {
      case 'add': {
        if (this.index.has(op.shape.id)) return null;
        const i = Math.max(0, Math.min(op.index, this.shapes.length));
        this.shapes.splice(i, 0, op.shape);
        this.reindex(i);
        return { t: 'remove', id: op.shape.id };
      }
      case 'remove': {
        const i = this.index.get(op.id);
        if (i === undefined) return null;
        const [shape] = this.shapes.splice(i, 1);
        this.index.delete(op.id);
        this.reindex(i);
        return { t: 'add', shape, index: i };
      }
      case 'replace': {
        const i = this.index.get(op.shape.id);
        if (i === undefined) return null;
        const prev = this.shapes[i];
        this.shapes[i] = op.shape;
        return { t: 'replace', shape: prev };
      }
      case 'meta': {
        const prev = String(this.doc[op.key]);
        (this.doc as Record<string, unknown>)[op.key] = op.value;
        return { t: 'meta', key: op.key, value: prev };
      }
    }
  }

  /** Applies ops as one undoable step (or as part of the open transaction). */
  apply(ops: Op[], opts: { undoable?: boolean } = {}): void {
    if (!ops.length) return;
    const forward: Op[] = [];
    const backward: Op[] = [];
    for (const op of ops) {
      const inv = this.applyOne(op);
      if (inv) {
        forward.push(op);
        backward.unshift(inv);
      }
    }
    if (!forward.length) return;
    if (this.derive) {
      for (const op of this.derive(forward, this)) {
        const inv = this.applyOne(op);
        if (inv) {
          forward.push(op);
          backward.unshift(inv);
        }
      }
    }
    this.version++;
    this.doc.updatedAt = Date.now();
    if (opts.undoable !== false) {
      if (this.tx) {
        this.tx.forward.push(...forward);
        this.tx.backward.unshift(...backward);
      } else {
        this.pushHistory({ forward, backward });
      }
    }
    this.emit(forward, 'user');
  }

  /** Groups many apply() calls (e.g. a whole drag) into one undo step. */
  begin(): void {
    if (!this.tx) this.tx = { forward: [], backward: [] };
  }
  commit(): void {
    const tx = this.tx;
    this.tx = null;
    if (tx && tx.forward.length) this.pushHistory(compact(tx));
  }
  get inTransaction(): boolean {
    return !!this.tx;
  }

  private pushHistory(e: Entry): void {
    this.undoStack.push(e);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    if (this.tx) this.commit();
    // Skip steps that no longer change anything (e.g. dots that were cleaned up), so ⌘Z never seems to do nothing.
    for (;;) {
      const e = this.undoStack.pop();
      if (!e) return false;
      const applied = e.backward.filter((op) => this.applyOne(op) !== null);
      if (!applied.length) continue; // a step that no longer does anything is dropped (and never redone)
      this.redoStack.push(e);
      this.version++;
      this.emit(applied, 'undo');
      return true;
    }
  }

  redo(): boolean {
    const e = this.redoStack.pop();
    if (!e) return false;
    for (const op of e.forward) this.applyOne(op);
    this.undoStack.push(e);
    this.version++;
    this.emit(e.forward, 'redo');
    return true;
  }

  /** Applies ops coming from another window (no history). */
  applyRemote(ops: Op[]): void {
    for (const op of ops) this.applyOne(op);
    this.version++;
    this.emit(ops, 'remote');
  }

  /** Replaces the whole document (used by the stage window when it receives a snapshot). */
  reset(doc: BoardDoc): void {
    const { shapes, ...meta } = doc;
    this.doc = meta;
    this.shapes = shapes.slice();
    this.index.clear();
    this.reindex();
    this.undoStack = [];
    this.redoStack = [];
    this.version++;
  }

  private emit(ops: Op[], source: 'user' | 'undo' | 'redo' | 'remote'): void {
    for (const l of this.listeners) l(ops, source);
  }
}

/** Collapses repeated replaces of the same shape inside one transaction (a drag = 1 step, not 300). */
function compact(e: Entry): Entry {
  const lastReplace = new Map<string, number>();
  e.forward.forEach((op, i) => {
    if (op.t === 'replace') lastReplace.set(op.shape.id, i);
  });
  const forward = e.forward.filter((op, i) => op.t !== 'replace' || lastReplace.get(op.shape.id) === i);
  const firstReplaceBack = new Map<string, number>();
  e.backward.forEach((op, i) => {
    if (op.t === 'replace') firstReplaceBack.set(op.shape.id, i);
  });
  // backward is in reverse order, so the LAST replace in it holds the oldest state.
  const backward = e.backward.filter((op, i) => op.t !== 'replace' || firstReplaceBack.get(op.shape.id) === i);
  return { forward, backward };
}
