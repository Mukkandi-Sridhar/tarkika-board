import { useEffect } from 'react';
import { ACTIONS, type ActionId, type Keymap } from '../engine/keymap';
import { IS_MAC } from './platform';

/** Pretty keys: "Mod+Shift+Z" → "⇧⌘Z". */
export function prettyCombo(c: string): string {
  const parts = c.split('+');
  const key = parts.pop() ?? '';
  const names: Record<string, string> = { Space: 'Space', Backspace: '⌫', Delete: '⌦', Escape: 'Esc', Enter: '↩', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', PageDown: 'Page ↓', PageUp: 'Page ↑' };
  if (!IS_MAC) return [...(parts.includes('Mod') ? ['Ctrl'] : []), ...(parts.includes('Alt') ? ['Alt'] : []), ...(parts.includes('Shift') ? ['Shift'] : []), names[key] ?? key].join('+');
  const mods = (parts.includes('Alt') ? '⌥' : '') + (parts.includes('Shift') ? '⇧' : '') + (parts.includes('Mod') ? '⌘' : '');
  return mods + (names[key] ?? key);
}

const GROUPS: { title: string; ids: ActionId[] }[] = [
  { title: 'Tools', ids: ['tool.pen', 'tool.highlighter', 'tool.eraser', 'tool.laser', 'tool.select', 'tool.arrow', 'tool.text', 'tool.hand'] },
  { title: 'Writing', ids: ['convert.text', 'convert.auto', 'preset.next', 'color.next', 'size.up', 'size.down', 'radial'] },
  { title: 'Board', ids: ['undo', 'redo', 'zoom.fitToggle', 'zoom.in', 'zoom.out', 'zoom.reset', 'page.next', 'page.prev', 'delete', 'escape'] },
  { title: 'Teaching', ids: ['slide.add', 'present.toggle', 'spotlight.toggle', 'insert.code', 'insert.math', 'library.toggle'] },
];

const GESTURES: [string, string][] = [
  ['Double-tap the board', 'Pen ↔ Select'],
  ['Pause after writing', 'Writing becomes typed text'],
  ['Write more on the same line', 'Added after the typed words'],
  ['Late i-dot or t-cross', 'Taken in, typed words unchanged'],
  ['Pen button + drag', 'Scroll the board'],
  ['Pen button click', 'Quick menu at the pen'],
  [IS_MAC ? 'Two-finger pinch / ⌘ scroll' : 'Pinch / Ctrl + scroll', 'Zoom'],
];

export function ShortcutsSheet({ keymap, onClose }: { keymap: Keymap; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  const label = (id: ActionId) => ACTIONS.find((a) => a.id === id)?.label ?? id;
  return (
    <div className="sheet-backdrop" onPointerDown={onClose}>
      <div className="sheet" role="dialog" aria-label="Shortcuts and pen gestures" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Shortcuts &amp; pen gestures</h2>
          <span className="muted">
            Press <kbd>?</kbd> any time · <kbd>Esc</kbd> to close
          </span>
        </div>
        <div className="sheet-grid">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              {g.ids.map((id) => {
                const combos = keymap[id] ?? [];
                return (
                  <div className="sheet-row" key={id}>
                    <span>{label(id)}</span>
                    <span className="sheet-keys">{combos.length ? combos.slice(0, 2).map((c) => <kbd key={c}>{prettyCombo(c)}</kbd>) : <span className="muted">—</span>}</span>
                  </div>
                );
              })}
            </section>
          ))}
          <section>
            <h3>Pen</h3>
            {GESTURES.map(([a, b]) => (
              <div className="sheet-row" key={a}>
                <span>{a}</span>
                <span className="sheet-keys muted">{b}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
