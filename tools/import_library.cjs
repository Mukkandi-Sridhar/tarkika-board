// Imports the extracted book figures (library-build/manifest.json) into the app's library, with labels.
// Safe to run again: items already in the library (same title) are skipped.
//   npm run build:electron && node tools/import_library.cjs library-build ["~/Documents/Tarkika Board"]
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { Library } = require('../dist-electron/main/library.js');

const buildDir = path.resolve(process.argv[2] || 'library-build');
const dataRoot = process.argv[3] || process.env.TKB_DATA_DIR || path.join(os.homedir(), 'Documents', 'Tarkika Board');
const manifest = JSON.parse(fs.readFileSync(path.join(buildDir, 'manifest.json'), 'utf8'));
const lib = new Library(path.join(dataRoot, 'Library'));

const existing = new Set(lib.read().items.map((i) => i.title));
let added = 0,
  placeholders = 0,
  skipped = 0;
for (const m of manifest) {
  if (existing.has(m.title)) {
    skipped++;
    continue;
  }
  const tags = ['Ship Real AI', `page ${m.page}`, m.caption].filter(Boolean);
  if (m.ok && m.file) {
    const before = new Set(lib.read().items.map((i) => i.id));
    const data = lib.importFiles([path.join(buildDir, 'figures', m.file)], m.chapter);
    const item = data.items.find((i) => !before.has(i.id));
    lib.update(item.id, { title: m.title, chapter: m.chapter, tags });
    added++;
  } else {
    // Could not crop automatically: a labelled empty slot to fill in by hand.
    const data = lib.addPlaceholder(m.title, m.chapter);
    lib.update(data.items[data.items.length - 1].id, { tags });
    placeholders++;
  }
}
console.log(`Library: ${added} images added, ${placeholders} placeholders, ${skipped} already there → ${lib.dir}`);
