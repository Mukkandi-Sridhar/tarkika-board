// Sticky arrows: keeps arrows attached to the shapes they point at. Pure (no DOM), unit-tested.
import type { ArrowShape, Shape } from '../../shared/model';
import type { Op } from './store';
import { type Box, type Pt, attachPoint, boxCenter } from './geometry';

export interface ShapeLookup {
  get(id: string): Shape | undefined;
  all(): readonly Shape[];
}

/** Shapes an arrow can attach to. */
export function canAttach(s: Shape): boolean {
  return s.type !== 'arrow' && s.type !== 'ink' && s.type !== 'frame';
}

/** Recomputes the end points of an arrow from the shapes it is attached to. */
export function routeArrow(a: ArrowShape, store: ShapeLookup, boundsOf: (s: Shape) => Box): ArrowShape {
  const s = a.start ? store.get(a.start) : undefined;
  const e = a.end ? store.get(a.end) : undefined;
  const sb = s ? boundsOf(s) : null;
  const eb = e ? boundsOf(e) : null;
  // Aim each end at the other end's centre (or its free point).
  const startAim: Pt = eb ? boxCenter(eb) : { x: a.x2, y: a.y2 };
  const endAim: Pt = sb ? boxCenter(sb) : { x: a.x1, y: a.y1 };
  const p1 = s && sb ? attachPoint(s, sb, startAim) : { x: a.x1, y: a.y1 };
  const p2 = e && eb ? attachPoint(e, eb, endAim) : { x: a.x2, y: a.y2 };
  const next: ArrowShape = { ...a, x1: round(p1.x), y1: round(p1.y), x2: round(p2.x), y2: round(p2.y) };
  if (a.start && !s) delete next.start;
  if (a.end && !e) delete next.end;
  return next;
}

/**
 * Called by the store after every change: returns extra ops that move arrows attached to changed shapes.
 * They are recorded in the same undo step as the change itself.
 */
export function deriveArrowOps(ops: Op[], store: ShapeLookup, boundsOf: (s: Shape) => Box): Op[] {
  const touched = new Set<string>();
  for (const op of ops) {
    if (op.t === 'add' && op.shape.type !== 'arrow') touched.add(op.shape.id);
    else if (op.t === 'add' && op.shape.type === 'arrow') touched.add(op.shape.id); // a new attached arrow snaps to its shapes
    else if (op.t === 'replace' && op.shape.type !== 'arrow') touched.add(op.shape.id);
    else if (op.t === 'remove') touched.add(op.id);
  }
  if (!touched.size) return [];
  const out: Op[] = [];
  for (const s of store.all()) {
    if (s.type !== 'arrow' || (!s.start && !s.end)) continue;
    if (!touched.has(s.id) && !(s.start && touched.has(s.start)) && !(s.end && touched.has(s.end))) continue;
    const next = routeArrow(s, store, boundsOf);
    if (next.x1 !== s.x1 || next.y1 !== s.y1 || next.x2 !== s.x2 || next.y2 !== s.y2 || next.start !== s.start || next.end !== s.end) out.push({ t: 'replace', shape: next });
  }
  return out;
}

const round = (v: number) => Math.round(v * 100) / 100;
