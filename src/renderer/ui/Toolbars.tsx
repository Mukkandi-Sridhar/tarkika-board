import type { Board, Preset, Tool, UiState } from '../engine/board';
import { PALETTE } from '../engine/board';
import { CODE_LANGS, FONTS, type CodeLang, type FontId } from '../../shared/model';
import { Icon, type IconName } from './Icon';
import { k } from './platform';

const TOOLS: { tool: Tool; icon: IconName; label: string; key: string }[] = [
  { tool: 'pen', icon: 'pen', label: 'Pen', key: 'P' },
  { tool: 'highlighter', icon: 'highlighter', label: 'Highlighter', key: 'M' },
  { tool: 'eraser', icon: 'eraser', label: 'Eraser', key: 'E' },
  { tool: 'laser', icon: 'laser', label: 'Laser pointer', key: 'L' },
  { tool: 'select', icon: 'select', label: 'Select & move', key: 'V' },
  { tool: 'arrow', icon: 'arrow', label: 'Arrow — start and end on shapes to connect them', key: 'A' },
  { tool: 'text', icon: 'text', label: 'Text', key: 'T' },
  { tool: 'hand', icon: 'hand', label: 'Hand (or hold Space / pen button)', key: 'H' },
];

export function ToolRail({ board, ui, onHelp }: { board: Board; ui: UiState; onHelp: () => void }) {
  return (
    <nav className="toolrail" aria-label="Tools">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={`tool${ui.tool === t.tool ? ' active' : ''}`}
          data-tip={t.label}
          data-key={t.key}
          aria-label={`${t.label} (${t.key})`}
          onClick={() => (t.tool === 'highlighter' ? board.setHighlighter(true) : t.tool === 'pen' ? board.setHighlighter(false) : board.setTool(t.tool))}
        >
          <Icon name={t.icon} size={22} />
        </button>
      ))}
      <span className="rail-sep" />
      <button
        className={`tool auto${ui.autoConvert ? ' on' : ''}`}
        data-tip={ui.autoConvert ? 'Auto-convert ON: writing becomes text after a short pause' : 'Auto-convert OFF: press K to convert'}
        data-key={k("⇧K")}
        aria-label="Auto-convert on or off (⇧K)"
        onClick={() => board.setAutoConvert(!ui.autoConvert)}
      >
        <Icon name="spark" size={18} />
        <span className="smart-label">Auto</span>
      </button>
      <button className={`tool${ui.converting ? ' busy' : ''}`} data-tip="Handwriting → typed text" data-key="K" aria-label="Handwriting to typed text (K)" onClick={() => void board.convertHandwriting()}>
        <Icon name="handwriting" size={22} />
      </button>
      <button className="tool" data-tip="Code block" data-key={k("⇧⌘C")} aria-label="Insert code block" onClick={() => board.insertCode()}>
        <Icon name="code" size={22} />
      </button>
      <button className="tool" data-tip="Math formula" data-key={k("⇧⌘M")} aria-label="Insert math formula" onClick={() => board.insertMath()}>
        <Icon name="sigma" size={22} />
      </button>
      <button className="tool" data-tip="Import PDF" data-key={k("⇧⌘I")} aria-label="Import PDF" onClick={() => window.dispatchEvent(new CustomEvent('tkb-menu', { detail: 'import.pdf' }))}>
        <Icon name="pdf" size={22} />
      </button>
      <div className="rail-spacer" />
      <button className="tool help" data-tip="Shortcuts & pen gestures" data-key="?" aria-label="Shortcuts and pen gestures (?)" onClick={onHelp}>
        <span className="help-q">?</span>
      </button>
    </nav>
  );
}

export function QuickBar({ board, ui, onPresetsChange }: { board: Board; ui: UiState; onPresetsChange: (p: Preset[]) => void }) {
  const sel = ui.selection > 0;
  return (
    <div className="quickbar" onPointerDown={(e) => e.stopPropagation()}>
      {ui.tool === 'text' || (sel && board.selectedShapes().some((s) => s.type === 'text')) ? (
        <div className="qb-group">
          <select className="select" value={ui.textFont} onChange={(e) => board.setTextStyle(e.target.value as FontId, ui.textSize)} aria-label="Font">
            {FONTS.map((f) => (
              <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
                {f.label}
              </option>
            ))}
          </select>
          <select className="select" value={ui.textSize} onChange={(e) => board.setTextStyle(ui.textFont, Number(e.target.value))} aria-label="Text size">
            {[18, 24, 32, 44, 60, 80, 120].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="qb-group presets" aria-label="Pen presets">
          {board.presets.map((p, i) => (
            <button
              key={i}
              className={`preset${ui.presetIndex === i && (ui.tool === 'pen' || ui.tool === 'highlighter') ? ' active' : ''}`}
              title={`${p.name} (${i + 1})`}
              onClick={() => board.applyPreset(i)}
              onDoubleClick={() => onPresetsChange(board.saveCurrentAsPreset())}
            >
              <span className={`preset-swatch${p.highlighter ? ' hl' : ''}${isDark(p.color) ? ' dark' : ''}`} style={{ background: p.color, width: 6 + Math.min(p.size, 14) * 1.2, height: 6 + Math.min(p.size, 14) * 1.2 }} />
            </button>
          ))}
        </div>
      )}
      <span className="sep" />
      <div className="qb-group" aria-label="Colours">
        {PALETTE.map((c) => (
          <button key={c} className={`swatch${ui.color === c ? ' active' : ''}${isDark(c) ? ' dark' : ''}`} style={{ background: c }} title={isDark(c) ? 'Black (shows white on the dark board)' : c} onClick={() => board.setColor(c)} />
        ))}
        <label className="swatch custom" title="Any colour">
          <input type="color" value={ui.color} onChange={(e) => board.setColor(e.target.value)} />
        </label>
      </div>
      <span className="sep" />
      <div className="qb-group size" aria-label="Pen size">
        <input type="range" min={1} max={40} step={0.5} value={ui.size} onChange={(e) => board.setSize(Number(e.target.value))} />
        <span className="size-preview">
          <span style={{ width: Math.max(2, Math.min(ui.size, 28)), height: Math.max(2, Math.min(ui.size, 28)), background: ui.color }} />
        </span>
      </div>
      {sel && <SelectionExtras board={board} />}
      {sel && (
        <>
          <span className="sep" />
          <div className="qb-group">
            <button className="btn ghost" title={k("Duplicate (⌘D)")} onClick={() => board.duplicate()}>
              <Icon name="copy" size={18} />
            </button>
            <button className="btn ghost" title="Bring to front" onClick={() => board.bringToFront()}>
              <Icon name="front" size={18} />
            </button>
            <button className="btn ghost" title="Send to back" onClick={() => board.sendToBack()}>
              <Icon name="back" size={18} />
            </button>
            <button className="btn ghost danger" title="Delete (⌫)" onClick={() => board.deleteSelection()}>
              <Icon name="trash" size={18} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Extra buttons that depend on what is selected: convert ink, code language, arrow style. */
function SelectionExtras({ board }: { board: Board }) {
  const sel = board.selectedShapes();
  const hasInk = sel.some((s) => s.type === 'ink' && !s.highlighter);
  const code = sel.find((s) => s.type === 'code');
  const arrow = sel.find((s) => s.type === 'arrow');
  if (!hasInk && !code && !arrow) return null;
  return (
    <>
      <span className="sep" />
      <div className="qb-group">
        {hasInk && (
          <button className="btn small" title="Turn the selected handwriting into typed text (K)" onClick={() => void board.convertHandwriting()}>
            <Icon name="handwriting" size={16} /> To text
          </button>
        )}
        {code?.type === 'code' && (
          <select className="select" value={code.lang} onChange={(e) => board.setCodeLang(e.target.value as CodeLang)} aria-label="Code language">
            {CODE_LANGS.map((l) => (
              <option key={l} value={l}>
                {l === 'text' ? 'Plain text' : l}
              </option>
            ))}
          </select>
        )}
        {arrow?.type === 'arrow' && (
          <>
            <select className="select" value={arrow.heads} onChange={(e) => board.setArrowStyle({ heads: e.target.value as 'end' | 'both' | 'none' })} aria-label="Arrow heads">
              <option value="end">→ one head</option>
              <option value="both">↔ both</option>
              <option value="none">— no head</option>
            </select>
            <button className={`btn small${arrow.dashed ? ' primary' : ''}`} onClick={() => board.setArrowStyle({ dashed: !arrow.dashed })}>
              Dashed
            </button>
          </>
        )}
      </div>
    </>
  );
}

/** Near-black colours: shown with a light ring so they are visible on the dark dock. */
function isDark(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 50;
}
