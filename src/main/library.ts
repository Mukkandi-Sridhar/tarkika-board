// The Ship Real AI asset library: a folder of images plus library.json. Pure Node, unit-tested.
// Placeholders are items with file === null: labelled empty slots you fill in later.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type { LibraryData, LibraryItem } from '../shared/api';
import { atomicWrite, readJson, mimeToExt } from './storage';

const FILE_RE = /^[a-z0-9-]{1,80}\.(png|jpg|jpeg|gif|webp|svg)$/;

export class Library {
  readonly imagesDir: string;
  readonly indexFile: string;

  constructor(readonly dir: string) {
    this.imagesDir = path.join(dir, 'images');
    this.indexFile = path.join(dir, 'library.json');
    fs.mkdirSync(this.imagesDir, { recursive: true });
  }

  read(): LibraryData {
    if (!fs.existsSync(this.indexFile)) return { schema: 1, items: [] };
    try {
      const raw = readJson(this.indexFile) as Partial<LibraryData>;
      const items = (Array.isArray(raw.items) ? raw.items.filter(validItem) : []).map((i) => ({
        id: i.id,
        title: i.title,
        chapter: typeof i.chapter === 'string' ? i.chapter : '',
        tags: Array.isArray(i.tags) ? i.tags.filter((t): t is string => typeof t === 'string') : [],
        file: i.file,
        createdAt: typeof i.createdAt === 'number' ? i.createdAt : 0,
      }));
      return { schema: 1, items };
    } catch {
      // Keep the damaged index aside and rebuild from the images that exist, so no image is ever lost.
      fs.copyFileSync(this.indexFile, `${this.indexFile}.damaged-${Date.now()}`);
      const items: LibraryItem[] = fs
        .readdirSync(this.imagesDir)
        .filter((f) => FILE_RE.test(f))
        .map((f) => ({ id: newItemId(), title: f.replace(/\.[^.]+$/, ''), chapter: '', tags: [], file: f, createdAt: Date.now() }));
      const data = { schema: 1, items };
      this.write(data);
      return data;
    }
  }

  write(data: LibraryData): void {
    atomicWrite(this.indexFile, JSON.stringify(data, null, 2));
  }

  /** Copies image files into the library. Titles come from the file names. */
  importFiles(files: string[], chapter = ''): LibraryData {
    const data = this.read();
    for (const src of files) {
      const ext = path.extname(src).slice(1).toLowerCase();
      if (!['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) continue;
      const bytes = fs.readFileSync(src);
      const file = this.storeBytes(bytes, ext);
      const title = path.basename(src, path.extname(src)).replace(/[_-]+/g, ' ').trim();
      data.items.push({ id: newItemId(), title, chapter, tags: [], file, createdAt: Date.now() });
    }
    this.write(data);
    return data;
  }

  addPlaceholder(title: string, chapter: string): LibraryData {
    const data = this.read();
    data.items.push({ id: newItemId(), title: title.trim() || 'New image', chapter: chapter.trim(), tags: [], file: null, createdAt: Date.now() });
    this.write(data);
    return data;
  }

  update(id: string, patch: Partial<Pick<LibraryItem, 'title' | 'chapter' | 'tags'>>): LibraryData {
    const data = this.read();
    const it = data.items.find((i) => i.id === id);
    if (!it) throw new Error('Library item not found');
    if (typeof patch.title === 'string') it.title = patch.title.trim() || it.title;
    if (typeof patch.chapter === 'string') it.chapter = patch.chapter.trim();
    if (Array.isArray(patch.tags)) it.tags = patch.tags.map((t) => String(t).trim()).filter(Boolean);
    this.write(data);
    return data;
  }

  /** Puts an image into a placeholder slot (or replaces the image of an item). */
  fill(id: string, bytes: Uint8Array, mime: string): LibraryData {
    const ext = mimeToExt(mime);
    if (!ext) throw new Error(`Unsupported image type: ${mime}`);
    const data = this.read();
    const it = data.items.find((i) => i.id === id);
    if (!it) throw new Error('Library item not found');
    it.file = this.storeBytes(bytes, ext);
    this.write(data);
    return data;
  }

  /** Removes an item from the index. Its image file stays in the folder (never destroy your book images). */
  remove(id: string): LibraryData {
    const data = this.read();
    data.items = data.items.filter((i) => i.id !== id);
    this.write(data);
    return data;
  }

  imagePath(file: string): string | null {
    return FILE_RE.test(file) ? path.join(this.imagesDir, file) : null;
  }

  private storeBytes(bytes: Uint8Array, ext: string): string {
    const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32);
    const file = `${hash}.${ext === 'jpeg' ? 'jpg' : ext}`;
    const dest = path.join(this.imagesDir, file);
    if (!fs.existsSync(dest)) atomicWrite(dest, bytes);
    return file;
  }
}

function newItemId(): string {
  return crypto.randomBytes(8).toString('hex');
}

function validItem(i: unknown): i is LibraryItem {
  if (!i || typeof i !== 'object') return false;
  const o = i as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.title === 'string' && (o.file === null || (typeof o.file === 'string' && FILE_RE.test(o.file)));
}
