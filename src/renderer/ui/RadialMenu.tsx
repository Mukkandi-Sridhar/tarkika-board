// Quick menu that opens right at the pen (click the pen's side button without dragging).
// Colours on the outer ring, tools on the inner ring, sizes below: no trip to a toolbar.
import { useEffect } from 'react';
import { PALETTE, type Board, type Tool, type UiState } from '../engine/board';
import { Icon, type IconName } from './Icon';

const RING_TOOLS: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'pen', icon: 'pen', label: 'Pen' },
  { tool: 'highlighter', icon: 'highlighter', label: 'Highlighter' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser' },
  { tool: 'laser', icon: 'laser', label: 'Laser' },
  { tool: 'select', icon: 'select', label: 'Select' },
  { tool: 'text', icon: 'text', label: 'Text' },
];
const SIZES = [2, 4, 8, 16];

export function RadialMenu({ board, ui, x, y, onClose }: { board: Board; ui: UiState; x: number; y: number; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // Keep the whole menu on screen.
  const R = 112;
  const cx = Math.min(Math.max(x, R + 12), board.width - R - 12);
  const cy = Math.min(Math.max(y, R + 12), board.height - R - 60);

  const pick = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <div className="radial-backdrop" onPointerDown={onClose} onContextMenu={(e) => e.preventDefault()}>
      <div className="radial" style={{ left: cx, top: cy }} onPointerDown={(e) => e.stopPropagation()}>
        <div className="radial-ring" />
        {PALETTE.map((c, i) => {
          const a = (i / PALETTE.length) * Math.PI * 2 - Math.PI / 2;
          return (
            <button
              key={c}
              className={`radial-color${ui.color === c ? ' active' : ''}`}
              style={{ left: Math.cos(a) * 92, top: Math.sin(a) * 92, background: c }}
              onClick={pick(() => board.setColor(c))}
              title={c}
            />
          );
        })}
        {RING_TOOLS.map((t, i) => {
          const a = (i / RING_TOOLS.length) * Math.PI * 2 - Math.PI / 2;
          return (
            <button
              key={t.tool}
              className={`radial-tool${ui.tool === t.tool ? ' active' : ''}`}
              style={{ left: Math.cos(a) * 48, top: Math.sin(a) * 48 }}
              onClick={pick(() => (t.tool === 'highlighter' ? board.setHighlighter(true) : t.tool === 'pen' ? board.setHighlighter(false) : board.setTool(t.tool)))}
              title={t.label}
            >
              <Icon name={t.icon} size={18} />
            </button>
          );
        })}
        <div className="radial-center" style={{ background: ui.color }} />
        <div className="radial-sizes">
          {SIZES.map((s) => (
            <button key={s} className={`radial-size${Math.abs(ui.size - s) < 0.5 ? ' active' : ''}`} onClick={pick(() => board.setSize(s))} title={`Size ${s}`}>
              <span style={{ width: s + 2, height: s + 2, background: ui.color }} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
