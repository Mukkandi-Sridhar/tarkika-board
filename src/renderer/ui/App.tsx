// The presenter window: board + tools + library. Loads the last board, wires keys, clipboard and drag-and-drop.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BoardDoc, Shape } from '../../shared/model';
import { Board, DEFAULT_PRESETS, type CodeEditRequest, type MathEditRequest, type Preset, type SmartInk, type TextEditRequest, type Tool } from '../engine/board';
import { type ActionId, type Keymap, buildLookup, comboFromEvent, mergeKeymap } from '../engine/keymap';
import { TopBar } from './TopBar';
import { ToolRail, QuickBar } from './Toolbars';
import { RadialMenu } from './RadialMenu';
import { TextEditor } from './TextEditor';
import { SidePanel, PresenterView, type PanelTab } from './SidePanels';
import { CodeEditor, MathEditor } from './BlockEditors';
import { SettingsDialog } from './SettingsDialog';
import { ShortcutsSheet } from './ShortcutsSheet';
import { BoardsDialog } from './BoardsDialog';
import { IS_MAC } from './platform';

const CLIP_PREFIX = 'tarkika-board/shapes:';
const HOLD_MS = 350;

export interface Settings {
  keymap: Keymap;
  presets: Preset[];
  smartInk: SmartInk;
  libraryOpen: boolean;
  protectPresenter: boolean;
  stagePointer: boolean;
  stageWatermark: boolean;
  autoConvert: boolean;
  autoDelay: number;
  textScale: number;
}

export function App() {
  const [doc, setDoc] = useState<BoardDoc | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((t) => (t === m ? null : t)), 5000);
  }, []);

  // Boot: settings + last board (or a first board).
  useEffect(() => {
    void (async () => {
      try {
        const s = await window.tkb.settings.get();
        setSettings({
          keymap: mergeKeymap(s.keymap),
          presets: Array.isArray(s.presets) && s.presets.length ? (s.presets as Preset[]) : DEFAULT_PRESETS,
          // 0.5.3: shapes no longer snap by themselves (they turned t-crosses and l's into lines). Off for everyone once; can be turned back on in Settings.
          smartInk: s.shapesOff053 !== true ? 'off' : s.smartInk === 'hold' || s.smartInk === 'auto' ? s.smartInk : 'off',
          libraryOpen: s.libraryOpen !== false,
          protectPresenter: s.protectPresenter !== false,
          stagePointer: s.stagePointer !== false,
          stageWatermark: s.stageWatermark !== false,
          autoConvert: s.autoConvert !== false,
          autoDelay: typeof s.autoDelay === 'number' ? s.autoDelay : 1600,
          textScale: typeof s.textScale === 'number' ? s.textScale : 1,
        });
        if (s.shapesOff053 !== true) void window.tkb.settings.set({ smartInk: 'off', shapesOff053: true });
        const last = await window.tkb.boards.lastOpened();
        if (last) {
          const r = await window.tkb.boards.load(last);
          if (r.recovered) showToast(r.recovered);
          setDoc(r.doc);
        } else {
          const list = await window.tkb.boards.list();
          if (list.length) {
            const r = await window.tkb.boards.load(list[0].id);
            setDoc(r.doc);
          } else setDoc(await window.tkb.boards.create('My first board'));
        }
      } catch (err) {
        setFatal((err as Error).message);
      }
    })();
  }, [showToast]);

  const saveSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => (s ? { ...s, ...patch } : s));
    void window.tkb.settings.set(patch as Record<string, unknown>);
  }, []);

  if (fatal)
    return (
      <div className="crash">
        <h1>Could not open your board</h1>
        <p>{fatal}</p>
        <button className="btn" onClick={() => void window.tkb.app.revealData()}>
          Show data folder
        </button>
      </div>
    );
  if (!doc || !settings) return <div className="loading">Opening Tarkika Board…</div>;
  return <Workspace key={doc.id} doc={doc} settings={settings} saveSettings={saveSettings} setDoc={setDoc} toast={toast} showToast={showToast} />;
}

function Workspace(props: {
  doc: BoardDoc;
  settings: Settings;
  saveSettings: (p: Partial<Settings>) => void;
  setDoc: (d: BoardDoc) => void;
  toast: string | null;
  showToast: (m: string) => void;
}) {
  const { doc, settings, saveSettings, setDoc, toast, showToast } = props;
  const host = useRef<HTMLDivElement>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [radial, setRadial] = useState<{ x: number; y: number } | null>(null);
  const [textReq, setTextReq] = useState<TextEditRequest | null>(null);
  const [codeReq, setCodeReq] = useState<CodeEditRequest | null>(null);
  const [mathReq, setMathReq] = useState<MathEditRequest | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>('library');
  const [alts, setAlts] = useState<{ id: string; text: string; alternatives: string[] }[] | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(settings.libraryOpen);
  const [dialog, setDialog] = useState<'settings' | 'boards' | 'help' | null>(null);
  const [stageOpen, setStageOpen] = useState(false);
  const [dropHint, setDropHint] = useState(false);
  const clipboardShapes = useRef<Shape[] | null>(null);

  // Create the board engine once per document.
  useEffect(() => {
    const b = new Board({ mode: 'presenter', doc, container: host.current!, presets: settings.presets, smartInk: settings.smartInk, autoConvert: settings.autoConvert, textScale: settings.textScale });
    b.onRadial = (x, y) => setRadial({ x, y });
    b.onTextEdit = (req) => setTextReq(req);
    b.onToast = showToast;
    b.stagePrefs = { pointer: settings.stagePointer, watermark: settings.stageWatermark };
    b.autoDelay = settings.autoDelay;
    b.onConverted = (items) => {
      const withAlts = items.filter((i) => i.alternatives.length);
      setAlts(withAlts.length ? withAlts : null);
      if (withAlts.length) window.setTimeout(() => setAlts((a) => (a === null ? a : a.every((x) => withAlts.includes(x)) ? null : a)), 12000);
    };
    b.onCodeEdit = (req) => setCodeReq(req);
    b.onMathEdit = (req) => setMathReq(req);
    setBoard(b);
    (window as unknown as { __tkbBoard: Board }).__tkbBoard = b; // diagnostics & end-to-end tests
    void document.fonts.ready.then(() => b.refresh());
    void window.tkb.stage.isOpen().then((open) => {
      setStageOpen(open);
      if (open) b.sendSnapshot();
    });
    const offSnap = window.tkb.stage.onRequestSnapshot(() => b.sendSnapshot());
    const offState = window.tkb.stage.onStateChange((open) => {
      setStageOpen(open);
      b.setStageOpen(open);
    });
    return () => {
      offSnap();
      offState();
      void b.saveNow();
      b.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // Audience-window options follow the settings live.
  useEffect(() => {
    if (!board) return;
    board.stagePrefs = { pointer: settings.stagePointer, watermark: settings.stageWatermark };
    board.sendPrefs();
  }, [board, settings.stagePointer, settings.stageWatermark]);

  // Save everything before the app quits.
  useEffect(() => {
    if (!board) return;
    window.tkb.app.onBeforeQuit(() => board.saveNow());
  }, [board]);

  const ui = useSyncExternalStore(
    useCallback((cb) => (board ? board.subscribe(cb) : () => {}), [board]),
    () => board?.ui ?? null,
  );

  // Remember the auto-convert choice.
  useEffect(() => {
    if (ui && ui.autoConvert !== settings.autoConvert) saveSettings({ autoConvert: ui.autoConvert });
  }, [ui?.autoConvert]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleLibrary = useCallback(() => {
    setLibraryOpen((o) => {
      saveSettings({ libraryOpen: !o });
      return !o;
    });
  }, [saveSettings]);

  const openBoard = useCallback(
    async (id: string) => {
      if (board) await board.saveNow();
      const r = await window.tkb.boards.load(id);
      if (r.recovered) showToast(r.recovered);
      setDoc(r.doc);
      setDialog(null);
    },
    [board, setDoc, showToast],
  );

  const newBoard = useCallback(async () => {
    if (board) await board.saveNow();
    setDoc(await window.tkb.boards.create('Untitled board'));
    setDialog(null);
  }, [board, setDoc]);

  const importPdf = useCallback(
    async (path: string | null) => {
      if (!board) return;
      showToast('Importing PDF… large files take a little while.');
      const r = await window.tkb.native.importPdf(path);
      if (!r) return;
      if ('error' in r) return showToast(`PDF import failed: ${r.error}`);
      board.placePdfPages(r.name, r.pages, true);
      setPanelTab('slides');
      showToast(`Imported ${r.pages.length}${r.total > r.pages.length ? ` of ${r.total}` : ''} pages as slides.`);
    },
    [board, showToast],
  );

  const exportPng = useCallback(async () => {
    if (!board) return;
    const url = board.exportPng(board.selection.size > 0);
    if (!url) return showToast('Nothing to export yet.');
    if (await window.tkb.app.exportPng(url, board.store.doc.title)) showToast('Exported.');
  }, [board, showToast]);

  // ── Keyboard & express keys ──
  const lookup = useRef(buildLookup(settings.keymap));
  useEffect(() => {
    lookup.current = buildLookup(settings.keymap);
  }, [settings.keymap]);

  useEffect(() => {
    if (!board) return;
    const held = new Map<string, { action: ActionId; prevTool: Tool; at: number }>();
    const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

    const run = (action: ActionId, e: KeyboardEvent) => {
      const toolOf: Partial<Record<ActionId, Tool>> = {
        'tool.highlighter': 'highlighter',
        'tool.eraser': 'eraser',
        'tool.laser': 'laser',
        'tool.select': 'select',
        'tool.text': 'text',
        'tool.arrow': 'arrow',
      };
      const t = toolOf[action];
      if (t) {
        held.set(e.code, { action, prevTool: board.ui.tool, at: performance.now() });
        if (t === 'highlighter') board.setHighlighter(true);
        else board.setTool(t);
        return;
      }
      if (action.startsWith('preset.') && /\d$/.test(action)) return board.applyPreset(Number(action.slice(7)) - 1);
      switch (action) {
        case 'tool.pen':
          if (board.ui.tool === 'pen') board.nextPreset();
          else board.setHighlighter(false);
          return;
        case 'tool.hand':
          if (e.code === 'Space') {
            board.panHeld = true;
            host.current?.setAttribute('data-pan', '1');
          } else board.setTool(board.ui.tool === 'hand' ? 'pen' : 'hand');
          return;
        case 'undo':
          return board.undo();
        case 'redo':
          return board.redo();
        case 'page.next':
          if (!board.stepSlide(1)) board.page(1);
          return;
        case 'page.prev':
          if (!board.stepSlide(-1)) board.page(-1);
          return;
        case 'convert.text':
          return void board.convertHandwriting();
        case 'convert.auto':
          board.setAutoConvert(!board.ui.autoConvert);
          return showToast(board.ui.autoConvert ? 'Auto-convert on: writing becomes text after a short pause.' : 'Auto-convert off: press K to convert.');
        case 'slide.add':
          setPanelTab('slides');
          return void board.addSlide();
        case 'present.toggle':
          return board.ui.presenting === null ? board.startPresenting(0) : board.stopPresenting();
        case 'insert.code':
          return board.insertCode();
        case 'insert.math':
          return board.insertMath();
        case 'zoom.fitToggle':
          return board.selection.size ? board.zoomToSelection() : board.zoomFitToggle();
        case 'zoom.in':
          return board.zoomBy(1.25);
        case 'zoom.out':
          return board.zoomBy(0.8);
        case 'zoom.reset':
          return board.zoomReset();
        case 'preset.next':
          return board.nextPreset();
        case 'color.next':
          return board.nextColor();
        case 'size.up':
          return board.sizeStep(1);
        case 'size.down':
          return board.sizeStep(-1);
        case 'radial':
          return setRadial({ x: board.width / 2, y: board.height / 2 });
        case 'library.toggle':
          return toggleLibrary();
        case 'spotlight.toggle':
          return board.toggleSpotlight();
        case 'delete':
          return board.deleteSelection();
        case 'escape':
          setRadial(null);
          if (board.ui.presenting !== null) return board.stopPresenting();
          return board.clearSelection();
      }
    };

    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || dialogOpenRef.current) return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setDialog('help');
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) return;
      // Duplicate and Select All live in the Edit menu; on Windows/Linux the menu leaves the keys to the page.
      if (!IS_MAC && (combo === 'Mod+D' || combo === 'Mod+A')) {
        e.preventDefault();
        if (!e.repeat) (combo === 'Mod+D' ? board.duplicate() : board.selectAll());
        return;
      }
      const action = lookup.current.get(combo);
      if (!action) return;
      e.preventDefault();
      if (e.repeat) return; // express keys auto-repeat while held
      run(action, e);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space' && board.panHeld) {
        board.panHeld = false;
        host.current?.removeAttribute('data-pan');
      }
      const h = held.get(e.code);
      if (!h) return;
      held.delete(e.code);
      // Held longer than a tap → it was a temporary tool: go back to the previous one.
      if (performance.now() - h.at > HOLD_MS && h.prevTool !== board.ui.tool) {
        if (h.prevTool === 'highlighter') board.setHighlighter(true);
        else if (h.prevTool === 'pen') board.setHighlighter(false);
        else board.setTool(h.prevTool);
      }
    };
    const blur = () => {
      board.panHeld = false;
      host.current?.removeAttribute('data-pan');
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [board, toggleLibrary]);

  const dialogOpenRef = useRef(false);
  dialogOpenRef.current = dialog !== null || mathReq !== null || codeReq !== null;

  // ── Menu actions from the macOS menu bar ──
  useEffect(() => {
    if (!board) return;
    const h = (e: Event) => {
      const a = (e as CustomEvent<string>).detail;
      // Typing in a text box, a code or formula editor, the title or a dialog: undo, redo and select all
      // belong to that box, not the board (a Mac menu shortcut arrives here even while you type).
      const el = document.activeElement;
      const typing = el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
      if ((typing || dialogOpenRef.current) && ['undo', 'redo', 'selectAll', 'duplicate'].includes(a)) {
        if (typing && a !== 'duplicate') document.execCommand(a);
        return;
      }
      if (a === 'undo') board.undo();
      else if (a === 'redo') board.redo();
      else if (a === 'duplicate') board.duplicate();
      else if (a === 'selectAll') board.selectAll();
      else if (a === 'board.new') void newBoard();
      else if (a === 'board.open') setDialog('boards');
      else if (a === 'board.exportPng') void exportPng();
      else if (a === 'library.toggle') toggleLibrary();
      else if (a === 'import.pdf') void importPdf(null);
    };
    window.addEventListener('tkb-menu', h);
    return () => window.removeEventListener('tkb-menu', h);
  }, [board, newBoard, exportPng, toggleLibrary, importPdf]);

  // ── Clipboard: copy / cut / paste shapes, images and text ──
  useEffect(() => {
    if (!board) return;
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(t.tagName);
    const copy = (e: ClipboardEvent, cut: boolean) => {
      if (typing(e.target)) return;
      const sel = board.selectedShapes();
      if (!sel.length) return;
      e.preventDefault();
      clipboardShapes.current = sel;
      if (sel.length === 1 && sel[0].type === 'image') {
        // A single image goes to the system clipboard as a real image, so it pastes into other apps too.
        void window.tkb.assets.writeClipboardImage(sel[0].asset);
      } else {
        e.clipboardData?.setData('text/plain', CLIP_PREFIX + JSON.stringify(sel));
      }
      if (cut) board.deleteSelection();
    };
    const paste = async (e: ClipboardEvent) => {
      if (typing(e.target)) return;
      e.preventDefault();
      const dt = e.clipboardData;
      const text = dt?.getData('text/plain') ?? '';
      if (text.startsWith(CLIP_PREFIX)) {
        try {
          board.insertShapes(JSON.parse(text.slice(CLIP_PREFIX.length)) as Shape[], board.hoverPoint());
        } catch {
          showToast('Could not paste those shapes.');
        }
        return;
      }
      const file = dt ? Array.from(dt.files).find((f) => f.type.startsWith('image/')) : undefined;
      if (file) {
        // If this is the image we just copied ourselves, paste the shape (keeps its size and label).
        const own = clipboardShapes.current;
        const a = await window.tkb.assets.put(await file.arrayBuffer(), file.type);
        if (own?.length === 1 && own[0].type === 'image' && own[0].asset === a.name) board.insertShapes(own, board.hoverPoint());
        else await board.placeImage(a.name, board.hoverPoint());
        return;
      }
      if (text.trim()) {
        board.insertShapes(
          [{ id: 'x', type: 'text', x: 0, y: 0, text: text.slice(0, 5000), font: board.ui.textFont, fontSize: Math.round(board.ui.textSize / board.cam.z), color: board.ui.color }],
          board.hoverPoint(),
        );
        return;
      }
      const img = await window.tkb.assets.readClipboardImage();
      if (img) await board.placeImage(img.name, board.hoverPoint());
    };
    const onCopy = (e: ClipboardEvent) => copy(e, false);
    const onCut = (e: ClipboardEvent) => copy(e, true);
    const onPaste = (e: ClipboardEvent) => void paste(e);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [board, showToast]);

  // ── Drag & drop: images from Finder, items from the library ──
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropHint(false);
    if (!board) return;
    const r = host.current!.getBoundingClientRect();
    const at = board.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    const libId = e.dataTransfer.getData('application/x-tkb-library');
    if (libId) {
      const label = e.dataTransfer.getData('application/x-tkb-label');
      const a = await window.tkb.library.toAsset(libId);
      if (a) await board.placeImage(a.name, at, label || undefined);
      return;
    }
    const diagram = e.dataTransfer.getData('application/x-tkb-diagram');
    if (diagram) return board.insertDiagram(diagram, at);
    const pdf = Array.from(e.dataTransfer.files).find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (pdf) return void importPdf(window.tkb.native.pathForFile(pdf));
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    for (const [i, f] of files.entries()) {
      try {
        const a = await window.tkb.assets.put(await f.arrayBuffer(), f.type);
        await board.placeImage(a.name, { x: at.x + i * 30, y: at.y + i * 30 });
      } catch (err) {
        showToast((err as Error).message);
      }
    }
  };

  const insertLibraryItem = async (id: string, label: string) => {
    if (!board) return;
    const a = await window.tkb.library.toAsset(id);
    if (a) await board.placeImage(a.name, undefined, label);
  };

  return (
    <div className={`app theme-${ui?.theme ?? 'dark'}`}>
      {board && ui && (
        <TopBar
          board={board}
          ui={ui}
          stageOpen={stageOpen}
          libraryOpen={libraryOpen}
          onToggleLibrary={toggleLibrary}
          onOpenBoards={() => setDialog('boards')}
          onOpenSettings={() => setDialog('settings')}
          onExport={() => void exportPng()}
        />
      )}
      <div className="main">
        {board && ui && <ToolRail board={board} ui={ui} onHelp={() => setDialog('help')} />}
        <div
          className={`board-host${dropHint ? ' drop' : ''}`}
          ref={host}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (!dropHint) setDropHint(true);
          }}
          onDragLeave={() => setDropHint(false)}
          onDrop={(e) => void onDrop(e)}
        >
          {board && ui && textReq && (
            <TextEditor
              key={textReq.id}
              board={board}
              req={textReq}
              onDone={(text) => {
                board.commitText(textReq, text);
                setTextReq(null);
              }}
            />
          )}
          {board && ui && codeReq && (
            <CodeEditor
              key={codeReq.id}
              board={board}
              req={codeReq}
              onDone={(code, lang) => {
                board.commitCode(codeReq, code, lang);
                setCodeReq(null);
              }}
            />
          )}
          {board && mathReq && (
            <MathEditor
              key={mathReq.id}
              req={mathReq}
              onCancel={() => setMathReq(null)}
              onDone={(tex) => {
                board.commitMath(mathReq, tex);
                setMathReq(null);
              }}
            />
          )}
          {board && ui && ui.presenting !== null && <PresenterView board={board} ui={ui} />}
          {board && ui && ui.presenting === null && board.store.size === 0 && !textReq && (
            <div className="empty-hint" aria-hidden>
              <img src={ui.theme === 'light' ? './kik-mark-ink.svg' : './kik-mark-paper.svg'} alt="" />
              <strong>Start writing</strong>
              <span>Pause and your handwriting becomes typed text. Double-tap to switch pen ↔ select. Press ? for every shortcut.</span>
            </div>
          )}
          {ui?.converting && <div className="toast">Reading your handwriting…</div>}
          {board && alts && (
            <div className="alts">
              {alts.map((a) => (
                <div key={a.id} className="alts-row">
                  <span className="muted">Did you mean:</span>
                  {[a.text, ...a.alternatives].map((t, i) => (
                    <button
                      key={t + i}
                      onPointerDown={(e) => e.stopPropagation()}
                      className={`btn small${board.store.get(a.id)?.type === 'text' && (board.store.get(a.id) as { text: string }).text === t ? ' primary' : ''}`}
                      onClick={() => {
                        board.replaceText(a.id, t);
                        setAlts((cur) => (cur ? [...cur] : cur));
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              ))}
              <button className="btn small ghost" onPointerDown={(e) => e.stopPropagation()} onClick={() => setAlts(null)}>
                ✓
              </button>
            </div>
          )}
          {board && ui && radial && <RadialMenu board={board} ui={ui} x={radial.x} y={radial.y} onClose={() => setRadial(null)} />}
          {board && ui && <QuickBar board={board} ui={ui} onPresetsChange={(presets) => saveSettings({ presets })} />}
          {ui?.saveState === 'error' && <div className="save-error">Not saved yet: {ui.saveError}. Retrying… Your work is safe in this window.</div>}
          {toast && <div className="toast">{toast}</div>}
        </div>
        {libraryOpen && board && ui && (
          <SidePanel
            board={board}
            ui={ui}
            tab={panelTab}
            setTab={setPanelTab}
            onInsertLibrary={(id, label) => void insertLibraryItem(id, label)}
            onClose={toggleLibrary}
            showToast={showToast}
          />
        )}
      </div>
      {dialog === 'settings' && board && ui && <SettingsDialog board={board} ui={ui} settings={settings} saveSettings={saveSettings} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <ShortcutsSheet keymap={settings.keymap} onClose={() => setDialog(null)} />}
      {dialog === 'boards' && board && <BoardsDialog current={board.store.doc.id} onOpen={(id) => void openBoard(id)} onNew={() => void newBoard()} onClose={() => setDialog(null)} board={board} />}
    </div>
  );
}
