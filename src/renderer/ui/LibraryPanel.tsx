// The Ship Real AI library: your book's images and labelled placeholder slots.
// It lives only in the presenter window, so it never appears in the Stage window your audience sees.
import { useEffect, useMemo, useState } from 'react';
import type { LibraryData, LibraryItem } from '../../shared/api';
import { Icon } from './Icon';

export function LibraryPanel({ onInsert, showToast }: { onInsert: (id: string, label: string) => void; showToast: (m: string) => void }) {
  const [data, setData] = useState<LibraryData>({ schema: 1, items: [] });
  const [q, setQ] = useState('');
  const [chapter, setChapter] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    void window.tkb.library.get().then(setData);
  }, []);

  const run = async (p: Promise<LibraryData>) => {
    try {
      setData(await p);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const chapters = useMemo(() => [...new Set(data.items.map((i) => i.chapter).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [data]);
  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.items
      .filter((i) => !chapter || i.chapter === chapter)
      .filter((i) => !s || `${i.title} ${i.chapter} ${i.tags.join(' ')}`.toLowerCase().includes(s))
      .sort((a, b) => a.chapter.localeCompare(b.chapter, undefined, { numeric: true }) || a.title.localeCompare(b.title, undefined, { numeric: true }));
  }, [data, q, chapter]);

  const fillFromDrop = async (it: LibraryItem, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith('image/'));
    if (f) await run(window.tkb.library.fill(it.id, await f.arrayBuffer(), f.type));
  };

  return (
    <div className="lib-body">
      <div className="lib-tools">
        <input className="input" placeholder="Search images…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={chapter} onChange={(e) => setChapter(e.target.value)} aria-label="Chapter">
          <option value="">All chapters</option>
          {chapters.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
      <div className="lib-actions">
        <button className="btn small" onClick={() => void run(window.tkb.library.importFiles())}>
          <Icon name="plus" size={16} /> Add images
        </button>
        <button className="btn small" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> Placeholder
        </button>
        <button className="btn small ghost" title="Open the library folder in Finder" onClick={() => void window.tkb.library.reveal()}>
          <Icon name="folder" size={16} />
        </button>
      </div>
      {adding && (
        <LabelForm
          initial={{ title: '', chapter: chapter }}
          submitLabel="Add placeholder"
          onCancel={() => setAdding(false)}
          onSubmit={(title, ch) => {
            setAdding(false);
            void run(window.tkb.library.addPlaceholder(title, ch));
          }}
        />
      )}
      <div className="lib-grid">
        {items.length === 0 && (
          <p className="lib-empty">
            {data.items.length === 0 ? 'No images yet. Add your book images, or add labelled placeholders to fill in later.' : 'Nothing matches your search.'}
          </p>
        )}
        {items.map((it) =>
          editing === it.id ? (
            <LabelForm
              key={it.id}
              initial={{ title: it.title, chapter: it.chapter }}
              submitLabel="Save"
              onCancel={() => setEditing(null)}
              onSubmit={(title, ch) => {
                setEditing(null);
                void run(window.tkb.library.update(it.id, { title, chapter: ch }));
              }}
              onDelete={() => {
                if (confirm(`Remove “${it.title}” from the library? The image file stays in the library folder.`)) {
                  setEditing(null);
                  void run(window.tkb.library.remove(it.id));
                }
              }}
            />
          ) : (
            <div
              key={it.id}
              className={`lib-item${it.file ? '' : ' placeholder'}`}
              draggable={!!it.file}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-tkb-library', it.id);
                e.dataTransfer.setData('application/x-tkb-label', it.title);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onDragOver={(e) => {
                if (!it.file) e.preventDefault();
              }}
              onDrop={(e) => void fillFromDrop(it, e)}
              onClick={() => (it.file ? onInsert(it.id, it.title) : void run(window.tkb.library.fill(it.id, null, null)))}
              title={it.file ? 'Click or drag onto the board' : 'Empty slot: click or drop an image here'}
            >
              {it.file ? (
                <img src={`tkb://library/${it.file}`} alt={it.title} loading="lazy" draggable={false} />
              ) : (
                <div className="lib-slot">
                  <Icon name="image" size={22} />
                  <span>Add image</span>
                </div>
              )}
              <div className="lib-caption">
                <span className="lib-name">{it.title}</span>
                {it.chapter && <span className="lib-ch">{it.chapter}</span>}
              </div>
              <button
                className="lib-edit"
                title="Edit label"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditing(it.id);
                }}
              >
                <Icon name="edit" size={14} />
              </button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function LabelForm(props: {
  initial: { title: string; chapter: string };
  submitLabel: string;
  onSubmit: (title: string, chapter: string) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [title, setTitle] = useState(props.initial.title);
  const [chapter, setChapter] = useState(props.initial.chapter);
  return (
    <form
      className="lib-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) props.onSubmit(title, chapter);
      }}
    >
      <input className="input" autoFocus placeholder="Label, e.g. Figure 4.2 Attention heatmap" value={title} onChange={(e) => setTitle(e.target.value)} />
      <input className="input" placeholder="Chapter, e.g. Ch 4" value={chapter} onChange={(e) => setChapter(e.target.value)} />
      <div className="row">
        <button className="btn small primary" type="submit" disabled={!title.trim()}>
          {props.submitLabel}
        </button>
        <button className="btn small ghost" type="button" onClick={props.onCancel}>
          Cancel
        </button>
        {props.onDelete && (
          <button className="btn small ghost danger" type="button" onClick={props.onDelete}>
            <Icon name="trash" size={14} />
          </button>
        )}
      </div>
    </form>
  );
}
