// Settings in five plain tabs. Every change applies immediately and is remembered.
import { useEffect, useRef, useState } from 'react';
import type { Board, SmartInk, UiState } from '../engine/board';
import { DEFAULT_PRESETS } from '../engine/board';
import { ACTIONS, DEFAULT_KEYMAP, EXPRESS_KEY_SUGGESTION, type ActionId, comboFromEvent, prettyCombo, rebind } from '../engine/keymap';
import type { Settings } from './App';
import { Icon } from './Icon';

type Tab = 'tablet' | 'shortcuts' | 'smart' | 'board' | 'sharing';

export function SettingsDialog({ board, ui, settings, saveSettings, onClose }: { board: Board; ui: UiState; settings: Settings; saveSettings: (p: Partial<Settings>) => void; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('tablet');
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal wide" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Settings">
        <div className="modal-head">
          <h2>Settings</h2>
          <button className="btn ghost" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="tabs">
          {(
            [
              ['tablet', 'Pen & tablet'],
              ['shortcuts', 'Shortcuts'],
              ['smart', 'Smart shapes'],
              ['board', 'Board'],
              ['sharing', 'Sharing & data'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} className={`tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="tab-body">
          {tab === 'tablet' && <TabletTab />}
          {tab === 'shortcuts' && <ShortcutsTab settings={settings} saveSettings={saveSettings} />}
          {tab === 'smart' && (
            <div className="stack">
              <p>Draw a rough circle, box, triangle, diamond or line and it becomes a clean shape. Off by default. While auto-convert is on, shapes never snap by themselves, so letters like t and l stay letters.</p>
              {(
                [
                  ['hold', 'Hold to snap', 'Finish the shape and keep the pen still for half a second. Nothing changes unless you hold.'],
                  ['auto', 'Automatic', 'Shapes are cleaned up as soon as you lift the pen (only when it is clearly a shape).'],
                  ['off', 'Off (recommended)', 'Ink always stays exactly as you drew it.'],
                ] as [SmartInk, string, string][]
              ).map(([id, label, help]) => (
                <label key={id} className="radio">
                  <input
                    type="radio"
                    name="smart"
                    checked={ui.smartInk === id}
                    onChange={() => {
                      board.setSmartInk(id);
                      saveSettings({ smartInk: id });
                    }}
                  />
                  <span>
                    <strong>{label}</strong>
                    <small>{help}</small>
                  </span>
                </label>
              ))}
              <label className="radio">
                <input type="checkbox" checked={ui.autoConvert} onChange={(e) => board.setAutoConvert(e.target.checked)} />
                <span>
                  <strong>Auto-convert while writing</strong>
                  <small>Pause briefly and your handwriting becomes typed text. Strokes you add to a word just after (crossing a t, dotting an i, finishing the word) join it, and it is read again. Drawings, boxes and lines stay exactly as you drew them, and ⌘Z always undoes. Shortcut: ⇧K.</small>
                </span>
              </label>
              <div className="field">
                <span>Pause before converting</span>
                <div className="seg">
                  {(
                    [
                      [1000, 'Quick (1 s)'],
                      [1600, 'Normal (1.6 s)'],
                      [2600, 'Relaxed (2.6 s)'],
                    ] as [number, string][]
                  ).map(([ms, label]) => (
                    <button
                      key={ms}
                      className={settings.autoDelay === ms ? 'active' : ''}
                      onClick={() => {
                        board.setAutoDelay(ms);
                        saveSettings({ autoDelay: ms });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <small className="muted">Choose Relaxed if words get converted before you finish them.</small>
              </div>
              <div className="field">
                <span>Size of converted text</span>
                <div className="seg">
                  {(
                    [
                      [1, 'Same as writing'],
                      [0.75, 'Smaller'],
                      [0.55, 'Small'],
                    ] as [number, string][]
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      className={ui.textScale === k ? 'active' : ''}
                      onClick={() => {
                        board.setTextScale(k);
                        saveSettings({ textScale: k });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {tab === 'board' && (
            <div className="stack">
              <div className="field">
                <span>Board colour</span>
                <div className="seg">
                  {(['dark', 'light'] as const).map((t) => (
                    <button key={t} className={ui.theme === t ? 'active' : ''} onClick={() => board.setTheme(t)}>
                      {t === 'dark' ? 'Dark' : 'White'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <span>Background</span>
                <div className="seg">
                  {(['blank', 'dots', 'grid', 'lines'] as const).map((b) => (
                    <button key={b} className={ui.background === b ? 'active' : ''} onClick={() => board.setBackground(b)}>
                      {b[0].toUpperCase() + b.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <span>Eraser size</span>
                <input type="range" min={6} max={120} value={ui.eraserSize} onChange={(e) => board.setEraserSize(Number(e.target.value))} />
              </div>
              <div className="field">
                <span>Pen presets</span>
                <div className="row">
                  <button className="btn small" onClick={() => saveSettings({ presets: board.saveCurrentAsPreset() })}>
                    Save current pen into preset {ui.presetIndex + 1}
                  </button>
                  <button
                    className="btn small ghost"
                    onClick={() => {
                      board.presets = DEFAULT_PRESETS.slice();
                      board.applyPreset(0);
                      saveSettings({ presets: board.presets });
                    }}
                  >
                    Reset presets
                  </button>
                </div>
                <small className="muted">Tip: double-click a preset in the bottom bar to save the current colour and size into it.</small>
              </div>
              <div className="field">
                <span>Clear this board</span>
                <button
                  className="btn small ghost danger"
                  onClick={() => {
                    if (confirm('Clear everything on this board? You can undo with ⌘Z.')) board.clearPage();
                  }}
                >
                  Clear board
                </button>
              </div>
            </div>
          )}
          {tab === 'sharing' && <SharingTab settings={settings} saveSettings={saveSettings} />}
        </div>
      </div>
    </div>
  );
}

function TabletTab() {
  const [info, setInfo] = useState<{ type: string; pressure: number; tiltX: number; tiltY: number; buttons: number; button: number } | null>(null);
  const pad = useRef<HTMLDivElement>(null);
  const onPtr = (e: React.PointerEvent) => {
    setInfo({ type: e.pointerType, pressure: e.pressure, tiltX: e.tiltX, tiltY: e.tiltY, buttons: e.buttons, button: e.button });
  };
  const sideNames: Record<number, string> = { 0: 'tip', 1: 'middle (upper button?)', 2: 'right (lower button?)', 5: 'eraser' };
  return (
    <div className="stack">
      <p>
        <strong>XP-Pen Deco mini7 V2:</strong> open the XP-Pen driver (PenTablet) and set each express key to the keystroke below. Tarkika Board does the rest.
      </p>
      <table className="keys">
        <thead>
          <tr>
            <th>Button</th>
            <th>Set keystroke to</th>
            <th>What it does</th>
          </tr>
        </thead>
        <tbody>
          {EXPRESS_KEY_SUGGESTION.map((k) => (
            <tr key={k.key}>
              <td>{k.key}</td>
              <td>
                <kbd>{k.keystroke}</kbd>
              </td>
              <td>{k.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="field">
        <span>Pen test: draw or press buttons inside the box</span>
        <div ref={pad} className="pen-test" onPointerDown={onPtr} onPointerMove={onPtr} onPointerUp={onPtr} onContextMenu={(e) => e.preventDefault()}>
          {info ? (
            <>
              <div>
                Device: <strong>{info.type}</strong> {info.type === 'pen' ? '✓ pen detected' : '(not a pen — check the XP-Pen driver is running)'}
              </div>
              <div>
                Pressure: <strong>{info.pressure.toFixed(3)}</strong>
                <span className="meter">
                  <span style={{ width: `${info.pressure * 100}%` }} />
                </span>
              </div>
              <div>
                Tilt: {info.tiltX}°, {info.tiltY}° · Button: {sideNames[info.button] ?? info.button} · Buttons held: {info.buttons}
              </div>
            </>
          ) : (
            <span className="muted">Move the pen here…</span>
          )}
        </div>
        <small className="muted">If pressure stays at 0.500 while drawing, open System Settings › Privacy & Security and allow the XP-Pen driver under Accessibility and Input Monitoring.</small>
      </div>
    </div>
  );
}

function ShortcutsTab({ settings, saveSettings }: { settings: Settings; saveSettings: (p: Partial<Settings>) => void }) {
  const [learning, setLearning] = useState<ActionId | null>(null);
  useEffect(() => {
    if (!learning) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setLearning(null);
      const c = comboFromEvent(e);
      if (!c) return;
      saveSettings({ keymap: rebind(settings.keymap, learning, c) });
      setLearning(null);
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [learning, settings.keymap, saveSettings]);

  return (
    <div className="stack">
      <p>Click “Change”, then press a key (or an express key on your tablet). Esc cancels.</p>
      <div className="shortcut-list">
        {ACTIONS.map((a) => (
          <div key={a.id} className="shortcut">
            <span>{a.label}</span>
            <span className="combos">{(settings.keymap[a.id] ?? []).map((c) => <kbd key={c}>{prettyCombo(c)}</kbd>)}</span>
            <button className={`btn small${learning === a.id ? ' primary' : ''}`} onClick={() => setLearning(a.id)}>
              {learning === a.id ? 'Press a key…' : 'Change'}
            </button>
          </div>
        ))}
      </div>
      <button className="btn small ghost" onClick={() => saveSettings({ keymap: { ...DEFAULT_KEYMAP } })}>
        Reset all shortcuts
      </button>
    </div>
  );
}

function SharingTab({ settings, saveSettings }: { settings: Settings; saveSettings: (p: Partial<Settings>) => void }) {
  const [folder, setFolder] = useState('');
  useEffect(() => {
    void window.tkb.app.dataFolder().then(setFolder);
  }, []);
  return (
    <div className="stack">
      <h3>Teaching in a meeting (keeps your library private)</h3>
      <ol className="steps">
        <li>
          Click <strong>Open Stage</strong> (top right). A clean window opens showing exactly what you see on your board — no tools, no library. It keeps your board's shape when you resize it.
        </li>
        <li>
          In Zoom / Google Meet / Teams choose <strong>Share › Window</strong> and pick <strong>“Tarkika Board — Stage”</strong>. Do not share the entire screen.
        </li>
        <li>Teach from this window as usual. The audience sees your ink, laser and spotlight live and smoothly.</li>
      </ol>
      <p className="muted">
        Why not hide the library from a full-screen share? On macOS 15 and newer, meeting apps capture the screen in a way that ignores “hide this window” requests, so it cannot be guaranteed. Sharing just the Stage window always works.
      </p>
      <label className="radio">
        <input type="checkbox" checked={settings.stagePointer} onChange={(e) => saveSettings({ stagePointer: e.target.checked })} />
        <span>
          <strong>Show where my pen is to the audience</strong>
          <small>A small Tarkika ochre dot follows your pen on the Stage window, so people can follow along.</small>
        </span>
      </label>
      <label className="radio">
        <input type="checkbox" checked={settings.stageWatermark} onChange={(e) => saveSettings({ stageWatermark: e.target.checked })} />
        <span>
          <strong>Tarkika logo on the Stage window</strong>
          <small>A small, faint kik mark in the bottom-right corner of what your audience sees.</small>
        </span>
      </label>
      <label className="radio">
        <input type="checkbox" checked={settings.protectPresenter} onChange={(e) => saveSettings({ protectPresenter: e.target.checked })} />
        <span>
          <strong>Also ask macOS to hide this window from screen capture</strong>
          <small>Extra protection for older capture methods. Takes effect after restarting the app.</small>
        </span>
      </label>
      <h3>Your data</h3>
      <p>
        Everything is stored on this Mac in <code>{folder}</code>: boards as plain files, images, the library and 30 days of automatic daily backups. No account, no internet, nothing to log out of.
      </p>
      <button className="btn small" onClick={() => void window.tkb.app.revealData()}>
        <Icon name="folder" size={16} /> Show in Finder
      </button>
    </div>
  );
}
