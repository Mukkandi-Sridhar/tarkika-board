// Shortcut map. The XP-Pen driver sends a keystroke for each express key; this map decides what the
// keystroke does. Every binding can be re-learned in Settings › Pen & Tablet. No DOM. Unit-tested.

export type ActionId =
  | 'tool.pen'
  | 'tool.highlighter'
  | 'tool.eraser'
  | 'tool.laser'
  | 'tool.select'
  | 'tool.text'
  | 'tool.hand'
  | 'tool.arrow'
  | 'convert.text'
  | 'convert.auto'
  | 'slide.add'
  | 'present.toggle'
  | 'insert.code'
  | 'insert.math'
  | 'undo'
  | 'redo'
  | 'page.next'
  | 'page.prev'
  | 'zoom.fitToggle'
  | 'zoom.in'
  | 'zoom.out'
  | 'zoom.reset'
  | 'preset.next'
  | 'color.next'
  | 'size.up'
  | 'size.down'
  | 'radial'
  | 'library.toggle'
  | 'spotlight.toggle'
  | 'delete'
  | 'escape'
  | `preset.${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

export interface ActionInfo {
  id: ActionId;
  label: string;
  /** Hold-able tools: holding the key uses the tool only while held, a quick tap switches to it. */
  holdable?: boolean;
}

export const ACTIONS: ActionInfo[] = [
  { id: 'tool.pen', label: 'Pen (tap again: next pen)' },
  { id: 'tool.highlighter', label: 'Highlighter', holdable: true },
  { id: 'tool.eraser', label: 'Eraser (hold = eraser while held)', holdable: true },
  { id: 'tool.laser', label: 'Laser pointer', holdable: true },
  { id: 'tool.select', label: 'Select / move', holdable: true },
  { id: 'tool.text', label: 'Text' },
  { id: 'tool.hand', label: 'Hand: hold and drag to scroll', holdable: true },
  { id: 'tool.arrow', label: 'Arrow (sticks to shapes)' },
  { id: 'convert.text', label: 'Handwriting → typed text (now)' },
  { id: 'convert.auto', label: 'Auto-convert on / off' },
  { id: 'slide.add', label: 'Add a slide here' },
  { id: 'present.toggle', label: 'Start / stop presenting' },
  { id: 'insert.code', label: 'Insert code block' },
  { id: 'insert.math', label: 'Insert math formula' },
  { id: 'undo', label: 'Undo' },
  { id: 'redo', label: 'Redo' },
  { id: 'page.next', label: 'Next page (next slide when presenting)' },
  { id: 'page.prev', label: 'Previous page (previous slide when presenting)' },
  { id: 'zoom.fitToggle', label: 'See whole board ↔ back' },
  { id: 'zoom.in', label: 'Zoom in' },
  { id: 'zoom.out', label: 'Zoom out' },
  { id: 'zoom.reset', label: 'Zoom 100%' },
  { id: 'preset.next', label: 'Next pen preset' },
  { id: 'color.next', label: 'Next colour' },
  { id: 'size.up', label: 'Bigger pen' },
  { id: 'size.down', label: 'Smaller pen' },
  { id: 'radial', label: 'Quick menu at pen' },
  { id: 'library.toggle', label: 'Hide / show library (privacy)' },
  { id: 'spotlight.toggle', label: 'Spotlight' },
  { id: 'delete', label: 'Delete selection' },
  { id: 'escape', label: 'Cancel / deselect' },
  ...([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) => ({ id: `preset.${n}` as ActionId, label: `Pen preset ${n}` })),
];

export type Keymap = Partial<Record<ActionId, string[]>>;

export const DEFAULT_KEYMAP: Keymap = {
  'tool.pen': ['P'],
  'tool.highlighter': ['M'],
  'tool.eraser': ['E'],
  'tool.laser': ['L'],
  'tool.select': ['V'],
  'tool.text': ['T'],
  'tool.hand': ['Space', 'H'],
  'tool.arrow': ['A'],
  'convert.text': ['K', 'Shift+T'],
  'convert.auto': ['Shift+K'],
  'slide.add': ['Shift+S'],
  'present.toggle': ['Mod+Enter'],
  'insert.code': ['Mod+Shift+C'],
  'insert.math': ['Mod+Shift+M'],
  undo: ['Mod+Z'],
  redo: ['Mod+Shift+Z', 'Mod+Y'],
  'page.next': ['N', 'PageDown', 'ArrowRight', 'ArrowDown'],
  'page.prev': ['Shift+N', 'PageUp', 'ArrowLeft', 'ArrowUp'],
  'zoom.fitToggle': ['F'],
  'zoom.in': ['=', 'Mod+='],
  'zoom.out': ['-', 'Mod+-'],
  'zoom.reset': ['0', 'Mod+0'],
  'preset.next': ['B'],
  'color.next': ['C'],
  'size.up': [']'],
  'size.down': ['['],
  radial: ['R'],
  'library.toggle': ['Mod+Alt+L'],
  'spotlight.toggle': ['S'],
  delete: ['Backspace', 'Delete'],
  escape: ['Escape'],
  'preset.1': ['1'],
  'preset.2': ['2'],
  'preset.3': ['3'],
  'preset.4': ['4'],
  'preset.5': ['5'],
  'preset.6': ['6'],
  'preset.7': ['7'],
  'preset.8': ['8'],
  'preset.9': ['9'],
};

/** Suggested XP-Pen Deco mini7 V2 express-key setup (set these keystrokes in the XP-Pen driver). */
export const EXPRESS_KEY_SUGGESTION: { key: string; keystroke: string; action: string }[] = [
  { key: 'K1', keystroke: 'P', action: 'Pen (tap again for next pen)' },
  { key: 'K2', keystroke: 'E', action: 'Eraser (hold = erase while held)' },
  { key: 'K3', keystroke: '⌘ Z', action: 'Undo' },
  { key: 'K4', keystroke: '⇧ ⌘ Z', action: 'Redo' },
  { key: 'K5', keystroke: 'Space', action: 'Hold, then drag the pen to scroll' },
  { key: 'K6', keystroke: 'N', action: 'Next clean page · next slide when presenting' },
  { key: 'K7', keystroke: 'L', action: 'Laser pointer (hold = laser while held)' },
  { key: 'K8', keystroke: 'K', action: 'Turn what you just wrote into typed text' },
  { key: 'Pen lower button', keystroke: 'Right click', action: 'Drag = scroll the board · click = quick menu' },
  { key: 'Pen upper button', keystroke: 'Middle click (or R)', action: 'Drag = scroll the board · click = quick menu' },
];

/** Turns a keyboard event into a combo string like "Mod+Shift+Z". */
export function comboFromEvent(e: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): string | null {
  const ignore = ['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'Fn', 'Dead', 'Unidentified'];
  if (ignore.includes(e.key)) return null;
  let key: string;
  if (e.code === 'Space') key = 'Space';
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (e.code === 'Equal') key = '=';
  else if (e.code === 'Minus') key = '-';
  else if (e.code === 'BracketLeft') key = '[';
  else if (e.code === 'BracketRight') key = ']';
  else if (e.key.length === 1) key = e.key.toUpperCase();
  else key = e.key; // Escape, Backspace, F13, PageDown, ArrowUp, …
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function buildLookup(map: Keymap): Map<string, ActionId> {
  const m = new Map<string, ActionId>();
  for (const [action, combos] of Object.entries(map) as [ActionId, string[]][]) for (const c of combos ?? []) m.set(c, action);
  return m;
}

/** Merges user overrides on top of the defaults, dropping unknown actions. */
export function mergeKeymap(user: unknown): Keymap {
  const out: Keymap = { ...DEFAULT_KEYMAP };
  if (user && typeof user === 'object') {
    const ids = new Set(ACTIONS.map((a) => a.id));
    for (const [k, v] of Object.entries(user as Record<string, unknown>)) {
      if (ids.has(k as ActionId) && Array.isArray(v) && v.every((x) => typeof x === 'string')) out[k as ActionId] = v as string[];
    }
  }
  return out;
}

/** Rebinds one action to a single combo, removing that combo from any other action. */
export function rebind(map: Keymap, action: ActionId, combo: string): Keymap {
  const out: Keymap = {};
  for (const [k, v] of Object.entries(map) as [ActionId, string[]][]) out[k] = (v ?? []).filter((c) => c !== combo);
  out[action] = [combo];
  return out;
}

export function prettyCombo(c: string): string {
  return c.replace('Mod', '⌘').replace('Alt', '⌥').replace('Shift', '⇧').replaceAll('+', ' ');
}
