// The one bridge between the renderer and the main process (exposed by preload as window.tkb).
import type { BoardDoc, BoardMeta } from './model';

export interface LibraryItem {
  id: string;
  title: string;
  chapter: string;
  tags: string[];
  /** File name inside the Library/images folder, or null for an empty placeholder slot. */
  file: string | null;
  createdAt: number;
}

export interface LibraryData {
  schema: number;
  items: LibraryItem[];
}

export interface AssetInfo {
  name: string;
}

/** Messages sent from the presenter window to the audience (stage) window. */
export type StageMessage =
  | { kind: 'snapshot'; doc: BoardDoc }
  | { kind: 'ops'; ops: unknown[] }
  | { kind: 'view'; cx: number; cy: number; width: number; height: number; pxW: number; pxH: number }
  /** Live ink: only the points added since `from` are sent (from = 0 starts a new stroke). */
  | { kind: 'live'; stroke: { points: number[]; color: string; size: number; highlighter: boolean; simulated: boolean } | null; shape?: unknown; from?: number }
  | { kind: 'pointer'; at: { x: number; y: number } | null }
  | { kind: 'prefs'; pointer: boolean; watermark: boolean }
  | { kind: 'laser'; trails: { x: number; y: number; t: number }[][] }
  | { kind: 'meta'; theme: string; background: string }
  | { kind: 'spotlight'; on: boolean; x: number; y: number; r: number }
  | { kind: 'present'; box: { x: number; y: number; w: number; h: number } | null };

export interface OcrLine {
  text: string;
  confidence: number;
  /** Other likely readings, best first. */
  alternatives?: string[];
  /** Normalised [x, y, w, h], origin top-left. */
  box: [number, number, number, number];
}

export interface PdfImportResult {
  name: string;
  total: number;
  pages: { asset: string; pointWidth: number; pointHeight: number }[];
}

export interface SaveResult {
  ok: boolean;
  error?: string;
}

export interface TkbApi {
  platform: string;
  isStage: boolean;
  boards: {
    list(): Promise<BoardMeta[]>;
    load(id: string): Promise<{ doc: BoardDoc; recovered: string | null }>;
    create(title: string): Promise<BoardDoc>;
    save(doc: BoardDoc): Promise<SaveResult>;
    remove(id: string): Promise<boolean>;
    lastOpened(): Promise<string | null>;
  };
  assets: {
    put(bytes: ArrayBuffer, mime: string): Promise<AssetInfo>;
    readClipboardImage(): Promise<AssetInfo | null>;
    writeClipboardImage(asset: string): Promise<boolean>;
  };
  native: {
    /**
     * Reads handwriting, English, on this computer. macOS reads the PNG (Apple Vision); Windows reads the pen
     * strokes (Windows ink recogniser), given in the PNG's pixels, so the boxes come back in the same frame.
     */
    ocr(png: ArrayBuffer, ink?: { width: number; height: number; strokes: number[][] }): Promise<{ lines: OcrLine[] } | { error: string }>;
    /** Renders a PDF's pages to images (asks for a file when path is null). */
    importPdf(path: string | null): Promise<PdfImportResult | { error: string } | null>;
    /** The local path of a dropped file (needed for PDFs). */
    pathForFile(file: File): string;
  };
  library: {
    get(): Promise<LibraryData>;
    importFiles(): Promise<LibraryData>;
    addPlaceholder(title: string, chapter: string): Promise<LibraryData>;
    update(id: string, patch: Partial<Pick<LibraryItem, 'title' | 'chapter' | 'tags'>>): Promise<LibraryData>;
    fill(id: string, bytes: ArrayBuffer | null, mime: string | null): Promise<LibraryData>;
    remove(id: string): Promise<LibraryData>;
    toAsset(id: string): Promise<AssetInfo | null>;
    reveal(): Promise<void>;
  };
  settings: {
    get(): Promise<Record<string, unknown>>;
    set(values: Record<string, unknown>): Promise<void>;
  };
  stage: {
    open(): Promise<void>;
    close(): Promise<void>;
    isOpen(): Promise<boolean>;
    send(msg: StageMessage): void;
    onMessage(cb: (msg: StageMessage) => void): () => void;
    onRequestSnapshot(cb: () => void): () => void;
    onStateChange(cb: (open: boolean) => void): () => void;
    ready(): void;
  };
  app: {
    onBeforeQuit(cb: () => Promise<void> | void): void;
    dataFolder(): Promise<string>;
    revealData(): Promise<void>;
    exportPng(dataUrl: string, title: string): Promise<boolean>;
  };
}
