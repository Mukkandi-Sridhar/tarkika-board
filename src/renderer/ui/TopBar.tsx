import { useEffect, useState } from 'react';
import type { Board, UiState } from '../engine/board';
import { Icon } from './Icon';
import { k } from './platform';

export function TopBar(props: {
  board: Board;
  ui: UiState;
  stageOpen: boolean;
  libraryOpen: boolean;
  onToggleLibrary: () => void;
  onOpenBoards: () => void;
  onOpenSettings: () => void;
  onExport: () => void;
}) {
  const { board, ui, stageOpen, libraryOpen } = props;
  const [title, setTitle] = useState(ui.title);
  useEffect(() => setTitle(ui.title), [ui.title]);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <img className="logo" src="./kik-mark-paper.svg" alt="Tarkika" />
        <button className="btn ghost" onClick={props.onOpenBoards} title={k("All boards (⌘O)")}>
          <Icon name="grid" size={18} />
        </button>
        <input
          className="title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => board.setTitle(title)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
          }}
          aria-label="Board title"
        />
        <span className={`save-dot ${ui.saveState}`} title={ui.saveState === 'saved' ? 'All changes saved' : ui.saveState === 'saving' ? 'Saving…' : 'Not saved — retrying'} />
      </div>
      <div className="topbar-center">
        <button className="btn ghost" disabled={!ui.canUndo} onClick={() => board.undo()} title={k("Undo (⌘Z)")}>
          <Icon name="undo" />
        </button>
        <button className="btn ghost" disabled={!ui.canRedo} onClick={() => board.redo()} title={k("Redo (⇧⌘Z)")}>
          <Icon name="redo" />
        </button>
        <span className="sep" />
        <button className="btn ghost" onClick={() => board.zoomBy(0.8)} title="Zoom out (−)">
          <Icon name="minus" />
        </button>
        <button className="btn ghost zoom" onClick={() => board.zoomReset()} title="Zoom 100% (0)">
          {Math.round(ui.zoom * 100)}%
        </button>
        <button className="btn ghost" onClick={() => board.zoomBy(1.25)} title="Zoom in (=)">
          <Icon name="plus" />
        </button>
        <button className="btn ghost" onClick={() => board.zoomFitToggle()} title="See whole board ↔ back (F)">
          <Icon name="fit" />
        </button>
        <button className="btn ghost" onClick={() => board.page(1)} title="Next clean page (N)">
          <Icon name="page" />
        </button>
      </div>
      <div className="topbar-right">
        <button className={`btn ghost${ui.spotlight ? ' on' : ''}`} onClick={() => board.toggleSpotlight()} title="Spotlight for the audience (S)">
          <Icon name="spotlight" />
        </button>
        <button
          className={`btn stage-btn${stageOpen ? ' live' : ''}`}
          onClick={() => (stageOpen ? void window.tkb.stage.close() : void window.tkb.stage.open())}
          title="The Stage window shows only the board. Share that window in your meeting."
        >
          <Icon name="stage" size={18} />
          {stageOpen ? 'Stage live' : 'Open Stage'}
        </button>
        <button className={`btn ghost${libraryOpen ? ' on' : ''}`} onClick={props.onToggleLibrary} title={k("Library (⌥⌘L)")}>
          <Icon name="book" />
        </button>
        <button className="btn ghost" onClick={props.onExport} title={k("Export PNG (⇧⌘E)")}>
          <Icon name="image" />
        </button>
        <button className="btn ghost" onClick={props.onOpenSettings} title="Settings">
          <Icon name="settings" />
        </button>
      </div>
    </header>
  );
}
