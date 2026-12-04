// Right-hand panel: Library (your book images), Diagrams (ready-made AI diagrams) and Slides.
// It lives only in the presenter window, never in the Stage window your audience sees.
import { useEffect, useMemo, useState } from 'react';
import type { Board, UiState } from '../engine/board';
import { DIAGRAMS } from '../engine/diagrams';
import { BOARD_COLORS, boundsOf, drawShape } from '../engine/render';
import { type Box, boxUnion } from '../engine/geometry';
import { LibraryPanel } from './LibraryPanel';
import { Icon } from './Icon';
import { k } from './platform';

export type PanelTab = 'library' | 'diagrams' | 'slides';

export function SidePanel(props: {
  board: Board;
  ui: UiState;
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  onInsertLibrary: (id: string, label: string) => void;
  onClose: () => void;
  showToast: (m: string) => void;
}) {
  const { tab, setTab } = props;
  return (
    <aside className="library" aria-label="Side panel">
      <div className="panel-tabs">
        {(
          [
            ['library', 'Library'],
            ['diagrams', 'Diagrams'],
            ['slides', 'Slides'],
          ] as [PanelTab, string][]
        ).map(([id, label]) => (
          <button key={id} className={`panel-tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button className="btn ghost" title={k("Hide panel (⌥⌘L)")} onClick={props.onClose}>
          <Icon name="eyeoff" size={18} />
        </button>
      </div>
      {tab === 'library' && <LibraryPanel onInsert={props.onInsertLibrary} showToast={props.showToast} />}
      {tab === 'diagrams' && <DiagramsPanel board={props.board} theme={props.ui.theme} />}
      {tab === 'slides' && <SlidesPanel board={props.board} ui={props.ui} />}
      <p className="lib-privacy">Only you see this panel. Share the Stage window in meetings.</p>
    </aside>
  );
}

function DiagramsPanel({ board, theme }: { board: Board; theme: 'dark' | 'light' }) {
  // Preview pictures of every diagram, drawn from the same shapes that get inserted.
  const previews = useMemo(() => {
    const out: Record<string, string> = {};
    for (const d of DIAGRAMS) {
      const shapes = d.build(theme);
      let b: Box | null = null;
      for (const s of shapes) b = boxUnion(b, boundsOf(s));
      if (!b) continue;
      const W = 260,
        H = 170,
        pad = 12;
      const k = Math.min((W - pad * 2) / (b.maxX - b.minX), (H - pad * 2) / (b.maxY - b.minY));
      const c = document.createElement('canvas');
      c.width = W * 2;
      c.height = H * 2;
      const ctx = c.getContext('2d')!;
      ctx.scale(2, 2);
      ctx.fillStyle = BOARD_COLORS[theme].bg;
      ctx.fillRect(0, 0, W, H);
      const ox = (W - (b.maxX - b.minX) * k) / 2 - b.minX * k,
        oy = (H - (b.maxY - b.minY) * k) / 2 - b.minY * k;
      ctx.setTransform(2 * k, 0, 0, 2 * k, 2 * ox, 2 * oy);
      for (const s of shapes) drawShape(ctx, s, () => null, theme);
      out[d.id] = c.toDataURL('image/png');
    }
    return out;
  }, [theme]);

  return (
    <div className="diagram-list">
      <p className="muted small-note">Click to add. Every part stays editable, and arrows stay attached when you move boxes.</p>
      {DIAGRAMS.map((d) => (
        <button
          key={d.id}
          className="diagram-card"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('application/x-tkb-diagram', d.id);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onClick={() => board.insertDiagram(d.id)}
        >
          {previews[d.id] && <img src={previews[d.id]} alt="" draggable={false} />}
          <span className="diagram-name">{d.name}</span>
          <span className="diagram-desc">{d.description}</span>
        </button>
      ))}
    </div>
  );
}

function SlidesPanel({ board, ui }: { board: Board; ui: UiState }) {
  const [version, setVersion] = useState(board.store.version);
  const [selected, setSelected] = useState<string | null>(null);
  // Refresh thumbnails shortly after changes (not on every pen movement).
  useEffect(() => {
    let t = 0;
    const off = board.store.subscribe(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setVersion(board.store.version), 400);
    });
    return () => {
      off();
      window.clearTimeout(t);
    };
  }, [board]);

  const slides = board.slides();
  const thumbs = useMemo(() => Object.fromEntries(slides.map((f) => [f.id, board.renderThumb(f, 240, 135)])), [version, ui.theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = slides.find((f) => f.id === selected) ?? null;

  return (
    <div className="slides-panel">
      <div className="lib-actions">
        <button className="btn small" onClick={() => setSelected(board.addSlide().id)} title="Adds a 16:9 slide around what you see (Shift+S)">
          <Icon name="plus" size={16} /> Add slide
        </button>
        <button className="btn small primary" disabled={!slides.length} onClick={() => board.startPresenting(Math.max(0, slides.findIndex((f) => f.id === selected)))} title={k("Present (⌘↩)")}>
          <Icon name="stage" size={16} /> Present
        </button>
        <button className="btn small ghost" onClick={() => void window.tkb.native.importPdf(null).then((r) => r && 'pages' in r && board.placePdfPages(r.name, r.pages, true))} title={k("Import a PDF as slides (⇧⌘I)")}>
          PDF
        </button>
      </div>
      {!slides.length && <p className="lib-empty">No slides yet. A slide is an area of the board you present one at a time. Add one, or import a PDF.</p>}
      <ol className="slide-list">
        {slides.map((f, i) => (
          <li key={f.id} className={`${selected === f.id ? 'selected' : ''}${ui.presenting === i ? ' live' : ''}`}>
            <button
              className="slide-thumb"
              onClick={() => {
                setSelected(f.id);
                if (ui.presenting !== null) {
                  board.presentSlide(i);
                } else board.goToSlide(i);
              }}
              onDoubleClick={() => board.startPresenting(i)}
            >
              <span className="slide-num">{i + 1}</span>
              <img src={thumbs[f.id]} alt="" draggable={false} />
            </button>
            <div className="slide-meta">
              <span className="slide-name">{f.name}</span>
              <span className="slide-actions">
                <button className="btn ghost tiny" title="Move up" disabled={i === 0} onClick={() => board.moveSlide(f.id, -1)}>
                  ↑
                </button>
                <button className="btn ghost tiny" title="Move down" disabled={i === slides.length - 1} onClick={() => board.moveSlide(f.id, 1)}>
                  ↓
                </button>
              </span>
            </div>
          </li>
        ))}
      </ol>
      {current && (
        <div className="slide-edit" key={current.id}>
          <input className="input" defaultValue={current.name} onBlur={(e) => board.updateSlide(current.id, { name: e.target.value.trim() || current.name })} aria-label="Slide name" />
          <textarea className="input notes" defaultValue={current.notes} placeholder="Speaker notes (only you see these while presenting)" onBlur={(e) => board.updateSlide(current.id, { notes: e.target.value })} />
          <button
            className="btn small ghost danger"
            onClick={() => {
              if (confirm(`Remove “${current.name}”? Only the slide outline is removed; the drawings stay on the board.`)) {
                board.deleteSlide(current.id);
                setSelected(null);
              }
            }}
          >
            Remove slide
          </button>
        </div>
      )}
    </div>
  );
}

/** Shown in the presenter window while presenting: timer, next slide and notes. The audience never sees it. */
export function PresenterView({ board, ui }: { board: Board; ui: UiState }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  if (ui.presenting === null) return null;
  const slides = board.slides();
  const cur = slides[ui.presenting];
  const next = slides[ui.presenting + 1];
  const secs = Math.floor((now - ui.presentStartedAt) / 1000);
  const time = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  return (
    <div className="presenter-view" onPointerDown={(e) => e.stopPropagation()}>
      <div className="pv-row">
        <span className="pv-live">● Presenting</span>
        <span className="pv-count">
          {ui.presenting + 1} / {slides.length}
        </span>
        <span className="pv-time">{time}</span>
      </div>
      {cur?.notes && <div className="pv-notes">{cur.notes}</div>}
      {next ? (
        <div className="pv-next">
          <span className="muted">Next: {next.name}</span>
          <img src={board.renderThumb(next, 220, 124)} alt="" />
        </div>
      ) : (
        <div className="pv-next muted">Last slide</div>
      )}
      <div className="row">
        <button className="btn small" disabled={ui.presenting === 0} onClick={() => board.stepSlide(-1)}>
          ← Prev
        </button>
        <button className="btn small" disabled={!next} onClick={() => board.stepSlide(1)}>
          Next →
        </button>
        <button className="btn small ghost danger" onClick={() => board.stopPresenting()}>
          End (Esc)
        </button>
      </div>
    </div>
  );
}
