// Smart Ink: turns a rough hand-drawn stroke into a clean shape. Pure, deterministic, unit-tested.
import { type Pt, boxOfPoints, dist, distToPolyline, pathLength, simplify } from './geometry';

export type Recognized =
  | { kind: 'line'; a: Pt; b: Pt }
  | { kind: 'ellipse'; x: number; y: number; w: number; h: number }
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'poly'; points: Pt[]; name: 'triangle' | 'diamond' | 'quad' };

const DEG = Math.PI / 180;

function angleOf(a: Pt, b: Pt): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** Snaps a line to horizontal / vertical / 45° when it is close to one of them. */
function snapLine(a: Pt, b: Pt): { a: Pt; b: Pt } {
  const len = dist(a, b);
  const ang = angleOf(a, b);
  const step = 45 * DEG;
  const snapped = Math.round(ang / step) * step;
  if (Math.abs(ang - snapped) < 7 * DEG) return { a, b: { x: a.x + Math.cos(snapped) * len, y: a.y + Math.sin(snapped) * len } };
  return { a, b };
}

/** Interior angle at b (radians, 0..π). π means a, b, c are on one straight line. */
function cornerAngle(a: Pt, b: Pt, c: Pt): number {
  const v1x = a.x - b.x,
    v1y = a.y - b.y,
    v2x = c.x - b.x,
    v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (d === 0) return Math.PI;
  return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d)));
}

/** Finds the real corners of a closed stroke. */
export function findCorners(closedPts: Pt[], diag: number): Pt[] {
  let v = simplify(closedPts, diag * 0.06);
  if (v.length > 2 && dist(v[0], v[v.length - 1]) < diag * 0.15) v = v.slice(0, -1);
  // Repeatedly drop vertices that are nearly straight or too close to a neighbour.
  let changed = true;
  while (changed && v.length > 3) {
    changed = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i - 1 + v.length) % v.length],
        b = v[i],
        c = v[(i + 1) % v.length];
      if (cornerAngle(a, b, c) > 150 * DEG || dist(a, b) < diag * 0.1) {
        v.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return v;
}

export interface RecognizeOptions {
  /** Stricter thresholds are used when converting automatically (no hold), to avoid surprises. */
  strict?: boolean;
  /** Shapes drawn in several straight strokes: lean towards boxes/triangles over ellipses. */
  preferPolygon?: boolean;
}

function recognizeCore(pts: Pt[], opts: RecognizeOptions = {}): Recognized | null {
  if (pts.length < 4) return null;
  const box = boxOfPoints(pts);
  const w = box.maxX - box.minX,
    h = box.maxY - box.minY;
  const diag = Math.hypot(w, h);
  if (diag < 12) return null;
  const L = pathLength(pts);
  const first = pts[0],
    last = pts[pts.length - 1];
  const gap = dist(first, last);
  const strict = !!opts.strict;

  // 1. Straight line.
  if (gap / L > (strict ? 0.97 : 0.93)) {
    const { a, b } = snapLine(first, last);
    return { kind: 'line', a, b };
  }

  // Everything else must be (nearly) closed.
  if (gap > diag * (strict ? 0.18 : 0.3)) return null;
  const closed = pts.concat([first]);

  const cx = (box.minX + box.maxX) / 2,
    cy = (box.minY + box.maxY) / 2;
  const rx = Math.max(w / 2, 1),
    ry = Math.max(h / 2, 1);
  let ellErr = 0;
  for (const p of pts) ellErr += Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1);
  ellErr /= pts.length;

  let corners = findCorners(closed, diag);
  // Overlapping ends, hooks and overshoots add extra kinks: keep the four corners that fit the stroke best.
  if (corners.length > 4 && corners.length <= 8) {
    const n = corners.length;
    let best: Pt[] = corners,
      bestErr = Infinity;
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let d = c + 1; d < n; d++) {
            const q = [corners[a], corners[b], corners[c], corners[d]];
            let e = 0;
            for (let i = 0; i < pts.length; i += 2) e += distToPolyline(pts[i], q, true);
            if (e < bestErr) {
              bestErr = e;
              best = q;
            }
          }
    corners = best;
  }
  let polyErr = Infinity;
  if (corners.length >= 3 && corners.length <= 4) {
    let e = 0;
    for (const p of pts) e += distToPolyline(p, corners, true);
    polyErr = e / pts.length / (diag / 2);
  }

  const prefer = !!opts.preferPolygon;
  const polyOk = polyErr < (strict ? 0.05 : prefer ? 0.13 : 0.08);
  const ellOk = ellErr < (strict ? 0.08 : 0.13);

  if (polyOk && (!ellOk || polyErr < ellErr * (prefer ? 1.5 : 0.8))) {
    if (corners.length === 3) return { kind: 'poly', name: 'triangle', points: corners };
    // Four corners: rectangle if the sides are horizontal/vertical, diamond if the corners sit on the box's edge midpoints.
    const axisAligned = corners.every((p, i) => {
      const q = corners[(i + 1) % 4];
      const a = Math.abs(angleOf(p, q)) % (90 * DEG);
      return a < 14 * DEG || a > 76 * DEG;
    });
    if (axisAligned) {
      const b = boxOfPoints(corners);
      let rw = b.maxX - b.minX,
        rh = b.maxY - b.minY;
      if (rw / rh > 0.9 && rw / rh < 1.11) rw = rh = (rw + rh) / 2;
      return { kind: 'rect', x: b.minX, y: b.minY, w: rw, h: rh };
    }
    const mids = [
      { x: cx, y: box.minY },
      { x: box.maxX, y: cy },
      { x: cx, y: box.maxY },
      { x: box.minX, y: cy },
    ];
    const onMids = corners.every((p) => mids.some((m) => dist(m, p) < diag * 0.15));
    if (onMids) return { kind: 'poly', name: 'diamond', points: mids };
    return { kind: 'poly', name: 'quad', points: corners };
  }

  if (ellOk) {
    let ew = w,
      eh = h;
    if (w / h > 0.85 && w / h < 1.18) ew = eh = (w + h) / 2; // near-circle → perfect circle
    return { kind: 'ellipse', x: cx - ew / 2, y: cy - eh / 2, w: ew, h: eh };
  }
  return null;
}

/** Cuts a stroke after one full turn around its centre (hand-drawn circles often go round more than once). */
export function oneTurn(pts: Pt[]): Pt[] | null {
  if (pts.length < 8) return null;
  let cx = 0,
    cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let total = 0;
  let prev = Math.atan2(pts[0].y - cy, pts[0].x - cx);
  for (let i = 1; i < pts.length; i++) {
    const a = Math.atan2(pts[i].y - cy, pts[i].x - cx);
    let d = a - prev;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    total += d;
    prev = a;
    if (Math.abs(total) >= 2 * Math.PI) return pts.slice(0, i + 1);
  }
  return null;
}

/** Drops a fraction of the stroke's length at both ends (the little hook where a pen lands or lifts). */
export function trimEnds(pts: Pt[], fraction: number): Pt[] {
  const L = pathLength(pts);
  const cut = L * fraction;
  let acc = 0,
    a = 0,
    b = pts.length - 1;
  while (a < pts.length - 1 && acc < cut) {
    acc += dist(pts[a], pts[a + 1]);
    a++;
  }
  acc = 0;
  while (b > a && acc < cut) {
    acc += dist(pts[b], pts[b - 1]);
    b--;
  }
  return pts.slice(a, b + 1);
}

/** Keeps the part of a stroke between two fractions of its length. */
function sliceByLength(pts: Pt[], from: number, to: number): Pt[] {
  const L = pathLength(pts);
  const a = L * from,
    b = L * to;
  const out: Pt[] = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) acc += dist(pts[i - 1], pts[i]);
    if (acc >= a && acc <= b) out.push(pts[i]);
  }
  return out;
}

export function recognize(pts: Pt[], opts: RecognizeOptions = {}): Recognized | null {
  const r = recognizeCore(pts, opts);
  if (r || opts.strict) return r; // strict mode never guesses harder
  // Second look, the way hands really draw: a curl or tick where the pen lands, a tail where it lifts,
  // or going round more than once. Try the smallest trims first; keep at least 60% of the stroke.
  const turned = oneTurn(pts);
  if (turned && turned.length >= 8) {
    const rv = recognizeCore(turned, opts);
    if (rv && rv.kind !== 'line') return rv;
  }
  for (const start of [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35]) {
    for (const end of [0, 0.05, 0.1, 0.15]) {
      if (start === 0 && end === 0) continue;
      if (start + end > 0.4) continue;
      const v = sliceByLength(pts, start, 1 - end);
      if (v.length < 8) continue;
      const rv = recognizeCore(v, opts) ?? (oneTurn(v) ? recognizeCore(oneTurn(v)!, opts) : null);
      // Only closed shapes may come from a trimmed stroke (a trimmed letter must not become a line).
      if (rv && rv.kind !== 'line') return rv;
    }
  }
  return null;
}

/**
 * A shape drawn in two or three strokes (e.g. three sides, then the fourth): joins the strokes end to
 * end in the order that keeps the gaps smallest, then recognises the result as one closed shape.
 */
export function recognizeMulti(strokes: Pt[][]): Recognized | null {
  if (strokes.length < 2 || strokes.length > 4) return null;
  const all = strokes.flat();
  const box = boxOfPoints(all);
  const diag = Math.hypot(box.maxX - box.minX, box.maxY - box.minY);
  // Each piece loses its overshooting ends (where one side runs past the corner of the next).
  const pieces = strokes.map((s) => (s.length > 10 ? trimEnds(s, 0.06) : s));
  let path = pieces[0].slice();
  const rest = pieces.slice(1).map((s) => s.slice());
  while (rest.length) {
    const end = path[path.length - 1];
    let best = 0,
      bestRev = false,
      bestD = Infinity;
    rest.forEach((s, i) => {
      const d0 = dist(end, s[0]),
        d1 = dist(end, s[s.length - 1]);
      if (d0 < bestD) {
        bestD = d0;
        best = i;
        bestRev = false;
      }
      if (d1 < bestD) {
        bestD = d1;
        best = i;
        bestRev = true;
      }
    });
    // Pieces must meet (roughly): otherwise these strokes are not one shape.
    if (bestD > diag * 0.3) return null;
    const next = rest.splice(best, 1)[0];
    path = path.concat(bestRev ? next.reverse() : next);
  }
  const r = recognize(path, { preferPolygon: true });
  return r && r.kind !== 'line' ? r : null;
}
