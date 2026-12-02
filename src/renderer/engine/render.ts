// Drawing shapes onto a 2D canvas. Paths are cached per shape object (shapes are immutable,
// so a changed shape is a new object and its cache entry simply goes away).
import { getStroke } from 'perfect-freehand';
import type { ArrowShape, FontId, FrameShape, InkShape, Shape, TextShape, Background, Theme } from '../../shared/model';
import { fontCss } from '../../shared/model';
import { type Box, type Measurable, frameLabelSize, shapeBounds } from './geometry';
import { codeSize, drawCode } from './code';
import { mathImage, mathSize } from './math';

export interface Camera {
  x: number; // world x at the left edge of the screen
  y: number; // world y at the top edge
  z: number; // zoom: screen px per world unit
}

const pathCache = new WeakMap<object, Path2D>();
let boundsCache = new WeakMap<object, Box>();

/** Call after web fonts finish loading: text sizes change. */
export function clearMeasureCache(): void {
  boundsCache = new WeakMap<object, Box>();
}

let measureCtx: CanvasRenderingContext2D | null = null;
export const LINE_HEIGHT = 1.25;

export function measureText(s: TextShape): { w: number; h: number } {
  if (!measureCtx && typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d');
  const lines = (s.text || ' ').split('\n');
  let w = 0;
  if (measureCtx) {
    measureCtx.font = `${s.fontSize}px ${fontCss(s.font)}`;
    for (const l of lines) w = Math.max(w, measureCtx.measureText(l || ' ').width);
  } else {
    w = Math.max(...lines.map((l) => l.length)) * s.fontSize * 0.55;
  }
  return { w: Math.max(w, s.fontSize * 0.5), h: lines.length * s.fontSize * LINE_HEIGHT };
}

/** Glyph extents of a text measured exactly the way drawShape paints it (textBaseline 'top'). */
function topMetrics(text: string, font: FontId, size: number) {
  measureCtx!.font = `${size}px ${fontCss(font)}`;
  measureCtx!.textBaseline = 'top';
  const m = measureCtx!.measureText(text || ' ');
  // With 'top', the glyph top is aTop above the drawing line (negative = below), its bottom dTop below it.
  return { aTop: m.actualBoundingBoxAscent, dTop: m.actualBoundingBoxDescent, left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight };
}

/** Where the ink of typed text lies (measured on real pixels), relative to drawShape's drawing point. */
const profileCache = new Map<string, { minX: number; maxX: number; minY: number; maxY: number }>();
function typedInkProfile(text: string, font: FontId) {
  const key = font + '|' + text;
  const hit = profileCache.get(key);
  if (hit) return hit;
  const size = 100;
  const pad = 60;
  const c = document.createElement('canvas');
  c.width = Math.ceil(text.length * size * 0.8 + pad * 2);
  c.height = size * 2 + pad;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.font = `${size}px ${fontCss(font)}`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000';
  ctx.fillText(text, pad, pad);
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  const rows = new Float64Array(height),
    cols = new Float64Array(width);
  let total = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a) {
        rows[y] += a;
        cols[x] += a;
        total += a;
      }
    }
  const pct = (arr: Float64Array, f: number) => {
    let acc = 0;
    for (let i = 0; i < arr.length; i++) {
      acc += arr[i];
      if (acc >= total * f) return i;
    }
    return arr.length - 1;
  };
  const prof = { minX: (pct(cols, 0.01) - pad) / size, maxX: (pct(cols, 0.99) - pad) / size, minY: (pct(rows, 0.08) - pad) / size, maxY: (pct(rows, 0.92) - pad) / size };
  if (profileCache.size > 300) profileCache.clear();
  profileCache.set(key, prof);
  return prof;
}

/**
 * Typed text placed over handwriting at the same size and position. `ink` is the middle of the
 * handwriting's ink (1–99% across, 8–92% down, measured along the strokes); the typed text is measured
 * the same way on real pixels, so tall loops and stray tails count the same on both sides.
 */
export function fitTextToInk(text: string, font: FontId, ink: Box): { x: number; y: number; fontSize: number } {
  const inkW = Math.max(1, ink.maxX - ink.minX),
    inkH = Math.max(1, ink.maxY - ink.minY);
  if (typeof document === 'undefined') return { x: ink.minX, y: ink.minY, fontSize: Math.max(8, inkH) };
  const p = typedInkProfile(text || ' ', font);
  const tH = Math.max(0.05, p.maxY - p.minY),
    tW = Math.max(0.05, p.maxX - p.minX);
  // Same height as the writing, but never wider than it.
  const fontSize = Math.max(6, Math.round(Math.min(inkH / tH, inkW / tW) * 10) / 10);
  const drawY = (ink.minY + ink.maxY) / 2 - ((p.minY + p.maxY) / 2) * fontSize;
  return { x: ink.minX - p.minX * fontSize, y: drawY - 0.1 * fontSize, fontSize };
}

/** The box the letters of a text shape actually cover (for tests and alignment). */
export function glyphBox(s: TextShape): Box {
  if (!measureCtx && typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return { minX: s.x, minY: s.y, maxX: s.x, maxY: s.y };
  const m = topMetrics(s.text, s.font, s.fontSize);
  const drawY = s.y + 0.1 * s.fontSize;
  return { minX: s.x - m.left, minY: drawY - m.aTop, maxX: s.x + m.right, maxY: drawY + m.dTop };
}

export function measureShape(s: Measurable): { w: number; h: number } {
  if (s.type === 'code') return codeSize(s);
  if (s.type === 'math') return mathSize(s);
  return measureText(s);
}

export function boundsOf(s: Shape): Box {
  let b = boundsCache.get(s);
  if (!b) {
    b = shapeBounds(s, measureShape);
    boundsCache.set(s, b);
  }
  return b;
}

/** perfect-freehand options tuned for a pen tablet: smooth but faithful to the hand. */
export function inkOptions(s: { size: number; highlighter: boolean; simulated: boolean }, last: boolean) {
  return {
    size: s.highlighter ? s.size * 3 : s.size,
    thinning: s.highlighter ? 0 : 0.55,
    // Low streamline keeps the line on the pen tip (higher values smooth more but trail behind).
    smoothing: 0.5,
    streamline: 0.22,
    simulatePressure: s.simulated,
    easing: (t: number) => Math.sin((t * Math.PI) / 2),
    start: { taper: s.highlighter ? 0 : 0, cap: true },
    end: { taper: 0, cap: true },
    last,
  };
}

export function inkPath(points: number[], style: { size: number; highlighter: boolean; simulated: boolean }, last = true): Path2D {
  const input: number[][] = [];
  for (let i = 0; i < points.length; i += 3) input.push([points[i], points[i + 1], points[i + 2]]);
  const outline = getStroke(input, inkOptions(style, last));
  const p = new Path2D();
  if (!outline.length) return p;
  if (input.length === 1 || outline.length < 3) {
    p.arc(input[0][0], input[0][1], style.size / 2, 0, Math.PI * 2);
    return p;
  }
  // Smooth outline using quadratic curves through midpoints.
  p.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    p.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  p.closePath();
  return p;
}

function cachedInkPath(s: InkShape): Path2D {
  let p = pathCache.get(s);
  if (!p) {
    p = inkPath(s.points, s);
    pathCache.set(s, p);
  }
  return p;
}

export function drawInk(ctx: CanvasRenderingContext2D, path: Path2D, color: string, highlighter: boolean): void {
  ctx.fillStyle = color;
  if (highlighter) {
    ctx.globalAlpha = 0.35;
    ctx.fill(path);
    ctx.globalAlpha = 1;
  } else {
    ctx.fill(path);
  }
}

function strokeStyle(ctx: CanvasRenderingContext2D, color: string, size: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function drawArrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, size: number): void {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(12, size * 4);
  ctx.beginPath();
  ctx.moveTo(x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45));
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45));
  ctx.stroke();
}

export type ImageGetter = (asset: string) => HTMLImageElement | null;

/**
 * A colour that can always be seen on the board: near-black on the dark board shows as near-white and
 * near-white on the white board shows as near-black. Other colours are left exactly as chosen.
 */
const visCache = new Map<string, string>();
export function visibleColor(color: string, theme: Theme): string {
  const key = theme + color;
  const hit = visCache.get(key);
  if (hit) return hit;
  let out = color;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (theme === 'dark' && lum < 0.16) out = '#f5f5f7';
    if (theme === 'light' && lum > 0.85) out = '#1d1d1f';
  }
  if (visCache.size > 200) visCache.clear();
  visCache.set(key, out);
  return out;
}

export interface DrawOptions {
  /** Hide slide borders and names (audience view while presenting, exports). */
  hideFrames?: boolean;
  /** Called when something that loads asynchronously (e.g. a formula image) becomes ready. */
  onAsync?: () => void;
}

export function drawShape(ctx: CanvasRenderingContext2D, s: Shape, getImage: ImageGetter, theme: Theme, opts: DrawOptions = {}): void {
  const col = 'color' in s ? visibleColor(s.color, theme) : '';
  switch (s.type) {
    case 'arrow':
      drawArrow(ctx, col === s.color ? s : { ...s, color: col });
      return;
    case 'frame':
      if (!opts.hideFrames) drawFrame(ctx, s, theme);
      return;
    case 'code':
      drawCode(ctx, s);
      return;
    case 'math': {
      const img = mathImage(col === s.color ? s : { ...s, color: col }, () => opts.onAsync?.());
      if (img) {
        const m = mathSize(s);
        ctx.drawImage(img, s.x, s.y, m.w, m.h);
      }
      return;
    }
    case 'ink':
      drawInk(ctx, cachedInkPath(s), col, s.highlighter);
      return;
    case 'rect':
      strokeStyle(ctx, col, s.size);
      ctx.beginPath();
      ctx.roundRect(s.x, s.y, s.w, s.h, Math.min(s.fill ? 10 : 6, s.w / 4, s.h / 4));
      if (s.fill) {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      ctx.stroke();
      return;
    case 'ellipse':
      strokeStyle(ctx, col, s.size);
      ctx.beginPath();
      ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, Math.max(s.w / 2, 0.5), Math.max(s.h / 2, 0.5), 0, 0, Math.PI * 2);
      if (s.fill) {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      ctx.stroke();
      return;
    case 'poly': {
      strokeStyle(ctx, col, s.size);
      ctx.beginPath();
      ctx.moveTo(s.points[0], s.points[1]);
      for (let i = 2; i < s.points.length; i += 2) ctx.lineTo(s.points[i], s.points[i + 1]);
      if (s.closed) ctx.closePath();
      ctx.stroke();
      if (s.arrow && s.points.length >= 4) {
        const n = s.points.length;
        drawArrowHead(ctx, s.points[n - 4], s.points[n - 3], s.points[n - 2], s.points[n - 1], s.size);
      }
      return;
    }
    case 'text': {
      ctx.fillStyle = col;
      ctx.font = `${s.fontSize}px ${fontCss(s.font)}`;
      ctx.textBaseline = 'top';
      const lines = s.text.split('\n');
      lines.forEach((l, i) => ctx.fillText(l, s.x, s.y + i * s.fontSize * LINE_HEIGHT + s.fontSize * 0.1));
      return;
    }
    case 'image': {
      const img = getImage(s.asset);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, s.x, s.y, s.w, s.h);
      } else {
        // Placeholder while loading (or if the file is missing).
        ctx.fillStyle = theme === 'dark' ? '#2d2d2f' : '#e8e8ed';
        ctx.fillRect(s.x, s.y, s.w, s.h);
      }
      return;
    }
  }
}

function arrowHead(ctx: CanvasRenderingContext2D, fromX: number, fromY: number, x: number, y: number, size: number): void {
  const ang = Math.atan2(y - fromY, x - fromX);
  const len = Math.max(10, size * 4.2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - len * Math.cos(ang - 0.42), y - len * Math.sin(ang - 0.42));
  ctx.lineTo(x - len * Math.cos(ang + 0.42), y - len * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
}

export function drawArrow(ctx: CanvasRenderingContext2D, s: ArrowShape): void {
  strokeStyle(ctx, s.color, s.size);
  ctx.fillStyle = s.color;
  const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  if (len < 0.5) return;
  // Stop the line short of the head so the tip stays sharp.
  const head = Math.max(10, s.size * 4.2) * 0.8;
  const ux = (s.x2 - s.x1) / len,
    uy = (s.y2 - s.y1) / len;
  const endCut = s.heads !== 'none' ? Math.min(head, len / 2) : 0;
  const startCut = s.heads === 'both' ? Math.min(head, len / 2) : 0;
  if (s.dashed) ctx.setLineDash([s.size * 3, s.size * 2.5]);
  ctx.beginPath();
  ctx.moveTo(s.x1 + ux * startCut, s.y1 + uy * startCut);
  ctx.lineTo(s.x2 - ux * endCut, s.y2 - uy * endCut);
  ctx.stroke();
  ctx.setLineDash([]);
  if (s.heads !== 'none') arrowHead(ctx, s.x1, s.y1, s.x2, s.y2, s.size);
  if (s.heads === 'both') arrowHead(ctx, s.x2, s.y2, s.x1, s.y1, s.size);
}

export function drawFrame(ctx: CanvasRenderingContext2D, s: FrameShape, theme: Theme): void {
  const line = theme === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.22)';
  const k = frameLabelSize(s.w);
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1, k / 10);
  ctx.beginPath();
  ctx.roundRect(s.x, s.y, s.w, s.h, k * 0.4);
  ctx.stroke();
  ctx.fillStyle = theme === 'dark' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)';
  ctx.font = `600 ${k}px "Inter", system-ui, sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.fillText(s.name, s.x + k * 0.2, s.y - k * 0.35);
}

export const BOARD_COLORS: Record<Theme, { bg: string; pattern: string }> = {
  dark: { bg: '#161618', pattern: 'rgba(255,255,255,0.10)' },
  light: { bg: '#ffffff', pattern: 'rgba(0,0,0,0.10)' },
};

/** Paints the board background pattern in screen space (so it stays crisp at any zoom). */
export function drawBackground(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, bg: Background, theme: Theme): void {
  const c = BOARD_COLORS[theme];
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, w, h);
  if (bg === 'blank') return;
  let step = 32;
  while (step * cam.z < 14) step *= 2;
  while (step * cam.z > 80) step /= 2;
  const s = step * cam.z;
  const ox = -((cam.x * cam.z) % s);
  const oy = -((cam.y * cam.z) % s);
  ctx.fillStyle = c.pattern;
  ctx.strokeStyle = c.pattern;
  ctx.lineWidth = 1;
  if (bg === 'dots') {
    const r = Math.max(1, Math.min(1.6, s / 24));
    for (let x = ox; x < w; x += s) for (let y = oy; y < h; y += s) ctx.fillRect(x - r / 2, y - r / 2, r, r);
  } else if (bg === 'grid') {
    ctx.beginPath();
    for (let x = ox; x < w; x += s) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, h);
    }
    for (let y = oy; y < h; y += s) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
    }
    ctx.stroke();
  } else if (bg === 'lines') {
    ctx.beginPath();
    for (let y = oy; y < h; y += s * 2) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }
}
