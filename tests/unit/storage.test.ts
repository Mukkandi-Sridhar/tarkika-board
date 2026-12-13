import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Storage, atomicWrite, dayStamp, renameRetrying } from '../../src/main/storage';
import { Library } from '../../src/main/library';
import { migrateBoard, SCHEMA_VERSION, type BoardDoc } from '../../src/shared/model';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-test-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

describe('storage', () => {
  it('creates, saves, lists and loads boards', () => {
    const st = new Storage(dir);
    const doc = st.createBoard('board01abc', 'Lesson 1');
    doc.shapes.push({ id: 's1', type: 'rect', x: 0, y: 0, w: 10, h: 10, color: '#fff', size: 2 });
    st.saveBoard(doc);
    expect(st.listBoards()).toMatchObject([{ id: 'board01abc', title: 'Lesson 1', shapeCount: 1 }]);
    expect(st.loadBoard('board01abc').doc.shapes).toHaveLength(1);
  });

  it('atomic write leaves no temp files and replaces content fully', () => {
    const f = path.join(dir, 'x.json');
    atomicWrite(f, 'one');
    atomicWrite(f, 'two');
    expect(fs.readFileSync(f, 'utf8')).toBe('two');
    expect(fs.readdirSync(dir)).toEqual(['x.json']);
  });

  it('cleans temp files left by a crash', () => {
    const st = new Storage(dir);
    fs.writeFileSync(path.join(st.boardsDir, 'board01abc.json.123.ab.tmp'), '{half');
    new Storage(dir);
    expect(fs.readdirSync(st.boardsDir)).toEqual([]);
  });

  it('recovers a damaged board from the newest backup and keeps the damaged file', () => {
    const st = new Storage(dir);
    const doc = st.createBoard('board01abc', 'Good');
    // Next save of the day copies the good version into today's backup.
    st.saveBoard({ ...doc, title: 'Good 2' });
    fs.writeFileSync(st.boardFile('board01abc'), '{ this is not json');
    const r = st.loadBoard('board01abc');
    expect(r.doc.title).toBe('Good');
    expect(r.recovered).toMatch(/Restored from the backup/);
    expect(fs.readdirSync(st.boardsDir).some((f) => f.includes('.damaged-'))).toBe(true);
  });

  it('refuses to load a board from a newer app version instead of damaging it', () => {
    expect(() => migrateBoard({ schema: SCHEMA_VERSION + 1, id: 'x', shapes: [] })).toThrow(/newer/);
  });

  it('drops only invalid shapes, keeps the rest', () => {
    const { doc, dropped } = migrateBoard({
      schema: 1,
      id: 'board01abc',
      shapes: [{ id: 'ok', type: 'rect', x: 0, y: 0, w: 1, h: 1, color: '#fff', size: 1 }, { id: 'bad', type: 'rect', x: 'nope' }, null],
    });
    expect(doc.shapes.map((s) => s.id)).toEqual(['ok']);
    expect(dropped).toBe(2);
  });

  it('never saves something it could not read back', () => {
    const st = new Storage(dir);
    expect(() => st.saveBoard({ id: '../escape' } as unknown as BoardDoc)).toThrow();
  });

  it('rejects path tricks in ids and asset names', () => {
    const st = new Storage(dir);
    expect(() => st.boardFile('../../etc/passwd')).toThrow();
    expect(st.assetPath('../secret.png')).toBeNull();
  });

  it('stores images once by content hash', () => {
    const st = new Storage(dir);
    const a = st.putAsset(PNG, 'image/png');
    const b = st.putAsset(PNG, 'image/png');
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}\.png$/);
    expect(fs.readdirSync(st.assetsDir)).toHaveLength(1);
    expect(() => st.putAsset(PNG, 'application/x-evil')).toThrow();
  });

  it('deleting a board moves it to Backups/Deleted', () => {
    const st = new Storage(dir);
    st.createBoard('board01abc', 'Bye');
    st.removeBoard('board01abc');
    expect(st.listBoards()).toEqual([]);
    expect(fs.readdirSync(path.join(st.backupsDir, 'Deleted'))).toHaveLength(1);
  });

  it('keeps 30 days of backups', () => {
    const st = new Storage(dir);
    const now = Date.now();
    const old = path.join(st.backupsDir, dayStamp(now - 40 * 86400_000));
    const recent = path.join(st.backupsDir, dayStamp(now - 3 * 86400_000));
    fs.mkdirSync(old);
    fs.mkdirSync(recent);
    st.pruneBackups(now);
    expect(fs.existsSync(old)).toBe(false);
    expect(fs.existsSync(recent)).toBe(true);
  });
});

describe('library', () => {
  it('adds placeholders and fills them with an image later', () => {
    const lib = new Library(path.join(dir, 'Library'));
    let d = lib.addPlaceholder('Figure 4.2 Attention heatmap', 'Ch 4');
    expect(d.items[0]).toMatchObject({ title: 'Figure 4.2 Attention heatmap', chapter: 'Ch 4', file: null });
    d = lib.fill(d.items[0].id, PNG, 'image/png');
    expect(d.items[0].file).toMatch(/\.png$/);
    expect(fs.existsSync(lib.imagePath(d.items[0].file!)!)).toBe(true);
  });

  it('imports files with titles from their names', () => {
    const src = path.join(dir, 'fig_3-1_neural-net.png');
    fs.writeFileSync(src, PNG);
    const lib = new Library(path.join(dir, 'Library'));
    const d = lib.importFiles([src, path.join(dir, 'notes.txt')], 'Ch 3');
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ title: 'fig 3 1 neural net', chapter: 'Ch 3' });
  });

  it('rebuilds a damaged index from the images on disk (no image is lost)', () => {
    const lib = new Library(path.join(dir, 'Library'));
    const d = lib.addPlaceholder('x', '');
    lib.fill(d.items[0].id, PNG, 'image/png');
    fs.writeFileSync(lib.indexFile, '{broken');
    const r = lib.read();
    expect(r.items).toHaveLength(1);
    expect(r.items[0].file).toMatch(/\.png$/);
  });

  it('removing an item keeps the image file', () => {
    const lib = new Library(path.join(dir, 'Library'));
    let d = lib.addPlaceholder('x', '');
    d = lib.fill(d.items[0].id, PNG, 'image/png');
    const file = d.items[0].file!;
    lib.remove(d.items[0].id);
    expect(fs.existsSync(lib.imagePath(file)!)).toBe(true);
  });
});

describe('saving while Windows briefly holds the file', () => {
  const busy = (code: string) => Object.assign(new Error(code), { code });

  it('retries a replace that fails for a moment (antivirus, search indexer) and then succeeds', () => {
    const from = path.join(dir, 'a.tmp'), to = path.join(dir, 'a.json');
    fs.writeFileSync(from, 'new');
    let calls = 0;
    renameRetrying(from, to, 12, (a, b) => {
      if (++calls <= 2) throw busy(calls === 1 ? 'EPERM' : 'EBUSY');
      fs.renameSync(a, b);
    });
    expect(calls).toBe(3);
    expect(fs.readFileSync(to, 'utf8')).toBe('new');
  });

  it('gives up after a while, leaves the old file alone and removes the temp file', () => {
    const from = path.join(dir, 'b.tmp'), to = path.join(dir, 'b.json');
    fs.writeFileSync(from, 'new');
    fs.writeFileSync(to, 'old');
    let calls = 0;
    expect(() => renameRetrying(from, to, 3, () => { calls++; throw busy('EACCES'); })).toThrow('EACCES');
    expect(calls).toBe(3);
    expect(fs.readFileSync(to, 'utf8')).toBe('old');
    expect(fs.existsSync(from)).toBe(false);
  });

  it('does not retry other errors', () => {
    const from = path.join(dir, 'c.tmp');
    fs.writeFileSync(from, 'x');
    let calls = 0;
    expect(() => renameRetrying(from, path.join(dir, 'c.json'), 12, () => { calls++; throw busy('ENOSPC'); })).toThrow('ENOSPC');
    expect(calls).toBe(1);
  });
});
