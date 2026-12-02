// The board document model. Everything on a board is a Shape; the array order is the drawing order.
// This file is shared by the main process (storage) and the renderer, so it must stay free of DOM/Node APIs.

// 1 → 2 (Dec 2026): adds arrows, slides (frames), code and math blocks, and fills. Version 1 files load unchanged.
export const SCHEMA_VERSION = 2;

export type Color = string; // CSS colour, e.g. '#ffffff'

export interface InkShape {
  id: string;
  type: 'ink';
  /** Flat list of x, y, pressure triples in world coordinates. */
  points: number[];
  color: Color;
  size: number;
  /** Highlighter strokes are translucent and drawn flat. */
  highlighter: boolean;
  /** True when the device gave no real pressure (mouse / trackpad); pressure is simulated from speed. */
  simulated: boolean;
}

export interface RectShape {
  id: string;
  type: 'rect' | 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  color: Color;
  size: number;
  /** Optional fill (diagram boxes). */
  fill?: Color;
}

export interface PolyShape {
  id: string;
  type: 'poly';
  /** Flat list of x, y pairs. Two points + closed=false is a straight line. */
  points: number[];
  closed: boolean;
  arrow: boolean;
  color: Color;
  size: number;
}

export interface TextShape {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
  font: FontId;
  fontSize: number;
  color: Color;
}

export interface ImageShape {
  id: string;
  type: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  /** File name inside the app's Assets folder (content hash + extension). */
  asset: string;
  /** Label of the library item it came from, if any. */
  label?: string;
}

/** An arrow that can stick to shapes: when a bound shape moves, the arrow follows. */
export interface ArrowShape {
  id: string;
  type: 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Id of the shape the tail / head is attached to. */
  start?: string;
  end?: string;
  heads: 'end' | 'both' | 'none';
  dashed?: boolean;
  color: Color;
  size: number;
}

/** A slide: a named area of the board. Slides are shown in board order when presenting. */
export interface FrameShape {
  id: string;
  type: 'frame';
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  notes: string;
}

export const CODE_LANGS = ['python', 'javascript', 'json', 'bash', 'text'] as const;
export type CodeLang = (typeof CODE_LANGS)[number];

export interface CodeShape {
  id: string;
  type: 'code';
  x: number;
  y: number;
  code: string;
  lang: CodeLang;
  fontSize: number;
}

export interface MathShape {
  id: string;
  type: 'math';
  x: number;
  y: number;
  /** LaTeX source, e.g. \frac{QK^T}{\sqrt{d_k}} */
  tex: string;
  fontSize: number;
  color: Color;
}

export type Shape = InkShape | RectShape | PolyShape | TextShape | ImageShape | ArrowShape | FrameShape | CodeShape | MathShape;
export type ShapeType = Shape['type'];

export type Background = 'blank' | 'dots' | 'grid' | 'lines';
export type Theme = 'dark' | 'light';

export interface BoardDoc {
  schema: number;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  theme: Theme;
  background: Background;
  shapes: Shape[];
}

export interface BoardMeta {
  id: string;
  title: string;
  updatedAt: number;
  shapeCount: number;
}

export const FONTS = [
  { id: 'inter', label: 'Inter', css: '"Inter", system-ui, sans-serif' },
  { id: 'poppins', label: 'Poppins', css: '"Poppins", system-ui, sans-serif' },
  { id: 'caveat', label: 'Caveat (hand)', css: '"Caveat", cursive' },
  { id: 'kalam', label: 'Kalam (hand)', css: '"Kalam", cursive' },
  { id: 'patrick', label: 'Patrick Hand', css: '"Patrick Hand", cursive' },
  { id: 'playfair', label: 'Playfair Display', css: '"Playfair Display", Georgia, serif' },
  { id: 'mono', label: 'JetBrains Mono', css: '"JetBrains Mono", ui-monospace, monospace' },
] as const;
export type FontId = (typeof FONTS)[number]['id'];

export function fontCss(id: FontId): string {
  return (FONTS.find((f) => f.id === id) ?? FONTS[0]).css;
}

export function newId(): string {
  // Random 12-char id; collisions are astronomically unlikely inside one board.
  const a = new Uint8Array(9);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('') + Date.now().toString(36).slice(-3);
}

export function emptyBoard(id: string, title: string, now = Date.now()): BoardDoc {
  return { schema: SCHEMA_VERSION, id, title, createdAt: now, updatedAt: now, theme: 'dark', background: 'dots', shapes: [] };
}

const SHAPE_TYPES: ReadonlySet<string> = new Set(['ink', 'rect', 'ellipse', 'poly', 'text', 'image', 'arrow', 'frame', 'code', 'math']);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Checks one shape. Invalid shapes are dropped on load instead of breaking the whole board. */
export function isValidShape(s: unknown): s is Shape {
  if (!s || typeof s !== 'object') return false;
  const o = s as Record<string, unknown>;
  if (!isStr(o.id) || !isStr(o.type) || !SHAPE_TYPES.has(o.type)) return false;
  switch (o.type) {
    case 'ink':
      return Array.isArray(o.points) && o.points.length >= 3 && o.points.length % 3 === 0 && o.points.every(isNum) && isStr(o.color) && isNum(o.size);
    case 'rect':
    case 'ellipse':
      return [o.x, o.y, o.w, o.h, o.size].every(isNum) && isStr(o.color);
    case 'poly':
      return Array.isArray(o.points) && o.points.length >= 4 && o.points.length % 2 === 0 && o.points.every(isNum) && isStr(o.color) && isNum(o.size);
    case 'text':
      return [o.x, o.y, o.fontSize].every(isNum) && isStr(o.text) && isStr(o.font) && isStr(o.color);
    case 'image':
      return [o.x, o.y, o.w, o.h].every(isNum) && isStr(o.asset) && /^[a-f0-9]{64}\.(png|jpg|jpeg|gif|webp|svg)$/.test(o.asset);
    case 'arrow':
      return [o.x1, o.y1, o.x2, o.y2, o.size].every(isNum) && isStr(o.color) && ['end', 'both', 'none'].includes(o.heads as string);
    case 'frame':
      return [o.x, o.y, o.w, o.h].every(isNum) && isStr(o.name) && isStr(o.notes);
    case 'code':
      return [o.x, o.y, o.fontSize].every(isNum) && isStr(o.code) && (CODE_LANGS as readonly string[]).includes(o.lang as string);
    case 'math':
      return [o.x, o.y, o.fontSize].every(isNum) && isStr(o.tex) && isStr(o.color);
  }
  return false;
}

/** Every board position must stay within ±1 billion units (beyond that, graphics lose precision). */
export const WORLD_LIMIT = 1e9;

function coordsOf(s: Shape): number[] {
  switch (s.type) {
    case 'ink':
      return s.points.filter((_, i) => i % 3 !== 2);
    case 'poly':
      return s.points;
    case 'arrow':
      return [s.x1, s.y1, s.x2, s.y2];
    default:
      return [(s as { x: number }).x, (s as { y: number }).y];
  }
}

export function hasSaneCoords(s: Shape): boolean {
  return coordsOf(s).every((v) => Number.isFinite(v) && Math.abs(v) < WORLD_LIMIT);
}

function shiftShape(s: Shape, dx: number, dy: number): Shape {
  switch (s.type) {
    case 'ink':
      return { ...s, points: s.points.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) };
    case 'poly':
      return { ...s, points: s.points.map((v, i) => (i % 2 === 0 ? v + dx : v + dy)) };
    case 'arrow':
      return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
    default:
      return { ...s, x: (s as { x: number }).x + dx, y: (s as { y: number }).y + dy } as Shape;
  }
}

/**
 * Brings back shapes that ended up absurdly far away (e.g. after a corrupted pen position): each far
 * group is moved, as a whole, to just right of the rest of the board. Nothing is deleted.
 */
export function repairFarShapes(shapes: Shape[]): { shapes: Shape[]; moved: number } {
  const FAR = 5e7;
  const isFar = (s: Shape) => coordsOf(s).some((v) => Math.abs(v) > FAR);
  const far = shapes.filter((s) => isFar(s) && coordsOf(s).every(Number.isFinite));
  if (!far.length) return { shapes, moved: 0 };
  let maxX = 0,
    minY = 0;
  let first = true;
  for (const s of shapes) {
    if (isFar(s)) continue;
    const c = coordsOf(s);
    for (let i = 0; i + 1 < c.length; i += 2) {
      if (first) {
        maxX = c[i];
        minY = c[i + 1];
        first = false;
      }
      maxX = Math.max(maxX, c[i]);
      minY = Math.min(minY, c[i + 1]);
    }
  }
  // Group far shapes by where they are (within 10 million units of each other).
  const groups = new Map<string, Shape[]>();
  for (const s of far) {
    const c = coordsOf(s);
    const key = `${Math.round(c[0] / 1e7)}|${Math.round(c[1] / 1e7)}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const shift = new Map<string, [number, number]>();
  let nextX = maxX + 2000;
  for (const [, g] of groups) {
    let gx0 = Infinity,
      gx1 = -Infinity,
      gy0 = Infinity;
    for (const s of g) {
      const c = coordsOf(s);
      for (let i = 0; i + 1 < c.length; i += 2) {
        gx0 = Math.min(gx0, c[i]);
        gx1 = Math.max(gx1, c[i]);
        gy0 = Math.min(gy0, c[i + 1]);
      }
    }
    const dx = nextX - gx0,
      dy = Math.abs(gy0) > FAR ? minY - gy0 : 0;
    for (const s of g) shift.set(s.id, [dx, dy]);
    nextX += Math.min(gx1 - gx0, 1e6) + 2000;
  }
  return { shapes: shapes.map((s) => (shift.has(s.id) ? shiftShape(s, ...shift.get(s.id)!) : s)), moved: shift.size };
}

/**
 * Turns whatever was read from disk into a valid current-version board.
 * Older schemas are migrated here; every future schema change adds a step, never removes one.
 */
export function migrateBoard(raw: unknown): { doc: BoardDoc; dropped: number; repaired: number } {
  if (!raw || typeof raw !== 'object') throw new Error('Board file is not an object');
  const o = raw as Record<string, unknown>;
  const schema = isNum(o.schema) ? o.schema : 0;
  if (schema > SCHEMA_VERSION) throw new Error(`Board was saved by a newer Tarkika Board (schema ${schema}). Please update the app.`);
  if (!isStr(o.id)) throw new Error('Board file has no id');
  const shapesIn = Array.isArray(o.shapes) ? o.shapes : [];
  const valid = shapesIn.filter(isValidShape);
  const { shapes, moved } = repairFarShapes(valid);
  const now = Date.now();
  const doc: BoardDoc = {
    schema: SCHEMA_VERSION,
    id: o.id,
    title: isStr(o.title) && o.title.trim() ? o.title : 'Untitled board',
    createdAt: isNum(o.createdAt) ? o.createdAt : now,
    updatedAt: isNum(o.updatedAt) ? o.updatedAt : now,
    theme: o.theme === 'light' ? 'light' : 'dark',
    background: (['blank', 'dots', 'grid', 'lines'] as const).find((b) => b === o.background) ?? 'dots',
    shapes,
  };
  return { doc, dropped: shapesIn.length - shapes.length, repaired: moved };
}
