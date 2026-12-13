// Crash-safe file storage. Pure Node (no Electron), so it is unit-tested directly.
//
// Layout of the data folder (default: ~/Documents/Tarkika Board):
//   Boards/<id>.json         one file per board (plain JSON, readable without the app)
//   Assets/<sha256>.<ext>    every image used on any board, named by content hash (never duplicated)
//   Library/library.json     the Ship Real AI library index
//   Library/images/...       library images
//   Backups/<YYYY-MM-DD>/    one copy of each changed board per day, last 30 days kept
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { type BoardDoc, type BoardMeta, emptyBoard, migrateBoard } from '../shared/model';

export const BACKUP_DAYS = 30;
const ID_RE = /^[a-z0-9]{6,40}$/;

export function assertId(id: string): void {
  if (!ID_RE.test(id)) throw new Error(`Invalid id: ${id}`);
}

/** Writes a file so that a crash or power cut leaves either the old or the new file, never a broken one. */
export function atomicWrite(file: string, data: string | Uint8Array): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  renameRetrying(tmp, file);
}

/**
 * On Windows, antivirus and the search indexer briefly hold files open, and replacing one then fails with
 * EPERM/EBUSY/EACCES for a moment. Retry for up to about a second before giving up (and tidy the temp file).
 */
export function renameRetrying(from: string, to: string, tries = 12, rename: (a: string, b: string) => void = fs.renameSync): void {
  for (let i = 0; ; i++) {
    try {
      rename(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (i >= tries - 1 || !(code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
        fs.rmSync(from, { force: true });
        throw err;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 + i * 10);
    }
  }
}

export function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function dayStamp(t = Date.now()): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export class Storage {
  readonly boardsDir: string;
  readonly assetsDir: string;
  readonly backupsDir: string;
  readonly libraryDir: string;

  constructor(readonly root: string) {
    this.boardsDir = path.join(root, 'Boards');
    this.assetsDir = path.join(root, 'Assets');
    this.backupsDir = path.join(root, 'Backups');
    this.libraryDir = path.join(root, 'Library');
    for (const d of [this.boardsDir, this.assetsDir, this.backupsDir, this.libraryDir]) fs.mkdirSync(d, { recursive: true });
    this.cleanTempFiles();
  }

  boardFile(id: string): string {
    assertId(id);
    return path.join(this.boardsDir, `${id}.json`);
  }

  /** Removes half-written temp files left by a crash. */
  private cleanTempFiles(): void {
    for (const f of fs.readdirSync(this.boardsDir)) if (f.endsWith('.tmp')) fs.rmSync(path.join(this.boardsDir, f), { force: true });
  }

  listBoards(): BoardMeta[] {
    const out: BoardMeta[] = [];
    for (const f of fs.readdirSync(this.boardsDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const { doc } = migrateBoard(readJson(path.join(this.boardsDir, f)));
        out.push({ id: doc.id, title: doc.title, updatedAt: doc.updatedAt, shapeCount: doc.shapes.length });
      } catch {
        // A damaged board is skipped in the list; loadBoard() will recover it from a backup when opened.
        const id = f.slice(0, -5);
        if (ID_RE.test(id)) out.push({ id, title: `${id} (needs recovery)`, updatedAt: 0, shapeCount: 0 });
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  createBoard(id: string, title: string): BoardDoc {
    const doc = emptyBoard(id, title);
    this.saveBoard(doc);
    return doc;
  }

  /** Loads a board. If the file is damaged, keeps it aside and restores the newest good backup. */
  loadBoard(id: string): { doc: BoardDoc; recovered: string | null } {
    const file = this.boardFile(id);
    try {
      const m = migrateBoard(readJson(file));
      return { doc: m.doc, recovered: m.repaired ? `Brought back ${m.repaired} item(s) that had ended up far off the board (they are now just to the right of your other work).` : null };
    } catch (err) {
      if (!fs.existsSync(file)) throw new Error(`Board ${id} not found`);
      const aside = `${file}.damaged-${Date.now()}`;
      fs.copyFileSync(file, aside);
      for (const day of this.backupDays()) {
        const b = path.join(this.backupsDir, day, `${id}.json`);
        if (!fs.existsSync(b)) continue;
        try {
          const { doc } = migrateBoard(readJson(b));
          atomicWrite(file, JSON.stringify(doc));
          return { doc, recovered: `Restored from the backup of ${day}. The damaged file was kept as ${path.basename(aside)}.` };
        } catch {
          /* try an older backup */
        }
      }
      throw new Error(`Board ${id} is damaged and no good backup exists (${(err as Error).message}). The file was kept as ${path.basename(aside)}.`);
    }
  }

  saveBoard(doc: BoardDoc): void {
    const file = this.boardFile(doc.id);
    // Validate before writing: never write something we could not read back.
    const { doc: clean } = migrateBoard(JSON.parse(JSON.stringify(doc)));
    this.backupOncePerDay(doc.id, file);
    atomicWrite(file, JSON.stringify(clean));
  }

  /** Before the first save of each day, copies yesterday's version into Backups/<today>/. */
  private backupOncePerDay(id: string, file: string): void {
    if (!fs.existsSync(file)) return;
    const dir = path.join(this.backupsDir, dayStamp());
    const dest = path.join(dir, `${id}.json`);
    if (fs.existsSync(dest)) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(file, dest);
    this.pruneBackups();
  }

  backupDays(): string[] {
    return fs
      .readdirSync(this.backupsDir)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .reverse();
  }

  pruneBackups(now = Date.now()): void {
    const cutoff = dayStamp(now - BACKUP_DAYS * 86400_000);
    for (const d of this.backupDays()) if (d < cutoff) fs.rmSync(path.join(this.backupsDir, d), { recursive: true, force: true });
  }

  /** Moves a board into Backups/Deleted so a deletion can always be undone by hand. */
  removeBoard(id: string): void {
    const file = this.boardFile(id);
    if (!fs.existsSync(file)) return;
    const dir = path.join(this.backupsDir, 'Deleted');
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(file, path.join(dir, `${id}-${Date.now()}.json`));
  }

  /** Stores image bytes by content hash. Same image twice = one file. */
  putAsset(bytes: Uint8Array, mime: string): string {
    const ext = mimeToExt(mime);
    if (!ext) throw new Error(`Unsupported image type: ${mime}`);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    const name = `${hash}.${ext}`;
    const file = path.join(this.assetsDir, name);
    if (!fs.existsSync(file)) atomicWrite(file, bytes);
    return name;
  }

  assetPath(name: string): string | null {
    if (!/^[a-f0-9]{64}\.(png|jpg|jpeg|gif|webp|svg)$/.test(name)) return null;
    return path.join(this.assetsDir, name);
  }
}

export function mimeToExt(mime: string): string | null {
  const m: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
  };
  return m[mime.toLowerCase()] ?? null;
}

export function extToMime(ext: string): string | null {
  const m: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
  return m[ext.toLowerCase().replace(/^\./, '')] ?? null;
}
