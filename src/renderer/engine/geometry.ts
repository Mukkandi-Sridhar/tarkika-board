// Pure geometry helpers. No DOM. Unit-tested.
import type { Shape, TextShape, CodeShape, MathShape } from '../../shared/model';

export type Measurable = TextShape | CodeShape | MathShape;
export type MeasureFn = (s: Measurable) => { w: number; h: number };

/** Size of the slide-name label drawn above a frame (world units). */
export function frameLabelSize(w: number): number {
  return Math.max(12, Math.min(48, w / 45));
}

export interface Pt {
  x: number;
  y: number;
}
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function boxOfPoints(pts: Pt[]): Box {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function boxUnion(a: Box | null, b: Box): Box {
  if (!a) return { ...b };
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function boxContains(outer: Box, inner: Box): boolean {
  return inner.minX >= outer.minX && inner.maxX <= outer.maxX && inner.minY >= outer.minY && inner.maxY <= outer.maxY;
}

export function expandBox(b: Box, by: number): Box {
  return { minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by };
}

export function flatToPts(flat: number[], stride: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += stride) out.push({ x: flat[i], y: flat[i + 1] });
  return out;
}

export function pathLength(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

/** Distance from p to segment ab. */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolyline(p: Pt, pts: Pt[], closed = false): number {
  if (pts.length === 1) return dist(p, pts[0]);
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, distToSegment(p, pts[i - 1], pts[i]));
  if (closed && pts.length > 2) d = Math.min(d, distToSegment(p, pts[pts.length - 1], pts[0]));
  return d;
}

/** Ramer–Douglas–Peucker simplification. */
export function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  let maxD = 0,
    idx = 0;
  const a = pts[0],
    b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSegment(pts[i], a, b);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [a, b];
  const left = simplify(pts.slice(0, idx + 1), eps);
  const right = simplify(pts.slice(idx), eps);
  return left.slice(0, -1).concat(right);
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** World-space bounding box of a shape (text, code and math need a measure function: their size depends on fonts). */
export function shapeBounds(s: Shape, measure?: MeasureFn): Box {
  switch (s.type) {
    case 'ink': {
      const b = boxOfPoints(flatToPts(s.points, 3));
      return expandBox(b, s.size);
    }
    case 'poly': {
      const b = boxOfPoints(flatToPts(s.points, 2));
      return expandBox(b, s.size + (s.arrow ? s.size * 4 : 0));
    }
    case 'arrow': {
      const b = boxOfPoints([
        { x: s.x1, y: s.y1 },
        { x: s.x2, y: s.y2 },
      ]);
      return expandBox(b, s.size * 2 + Math.max(10, s.size * 4));
    }
    case 'rect':
    case 'ellipse':
      return expandBox({ minX: s.x, minY: s.y, maxX: s.x + s.w, maxY: s.y + s.h }, s.size / 2);
    case 'image':
      return { minX: s.x, minY: s.y, maxX: s.x + s.w, maxY: s.y + s.h };
    case 'frame':
      return { minX: s.x, minY: s.y - frameLabelSize(s.w) * 1.6, maxX: s.x + s.w, maxY: s.y + s.h };
    case 'text':
    case 'code':
    case 'math': {
      const m = measure ? measure(s) : roughMeasure(s);
      return { minX: s.x, minY: s.y, maxX: s.x + m.w, maxY: s.y + m.h };
    }
  }
}

/** Font-free size estimate (used in tests and before fonts load). */
export function roughMeasure(s: Measurable): { w: number; h: number } {
  if (s.type === 'math') return { w: Math.max(1, s.tex.length) * s.fontSize * 0.45, h: s.fontSize * 1.6 };
  const lines = (s.type === 'code' ? s.code : s.text).split('\n');
  const cols = Math.max(1, ...lines.map((l) => l.length));
  if (s.type === 'code') return { w: cols * s.fontSize * 0.6 + s.fontSize * 2, h: lines.length * s.fontSize * 1.5 + s.fontSize * 2.2 };
  return { w: cols * s.fontSize * 0.55, h: lines.length * s.fontSize * 1.25 };
}

/** True if world point p touches the shape (within tol world units). */
export function hitShape(s: Shape, p: Pt, tol: number, bounds: Box): boolean {
  if (p.x < bounds.minX - tol || p.x > bounds.maxX + tol || p.y < bounds.minY - tol || p.y > bounds.maxY + tol) return false;
  switch (s.type) {
    case 'ink':
      return distToPolyline(p, flatToPts(s.points, 3)) <= tol + s.size / 2;
    case 'poly':
      return distToPolyline(p, flatToPts(s.points, 2), s.closed) <= tol + s.size / 2;
    case 'rect': {
      // Filled boxes (diagram boxes) are picked anywhere inside; empty ones only by their outline.
      if (s.fill && p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h) return true;
      const pts = [
        { x: s.x, y: s.y },
        { x: s.x + s.w, y: s.y },
        { x: s.x + s.w, y: s.y + s.h },
        { x: s.x, y: s.y + s.h },
      ];
      return distToPolyline(p, pts, true) <= tol + s.size / 2;
    }
    case 'ellipse': {
      const rx = s.w / 2,
        ry = s.h / 2;
      if (rx < 1 || ry < 1) return true;
      const cx = s.x + rx,
        cy = s.y + ry;
      // Approximate distance to the ellipse outline.
      const k = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
      if (s.fill && k <= 1) return true;
      return Math.abs(k - 1) * Math.min(rx, ry) <= tol + s.size / 2;
    }
    case 'arrow':
      return distToSegment(p, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }) <= tol + s.size / 2 + 2;
    case 'frame': {
      // A slide is picked by its border or its name label, so you can still draw and click inside it.
      const label = frameLabelSize(s.w);
      if (p.y < s.y && p.y >= s.y - label * 1.6 && p.x <= s.x + Math.max(label * 12, s.w * 0.4)) return true;
      const pts = [
        { x: s.x, y: s.y },
        { x: s.x + s.w, y: s.y },
        { x: s.x + s.w, y: s.y + s.h },
        { x: s.x, y: s.y + s.h },
      ];
      return distToPolyline(p, pts, true) <= tol + 3;
    }
    case 'image':
    case 'text':
    case 'code':
    case 'math':
      return true; // inside the (already checked) box
  }
}

/** Moves a shape by dx, dy (returns a new object). */
export function translateShape<T extends Shape>(s: T, dx: number, dy: number): T {
  switch (s.type) {
    case 'ink': {
      const pts = s.points.slice();
      for (let i = 0; i < pts.length; i += 3) {
        pts[i] += dx;
        pts[i + 1] += dy;
      }
      return { ...s, points: pts };
    }
    case 'poly': {
      const pts = s.points.slice();
      for (let i = 0; i < pts.length; i += 2) {
        pts[i] += dx;
        pts[i + 1] += dy;
      }
      return { ...s, points: pts };
    }
    case 'arrow':
      return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
    default:
      return { ...s, x: (s as { x: number }).x + dx, y: (s as { y: number }).y + dy };
  }
}

/** Scales a shape around an origin (used for resizing a selection). */
export function scaleShape<T extends Shape>(s: T, ox: number, oy: number, sx: number, sy: number): T {
  const fx = (x: number) => ox + (x - ox) * sx;
  const fy = (y: number) => oy + (y - oy) * sy;
  switch (s.type) {
    case 'ink': {
      const pts = s.points.slice();
      for (let i = 0; i < pts.length; i += 3) {
        pts[i] = fx(pts[i]);
        pts[i + 1] = fy(pts[i + 1]);
      }
      return { ...s, points: pts };
    }
    case 'poly': {
      const pts = s.points.slice();
      for (let i = 0; i < pts.length; i += 2) {
        pts[i] = fx(pts[i]);
        pts[i + 1] = fy(pts[i + 1]);
      }
      return { ...s, points: pts };
    }
    case 'text':
    case 'code':
    case 'math':
      return { ...s, x: fx(s.x), y: fy(s.y), fontSize: Math.max(4, s.fontSize * Math.abs(sy)) };
    case 'arrow':
      return { ...s, x1: fx(s.x1), y1: fy(s.y1), x2: fx(s.x2), y2: fy(s.y2) };
    default: {
      const r = s as unknown as { x: number; y: number; w: number; h: number };
      const x1 = fx(r.x),
        y1 = fy(r.y),
        x2 = fx(r.x + r.w),
        y2 = fy(r.y + r.h);
      return { ...s, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
    }
  }
}

/**
 * Where an arrow attached to a shape should touch it: the point on the shape's edge facing `toward`,
 * pushed out by `gap` so the arrow head doesn't overlap the outline.
 */
export function attachPoint(shape: Shape, box: Box, toward: Pt, gap = 6): Pt {
  const cx = (box.minX + box.maxX) / 2,
    cy = (box.minY + box.maxY) / 2;
  let dx = toward.x - cx,
    dy = toward.y - cy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: cx, y: cy };
  dx /= len;
  dy /= len;
  const hw = (box.maxX - box.minX) / 2,
    hh = (box.maxY - box.minY) / 2;
  let t: number;
  if (shape.type === 'ellipse') {
    t = 1 / Math.sqrt((dx * dx) / (hw * hw || 1) + (dy * dy) / (hh * hh || 1));
  } else {
    const tx = Math.abs(dx) < 1e-9 ? Infinity : hw / Math.abs(dx);
    const ty = Math.abs(dy) < 1e-9 ? Infinity : hh / Math.abs(dy);
    t = Math.min(tx, ty);
  }
  return { x: cx + dx * (t + gap), y: cy + dy * (t + gap) };
}

export function boxCenter(b: Box): Pt {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}
