import { useEffect, useState } from 'react';
import type { BoardMeta } from '../../shared/model';
import type { Board } from '../engine/board';
import { Icon } from './Icon';

export function BoardsDialog({ current, onOpen, onNew, onClose, board }: { current: string; onOpen: (id: string) => void; onNew: () => void; onClose: () => void; board: Board }) {
  const [list, setList] = useState<BoardMeta[] | null>(null);
  const refresh = async () => {
    await board.saveNow();
    setList(await window.tkb.boards.list());
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Boards">
        <div className="modal-head">
          <h2>Boards</h2>
          <button className="btn ghost" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <button className="btn primary" onClick={onNew}>
          <Icon name="plus" size={16} /> New board
        </button>
        <ul className="board-list">
          {list?.map((b) => (
            <li key={b.id} className={b.id === current ? 'current' : ''}>
              <button className="board-open" onClick={() => onOpen(b.id)}>
                <span className="board-name">{b.title}</span>
                <span className="board-meta">
                  {b.updatedAt ? new Date(b.updatedAt).toLocaleString() : ''} · {b.shapeCount} items
                </span>
              </button>
              {b.id !== current && (
                <button
                  className="btn ghost danger"
                  title="Delete board"
                  onClick={async () => {
                    if (!confirm(`Delete “${b.title}”? It is moved to Backups/Deleted in your data folder, so you can still recover it.`)) return;
                    await window.tkb.boards.remove(b.id);
                    void refresh();
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
