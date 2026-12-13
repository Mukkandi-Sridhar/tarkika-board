// The board controller: canvases, camera, tools, pen input, rendering, autosave and the audience link.
// React only draws the chrome around it and listens to `ui` snapshots.
import type { ArrowShape, BoardDoc, CodeLang, CodeShape, FontId, FrameShape, InkShape, MathShape, Shape, TextShape } from '../../shared/model';
import { newId } from '../../shared/model';
import type { OcrLine, StageMessage } from '../../shared/api';
import { Store, type Op } from './store';
import { type Box, type Pt, boxUnion, boxesOverlap, expandBox, hitShape, translateShape, scaleShape, distToSegment } from './geometry';
import type { Recognized } from './recognize';
import { continuation } from './textjoin';
import { type Camera, BOARD_COLORS, boundsOf, clearMeasureCache, fitTextToInk, glyphBox, visibleColor, drawArrow, drawBackground, drawInk, drawShape, inkPath, measureText } from './render';
import { canAttach, deriveArrowOps, routeArrow } from './connectors';
import { codeSize } from './code';
import { DIAGRAMS } from './diagrams';

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'laser' | 'select' | 'text' | 'hand' | 'arrow';
export type SmartInk = 'off' | 'hold' | 'auto';

export interface Preset {
  name: string;
  color: string;
  size: number;
  highlighter: boolean;
}

export const PALETTE = ['#f5f5f7', '#1d1d1f', '#2997ff', '#ff453a', '#30d158', '#ffd60a', '#ff9f0a', '#bf5af2', '#64d2ff', '#ff375f'];

export const DEFAULT_PRESETS: Preset[] = [
  { name: 'White', color: '#f5f5f7', size: 4, highlighter: false },
  { name: 'Blue', color: '#2997ff', size: 4, highlighter: false },
  { name: 'Red', color: '#ff453a', size: 4, highlighter: false },
  { name: 'Green', color: '#30d158', size: 4, highlighter: false },
  { name: 'Orange', color: '#ff9f0a', size: 4, highlighter: false },
  { name: 'Bold', color: '#f5f5f7', size: 9, highlighter: false },
  { name: 'Black', color: '#1d1d1f', size: 4, highlighter: false },
  { name: 'Yellow marker', color: '#ffd60a', size: 7, highlighter: true },
  { name: 'Pink marker', color: '#ff375f', size: 7, highlighter: true },
];

export interface UiState {
  tool: Tool;
  color: string;
  size: number;
  highlighter: boolean;
  presetIndex: number;
  zoom: number;
  selection: number;
  canUndo: boolean;
  canRedo: boolean;
  saveState: 'saved' | 'saving' | 'error';
  saveError: string | null;
  smartInk: SmartInk;
  /** Convert automatically: handwriting → text after a short pause, big shapes → clean shapes on pen lift. */
  autoConvert: boolean;
  /** Converted text size relative to the handwriting (1 = same, 0.75 = smaller, 0.55 = small). */
  textScale: number;
  spotlight: boolean;
  title: string;
  theme: 'dark' | 'light';
  background: string;
  textFont: FontId;
  textSize: number;
  eraserSize: number;
  penSimulated: boolean | null;
  lastPressure: number;
  /** Index of the slide being presented, or null when not presenting. */
  presenting: number | null;
  presentStartedAt: number;
  converting: boolean;
}

export interface ReadLine {
  text: string;
  alternatives: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  confidence: number;
}

export interface CodeEditRequest {
  id: string;
  isNew: boolean;
  x: number;
  y: number;
  code: string;
  lang: CodeLang;
  fontSize: number;
}

export interface MathEditRequest {
  id: string;
  isNew: boolean;
  x: number;
  y: number;
  tex: string;
  fontSize: number;
  color: string;
}

export interface TextEditRequest {
  id: string;
  isNew: boolean;
  x: number;
  y: number;
  text: string;
  font: FontId;
  fontSize: number;
  color: string;
}

type Gesture =
  | { kind: 'none' }
  | { kind: 'draw'; pointerId: number; points: number[]; realPressure: boolean; snapped: Recognized | null; holdAnchor: Pt; holdTimer: number | null; screenLen: number; lastScreen: Pt }
  | { kind: 'erase'; pointerId: number; last: Pt; start: Pt }
  | { kind: 'laser'; pointerId: number }
  | { kind: 'pan'; pointerId: number; startScreen: Pt; startCam: Camera; moved: boolean; menuOnClick: boolean }
  | { kind: 'move'; pointerId: number; start: Pt; originals: Map<string, Shape>; moved: boolean }
  | { kind: 'resize'; pointerId: number; anchor: Pt; startBox: Box; originals: Map<string, Shape>; uniform: boolean }
  | { kind: 'boxSelect'; pointerId: number; start: Pt; current: Pt; additive: boolean }
  | { kind: 'arrow'; pointerId: number; start: Pt; startId: string | null; current: Pt; endId: string | null };

const ERASABLE = new Set(['ink', 'poly', 'rect', 'ellipse']);
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const LASER_LIFE = 1100;

export interface BoardOptions {
  mode: 'presenter' | 'stage';
  doc: BoardDoc;
  container: HTMLElement;
  presets?: Preset[];
  smartInk?: SmartInk;
  autoConvert?: boolean;
  textScale?: number;
}

export class Board {
  readonly mode: 'presenter' | 'stage';
  store: Store;
  cam: Camera = { x: -200, y: -150, z: 1 };
  private targetCam: Camera | null = null; // stage: smooth follow; presenter: animations
  private anim: { from: Camera; to: Camera; start: number; dur: number } | null = null;
  private scene: HTMLCanvasElement;
  private overlay: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private sceneDirty = true;
  private overlayDirty = true;
  private drawnVersion = -1;
  private raf = 0;
  private ro: ResizeObserver;
  private images = new Map<string, HTMLImageElement>();
  private gesture: Gesture = { kind: 'none' };
  private hover: Pt | null = null;
  private laserTrails: { x: number; y: number; t: number }[][] = [];
  selection = new Set<string>();
  private savedCam: Camera | null = null;
  private listeners = new Set<() => void>();
  private disposers: (() => void)[] = [];
  private saveTimer: number | null = null;
  private firstUnsavedAt = 0;
  private stageOpen = false;
  private liveSentAt = 0;
  private remoteLive: { points: number[]; color: string; size: number; highlighter: boolean; simulated: boolean } | null = null;
  private remoteShape: Recognized | null = null;
  private remoteSpot: { on: boolean; x: number; y: number; r: number } = { on: false, x: 0, y: 0, r: 160 };
  private viewSentKey = '';
  private editingTextId: string | null = null;
  onTextEdit: ((req: TextEditRequest | null) => void) | null = null;
  onRadial: ((x: number, y: number) => void) | null = null;
  onToast: ((msg: string) => void) | null = null;
  onCodeEdit: ((req: CodeEditRequest | null) => void) | null = null;
  onMathEdit: ((req: MathEditRequest | null) => void) | null = null;
  private recentInk: { id: string; t: number }[] = [];
  private presentBox: { x: number; y: number; w: number; h: number } | null = null;

  presets: Preset[];
  ui: UiState;

  constructor(opts: BoardOptions) {
    this.mode = opts.mode;
    this.store = new Store(opts.doc);
    this.presets = opts.presets?.length ? opts.presets : DEFAULT_PRESETS.slice();
    const p = this.presets[0];
    this.ui = {
      tool: 'pen',
      color: p.color,
      size: p.size,
      highlighter: p.highlighter,
      presetIndex: 0,
      zoom: 1,
      selection: 0,
      canUndo: false,
      canRedo: false,
      saveState: 'saved',
      saveError: null,
      smartInk: opts.smartInk ?? 'off',
      autoConvert: opts.autoConvert ?? true,
      textScale: opts.textScale ?? 1,
      spotlight: false,
      title: opts.doc.title,
      theme: opts.doc.theme,
      background: opts.doc.background,
      textFont: 'inter',
      textSize: 32,
      eraserSize: 18,
      penSimulated: null,
      lastPressure: 0,
      presenting: null,
      presentStartedAt: 0,
      converting: false,
    };

    this.scene = document.createElement('canvas');
    this.overlay = document.createElement('canvas');
    for (const c of [this.scene, this.overlay]) {
      c.style.position = 'absolute';
      c.style.inset = '0';
      c.style.width = '100%';
      c.style.height = '100%';
      opts.container.appendChild(c);
    }
    this.overlay.style.touchAction = 'none';
    this.overlay.className = 'tkb-overlay';
    this.sctx = this.scene.getContext('2d', { alpha: false })!;
    // desynchronized = lower latency ink (draws without waiting for the compositor).
    this.octx = this.overlay.getContext('2d', { desynchronized: true })!;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(opts.container);
    this.resize();
    this.fitContentInstant();

    // Arrows attached to shapes follow them (only the presenter edits; the stage receives the result).
    if (this.mode === 'presenter') this.store.derive = (ops, st) => deriveArrowOps(ops, st, boundsOf);
    this.disposers.push(this.store.subscribe((ops, source) => this.onStoreChange(ops, source)));
    if (this.mode === 'presenter') this.attachInput();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Set when another board is opened. A reading that comes back afterwards is dropped, never applied. */
  private disposed = false;

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.holdWriting();
    if (this.paintTimer) clearTimeout(this.paintTimer);
    this.cancelGesture();
    this.ro.disconnect();
    for (const d of this.disposers) d();
    this.scene.remove();
    this.overlay.remove();
    if (this.saveTimer) clearTimeout(this.saveTimer);
  }

  // ───────────────────────────── UI state ─────────────────────────────

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emitUi(patch: Partial<UiState>): void {
    this.ui = { ...this.ui, ...patch };
    for (const l of this.listeners) l();
  }
  getUi = (): UiState => this.ui;

  // ───────────────────────────── camera ─────────────────────────────

  private resize(): void {
    const r = this.overlay.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    for (const c of [this.scene, this.overlay]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    this.sceneDirty = this.overlayDirty = true;
    // Audience window: after a resize (or full screen) show the same area again, at once.
    if (this.mode === 'stage') {
      const t = this.camForMirror();
      if (t) {
        this.targetCam = t;
        this.setCamera(t);
      }
    }
  }

  private lastView: Extract<StageMessage, { kind: 'view' }> | null = null;
  private remotePointer: Pt | null = null;
  private showPointer = true;

  /** The board area the audience must see: the current slide, or exactly what the presenter sees. */
  private mirrorBox(): { x: number; y: number; w: number; h: number } | null {
    if (this.presentBox) return this.presentBox;
    const v = this.lastView;
    if (!v) return null;
    return { x: v.cx - v.width / 2, y: v.cy - v.height / 2, w: v.width, h: v.height };
  }

  /** Camera that fits the mirrored area into this window, centred (black bars fill any leftover). */
  private camForMirror(): Camera | null {
    const b = this.mirrorBox();
    if (!b || b.w <= 0 || b.h <= 0) return null;
    const z = Math.min(this.w / b.w, this.h / b.h);
    return { x: b.x + b.w / 2 - this.w / 2 / z, y: b.y + b.h / 2 - this.h / 2 / z, z };
  }

  screenToWorld(sx: number, sy: number): Pt {
    return { x: sx / this.cam.z + this.cam.x, y: sy / this.cam.z + this.cam.y };
  }
  worldToScreen(x: number, y: number): Pt {
    return { x: (x - this.cam.x) * this.cam.z, y: (y - this.cam.y) * this.cam.z };
  }
  viewport(): Box {
    return { minX: this.cam.x, minY: this.cam.y, maxX: this.cam.x + this.w / this.cam.z, maxY: this.cam.y + this.h / this.cam.z };
  }

  setCamera(c: Camera): void {
    // The view can never be thrown off to absurd places (or NaN).
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || !Number.isFinite(c.z) || Math.abs(c.x) > 1e9 || Math.abs(c.y) > 1e9) return;
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.z));
    this.cam = { x: c.x, y: c.y, z };
    this.sceneDirty = this.overlayDirty = true;
    if (Math.abs(this.ui.zoom - z) > 1e-4) this.emitUi({ zoom: z });
  }

  animateTo(to: Camera, dur = 280): void {
    this.anim = { from: { ...this.cam }, to: { ...to, z: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, to.z)) }, start: performance.now(), dur };
  }

  zoomAt(sx: number, sy: number, factor: number, animate = false): void {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.cam.z * factor));
    const wp = this.screenToWorld(sx, sy);
    const next = { x: wp.x - sx / z, y: wp.y - sy / z, z };
    if (animate) this.animateTo(next, 200);
    else this.setCamera(next);
  }

  contentBounds(): Box | null {
    let b: Box | null = null;
    for (const s of this.store.all()) b = boxUnion(b, boundsOf(s));
    return b;
  }

  private camForBox(b: Box, pad = 60, maxZ = 1.5): Camera {
    const bw = Math.max(b.maxX - b.minX, 50),
      bh = Math.max(b.maxY - b.minY, 50);
    const z = Math.min(maxZ, Math.max(MIN_ZOOM, Math.min((this.w - pad * 2) / bw, (this.h - pad * 2) / bh)));
    const cx = (b.minX + b.maxX) / 2,
      cy = (b.minY + b.maxY) / 2;
    return { x: cx - this.w / 2 / z, y: cy - this.h / 2 / z, z };
  }

  private fitContentInstant(): void {
    const b = this.contentBounds();
    if (b) this.setCamera(this.camForBox(b, 80, 1));
    else this.setCamera({ x: -this.w / 2, y: -this.h / 3, z: 1 });
  }

  /** "See whole board ↔ back": the first press shows everything, the next press returns. */
  zoomFitToggle(): void {
    if (this.savedCam) {
      this.animateTo(this.savedCam);
      this.savedCam = null;
      return;
    }
    const b = this.contentBounds();
    if (!b) return;
    this.savedCam = { ...this.cam };
    this.animateTo(this.camForBox(b, 60, 1));
  }

  zoomToSelection(): void {
    const b = this.selectionBounds();
    if (b) this.animateTo(this.camForBox(b, 80, 2));
  }

  zoomBy(f: number): void {
    this.zoomAt(this.w / 2, this.h / 2, f, true);
  }
  zoomReset(): void {
    const c = this.screenToWorld(this.w / 2, this.h / 2);
    this.animateTo({ x: c.x - this.w / 2, y: c.y - this.h / 2, z: 1 });
  }

  /** Notebook paging: glide down (or up) by most of a screen, to fresh space. */
  page(dir: 1 | -1): void {
    this.savedCam = null;
    const dy = (this.h / this.cam.z) * 0.85 * dir;
    this.animateTo({ ...this.cam, y: this.cam.y + dy }, 320);
  }

  // ───────────────────────────── tools & style ─────────────────────────────

  setTool(tool: Tool): void {
    if (this.editingTextId) this.onTextEdit?.(null);
    if (tool !== 'select' && this.selection.size) this.clearSelection();
    this.emitUi({ tool });
    this.overlay.dataset.tool = tool;
    this.overlayDirty = true;
  }

  applyPreset(i: number): void {
    const p = this.presets[i];
    if (!p) return;
    this.emitUi({ color: p.color, size: p.size, highlighter: p.highlighter, presetIndex: i, tool: p.highlighter ? 'highlighter' : 'pen' });
    this.overlay.dataset.tool = this.ui.tool;
    this.clearSelection();
  }

  nextPreset(): void {
    this.applyPreset((this.ui.presetIndex + 1) % this.presets.length);
  }

  setColor(color: string): void {
    this.emitUi({ color });
    this.restyleSelection({ color });
    if (this.ui.tool !== 'pen' && this.ui.tool !== 'highlighter' && this.ui.tool !== 'select' && this.ui.tool !== 'text') this.setTool('pen');
  }
  nextColor(): void {
    const i = PALETTE.indexOf(this.ui.color);
    this.setColor(PALETTE[(i + 1) % PALETTE.length]);
  }
  setSize(size: number): void {
    const s = Math.max(1, Math.min(60, Math.round(size * 2) / 2));
    this.emitUi({ size: s });
    this.restyleSelection({ size: s });
  }
  sizeStep(dir: 1 | -1): void {
    const steps = [1, 2, 3, 4, 6, 9, 13, 18, 25, 35, 50];
    const i = steps.findIndex((v) => v >= this.ui.size);
    const next = dir > 0 ? steps[Math.min(steps.length - 1, (i < 0 ? steps.length - 1 : i) + (steps[i] === this.ui.size ? 1 : 0))] : steps[Math.max(0, (i < 0 ? steps.length : i) - 1)];
    this.setSize(next);
  }
  setHighlighter(on: boolean): void {
    this.emitUi({ highlighter: on, tool: on ? 'highlighter' : 'pen' });
    this.overlay.dataset.tool = this.ui.tool;
  }
  setTextScale(k: number): void {
    this.emitUi({ textScale: Math.max(0.3, Math.min(1, k)) });
  }

  setAutoConvert(on: boolean): void {
    this.emitUi({ autoConvert: on });
    if (!on) this.cancelPendingWriting();
  }

  setSmartInk(mode: SmartInk): void {
    this.emitUi({ smartInk: mode });
  }
  setEraserSize(px: number): void {
    this.emitUi({ eraserSize: Math.max(6, Math.min(120, px)) });
  }
  setTextStyle(font: FontId, size: number): void {
    this.emitUi({ textFont: font, textSize: size });
    if (this.selection.size) {
      const ops: Op[] = [];
      for (const id of this.selection) {
        const s = this.store.get(id);
        if (s?.type === 'text') ops.push({ t: 'replace', shape: { ...s, font, fontSize: size } });
      }
      this.store.apply(ops);
    }
  }
  /** Saves the current colour/size into the active preset slot. */
  saveCurrentAsPreset(): Preset[] {
    const i = this.ui.presetIndex;
    this.presets = this.presets.map((p, k) => (k === i ? { ...p, color: this.ui.color, size: this.ui.size, highlighter: this.ui.highlighter } : p));
    this.emitUi({});
    return this.presets;
  }

  private restyleSelection(patch: { color?: string; size?: number }): void {
    if (!this.selection.size) return;
    const ops: Op[] = [];
    for (const id of this.selection) {
      const s = this.store.get(id);
      if (!s || s.type === 'image') continue;
      if (s.type === 'text') {
        if (patch.color) ops.push({ t: 'replace', shape: { ...s, color: patch.color } });
      } else ops.push({ t: 'replace', shape: { ...s, ...patch } as Shape });
    }
    this.store.apply(ops);
  }

  setTheme(theme: 'dark' | 'light'): void {
    this.store.apply([{ t: 'meta', key: 'theme', value: theme }]);
  }
  setBackground(bg: string): void {
    this.store.apply([{ t: 'meta', key: 'background', value: bg }]);
  }
  setTitle(title: string): void {
    const t = title.trim();
    if (t && t !== this.store.doc.title) this.store.apply([{ t: 'meta', key: 'title', value: t.slice(0, 200) }]);
  }

  toggleSpotlight(): void {
    this.emitUi({ spotlight: !this.ui.spotlight });
    this.overlayDirty = true;
    this.sendSpot();
  }

  // ───────────────────────────── history & editing ─────────────────────────────

  undo(): void {
    this.cancelGesture();
    this.store.undo();
    this.pruneSelection();
  }
  redo(): void {
    this.cancelGesture();
    this.store.redo();
    this.pruneSelection();
  }

  private pruneSelection(): void {
    for (const id of [...this.selection]) if (!this.store.get(id)) this.selection.delete(id);
    this.emitUi({ selection: this.selection.size });
    this.overlayDirty = true;
  }

  clearSelection(): void {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emitUi({ selection: 0 });
    this.overlayDirty = true;
  }

  selectAll(): void {
    this.setTool('select');
    for (const s of this.store.all()) this.selection.add(s.id);
    this.emitUi({ selection: this.selection.size });
    this.overlayDirty = true;
  }

  deleteSelection(): void {
    if (!this.selection.size) return;
    this.store.apply([...this.selection].map((id) => ({ t: 'remove' as const, id })));
    this.clearSelection();
  }

  selectedShapes(): Shape[] {
    return this.store.all().filter((s) => this.selection.has(s.id));
  }

  /** Adds shapes (e.g. pasted) offset so they don't sit exactly on top of the originals, then selects them. */
  insertShapes(shapes: Shape[], at?: Pt): void {
    if (!shapes.length) return;
    let b: Box | null = null;
    for (const s of shapes) b = boxUnion(b, boundsOf(s));
    const target = at ?? this.screenToWorld(this.w / 2, this.h / 2);
    const dx = b ? target.x - (b.minX + b.maxX) / 2 : 0;
    const dy = b ? target.y - (b.minY + b.maxY) / 2 : 0;
    const ids = new Map(shapes.map((s) => [s.id, newId()] as const));
    const fresh = shapes.map((s) => {
      let c = { ...s, id: ids.get(s.id)! } as Shape;
      if (c.type === 'arrow') {
        // Keep attachments to shapes that are pasted along with the arrow; drop the others.
        const a: ArrowShape = { ...c };
        if (a.start) a.start = ids.get(a.start);
        if (a.end) a.end = ids.get(a.end);
        if (!a.start) delete a.start;
        if (!a.end) delete a.end;
        c = a;
      }
      return translateShape(c, dx, dy);
    });
    const n = this.store.size;
    this.store.apply(fresh.map((shape, i) => ({ t: 'add' as const, shape, index: n + i })));
    this.setTool('select');
    this.selection = new Set(fresh.map((s) => s.id));
    this.emitUi({ selection: this.selection.size });
    this.overlayDirty = true;
  }

  duplicate(): void {
    const sel = this.selectedShapes();
    if (!sel.length) return;
    const b = this.selectionBounds()!;
    const off = 24 / this.cam.z;
    this.insertShapes(sel, { x: (b.minX + b.maxX) / 2 + off, y: (b.minY + b.maxY) / 2 + off });
  }

  bringToFront(): void {
    const sel = this.selectedShapes();
    if (!sel.length) return;
    const ops: Op[] = sel.map((s) => ({ t: 'remove' as const, id: s.id }));
    const n = this.store.size - sel.length;
    sel.forEach((s, i) => ops.push({ t: 'add', shape: s, index: n + i }));
    this.store.apply(ops);
  }
  sendToBack(): void {
    const sel = this.selectedShapes();
    if (!sel.length) return;
    const ops: Op[] = sel.map((s) => ({ t: 'remove' as const, id: s.id }));
    sel.forEach((s, i) => ops.push({ t: 'add', shape: s, index: i }));
    this.store.apply(ops);
  }

  clearPage(): void {
    const ops = this.store.all().map((s) => ({ t: 'remove' as const, id: s.id }));
    this.store.apply(ops);
    this.clearSelection();
  }

  selectionBounds(): Box | null {
    let b: Box | null = null;
    for (const id of this.selection) {
      const s = this.store.get(id);
      if (s) b = boxUnion(b, boundsOf(s));
    }
    return b;
  }

  /** Places an image (already stored as an asset), fitted to the visible area. */
  async placeImage(asset: string, at?: Pt, label?: string): Promise<void> {
    const img = await this.loadImage(asset);
    const nw = img?.naturalWidth || 400,
      nh = img?.naturalHeight || 300;
    const vp = this.viewport();
    const maxW = (vp.maxX - vp.minX) * 0.6,
      maxH = (vp.maxY - vp.minY) * 0.6;
    const k = Math.min(1, maxW / nw, maxH / nh);
    const w = nw * k,
      h = nh * k;
    const c = at ?? this.screenToWorld(this.w / 2, this.h / 2);
    const shape: Shape = { id: newId(), type: 'image', x: c.x - w / 2, y: c.y - h / 2, w, h, asset, ...(label ? { label } : {}) };
    this.store.apply([{ t: 'add', shape, index: this.store.size }]);
    this.setTool('select');
    this.selection = new Set([shape.id]);
    this.emitUi({ selection: 1 });
  }

  /** Creates or updates a text shape from the text editor. Empty text deletes it. */
  commitText(req: TextEditRequest, text: string): void {
    this.editingTextId = null;
    const clean = text.replace(/\s+$/, '');
    const existing = this.store.get(req.id);
    if (!clean) {
      if (existing) this.store.apply([{ t: 'remove', id: req.id }]);
    } else if (existing && existing.type === 'text') {
      if (existing.text !== clean) this.store.apply([{ t: 'replace', shape: { ...existing, text: clean } }]);
    } else {
      const shape: TextShape = { id: req.id, type: 'text', x: req.x, y: req.y, text: clean, font: req.font, fontSize: req.fontSize, color: req.color };
      this.store.apply([{ t: 'add', shape, index: this.store.size }]);
    }
    this.sceneDirty = true;
  }

  // ───────────────────────────── images ─────────────────────────────

  private loadImage(asset: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = this.getImage(asset);
      if (!img) return resolve(null);
      if (img.complete && img.naturalWidth) return resolve(img);
      img.addEventListener('load', () => resolve(img), { once: true });
      img.addEventListener('error', () => resolve(null), { once: true });
    });
  }

  private getImage = (asset: string): HTMLImageElement | null => {
    let img = this.images.get(asset);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous'; // keeps the canvas readable (thumbnails, export)
      img.src = `tkb://asset/${asset}`;
      img.onload = () => {
        this.sceneDirty = true;
      };
      this.images.set(asset, img);
    }
    return img;
  };

  // ───────────────────────────── store events, autosave, stage ─────────────────────────────

  private incremental: Shape | null = null;

  private onStoreChange(ops: Op[], source: string): void {
    // Fast path: one new shape on top of an up-to-date scene is painted alone, not the whole board.
    const op = ops.length === 1 ? ops[0] : null;
    if (this.mode === 'presenter' && op?.t === 'add' && this.store.indexOf(op.shape.id) === this.store.size - 1 && !this.sceneDirty && this.drawnVersion === this.store.version - 1 && !this.incremental) {
      this.incremental = op.shape;
    } else {
      this.incremental = null;
      this.sceneDirty = true;
    }
    this.overlayDirty = true;
    const d = this.store.doc;
    this.emitUi({ canUndo: this.store.canUndo(), canRedo: this.store.canRedo(), title: d.title, theme: d.theme, background: d.background });
    if (this.mode === 'presenter' && source !== 'remote' && !this.disposed) {
      this.scheduleSave();
      if (this.stageOpen) window.tkb.stage.send({ kind: 'ops', ops });
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    if (!this.firstUnsavedAt) this.firstUnsavedAt = Date.now();
    // Save 600 ms after the last change, but never wait more than 4 s while you keep drawing.
    const wait = Date.now() - this.firstUnsavedAt > 4000 ? 0 : 600;
    this.emitUi({ saveState: 'saving' });
    this.saveTimer = window.setTimeout(() => void this.saveNow(), wait);
  }

  private saving: Promise<void> | null = null;
  async saveNow(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.saving) await this.saving;
    if (!this.firstUnsavedAt) return;
    this.firstUnsavedAt = 0;
    const doc = this.store.toDoc();
    this.saving = (async () => {
      try {
        const r = await window.tkb.boards.save(doc);
        if (r.ok) this.emitUi({ saveState: this.firstUnsavedAt ? 'saving' : 'saved', saveError: null });
        else throw new Error(r.error || 'Save failed');
      } catch (err) {
        this.firstUnsavedAt = this.firstUnsavedAt || Date.now();
        this.emitUi({ saveState: 'error', saveError: (err as Error).message });
        // Retry in a few seconds; work is still safe in memory.
        this.saveTimer = window.setTimeout(() => void this.saveNow(), 3000);
      } finally {
        this.saving = null;
      }
    })();
    await this.saving;
  }

  get hasUnsaved(): boolean {
    return !!this.firstUnsavedAt;
  }

  setStageOpen(open: boolean): void {
    this.stageOpen = open;
    if (open) this.sendSnapshot();
  }

  sendSnapshot(): void {
    if (this.mode !== 'presenter') return;
    this.stageOpen = true;
    window.tkb.stage.send({ kind: 'snapshot', doc: this.store.toDoc() });
    this.viewSentKey = '';
    this.sendView();
    this.sendSpot();
    this.sendPresent();
    this.sendPrefs();
  }

  /** What the audience window shows besides the board. */
  stagePrefs = { pointer: true, watermark: true };
  sendPrefs(): void {
    if (this.stageOpen && this.mode === 'presenter') window.tkb.stage.send({ kind: 'prefs', ...this.stagePrefs });
  }

  private sendView(): void {
    if (!this.stageOpen) return;
    const vp = this.viewport();
    const key = `${vp.minX.toFixed(1)},${vp.minY.toFixed(1)},${this.cam.z.toFixed(4)},${this.w},${this.h}`;
    if (key === this.viewSentKey) return;
    this.viewSentKey = key;
    window.tkb.stage.send({ kind: 'view', cx: (vp.minX + vp.maxX) / 2, cy: (vp.minY + vp.maxY) / 2, width: vp.maxX - vp.minX, height: vp.maxY - vp.minY, pxW: Math.round(this.w), pxH: Math.round(this.h) });
  }

  private sendSpot(): void {
    if (!this.stageOpen || !this.hover) {
      if (this.stageOpen && !this.ui.spotlight) window.tkb.stage.send({ kind: 'spotlight', on: false, x: 0, y: 0, r: 0 });
      return;
    }
    window.tkb.stage.send({ kind: 'spotlight', on: this.ui.spotlight, x: this.hover.x, y: this.hover.y, r: 170 / this.cam.z });
  }

  /** Stage window: handles a message from the presenter. */
  receive(msg: StageMessage): void {
    switch (msg.kind) {
      case 'snapshot':
        this.store.reset(msg.doc);
        this.sceneDirty = true;
        this.emitUi({ theme: msg.doc.theme, background: msg.doc.background, title: msg.doc.title });
        break;
      case 'ops':
        this.store.applyRemote(msg.ops as Op[]);
        break;
      case 'view': {
        this.lastView = msg;
        if (this.presentBox) break; // while presenting, the slide decides the view
        const first = !this.targetCam;
        this.targetCam = this.camForMirror();
        if (first && this.targetCam) this.setCamera(this.targetCam);
        this.sceneDirty = true;
        break;
      }
      case 'pointer':
        this.remotePointer = msg.at;
        this.overlayDirty = true;
        break;
      case 'prefs':
        this.showPointer = msg.pointer;
        this.overlayDirty = true;
        break;
      case 'live':
        if (!msg.stroke || !msg.from || !this.remoteLive) this.remoteLive = msg.stroke ? { ...msg.stroke, points: msg.stroke.points.slice() } : null;
        else {
          // Append only the new points (keeps the audience window fast on long strokes).
          this.remoteLive.points.length = msg.from;
          for (const v of msg.stroke.points) this.remoteLive.points.push(v);
          this.remoteLive.simulated = msg.stroke.simulated;
        }
        this.remoteShape = (msg.shape as Recognized) ?? null;
        this.paintNow();
        break;
      case 'laser':
        this.laserTrails = msg.trails;
        this.overlayDirty = true;
        break;
      case 'spotlight':
        this.remoteSpot = msg;
        this.overlayDirty = true;
        break;
      case 'present':
        this.presentBox = msg.box;
        this.drawOpts.hideFrames = !!msg.box;
        this.targetCam = this.camForMirror() ?? this.targetCam;
        this.sceneDirty = true;
        break;
      case 'meta':
        break;
    }
  }

  // ───────────────────────────── input ─────────────────────────────

  private local(e: { clientX: number; clientY: number }): Pt {
    const r = this.overlay.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private attachInput(): void {
    const o = this.overlay;
    const on = <K extends keyof HTMLElementEventMap>(t: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      o.addEventListener(t, fn as EventListener, opts);
      this.disposers.push(() => o.removeEventListener(t, fn as EventListener, opts));
    };
    on('pointerdown', (e) => this.onPointerDown(e));
    on('pointermove', (e) => this.onPointerMove(e));
    on('pointerup', (e) => this.onPointerUp(e));
    on('pointercancel', (e) => this.onPointerUp(e, true));
    // If the system takes the pen away mid-stroke (window switch, pen out of range), finish the stroke
    // instead of waiting forever for a pen-up that never comes.
    on('lostpointercapture', (e) => {
      if (this.gesture.kind !== 'none' && this.matchesGesture(e)) this.onPointerUp(e);
    });
    // Lowest-latency pen input: raw movements arrive before they are grouped into animation frames.
    if ('onpointerrawupdate' in window) {
      this.rawInput = true;
      on('pointerrawupdate' as keyof HTMLElementEventMap, (e) => this.onRawUpdate(e as PointerEvent));
    }
    on('pointerleave', () => {
      this.hover = null;
      this.overlayDirty = true;
      this.sendPointer();
    });
    const blur = () => {
      if (this.gesture.kind !== 'none') this.endGesture(false);
    };
    window.addEventListener('blur', blur);
    this.disposers.push(() => window.removeEventListener('blur', blur));
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => this.onWheel(e), { passive: false });
    // Double-tap is detected from the pen's own taps (see detectDoubleTap): the system double-click
    // expects a mouse and misses pen taps that move a few pixels.
    // Safari-style trackpad pinch (Electron on macOS sends ctrl+wheel instead, handled in onWheel).
    on('gesturestart' as keyof HTMLElementEventMap, (e) => e.preventDefault());
  }

  /** Space / H held from the keyboard (or an express key): the pen scrolls instead of drawing. */
  panHeld = false;

  /** Keeps receiving the pen's movements even outside the board. Never lets a refusal stop the stroke. */
  private capture(id: number): void {
    try {
      this.overlay.setPointerCapture(id);
    } catch {
      /* the system no longer knows this pointer: draw without capture */
    }
  }
  private release(id: number): void {
    try {
      if (this.overlay.hasPointerCapture(id)) this.overlay.releasePointerCapture(id);
    } catch {
      /* already released */
    }
  }

  /** Pen and mouse have one pointer: any pen-up ends the stroke, even if the driver changed its id. */
  private matchesGesture(e: PointerEvent): boolean {
    const g = this.gesture;
    if (!('pointerId' in g)) return true;
    return g.pointerId === e.pointerId || e.pointerType !== 'touch';
  }

  /** Ends whatever is in progress as if the pen had been lifted. */
  private endGesture(cancelled: boolean): void {
    const g = this.gesture;
    if (g.kind === 'none') return;
    const id = 'pointerId' in g ? g.pointerId : 0;
    this.onPointerUp({ pointerId: id, pointerType: 'pen' } as PointerEvent, cancelled);
  }

  /** Pen drivers sometimes report impossible positions (e.g. as the pen leaves the tablet): ignore them. */
  private saneEvent(e: { clientX: number; clientY: number }): boolean {
    const lim = Math.max(window.innerWidth, window.innerHeight) * 4 + 4000;
    return Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && Math.abs(e.clientX) < lim && Math.abs(e.clientY) < lim;
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.saneEvent(e)) return;
    if (this.gesture.kind !== 'none') {
      // A second finger on a touch screen is ignored. For a pen or mouse, a new press means the
      // previous lift was lost: finish that stroke properly and start the new one.
      if (e.pointerType === 'touch' && !this.matchesGesture(e)) return;
      this.endGesture(false);
    }
    if (this.editingTextId) {
      this.onTextEdit?.(null);
    }
    const sp = this.local(e);
    const wp = this.screenToWorld(sp.x, sp.y);
    this.downAt = { t: performance.now(), x: sp.x, y: sp.y, maxMove: 0 };
    this.capture(e.pointerId);
    const isEraserEnd = e.button === 5 || (e.buttons & 32) !== 0;
    const sideButton = e.button === 1 || e.button === 2;

    if (sideButton || this.panHeld || this.ui.tool === 'hand') {
      this.gesture = { kind: 'pan', pointerId: e.pointerId, startScreen: sp, startCam: { ...this.cam }, moved: false, menuOnClick: sideButton };
      this.anim = null;
      this.overlay.dataset.panning = '1';
      return;
    }
    if (this.pending && this.ui.tool !== 'pen') this.flushWriting();
    if (isEraserEnd || this.ui.tool === 'eraser') {
      this.store.begin();
      this.gesture = { kind: 'erase', pointerId: e.pointerId, last: wp, start: wp };
      this.erasedInGesture = false;
      this.eraseAlong(wp, wp);
      return;
    }
    switch (this.ui.tool) {
      case 'pen':
      case 'highlighter': {
        const pr = this.pressureOf(e);
        this.gesture = {
          kind: 'draw',
          pointerId: e.pointerId,
          points: [wp.x, wp.y, pr.value],
          realPressure: pr.real,
          snapped: null,
          holdAnchor: sp,
          holdTimer: null,
          screenLen: 0,
          lastScreen: sp,
        };
        this.rawSeen = false;
        this.predicted = null;
        this.liveSent = 0;
        this.holdWriting();
        this.armHoldTimer();
        this.paintNow();
        return;
      }
      case 'laser':
        this.gesture = { kind: 'laser', pointerId: e.pointerId };
        this.laserTrails.push([{ ...wp, t: performance.now() }]);
        return;
      case 'arrow': {
        const target = this.attachTargetAt(wp);
        this.gesture = { kind: 'arrow', pointerId: e.pointerId, start: wp, startId: target?.id ?? null, current: wp, endId: null };
        return;
      }
      case 'text': {
        // Stop the click from moving keyboard focus away from the new text box.
        e.preventDefault();
        const hit = this.hitTest(wp);
        if (hit?.type === 'code') {
          this.editCode(hit);
          this.release(e.pointerId);
          return;
        }
        if (hit?.type === 'math') {
          this.editMath(hit);
          this.release(e.pointerId);
          return;
        }
        if (hit?.type === 'text') this.editText(hit);
        else this.newText(wp);
        this.release(e.pointerId);
        return;
      }
      case 'select':
        this.selectDown(e, sp, wp);
        return;
    }
  }

  private erasedInGesture = false;
  rawInput = false;
  private rawSeen = false;
  private predicted: Pt | null = null;
  private lastPaint = 0;
  private overlayFrames = 0;

  private addInkPoint(g: Extract<Gesture, { kind: 'draw' }>, ce: PointerEvent): void {
    const p = this.local(ce);
    const w = this.screenToWorld(p.x, p.y);
    const pr = this.pressureOf(ce);
    if (pr.real) g.realPressure = true;
    const n = g.points.length;
    // Skip sub-pixel duplicates (keeps files small, strokes smooth).
    if (Math.hypot(w.x - g.points[n - 3], w.y - g.points[n - 2]) * this.cam.z < 0.6) return;
    g.points.push(round2(w.x), round2(w.y), round3(pr.value));
    g.screenLen += Math.hypot(p.x - g.lastScreen.x, p.y - g.lastScreen.y);
    g.lastScreen = p;
  }

  /** Raw pen movement: add the point and paint immediately (no waiting for the next frame). */
  private onRawUpdate(e: PointerEvent): void {
    if (!this.saneEvent(e)) return;
    const g = this.gesture;
    if (g.kind !== 'draw' || !this.matchesGesture(e) || g.snapped) return;
    this.rawSeen = true;
    this.addInkPoint(g, e);
    this.predicted = null;
    this.paintNow();
  }

  /** Paints the overlay now (pen latency). Bursts closer than 2 ms are merged into one paint 2 ms later. */
  private paintTimer = 0;
  private paintNow(): void {
    const t = performance.now();
    const wait = 2 - (t - this.lastPaint);
    if (wait > 0) {
      this.overlayDirty = true;
      if (!this.paintTimer)
        this.paintTimer = window.setTimeout(() => {
          this.paintTimer = 0;
          if (this.overlayDirty) this.paintNow();
        }, wait);
      return;
    }
    this.lastPaint = t;
    this.drawOverlay(t);
    this.overlayDirty = false;
  }

  private pressureOf(e: PointerEvent): { value: number; real: boolean } {
    // Chromium reports a tablet pen as pointerType 'pen' with real pressure (via the XP-Pen driver).
    const p = e.pressure;
    const real = e.pointerType === 'pen' ? p > 0 : p > 0 && p !== 0.5 && p !== 1;
    this.ui.lastPressure = p;
    return { value: real ? p : 0.5, real };
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.saneEvent(e)) return;
    const sp = this.local(e);
    const wp = this.screenToWorld(sp.x, sp.y);
    this.hover = wp;
    const g = this.gesture;
    if (this.downAt && g.kind !== 'none') this.downAt.maxMove = Math.max(this.downAt.maxMove, Math.hypot(sp.x - this.downAt.x, sp.y - this.downAt.y));
    if (g.kind === 'none' || !this.matchesGesture(e)) {
      // Hovering: move the pen dot right away.
      this.paintNow();
      this.sendPointer();
      if (this.ui.spotlight) this.sendSpot();
      return;
    }
    this.sendPointer();
    const events = (typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []).filter((ce) => this.saneEvent(ce));
    const all = events.length ? events : [e];

    switch (g.kind) {
      case 'draw': {
        if (g.snapped) {
          // After a snap, keep the clean shape: moving the pen a lot cancels the snap and continues the ink.
          if (Math.hypot(sp.x - g.holdAnchor.x, sp.y - g.holdAnchor.y) > 40) {
            g.snapped = null;
          } else return;
        }
        // With raw input the points were already added as they arrived; otherwise add them now.
        if (!this.rawInput || !this.rawSeen) for (const ce of all) this.addInkPoint(g, ce);
        // Where the pen is about to be (browser prediction): drawn ahead, never saved.
        const pred = typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : [];
        this.predicted = pred.length ? this.screenToWorld(this.local(pred[pred.length - 1]).x, this.local(pred[pred.length - 1]).y) : null;
        if (Math.hypot(sp.x - g.holdAnchor.x, sp.y - g.holdAnchor.y) > 5) {
          g.holdAnchor = sp;
          this.armHoldTimer();
        }
        this.paintNow();
        return;
      }
      case 'erase':
        for (const ce of all) {
          const p = this.local(ce);
          const w = this.screenToWorld(p.x, p.y);
          this.eraseAlong(g.last, w);
          g.last = w;
        }
        this.overlayDirty = true;
        return;
      case 'laser': {
        const trail = this.laserTrails[this.laserTrails.length - 1];
        for (const ce of all) {
          const p = this.local(ce);
          trail.push({ ...this.screenToWorld(p.x, p.y), t: performance.now() });
        }
        this.overlayDirty = true;
        return;
      }
      case 'pan': {
        const dx = sp.x - g.startScreen.x,
          dy = sp.y - g.startScreen.y;
        if (Math.hypot(dx, dy) > 20000) return;
        if (!g.moved && Math.hypot(dx, dy) < 5) return;
        g.moved = true;
        this.savedCam = null;
        this.setCamera({ x: g.startCam.x - dx / this.cam.z, y: g.startCam.y - dy / this.cam.z, z: this.cam.z });
        return;
      }
      case 'move': {
        const dx = wp.x - g.start.x,
          dy = wp.y - g.start.y;
        if (Math.hypot(dx, dy) * this.cam.z > 20000) return; // an impossible jump: ignore it
        if (!g.moved && Math.hypot(dx, dy) * this.cam.z < 3) return;
        g.moved = true;
        const ops: Op[] = [];
        for (const [, s] of g.originals) ops.push({ t: 'replace', shape: translateShape(s, dx, dy) });
        this.store.apply(ops);
        return;
      }
      case 'resize': {
        const b = g.startBox;
        const bw = Math.max(b.maxX - b.minX, 1),
          bh = Math.max(b.maxY - b.minY, 1);
        let sx = (wp.x - g.anchor.x) / ((g.anchor.x === b.minX ? b.maxX : b.minX) - g.anchor.x || 1);
        let sy = (wp.y - g.anchor.y) / ((g.anchor.y === b.minY ? b.maxY : b.minY) - g.anchor.y || 1);
        if (g.uniform || e.shiftKey) {
          const s = Math.max(Math.abs(sx), Math.abs(sy));
          sx = s;
          sy = s;
        }
        sx = Math.max(sx, 8 / bw);
        sy = Math.max(sy, 8 / bh);
        const ops: Op[] = [];
        for (const [, s] of g.originals) ops.push({ t: 'replace', shape: scaleShape(s, g.anchor.x, g.anchor.y, sx, sy) });
        this.store.apply(ops);
        return;
      }
      case 'boxSelect':
        g.current = wp;
        this.overlayDirty = true;
        return;
      case 'arrow': {
        const t = this.attachTargetAt(wp);
        g.endId = t && t.id !== g.startId ? t.id : null;
        g.current = wp;
        this.overlayDirty = true;
        return;
      }
    }
  }

  private onPointerUp(e: PointerEvent, cancelled = false): void {
    const g = this.gesture;
    if (g.kind === 'none' || !this.matchesGesture(e)) return;
    const wasTap = !cancelled && this.isTap();
    this.gesture = { kind: 'none' };
    this.release(e.pointerId);
    delete this.overlay.dataset.panning;
    switch (g.kind) {
      case 'draw':
        if (g.holdTimer) clearTimeout(g.holdTimer);
        if (!cancelled) this.finishStroke(g);
        this.sendLive(null, null, true);
        break;
      case 'erase': {
        const before = this.store.version;
        this.store.commit();
        // A tap (no drag) that erased something is remembered briefly, in case it was half of a double-tap.
        if (Math.hypot(g.last.x - g.start.x, g.last.y - g.start.y) * this.cam.z < 6 && this.erasedInGesture) this.eraseTaps.push({ t: performance.now(), version: before });
        this.erasedInGesture = false;
        break;
      }
      case 'pan':
        if (!g.moved && g.menuOnClick && !cancelled) this.onRadial?.(g.startScreen.x, g.startScreen.y);
        break;
      case 'move':
      case 'resize':
        this.store.commit();
        break;
      case 'boxSelect': {
        const box: Box = {
          minX: Math.min(g.start.x, g.current.x),
          minY: Math.min(g.start.y, g.current.y),
          maxX: Math.max(g.start.x, g.current.x),
          maxY: Math.max(g.start.y, g.current.y),
        };
        if (!g.additive) this.selection.clear();
        for (const s of this.store.all()) if (boxesOverlap(box, boundsOf(s))) this.selection.add(s.id);
        this.emitUi({ selection: this.selection.size });
        break;
      }
      case 'laser':
        break;
      case 'arrow': {
        if (cancelled) break;
        const len = Math.hypot(g.current.x - g.start.x, g.current.y - g.start.y) * this.cam.z;
        if (len < 10 && !(g.startId && g.endId)) break;
        this.addArrow(g.start, g.current, g.startId, g.endId);
        break;
      }
    }
    this.overlayDirty = true;
    if (wasTap) this.detectDoubleTap();
  }

  /** Where and when the current press started, and how far the pen has moved since. */
  private downAt: { t: number; x: number; y: number; maxMove: number } | null = null;
  private lastTap: { t: number; x: number; y: number } | null = null;

  /** A short press that barely moved (pens wobble a little, so a few pixels are allowed). */
  private isTap(): boolean {
    const d = this.downAt;
    return !!d && performance.now() - d.t < 350 && d.maxMove < 10;
  }

  /**
   * Two taps close together in time and place = double-tap. In pen mode the taps must land closer
   * (16 px), so two dots written on purpose (a colon, "i" dots) never switch tools.
   */
  private detectDoubleTap(): void {
    const d = this.downAt!;
    const now = performance.now();
    const prev = this.lastTap;
    const drawing = this.ui.tool === 'pen' || this.ui.tool === 'highlighter';
    const radius = drawing ? 16 : 28;
    if (prev && now - prev.t < 550 && Math.hypot(d.x - prev.x, d.y - prev.y) < radius) {
      this.lastTap = null;
      this.onDoubleTap(d.x, d.y);
      return;
    }
    this.lastTap = { t: now, x: d.x, y: d.y };
  }

  /** Adds an arrow; ends that start or finish on a shape stick to it. */
  addArrow(a: Pt, b: Pt, startId: string | null, endId: string | null): ArrowShape {
    let arrow: ArrowShape = {
      id: newId(),
      type: 'arrow',
      x1: round2(a.x),
      y1: round2(a.y),
      x2: round2(b.x),
      y2: round2(b.y),
      heads: 'end',
      color: this.ui.color,
      size: Math.max(2, this.ui.size * 0.7),
      ...(startId ? { start: startId } : {}),
      ...(endId ? { end: endId } : {}),
    };
    arrow = routeArrow(arrow, this.store, boundsOf);
    this.store.apply([{ t: 'add', shape: arrow, index: this.store.size }]);
    return arrow;
  }

  /** The topmost shape under p that an arrow can stick to. */
  attachTargetAt(p: Pt): Shape | null {
    const all = this.store.all();
    const tol = 4 / this.cam.z;
    for (let i = all.length - 1; i >= 0; i--) {
      const s = all[i];
      if (!canAttach(s)) continue;
      const b = boundsOf(s);
      // A label inside a diagram box attaches to the box itself.
      if (p.x >= b.minX - tol && p.x <= b.maxX + tol && p.y >= b.minY - tol && p.y <= b.maxY + tol) return this.containerOf(s);
    }
    return null;
  }

  private cancelGesture(): void {
    const g = this.gesture;
    if (g.kind === 'draw' && g.holdTimer) clearTimeout(g.holdTimer);
    if (this.store.inTransaction) this.store.commit();
    this.gesture = { kind: 'none' };
    this.overlayDirty = true;
  }

  private armHoldTimer(): void {
    // Shapes and lines never snap by themselves (they turned t-crosses and l's into lines). Ink stays as drawn.
    const g = this.gesture;
    if (g.kind === 'draw' && g.holdTimer) clearTimeout(g.holdTimer);
  }

  /** Recent conversion events (newest last), for diagnosing what auto-convert decided. */
  traceLog: string[] = [];
  trace(msg: string): void {
    this.traceLog.push(`${Math.round(performance.now())} ${msg}`);
    if (this.traceLog.length > 300) this.traceLog.shift();
  }

  private finishStroke(g: Extract<Gesture, { kind: 'draw' }>): void {
    const highlighter = this.ui.tool === 'highlighter' || this.ui.highlighter;
    const snapped = g.snapped;
    this.emitUi({ penSimulated: !g.realPressure });
    if (snapped) {
      if (snapped.kind === 'line') {
        // A straight line from one shape to another becomes an arrow that sticks to both.
        const s0 = this.attachTargetAt(snapped.a),
          s1 = this.attachTargetAt(snapped.b);
        if (s0 && s1 && s0.id !== s1.id) {
          this.addArrow(snapped.a, snapped.b, s0.id, s1.id);
          return;
        }
      }
      const shape = this.shapeFromRecognized(snapped);
      this.store.apply([{ t: 'add', shape, index: this.store.size }]);
      return;
    }
    const shape: InkShape = {
      id: newId(),
      type: 'ink',
      points: g.points,
      color: this.ui.color,
      size: this.ui.size,
      highlighter,
      simulated: !g.realPressure,
    };
    // Highlighter goes underneath existing ink so the writing stays crisp.
    this.store.apply([{ t: 'add', shape, index: highlighter ? this.firstNonImageIndex() : this.store.size }]);
    if (!highlighter) {
      const now = Date.now();
      // "Recent writing" = strokes written close together in time; a pause of 8 s starts a new word group.
      const last = this.recentInk[this.recentInk.length - 1];
      if (!last || now - last.t > 8000) this.recentInk = [];
      this.recentInk.push({ id: shape.id, t: now });
      if (this.isTap()) this.tapDots.push({ id: shape.id, t: performance.now() });
      if (this.ui.autoConvert) this.queueWriting(shape);
    }
  }

  // ───────────────────────────── automatic conversion ─────────────────────────────

  /** Strokes written together, waiting for a pause before being read. */
  private pending: { ids: string[]; box: Box } | null = null;
  private pendingTimer = 0;
  /** Pause after the last stroke before writing is read (ms): Quick 1000 · Normal 1600 · Relaxed 2600. */
  autoDelay = 1600;
  setAutoDelay(ms: number): void {
    this.autoDelay = Math.max(600, Math.min(4000, ms));
    this.emitUi({});
  }

  /** Words converted in the last few seconds, with the ink they came from (so late strokes can rejoin them). */
  private converted: { texts: TextShape[]; inks: InkShape[]; at: number }[] = [];

  /** The converted words a new stroke lands on, if any (recent, unchanged since). */
  private recentConverted(maxAge: number): { text: TextShape; box: Box; at: number }[] {
    const now = Date.now();
    this.converted = this.converted.filter((c) => now - c.at < 30000);
    const out: { text: TextShape; box: Box; at: number }[] = [];
    for (const c of this.converted) {
      if (now - c.at > maxAge) continue;
      for (const t of c.texts) {
        const live = this.store.get(t.id);
        if (live?.type === 'text') out.push({ text: live, box: boundsOf(live), at: c.at });
      }
    }
    return out;
  }

  /**
   * A dot or a cross added to words that were just typed (dotting an i, crossing a t a moment too late)
   * is taken in by the typed word instead of being left on top of it. The typed words never change.
   */
  private absorbLateMark(s: InkShape): boolean {
    const sb = pointsBox(s.points);
    const sw = sb.maxX - sb.minX,
      sh = sb.maxY - sb.minY;
    const cx = (sb.minX + sb.maxX) / 2,
      cy = (sb.minY + sb.maxY) / 2;
    for (const { text, box } of this.recentConverted(6000)) {
      const th = box.maxY - box.minY;
      const small = Math.max(sw, sh) < th * 0.9 && sh < th * 0.6;
      const on = cx >= box.minX && cx <= box.maxX && cy >= box.minY - th * 0.35 && cy <= box.maxY;
      if (small && on) {
        this.store.apply([{ t: 'remove', id: s.id }]);
        this.recentInk = this.recentInk.filter((r) => r.id !== s.id);
        this.trace(`late mark taken in by “${text.text}”`);
        return true;
      }
    }
    return false;
  }

  /** Typed words that a newly read line carries on from: same line, starting just after them. */
  private continuesFrom(t: TextShape): TextShape | null {
    const tb = boundsOf(t);
    const th = tb.maxY - tb.minY;
    const cy = (tb.minY + tb.maxY) / 2;
    let best: TextShape | null = null,
      bestGap = Infinity;
    for (const { text, box } of this.recentConverted(30000)) {
      if (text.id === t.id) continue;
      const h = box.maxY - box.minY;
      const sameLine = cy > box.minY + h * 0.1 && cy < box.maxY - h * 0.1 && Math.abs(th - h) < Math.max(th, h) * 0.6;
      const gap = tb.minX - box.maxX;
      if (sameLine && gap > -h * 0.6 && gap < h * 3 && gap < bestGap) {
        best = text;
        bestGap = gap;
      }
    }
    return best;
  }

  private queueWriting(s: InkShape): void {
    if (this.absorbLateMark(s)) return;
    const b = boundsOf(s);
    this.trace(`stroke queued (${this.pending ? this.pending.ids.length + 1 : 1} waiting)`);
    if (this.pending) {
      const p = this.pending.box;
      // Close to the words being written (same line, or the next line)? Then it belongs to them.
      const reach = Math.max(70 / this.cam.z, (p.maxY - p.minY) * 1.3);
      if (!boxesOverlap(expandBox(p, reach), b)) this.flushWriting();
    }
    if (this.pending) {
      this.pending.ids.push(s.id);
      this.pending.box = boxUnion(this.pending.box, b);
    } else this.pending = { ids: [s.id], box: b };
    this.armWritingTimer();
  }

  private armWritingTimer(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.flushWriting(), this.autoDelay);
  }

  /** The pen touched down again: wait for this stroke before reading anything. */
  private holdWriting(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = 0;
  }

  private cancelPendingWriting(): void {
    this.holdWriting();
    this.pending = null;
  }

  private flushWriting(): void {
    this.holdWriting();
    const p = this.pending;
    this.pending = null;
    if (!p) return;
    this.trace(`flush ${p.ids.length} strokes`);
    const inks = p.ids.map((id) => this.store.get(id)).filter((x): x is InkShape => x?.type === 'ink');
    if (inks.length) void this.autoReadWriting(inks);
  }

  /** The typed line (and the ink it came from) that a group of new strokes carries on, if any. */
  private lineContextFor(inks: InkShape[]): { text: TextShape; inks: InkShape[] } | null {
    let pb: Box | null = null;
    for (const s of inks) pb = boxUnion(pb, pointsBox(s.points));
    if (!pb) return null;
    const ph = pb.maxY - pb.minY;
    const now = Date.now();
    let best: { text: TextShape; inks: InkShape[] } | null = null,
      bestGap = Infinity;
    for (const c of this.converted) {
      if (now - c.at > 30000 || c.texts.length !== 1) continue;
      const live = this.store.get(c.texts[0].id);
      if (live?.type !== 'text') continue;
      // All the ink this typed line came from (it may have grown word by word).
      const lineInks = this.converted.filter((x) => x.texts.some((t) => t.id === live.id)).flatMap((x) => x.inks);
      let ib: Box | null = null;
      for (const s of lineInks) ib = boxUnion(ib, pointsBox(s.points));
      if (!ib) continue;
      const ih = ib.maxY - ib.minY;
      const overlap = Math.min(ib.maxY, pb.maxY) - Math.max(ib.minY, pb.minY);
      const gap = pb.minX - ib.maxX;
      if (overlap > Math.min(ih, ph) * 0.5 && gap > -ih * 0.6 && gap < ih * 3 && gap < bestGap) {
        best = { text: live, inks: lineInks.slice(-60) };
        bestGap = gap;
      }
    }
    return best;
  }

  /** Adds newly read words to a typed line: its place, size and existing words stay exactly as they are. */
  private appendRead(prev: TextShape, inks: InkShape[], tail: string, alternatives: string[]): boolean {
    const alive = inks.filter((s) => this.store.get(s.id) === s);
    if (alive.length !== inks.length || this.store.get(prev.id) !== prev) return false;
    const merged: TextShape = { ...prev, text: prev.text + tail };
    this.store.apply([...inks.map((s) => ({ t: 'remove' as const, id: s.id })), { t: 'replace', shape: merged }]);
    const gone = new Set(inks.map((s) => s.id));
    this.recentInk = this.recentInk.filter((r) => !gone.has(r.id));
    this.converted.push({ texts: [merged], inks: inks.slice(), at: Date.now() });
    if (this.converted.length > 8) this.converted.shift();
    const alts = alternatives.map((a) => continuation(prev.text, a)).filter((a): a is string => a !== null && a !== tail).map((a) => prev.text + a);
    this.onConverted?.([{ id: merged.id, text: merged.text, alternatives: [...new Set(alts)] }]);
    this.trace(`appended “${tail}” → “${merged.text}”`);
    return true;
  }

  /** Reads a group of strokes and replaces only the strokes that are clearly part of the words read. */
  private noReaderToldOnce = false;

  private async autoReadWriting(inks: InkShape[], retry = false): Promise<void> {
    if (!inks.length || this.disposed) return;
    // Big single strokes (drawings, scribbles) are not handwriting.
    const letterish = inks.filter((s) => {
      const b = boundsOf(s);
      return Math.min(b.maxX - b.minX, b.maxY - b.minY) * this.cam.z < 140;
    });
    if (!letterish.length) return;
    let lines: ReadLine[] = [];
    try {
      // Carrying on a line typed moments ago? Read the new strokes together with that line's ink, so a
      // late letter or word is read in context — then add only the new part. The typed words never change.
      const ctx = !retry ? this.lineContextFor(inks) : null;
      if (ctx) {
        const withCtx = await this.recognizeInk([...ctx.inks, ...inks]);
        if (this.disposed) return;
        const tail = withCtx.length === 1 ? continuation(ctx.text.text, withCtx[0].text) : null;
        this.trace(`read in context of “${ctx.text.text}”: ${withCtx.map((l) => `"${l.text}"`).join(' / ')} → ${tail === null ? 'no match' : `+“${tail}”`}`);
        if (tail !== null && /[A-Za-z0-9]/.test(tail) && this.appendRead(ctx.text, inks, tail, withCtx[0].alternatives)) return;
      }
      lines = await this.recognizeInk(inks);
      if (this.disposed) return;
      this.trace(`read ${inks.length} strokes: ${lines.map((l) => `"${l.text}" ${Math.round(l.confidence * 100)}%`).join(' / ') || '(nothing)'}`);
    } catch (err) {
      if (this.disposed) return;
      this.trace(`read failed: ${(err as Error).message}`);
      // No reader on this system (e.g. Windows for now): say so once, then keep the ink as it is.
      if (/not available on this system/.test((err as Error).message)) {
        if (!this.noReaderToldOnce) this.onToast?.((err as Error).message);
        this.noReaderToldOnce = true;
        return;
      }
      // Stay quiet in automatic mode; try once more shortly (e.g. the reader was still starting).
      if (retry) return;
      window.setTimeout(() => void this.autoReadWriting(inks.filter((s) => this.store.get(s.id) === s), true), 1500);
      return;
    }
    // One or two characters read from big strokes is far more likely a drawing (a V, an arrow, a tick).
    const allLetterSized = letterish.length === inks.length;
    lines = lines.filter((l) => {
      const n = l.text.replace(/\W/g, '').length;
      if (!/[A-Za-z0-9]/.test(l.text)) return false;
      if (n <= 2 && !allLetterSized) return false;
      return l.confidence >= (n <= 2 ? 0.6 : 0.3);
    });
    if (!lines.length) return;
    // A stroke is replaced only if it sits inside a line that was read (a circle around a word stays).
    const inLine = (s: InkShape) => {
      const b = boundsOf(s);
      const cx = (b.minX + b.maxX) / 2,
        cy = (b.minY + b.maxY) / 2;
      return lines.some((l) => {
        const m = l.h * 0.35;
        return cx >= l.x - m && cx <= l.x + l.w + m && cy >= l.y - m && cy <= l.y + l.h + m && b.maxX - b.minX <= l.w + l.h && b.maxY - b.minY <= l.h * 2.2;
      });
    };
    const alive = inks.filter((s) => this.store.get(s.id) === s && inLine(s));
    this.trace(`replace ${alive.length}/${inks.length} strokes`);
    if (alive.length) this.replaceInkWithText(alive, lines, false);
    // Strokes that were not part of the words (drawings, boxes, lines) stay exactly as drawn.
  }

  /** Where the typed text for each read line goes, and how big it is. */
  private layoutText(inks: InkShape[], lines: ReadLine[]): TextShape[] {
    const color = inks[0].color;
    const font = this.ui.textFont;
    // Each stroke belongs to the line it sits in (or the nearest one). The size is measured from the
    // middle 84% of that line's ink, so loop tips (l, h, g) and a stray tail don't blow the size up.
    const perLine: number[][][] = lines.map(() => []);
    for (const s of inks) {
      const b = pointsBox(s.points);
      const cy = (b.minY + b.maxY) / 2,
        cx = (b.minX + b.maxX) / 2;
      let best = -1,
        bestD = Infinity;
      lines.forEach((l, i) => {
        const dy = cy < l.y ? l.y - cy : cy > l.y + l.h ? cy - l.y - l.h : 0;
        const dx = cx < l.x ? l.x - cx : cx > l.x + l.w ? cx - l.x - l.w : 0;
        const d = dy * 3 + dx;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      // A stroke far outside every line (a stray line, a doodle) does not count towards any size.
      const l = lines[best];
      if (best < 0 || bestD > l.h * 1.5) continue;
      // Even spacing along the stroke, so fast and slow parts of the writing count the same.
      const even = smoothForReading(s.points, Math.max(0.5, (b.maxY - b.minY + b.maxX - b.minX) / 200));
      for (let i = 0; i < even.length; i += 2) perLine[best].push([even[i], even[i + 1]]);
    }
    const robustBox = (pts: number[][]): Box | null => {
      if (pts.length < 2) return null;
      const xs = pts.map((p) => p[0]).sort((a, b) => a - b),
        ys = pts.map((p) => p[1]).sort((a, b) => a - b);
      const q = (a: number[], f: number) => a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * f)))];
      return { minX: q(xs, 0.01), maxX: q(xs, 0.99), minY: q(ys, 0.08), maxY: q(ys, 0.92) };
    };
    return lines.map((l, i) => {
      const full = robustBox(perLine[i]) ?? { minX: l.x, minY: l.y + l.h * 0.15, maxX: l.x + l.w, maxY: l.y + l.h * 0.85 };
      // Shrink to the chosen size around the middle of the writing, keeping its left edge.
      const sc = this.ui.textScale;
      const cyy = (full.minY + full.maxY) / 2,
        hh = (full.maxY - full.minY) * sc;
      const box = { minX: full.minX, maxX: full.minX + (full.maxX - full.minX) * sc, minY: cyy - hh / 2, maxY: cyy + hh / 2 };
      const fit = fitTextToInk(l.text, font, box);
      return { id: newId(), type: 'text', x: round2(fit.x), y: round2(fit.y), text: l.text, font, fontSize: fit.fontSize, color };
    });
  }

  /** Swaps ink for typed text in one undo step. */
  private replaceInkWithText(inks: InkShape[], lines: ReadLine[], selectResult: boolean): TextShape[] {
    const ops: Op[] = inks.map((s) => ({ t: 'remove' as const, id: s.id }));
    const laid = this.layoutText(inks, lines);
    const added: TextShape[] = [];
    const shown: { id: string; text: string; alternatives: string[] }[] = [];
    const n = this.store.size - inks.length;
    laid.forEach((t, i) => {
      // Carrying on a line typed moments ago: add the words to it, keeping its size and place.
      const prev = this.ui.autoConvert && !selectResult ? this.continuesFrom(t) : null;
      if (prev && !ops.some((o) => o.t === 'replace' && o.shape.id === prev.id)) {
        const merged: TextShape = { ...prev, text: `${prev.text} ${t.text}` };
        ops.push({ t: 'replace', shape: merged });
        this.trace(`appended “${t.text}” to “${prev.text}”`);
        shown.push({ id: prev.id, text: merged.text, alternatives: lines[i].alternatives.map((a) => `${prev.text} ${a}`) });
        return;
      }
      ops.push({ t: 'add', shape: t, index: n + added.length });
      added.push(t);
      shown.push({ id: t.id, text: t.text, alternatives: lines[i].alternatives });
    });
    this.store.apply(ops);
    const gone = new Set(inks.map((s) => s.id));
    this.recentInk = this.recentInk.filter((r) => !gone.has(r.id));
    if (selectResult) {
      this.selection = new Set(added.map((t) => t.id));
      this.setToolKeepSelection('select');
    }
    const touched = shown.map((x) => this.store.get(x.id)).filter((x): x is TextShape => x?.type === 'text');
    this.converted.push({ texts: touched, inks: inks.slice(), at: Date.now() });
    if (this.converted.length > 8) this.converted.shift();
    this.onConverted?.(shown);
    return added;
  }

  private firstNonImageIndex(): number {
    const all = this.store.all();
    let i = 0;
    while (i < all.length && (all[i].type === 'image' || all[i].type === 'frame')) i++;
    return i;
  }

  shapeFromRecognized(r: Recognized): Shape {
    const base = { id: newId(), color: this.ui.color, size: Math.max(2, this.ui.size * 0.8) };
    switch (r.kind) {
      case 'line':
        return { ...base, type: 'poly', points: [r.a.x, r.a.y, r.b.x, r.b.y].map(round2), closed: false, arrow: false };
      case 'ellipse':
        return { ...base, type: 'ellipse', x: r.x, y: r.y, w: r.w, h: r.h };
      case 'rect':
        return { ...base, type: 'rect', x: r.x, y: r.y, w: r.w, h: r.h };
      case 'poly':
        return { ...base, type: 'poly', points: r.points.flatMap((p) => [round2(p.x), round2(p.y)]), closed: true, arrow: false };
    }
  }

  private eraseAlong(a: Pt, b: Pt): void {
    const r = this.ui.eraserSize / 2 / this.cam.z;
    const seg: Box = expandBox({ minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) }, r);
    const hits: string[] = [];
    for (const s of this.store.all()) {
      if (!ERASABLE.has(s.type)) continue;
      const bb = boundsOf(s);
      if (!boxesOverlap(seg, bb)) continue;
      // Sample the eraser path so fast strokes don't skip over thin lines.
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(r, 1)));
      for (let i = 0; i <= steps; i++) {
        const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
        if (hitShape(s, p, r, bb)) {
          hits.push(s.id);
          break;
        }
      }
    }
    if (hits.length) {
      this.store.apply(hits.map((id) => ({ t: 'remove' as const, id })));
      this.erasedInGesture = true;
    }
  }

  /** A label inside a filled diagram box selects the box (double-click still edits the label). */
  private containerOf(s: Shape | null): Shape | null {
    if (s?.type !== 'text') return s;
    const tb = boundsOf(s);
    const all = this.store.all();
    for (let i = this.store.indexOf(s.id) - 1; i >= 0; i--) {
      const c = all[i];
      if ((c.type === 'rect' || c.type === 'ellipse') && c.fill && tb.minX >= c.x && tb.maxX <= c.x + c.w && tb.minY >= c.y && tb.maxY <= c.y + c.h) return c;
    }
    return s;
  }

  hitTest(wp: Pt): Shape | null {
    const tol = 6 / this.cam.z;
    const all = this.store.all();
    for (let i = all.length - 1; i >= 0; i--) {
      const s = all[i];
      if (hitShape(s, wp, tol, boundsOf(s))) return s;
    }
    return null;
  }

  private handleAt(sp: Pt): { anchor: Pt } | null {
    const b = this.selectionBounds();
    if (!b) return null;
    const corners = [
      { c: { x: b.minX, y: b.minY }, a: { x: b.maxX, y: b.maxY } },
      { c: { x: b.maxX, y: b.minY }, a: { x: b.minX, y: b.maxY } },
      { c: { x: b.maxX, y: b.maxY }, a: { x: b.minX, y: b.minY } },
      { c: { x: b.minX, y: b.maxY }, a: { x: b.maxX, y: b.minY } },
    ];
    for (const k of corners) {
      const s = this.worldToScreen(k.c.x, k.c.y);
      if (Math.hypot(s.x - sp.x, s.y - sp.y) < 12) return { anchor: k.a };
    }
    return null;
  }

  private selectDown(e: PointerEvent, sp: Pt, wp: Pt): void {
    const handle = this.selection.size ? this.handleAt(sp) : null;
    if (handle) {
      const sel = this.selectedShapes();
      const originals = new Map(sel.map((s) => [s.id, s] as const));
      const uniform = sel.length > 1 || sel.some((s) => s.type === 'image' || s.type === 'text' || s.type === 'ink');
      this.store.begin();
      this.gesture = { kind: 'resize', pointerId: e.pointerId, anchor: handle.anchor, startBox: this.selectionBounds()!, originals, uniform };
      return;
    }
    const hit = this.containerOf(this.hitTest(wp));
    const selBox = this.selectionBounds();
    const insideSel = selBox && wp.x >= selBox.minX && wp.x <= selBox.maxX && wp.y >= selBox.minY && wp.y <= selBox.maxY;
    if (hit || insideSel) {
      if (hit && !this.selection.has(hit.id)) {
        if (!e.shiftKey) this.selection.clear();
        this.selection.add(hit.id);
        this.emitUi({ selection: this.selection.size });
      }
      const sel = this.selectedShapes();
      const moving = new Set(sel.map((s) => s.id));
      // Moving a slide moves everything inside it; moving a diagram box moves its label.
      for (const f of sel) {
        const isFrame = f.type === 'frame';
        const isBox = (f.type === 'rect' || f.type === 'ellipse') && !!f.fill;
        if (!isFrame && !isBox) continue;
        const fb = { minX: f.x, minY: f.y, maxX: f.x + f.w, maxY: f.y + f.h };
        for (const s of this.store.all()) {
          if (moving.has(s.id) || s.type === 'frame' || (isBox && s.type !== 'text')) continue;
          const b = boundsOf(s);
          if (b.minX >= fb.minX && b.maxX <= fb.maxX && b.minY >= fb.minY && b.maxY <= fb.maxY) moving.add(s.id);
        }
      }
      const originals = new Map<string, Shape>();
      for (const id of moving) {
        let s = this.store.get(id)!;
        if (s.type === 'arrow') {
          // An arrow moved without the shape it points at lets go of that shape.
          const a: ArrowShape = { ...s };
          if (a.start && !moving.has(a.start)) delete a.start;
          if (a.end && !moving.has(a.end)) delete a.end;
          s = a;
        }
        originals.set(id, s);
      }
      this.store.begin();
      this.gesture = { kind: 'move', pointerId: e.pointerId, start: wp, originals, moved: false };
    } else {
      this.gesture = { kind: 'boxSelect', pointerId: e.pointerId, start: wp, current: wp, additive: e.shiftKey };
    }
    this.overlayDirty = true;
  }

  /**
   * Double-tap the board with the pen (or double-click):
   *  - pen / highlighter → Select (the two little dots the taps made are removed)
   *  - Select or any other tool → Pen
   * In Select, double-tapping a text, code or formula block edits it instead.
   */
  private onDoubleTap(sx: number, sy: number): void {
    const wp = this.screenToWorld(sx, sy);
    this.trace(`double-tap with ${this.ui.tool}`);
    const drawing = this.ui.tool === 'pen' || this.ui.tool === 'highlighter';
    if (!drawing) {
      const hit = this.hitTest(wp);
      if (this.ui.tool === 'select' || this.ui.tool === 'text') {
        if (hit?.type === 'text') return this.editText(hit);
        if (hit?.type === 'code') return this.editCode(hit);
        if (hit?.type === 'math') return this.editMath(hit);
      }
      if (this.ui.tool === 'eraser') this.undoEraseTaps();
      if (this.editingTextId) this.onTextEdit?.(null);
      this.setHighlighter(false);
      this.clearSelection();
      this.onToast?.('Pen');
      return;
    }
    this.removeTapDots();
    this.setTool('select');
    this.onToast?.('Select');
  }

  /** Tiny dots made by tapping the pen (kept briefly, so a double-tap can clean them up). */
  private tapDots: { id: string; t: number }[] = [];
  private removeTapDots(): void {
    const now = performance.now();
    const ids = this.tapDots.filter((d) => now - d.t < 800 && this.store.get(d.id)).map((d) => d.id);
    this.tapDots = [];
    if (!ids.length) return;
    const gone = new Set(ids);
    if (this.pending) {
      this.pending.ids = this.pending.ids.filter((id) => !gone.has(id));
      if (!this.pending.ids.length) this.cancelPendingWriting();
    }
    this.recentInk = this.recentInk.filter((r) => !gone.has(r.id));
    // Not an undo step of its own: the dots were never meant to be there.
    this.store.apply(
      ids.map((id) => ({ t: 'remove' as const, id })),
      { undoable: false },
    );
  }

  /** Erase taps of the double-tap itself must not delete anything: undo them. */
  private eraseTaps: { t: number; version: number }[] = [];
  private undoEraseTaps(): void {
    const now = performance.now();
    for (const tap of this.eraseTaps.reverse()) if (now - tap.t < 700 && this.store.canUndo()) this.store.undo();
    this.eraseTaps = [];
  }

  private newText(wp: Pt): void {
    const fontSize = this.ui.textSize / Math.max(this.cam.z, 0.2);
    const req: TextEditRequest = {
      id: newId(),
      isNew: true,
      x: wp.x,
      y: wp.y - fontSize * 0.6,
      text: '',
      font: this.ui.textFont,
      fontSize: Math.round(fontSize),
      color: this.ui.color,
    };
    this.editingTextId = req.id;
    this.onTextEdit?.(req);
  }

  editText(s: TextShape): void {
    this.editingTextId = s.id;
    this.sceneDirty = true;
    this.onTextEdit?.({ id: s.id, isNew: false, x: s.x, y: s.y, text: s.text, font: s.font, fontSize: s.fontSize, color: s.color });
  }

  get editingId(): string | null {
    return this.editingTextId;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const sp = this.local(e);
    this.anim = null;
    this.savedCam = null;
    if (e.ctrlKey || e.metaKey) {
      // Trackpad pinch arrives as ctrl+wheel; ⌘+mouse wheel also zooms.
      const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.01));
      this.zoomAt(sp.x, sp.y, f);
    } else {
      const k = e.deltaMode === 1 ? 20 : 1;
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      this.setCamera({ x: this.cam.x + (dx * k) / this.cam.z, y: this.cam.y + (dy * k) / this.cam.z, z: this.cam.z });
    }
  }

  // ───────────────────────────── rendering ─────────────────────────────

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.anim) {
      const t = Math.min(1, (now - this.anim.start) / this.anim.dur);
      const k = 1 - Math.pow(1 - t, 3);
      const { from, to } = this.anim;
      // Interpolate zoom logarithmically so zooming feels even.
      const z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * k);
      this.setCamera({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z });
      if (t >= 1) this.anim = null;
    } else if (this.mode === 'stage' && this.targetCam) {
      // Audience view glides to the presenter's view (smooth even when the presenter jumps).
      const t = this.targetCam,
        c = this.cam;
      const k = 0.22;
      const d = Math.abs(t.x - c.x) * c.z + Math.abs(t.y - c.y) * c.z + Math.abs(Math.log(t.z / c.z)) * 400;
      if (d > 0.3) this.setCamera({ x: c.x + (t.x - c.x) * k, y: c.y + (t.y - c.y) * k, z: Math.exp(Math.log(c.z) + Math.log(t.z / c.z) * k) });
    }
    if (this.mode === 'presenter') this.sendView();
    if (!this.sceneDirty && this.incremental && this.drawnVersion === this.store.version - 1) {
      this.worldTransform(this.sctx);
      drawShape(this.sctx, this.incremental, this.getImage, this.store.doc.theme, this.drawOpts);
      this.drawnVersion = this.store.version;
    } else if (this.sceneDirty || this.drawnVersion !== this.store.version) {
      this.drawScene();
      this.sceneDirty = false;
      this.drawnVersion = this.store.version;
    }
    this.incremental = null;
    const lasersLive = this.laserTrails.length > 0;
    if (this.overlayDirty || lasersLive) {
      this.drawOverlay(now);
      this.overlayDirty = false;
    }
  };

  private worldTransform(ctx: CanvasRenderingContext2D): void {
    const k = this.dpr * this.cam.z;
    ctx.setTransform(k, 0, 0, k, -this.cam.x * k, -this.cam.y * k);
  }

  private drawScene(): void {
    const ctx = this.sctx;
    const doc = this.store.doc;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawBackground(ctx, this.cam, this.w, this.h, doc.background, doc.theme);
    this.worldTransform(ctx);
    const vp = expandBox(this.viewport(), 20 / this.cam.z);
    for (const s of this.store.all()) {
      if (s.id === this.editingTextId) continue;
      if (!boxesOverlap(vp, boundsOf(s))) continue;
      drawShape(ctx, s, this.getImage, doc.theme, this.drawOpts);
    }
    // Audience window: exactly the presenter's view (or the slide). Anything outside it is black.
    const mb = this.mode === 'stage' ? this.mirrorBox() : null;
    if (mb) {
      const b = mb;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const a = this.worldToScreen(b.x, b.y),
        c = this.worldToScreen(b.x + b.w, b.y + b.h);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.rect(0, 0, this.w, this.h);
      ctx.rect(a.x, a.y, c.x - a.x, c.y - a.y);
      ctx.fill('evenodd');
    }
  }

  private drawOpts = {
    hideFrames: false,
    onAsync: () => {
      this.sceneDirty = true;
    },
  };

  private drawOverlay(now: number): void {
    this.overlayFrames++;
    const ctx = this.octx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.worldTransform(ctx);
    const g = this.gesture;

    // Live stroke (presenter) or the presenter's live stroke (stage).
    if (g.kind === 'draw') {
      const style = { size: this.ui.size, highlighter: this.ui.tool === 'highlighter' || this.ui.highlighter, simulated: !g.realPressure };
      if (g.snapped) this.drawPreviewShape(ctx, g.snapped);
      else {
        const pts = this.predicted ? g.points.concat([this.predicted.x, this.predicted.y, g.points[g.points.length - 1]]) : g.points;
        drawInk(ctx, inkPath(pts, style, false), visibleColor(this.ui.color, this.store.doc.theme), style.highlighter);
      }
      this.sendLive({ points: g.points, color: this.ui.color, ...style }, g.snapped);
    } else if (this.remoteLive) {
      if (this.remoteShape) this.drawPreviewShape(ctx, this.remoteShape, this.remoteLive.color, this.remoteLive.size);
      else drawInk(ctx, inkPath(this.remoteLive.points, this.remoteLive, false), visibleColor(this.remoteLive.color, this.store.doc.theme), this.remoteLive.highlighter);
    }

    // Arrow being drawn, with the shapes it will stick to highlighted.
    if (g.kind === 'arrow') {
      for (const id of [g.startId, g.endId]) {
        const t = id ? this.store.get(id) : null;
        if (!t) continue;
        const b = boundsOf(t);
        ctx.strokeStyle = 'rgba(41,151,255,0.9)';
        ctx.lineWidth = 2 / this.cam.z;
        ctx.strokeRect(b.minX - 4 / this.cam.z, b.minY - 4 / this.cam.z, b.maxX - b.minX + 8 / this.cam.z, b.maxY - b.minY + 8 / this.cam.z);
      }
      const preview: ArrowShape = routeArrow(
        {
          id: '_',
          type: 'arrow',
          x1: g.start.x,
          y1: g.start.y,
          x2: g.current.x,
          y2: g.current.y,
          heads: 'end',
          color: this.ui.color,
          size: Math.max(2, this.ui.size * 0.7),
          ...(g.startId ? { start: g.startId } : {}),
          ...(g.endId ? { end: g.endId } : {}),
        },
        this.store,
        boundsOf,
      );
      drawArrow(ctx, preview);
    }

    // Laser trails fade out.
    if (this.laserTrails.length) {
      const t = performance.now();
      if (this.mode === 'presenter') {
        this.laserTrails = this.laserTrails.map((tr) => tr.filter((p) => t - p.t < LASER_LIFE)).filter((tr) => tr.length > 0);
        if (this.stageOpen && now - this.liveSentAt > 16) {
          // Times are sent as "age" so the two windows don't need synchronised clocks.
          window.tkb.stage.send({ kind: 'laser', trails: this.laserTrails.map((tr) => tr.map((p) => ({ x: p.x, y: p.y, t: t - p.t }))) });
        }
        this.drawLaser(ctx, this.laserTrails.map((tr) => tr.map((p) => ({ x: p.x, y: p.y, age: t - p.t }))));
      } else {
        this.drawLaser(ctx, this.laserTrails.map((tr) => tr.map((p) => ({ x: p.x, y: p.y, age: p.t }))));
      }
    }

    // Selection outline + corner handles.
    if (this.mode === 'presenter' && this.selection.size) {
      const b = this.selectionBounds();
      if (b) {
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        const a = this.worldToScreen(b.minX, b.minY),
          c = this.worldToScreen(b.maxX, b.maxY);
        ctx.strokeStyle = '#2997ff';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.strokeRect(a.x - 4, a.y - 4, c.x - a.x + 8, c.y - a.y + 8);
        ctx.fillStyle = '#ffffff';
        for (const [x, y] of [
          [a.x - 4, a.y - 4],
          [c.x + 4, a.y - 4],
          [c.x + 4, c.y + 4],
          [a.x - 4, c.y + 4],
        ]) {
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        this.worldTransform(ctx);
      }
    }
    if (g.kind === 'boxSelect') {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const a = this.worldToScreen(g.start.x, g.start.y),
        c = this.worldToScreen(g.current.x, g.current.y);
      ctx.fillStyle = 'rgba(41,151,255,0.10)';
      ctx.strokeStyle = 'rgba(41,151,255,0.8)';
      ctx.lineWidth = 1;
      ctx.fillRect(a.x, a.y, c.x - a.x, c.y - a.y);
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, c.x - a.x, c.y - a.y);
    }

    // Pen dot: shows exactly where the pen is and how big the line will be.
    if (this.mode === 'presenter' && this.hover && (this.ui.tool === 'pen' || this.ui.tool === 'highlighter' || this.ui.tool === 'laser')) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const s = this.worldToScreen(this.hover.x, this.hover.y);
      const laser = this.ui.tool === 'laser';
      const hl = this.ui.tool === 'highlighter' || this.ui.highlighter;
      const r = laser ? 5 : Math.max(2.5, ((hl ? this.ui.size * 3 : this.ui.size) * this.cam.z) / 2);
      ctx.fillStyle = laser ? 'rgba(255,59,48,0.95)' : visibleColor(this.ui.color, this.store.doc.theme);
      ctx.globalAlpha = hl ? 0.5 : 1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      // Contrasting ring so the dot is visible on any board colour; Tarkika ochre while not drawing.
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = g.kind === 'draw' ? (this.store.doc.theme === 'dark' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.8)') : '#964734';
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    // The presenter's pen on the audience window: the Tarkika ochre dot.
    if (this.mode === 'stage' && this.remotePointer && this.showPointer) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const s = this.worldToScreen(this.remotePointer.x, this.remotePointer.y);
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 6;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#964734';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Eraser cursor.
    if (this.mode === 'presenter' && this.ui.tool === 'eraser' && this.hover) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const s = this.worldToScreen(this.hover.x, this.hover.y);
      ctx.strokeStyle = this.store.doc.theme === 'dark' ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, this.ui.eraserSize / 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Spotlight: the audience sees everything dimmed except a circle; the presenter sees a ring.
    const spot = this.mode === 'presenter' ? (this.ui.spotlight && this.hover ? { x: this.hover.x, y: this.hover.y, r: 170 / this.cam.z } : null) : this.remoteSpot.on ? this.remoteSpot : null;
    if (spot) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const s = this.worldToScreen(spot.x, spot.y);
      const r = spot.r * this.cam.z;
      if (this.mode === 'stage') {
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.beginPath();
        ctx.rect(0, 0, this.w, this.h);
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2, true);
        ctx.fill('evenodd');
      } else {
        ctx.strokeStyle = 'rgba(255,214,10,0.9)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  private drawPreviewShape(ctx: CanvasRenderingContext2D, r: Recognized, color = this.ui.color, size = this.ui.size): void {
    const shape = this.shapeFromRecognized(r);
    drawShape(ctx, { ...shape, color, size: Math.max(2, size * 0.8) } as Shape, this.getImage, this.store.doc.theme);
  }

  private drawLaser(ctx: CanvasRenderingContext2D, trails: { x: number; y: number; age: number }[][]): void {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const tr of trails) {
      for (let i = 1; i < tr.length; i++) {
        const a = tr[i - 1],
          b = tr[i];
        const life = 1 - b.age / LASER_LIFE;
        if (life <= 0) continue;
        ctx.strokeStyle = `rgba(255,59,48,${(life * 0.9).toFixed(3)})`;
        ctx.lineWidth = (6 * life + 2) / this.cam.z;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      const head = tr[tr.length - 1];
      if (head && head.age < 300) {
        ctx.fillStyle = 'rgba(255,59,48,0.95)';
        ctx.shadowColor = 'rgba(255,59,48,0.9)';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 6 / this.cam.z, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
  }

  private pointerSentAt = 0;
  private sendPointer(): void {
    if (!this.stageOpen || this.mode !== 'presenter') return;
    const t = performance.now();
    if (this.hover && t - this.pointerSentAt < 14) return;
    this.pointerSentAt = t;
    const show = this.hover && this.ui.tool !== 'laser';
    window.tkb.stage.send({ kind: 'pointer', at: show ? { x: round2(this.hover!.x), y: round2(this.hover!.y) } : null });
  }

  private sendLive(stroke: { points: number[]; color: string; size: number; highlighter: boolean; simulated: boolean } | null, shape: Recognized | null, force = false): void {
    if (!this.stageOpen || this.mode !== 'presenter') return;
    const now = performance.now();
    if (!force && now - this.liveSentAt < 8) return;
    this.liveSentAt = now;
    if (!stroke) {
      this.liveSent = 0;
      window.tkb.stage.send({ kind: 'live', stroke: null, shape });
      return;
    }
    // A shorter stroke than last time means a new stroke started.
    const from = this.liveSent <= stroke.points.length ? this.liveSent : 0;
    window.tkb.stage.send({ kind: 'live', stroke: { ...stroke, points: stroke.points.slice(from) }, shape, from });
    this.liveSent = stroke.points.length;
  }
  private liveSent = 0;

  /** Renders the whole board (or just the selection) to a PNG data URL. */
  exportPng(onlySelection = false): string | null {
    const b = onlySelection ? this.selectionBounds() : this.contentBounds();
    if (!b) return null;
    const pad = 40;
    const scale = Math.min(2, 8000 / Math.max(b.maxX - b.minX + pad * 2, b.maxY - b.minY + pad * 2));
    const c = document.createElement('canvas');
    c.width = Math.ceil((b.maxX - b.minX + pad * 2) * scale);
    c.height = Math.ceil((b.maxY - b.minY + pad * 2) * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = BOARD_COLORS[this.store.doc.theme].bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(scale, 0, 0, scale, (-b.minX + pad) * scale, (-b.minY + pad) * scale);
    for (const s of this.store.all()) if (!onlySelection || this.selection.has(s.id)) drawShape(ctx, s, this.getImage, this.store.doc.theme, { hideFrames: true });
    try {
      return c.toDataURL('image/png');
    } catch {
      this.onToast?.('Export failed: an image could not be read.');
      return null;
    }
  }


  // ───────────────────────────── slides & presenting ─────────────────────────────

  /** Slides in presentation order (their order on the board). */
  slides(): FrameShape[] {
    return this.store.all().filter((s): s is FrameShape => s.type === 'frame');
  }

  /** Adds a 16:9 slide around what you are looking at now. */
  addSlide(): FrameShape {
    const vp = this.viewport();
    const vw = vp.maxX - vp.minX,
      vh = vp.maxY - vp.minY;
    let w = vw * 0.86,
      h = (w * 9) / 16;
    if (h > vh * 0.82) {
      h = vh * 0.82;
      w = (h * 16) / 9;
    }
    const cx = (vp.minX + vp.maxX) / 2,
      cy = (vp.minY + vp.maxY) / 2 + vh * 0.03;
    const n = this.slides().length + 1;
    const frame: FrameShape = { id: newId(), type: 'frame', x: round2(cx - w / 2), y: round2(cy - h / 2), w: round2(w), h: round2(h), name: `Slide ${n}`, notes: '' };
    this.store.apply([{ t: 'add', shape: frame, index: this.slideInsertIndex() }]);
    return frame;
  }

  /** Slides sit underneath everything else, after the existing slides (keeps the order). */
  private slideInsertIndex(): number {
    const all = this.store.all();
    let last = -1;
    all.forEach((s, i) => {
      if (s.type === 'frame') last = i;
    });
    return last + 1;
  }

  updateSlide(id: string, patch: Partial<Pick<FrameShape, 'name' | 'notes'>>): void {
    const f = this.store.get(id);
    if (f?.type !== 'frame') return;
    const next = { ...f, ...patch };
    if (next.name !== f.name || next.notes !== f.notes) this.store.apply([{ t: 'replace', shape: next }]);
  }

  moveSlide(id: string, dir: -1 | 1): void {
    const slides = this.slides();
    const i = slides.findIndex((f) => f.id === id);
    const other = slides[i + dir];
    if (i < 0 || !other) return;
    const a = slides[i];
    // Remove the slide, then insert it at its neighbour's position: that lands it on the far side
    // of the neighbour in both directions (moving later, the neighbour shifts up by one first).
    const ib = this.store.indexOf(other.id);
    this.store.apply([
      { t: 'remove', id: a.id },
      { t: 'add', shape: a, index: ib },
    ]);
  }

  deleteSlide(id: string): void {
    this.store.apply([{ t: 'remove', id }]);
  }

  goToSlide(i: number, dur = 380): void {
    const f = this.slides()[i];
    if (!f) return;
    this.savedCam = null;
    this.animateTo(this.camForBox({ minX: f.x, minY: f.y, maxX: f.x + f.w, maxY: f.y + f.h }, 28, 8), dur);
  }

  startPresenting(from = 0): void {
    const slides = this.slides();
    if (!slides.length) {
      this.onToast?.('Add a slide first: Slides panel › Add slide (or Shift+S).');
      return;
    }
    const i = Math.max(0, Math.min(from, slides.length - 1));
    this.clearSelection();
    this.emitUi({ presenting: i, presentStartedAt: Date.now() });
    this.goToSlide(i);
    this.sendPresent();
  }

  stopPresenting(): void {
    if (this.ui.presenting === null) return;
    this.emitUi({ presenting: null });
    this.sendPresent();
    this.viewSentKey = '';
  }

  /** Next / previous slide while presenting. Returns false when not presenting. */
  stepSlide(dir: 1 | -1): boolean {
    if (this.ui.presenting === null) return false;
    this.presentSlide(this.ui.presenting + dir);
    return true;
  }

  /** Jumps to slide i while presenting. */
  presentSlide(i: number): void {
    if (this.ui.presenting === null) return;
    const n = this.slides().length;
    const k = Math.max(0, Math.min(n - 1, i));
    if (k === this.ui.presenting) return;
    this.emitUi({ presenting: k });
    this.goToSlide(k);
    this.sendPresent();
  }

  private sendPresent(): void {
    if (!this.stageOpen || this.mode !== 'presenter') return;
    const f = this.ui.presenting !== null ? this.slides()[this.ui.presenting] : null;
    window.tkb.stage.send({ kind: 'present', box: f ? { x: f.x, y: f.y, w: f.w, h: f.h } : null });
  }

  /** A small picture of an area of the board (slide thumbnails, presenter view). */
  renderThumb(box: { x: number; y: number; w: number; h: number }, maxW: number, maxH: number): string {
    const k = Math.min(maxW / box.w, maxH / box.h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(box.w * k));
    c.height = Math.max(1, Math.round(box.h * k));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = BOARD_COLORS[this.store.doc.theme].bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(k, 0, 0, k, -box.x * k, -box.y * k);
    const area = { minX: box.x, minY: box.y, maxX: box.x + box.w, maxY: box.y + box.h };
    for (const s of this.store.all()) {
      if (s.type === 'frame' || !boxesOverlap(area, boundsOf(s))) continue;
      drawShape(ctx, s, this.getImage, this.store.doc.theme, { hideFrames: true, onAsync: this.drawOpts.onAsync });
    }
    try {
      return c.toDataURL('image/png');
    } catch {
      return ''; // never let a thumbnail break the window
    }
  }

  // ───────────────────────────── code & math blocks ─────────────────────────────

  insertCode(): void {
    const c = this.screenToWorld(this.w / 2, this.h / 2);
    const fontSize = Math.round(20 / Math.max(this.cam.z, 0.2));
    const code = 'def greet(name):\n    return f"Hello, {name}!"\n\nprint(greet("AI"))';
    const m = codeSize({ code, fontSize });
    this.onCodeEdit?.({ id: newId(), isNew: true, x: c.x - m.w / 2, y: c.y - m.h / 2, code, lang: 'python', fontSize });
  }

  editCode(s: CodeShape): void {
    this.setTool('select');
    this.onCodeEdit?.({ id: s.id, isNew: false, x: s.x, y: s.y, code: s.code, lang: s.lang, fontSize: s.fontSize });
  }

  commitCode(req: CodeEditRequest, code: string, lang: CodeLang): void {
    const existing = this.store.get(req.id);
    const clean = code.replace(/\s+$/, '');
    if (!clean) {
      if (existing) this.store.apply([{ t: 'remove', id: req.id }]);
      return;
    }
    if (existing?.type === 'code') {
      if (existing.code !== clean || existing.lang !== lang) this.store.apply([{ t: 'replace', shape: { ...existing, code: clean, lang } }]);
    } else {
      const shape: CodeShape = { id: req.id, type: 'code', x: req.x, y: req.y, code: clean, lang, fontSize: req.fontSize };
      this.store.apply([{ t: 'add', shape, index: this.store.size }]);
      this.selection = new Set([shape.id]);
      this.setToolKeepSelection('select');
    }
  }

  setCodeLang(lang: CodeLang): void {
    const ops: Op[] = [];
    for (const s of this.selectedShapes()) if (s.type === 'code' && s.lang !== lang) ops.push({ t: 'replace', shape: { ...s, lang } });
    this.store.apply(ops);
  }

  insertMath(): void {
    const c = this.screenToWorld(this.w / 2, this.h / 2);
    const fontSize = Math.round(32 / Math.max(this.cam.z, 0.2));
    this.onMathEdit?.({ id: newId(), isNew: true, x: c.x - fontSize * 4, y: c.y - fontSize, tex: '', fontSize, color: this.ui.color });
  }

  editMath(s: MathShape): void {
    this.setTool('select');
    this.onMathEdit?.({ id: s.id, isNew: false, x: s.x, y: s.y, tex: s.tex, fontSize: s.fontSize, color: s.color });
  }

  commitMath(req: MathEditRequest, tex: string): void {
    const existing = this.store.get(req.id);
    const clean = tex.trim();
    if (!clean) {
      if (existing) this.store.apply([{ t: 'remove', id: req.id }]);
      return;
    }
    if (existing?.type === 'math') {
      if (existing.tex !== clean) this.store.apply([{ t: 'replace', shape: { ...existing, tex: clean } }]);
    } else {
      const shape: MathShape = { id: req.id, type: 'math', x: req.x, y: req.y, tex: clean, fontSize: req.fontSize, color: req.color };
      this.store.apply([{ t: 'add', shape, index: this.store.size }]);
      this.selection = new Set([shape.id]);
      this.setToolKeepSelection('select');
    }
  }

  private setToolKeepSelection(tool: Tool): void {
    this.emitUi({ tool, selection: this.selection.size });
    this.overlay.dataset.tool = tool;
    this.overlayDirty = true;
  }

  // ───────────────────────────── arrows (selection styling) ─────────────────────────────

  setArrowStyle(patch: Partial<Pick<ArrowShape, 'heads' | 'dashed'>>): void {
    const ops: Op[] = [];
    for (const s of this.selectedShapes()) if (s.type === 'arrow') ops.push({ t: 'replace', shape: { ...s, ...patch } });
    this.store.apply(ops);
  }

  // ───────────────────────────── diagrams ─────────────────────────────

  insertDiagram(id: string, at?: Pt): void {
    const t = DIAGRAMS.find((d) => d.id === id);
    if (!t) return;
    const shapes = t.build(this.store.doc.theme);
    // Scale the diagram so it fills about 70% of the view.
    let b: Box | null = null;
    for (const s of shapes) b = boxUnion(b, boundsOf(s));
    if (!b) return;
    const vp = this.viewport();
    const k = Math.min(1.6, ((vp.maxX - vp.minX) * 0.7) / (b.maxX - b.minX), ((vp.maxY - vp.minY) * 0.7) / (b.maxY - b.minY));
    const scaled = Math.abs(k - 1) > 0.05 ? shapes.map((s) => scaleShape(s, 0, 0, k, k)) : shapes;
    this.insertShapes(scaled, at);
  }

  // ───────────────────────────── handwriting → text ─────────────────────────────

  /** Ink to read: the selected ink, or else the words you just wrote. */
  private inkForConversion(): InkShape[] {
    const sel = this.selectedShapes().filter((s): s is InkShape => s.type === 'ink' && !s.highlighter);
    if (sel.length) return sel;
    return this.recentInk.map((r) => this.store.get(r.id)).filter((s): s is InkShape => s?.type === 'ink');
  }

  /**
   * Draws ink the way the recogniser reads best: black, even-width lines on white, at a size where
   * letters are clear. Pressure thinning is left out on purpose (very light strokes can vanish).
   */
  renderInkForOcr(inks: InkShape[], zoom = 1): { canvas: HTMLCanvasElement; box: Box; k: number; pad: number } {
    let b: Box | null = null;
    for (const s of inks) b = boxUnion(b, boundsOf(s));
    const box = b!;
    const bw = Math.max(1, box.maxX - box.minX),
      bh = Math.max(1, box.maxY - box.minY);
    // Scale so a typical letter is about 64 px tall (what the recogniser reads best), whatever size you wrote at.
    const heights = inks
      .map((s) => {
        let lo = Infinity,
          hi = -Infinity;
        for (let i = 1; i < s.points.length; i += 3) {
          lo = Math.min(lo, s.points[i]);
          hi = Math.max(hi, s.points[i]);
        }
        return hi - lo;
      })
      .filter((h) => h > 0)
      .sort((x, y) => x - y);
    const letter = heights.length ? Math.max(heights[Math.floor(heights.length * 0.75)], bh / 8) : bh;
    const k = Math.max(0.1, Math.min(6, (64 * zoom) / letter, (7000 * zoom) / bw, (4000 * zoom) / bh));
    // Generous white margin: the recogniser misses words that sit too close to the edge.
    const pad = Math.round(Math.max(60, letter * k * 1.6));
    const c = document.createElement('canvas');
    c.width = Math.ceil(bw * k + pad * 2);
    c.height = Math.ceil(bh * k + pad * 2);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(k, 0, 0, k, pad - box.minX * k, pad - box.minY * k);
    ctx.strokeStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // An even line about 1/16 of a letter: open loops (e, a, o) stay open, thin strokes stay visible.
    ctx.lineWidth = Math.max(2.5, Math.min(6, (letter * k) / 16)) / k;
    for (const s of inks) {
      const p = smoothForReading(s.points, letter * 0.04);
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      if (p.length === 2) ctx.lineTo(p[0] + 0.01, p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      ctx.stroke();
    }
    return { canvas: c, box, k, pad };
  }

  /** Reads ink and returns the lines with their place on the board (world units). */
  async recognizeInk(inks: InkShape[]): Promise<ReadLine[]> {
    let lines = await this.recognizeOnce(inks, 1);
    // Nothing read? Look again at double size before giving up.
    if (!lines.length) lines = await this.recognizeOnce(inks, 2);
    return lines;
  }

  private async recognizeOnce(inks: InkShape[], zoom: number): Promise<ReadLine[]> {
    const { canvas: c, box, k, pad } = this.renderInkForOcr(inks, zoom);
    const blob: Blob = await new Promise((res) => c.toBlob((x) => res(x!), 'image/png'));
    const W = c.width,
      H = c.height;
    // The pen strokes too, in the picture's pixels: Windows reads strokes, not pictures (macOS ignores them).
    const strokes = inks.map((s) => {
      const out: number[] = [];
      for (let i = 0; i + 1 < s.points.length; i += 3) out.push(Math.round(((s.points[i] - box.minX) * k + pad) * 10) / 10, Math.round(((s.points[i + 1] - box.minY) * k + pad) * 10) / 10);
      return out;
    });
    const r = await window.tkb.native.ocr(await blob.arrayBuffer(), { width: W, height: H, strokes });
    if ('error' in r) throw new Error(r.error);
    return r.lines
      .filter((l: OcrLine) => l.text.trim())
      .map((l: OcrLine) => ({
        text: l.text.trim(),
        alternatives: (l.alternatives ?? []).map((a) => a.trim()).filter((a) => a && a !== l.text.trim()),
        x: box.minX + (l.box[0] * W - pad) / k,
        y: box.minY + (l.box[1] * H - pad) / k,
        w: (l.box[2] * W) / k,
        h: (l.box[3] * H) / k,
        confidence: l.confidence ?? 1,
      }));
  }

  /** Called after a conversion with the new text shapes and their other possible readings. */
  onConverted: ((items: { id: string; text: string; alternatives: string[] }[]) => void) | null = null;

  async convertHandwriting(): Promise<void> {
    if (this.ui.converting) return;
    const inks = this.inkForConversion();
    if (!inks.length) {
      this.onToast?.('Write something first (or select handwriting), then convert.');
      return;
    }
    this.emitUi({ converting: true });
    let lines: Awaited<ReturnType<Board['recognizeInk']>> = [];
    try {
      lines = await this.recognizeInk(inks);
    } catch (err) {
      this.onToast?.(`Could not read the handwriting: ${(err as Error).message}`);
      return;
    } finally {
      this.emitUi({ converting: false });
    }
    if (this.disposed) return;
    if (!lines.length) {
      this.onToast?.('Could not read that. Try writing a little larger and clearer.');
      return;
    }
    // The ink may have been erased or undone while reading: only replace what is still there.
    const alive = inks.filter((s) => this.store.get(s.id) === s);
    if (!alive.length) return;
    this.cancelPendingWriting();
    this.replaceInkWithText(alive, lines, true);
    this.recentInk = [];
    this.onToast?.(`Converted: “${lines.map((l) => l.text).join(' ')}”  (⌘Z to undo)`);
  }

  /** Swaps a converted line for one of its other readings. */
  replaceText(id: string, text: string): void {
    const s = this.store.get(id);
    if (s?.type === 'text' && s.text !== text) this.store.apply([{ t: 'replace', shape: { ...s, text } }]);
  }

  // ───────────────────────────── PDF import ─────────────────────────────

  /** Lays PDF pages out below the board's content, each page on its own slide if asked. */
  placePdfPages(name: string, pages: { asset: string; pointWidth: number; pointHeight: number }[], asSlides: boolean): void {
    if (!pages.length) return;
    const content = this.contentBounds();
    const vp = this.viewport();
    const W = 1200;
    const x = content ? (content.minX + content.maxX) / 2 - W / 2 : (vp.minX + vp.maxX) / 2 - W / 2;
    let y = content ? content.maxY + 300 : vp.minY + 80;
    const gap = 140;
    const images: Shape[] = [];
    const frames: FrameShape[] = [];
    pages.forEach((p, i) => {
      const h = (W * p.pointHeight) / p.pointWidth;
      images.push({ id: newId(), type: 'image', x: round2(x), y: round2(y), w: W, h: round2(h), asset: p.asset, label: `${name} — page ${i + 1}` });
      if (asSlides) frames.push({ id: newId(), type: 'frame', x: round2(x), y: round2(y), w: W, h: round2(h), name: `${name} p.${i + 1}`, notes: '' });
      y += h + gap;
    });
    const at = this.slideInsertIndex();
    const ops: Op[] = frames.map((f, i) => ({ t: 'add' as const, shape: f, index: at + i }));
    const n = this.store.size + frames.length;
    images.forEach((s, i) => ops.push({ t: 'add', shape: s, index: n + i }));
    this.store.apply(ops);
    const first = images[0] as { x: number; y: number; w: number; h: number };
    this.animateTo(this.camForBox({ minX: first.x, minY: first.y, maxX: first.x + first.w, maxY: first.y + first.h }, 40, 2), 450);
  }

  /** Where the pen/mouse is now (world), if it is over the board. Paste goes here. */
  hoverPoint(): Pt | undefined {
    return this.hover ? { ...this.hover } : undefined;
  }

  /** Forces a full redraw (e.g. after fonts load). */
  refresh(): void {
    clearMeasureCache();
    this.sceneDirty = this.overlayDirty = true;
  }

  /** For tests: where typed text would go for these strokes and readings (no change to the board). */
  debugFit(inks: InkShape[], lines: ReadLine[]): { text: string; x: number; y: number; fontSize: number }[] {
    return this.layoutText(inks, lines).map((t) => ({ text: t.text, x: t.x, y: t.y, fontSize: t.fontSize }));
  }

  /** For tests: the area the letters of a text shape cover. */
  glyphBoxOf(id: string): Box | null {
    const s = this.store.get(id);
    return s?.type === 'text' ? glyphBox(s) : null;
  }

  /** For tests and diagnostics. */
  debugInfo() {
    return {
      shapes: this.store.size,
      cam: { ...this.cam },
      tool: this.ui.tool,
      selection: this.selection.size,
      presenting: this.ui.presenting,
      presentBox: this.presentBox,
      overlayFrames: this.overlayFrames,
      mirror: this.mirrorBox(),
    };
  }

  /** Distance helper used by tests of eraser accuracy. */
  static segDist = distToSegment;
  get width(): number {
    return this.w;
  }
  get height(): number {
    return this.h;
  }
  measure = measureText;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Box around a stroke's points (without the line width). */
function pointsBox(points: number[]): Box {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    if (points[i] < minX) minX = points[i];
    if (points[i] > maxX) maxX = points[i];
    if (points[i + 1] < minY) minY = points[i + 1];
    if (points[i + 1] > maxY) maxY = points[i + 1];
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Evens out hand shake for reading: resamples the stroke to even spacing, then averages each point
 * with its neighbours. Corners and the overall shape stay; tiny wiggles go. Returns x, y pairs.
 */
export function smoothForReading(points: number[], spacing: number): number[] {
  const pts: [number, number][] = [];
  for (let i = 0; i < points.length; i += 3) pts.push([points[i], points[i + 1]]);
  if (pts.length < 3 || spacing <= 0) return pts.flat();
  const even: [number, number][] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1],
      [bx, by] = pts[i];
    const len = Math.hypot(bx - ax, by - ay);
    let t = spacing - carry;
    while (t <= len) {
      even.push([ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len]);
      t += spacing;
    }
    carry = len - (t - spacing);
  }
  even.push(pts[pts.length - 1]);
  if (even.length < 5) return even.flat();
  const out: number[] = [];
  for (let i = 0; i < even.length; i++) {
    if (i < 2 || i > even.length - 3) {
      out.push(even[i][0], even[i][1]);
      continue;
    }
    let sx = 0,
      sy = 0;
    for (let j = -2; j <= 2; j++) {
      sx += even[i + j][0];
      sy += even[i + j][1];
    }
    out.push(sx / 5, sy / 5);
  }
  return out;
}
const round3 = (v: number) => Math.round(v * 1000) / 1000;

