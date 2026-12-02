// Code blocks: a tiny syntax highlighter (Python, JavaScript, JSON, Bash) and the block's layout. No DOM in tokenize().
import type { CodeLang, CodeShape } from '../../shared/model';

export type TokKind = 'kw' | 'str' | 'com' | 'num' | 'fn' | 'plain';
export interface Tok {
  text: string;
  kind: TokKind;
}

const KW: Record<CodeLang, Set<string>> = {
  python: new Set(
    'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield print self'.split(' '),
  ),
  javascript: new Set(
    'await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null return super switch this throw true try typeof undefined var void while yield async of'.split(' '),
  ),
  json: new Set(['true', 'false', 'null']),
  bash: new Set('if then else elif fi for while do done case esac in function return export local echo cd pip python npm curl'.split(' ')),
  text: new Set(),
};

const COMMENT: Record<CodeLang, RegExp | null> = { python: /^#.*/, javascript: /^\/\/.*/, json: null, bash: /^#.*/, text: null };

/** Splits one line into coloured tokens. */
export function tokenizeLine(line: string, lang: CodeLang): Tok[] {
  if (lang === 'text') return [{ text: line, kind: 'plain' }];
  const out: Tok[] = [];
  let i = 0;
  const push = (text: string, kind: TokKind) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ text, kind });
  };
  while (i < line.length) {
    const rest = line.slice(i);
    const com = COMMENT[lang]?.exec(rest);
    if (com) {
      push(com[0], 'com');
      break;
    }
    const str = /^("([^"\\]|\\.)*"?|'([^'\\]|\\.)*'?|`([^`\\]|\\.)*`?)/.exec(rest);
    if (str) {
      push(str[0], 'str');
      i += str[0].length;
      continue;
    }
    const num = /^\d[\d_]*(\.\d+)?([eE][+-]?\d+)?/.exec(rest);
    if (num && (i === 0 || !/[\w]/.test(line[i - 1]))) {
      push(num[0], 'num');
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_$][\w$]*/.exec(rest);
    if (id) {
      const after = line.slice(i + id[0].length);
      push(id[0], KW[lang].has(id[0]) ? 'kw' : /^\s*\(/.test(after) ? 'fn' : 'plain');
      i += id[0].length;
      continue;
    }
    push(line[i], 'plain');
    i++;
  }
  return out;
}

export const CODE_COLORS: Record<TokKind, string> = {
  kw: '#ff7ab2',
  str: '#a5e075',
  com: '#7f8c98',
  num: '#ffb26b',
  fn: '#78c2ff',
  plain: '#f5f5f7',
};

export const CODE_FONT = '"JetBrains Mono", ui-monospace, monospace';
export const CODE_LINE = 1.5;

export function codePadding(fs: number) {
  return { x: fs * 1.0, top: fs * 1.6, bottom: fs * 0.8 };
}

let ctx: CanvasRenderingContext2D | null = null;

export function codeSize(s: Pick<CodeShape, 'code' | 'fontSize'>): { w: number; h: number } {
  const lines = (s.code || ' ').split('\n');
  const pad = codePadding(s.fontSize);
  let w = 0;
  if (!ctx && typeof document !== 'undefined') ctx = document.createElement('canvas').getContext('2d');
  if (ctx) {
    ctx.font = `${s.fontSize}px ${CODE_FONT}`;
    for (const l of lines) w = Math.max(w, ctx.measureText(l.replace(/\t/g, '    ')).width);
  } else w = Math.max(...lines.map((l) => l.length)) * s.fontSize * 0.6;
  return { w: Math.max(w, s.fontSize * 12) + pad.x * 2, h: lines.length * s.fontSize * CODE_LINE + pad.top + pad.bottom };
}

export function drawCode(c: CanvasRenderingContext2D, s: CodeShape): void {
  const { w, h } = codeSize(s);
  const fs = s.fontSize;
  const pad = codePadding(fs);
  c.fillStyle = '#1b1b1d';
  c.strokeStyle = '#3a3a3c';
  c.lineWidth = Math.max(1, fs / 14);
  c.beginPath();
  c.roundRect(s.x, s.y, w, h, fs * 0.6);
  c.fill();
  c.stroke();
  // Window dots + language label.
  const dotR = fs * 0.22;
  ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => {
    c.fillStyle = col;
    c.beginPath();
    c.arc(s.x + pad.x + i * dotR * 3.2, s.y + fs * 0.75, dotR, 0, Math.PI * 2);
    c.fill();
  });
  c.font = `${fs * 0.62}px ${CODE_FONT}`;
  c.fillStyle = '#86868b';
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  c.fillText(s.lang === 'text' ? '' : s.lang, s.x + w - pad.x, s.y + fs * 0.75);
  c.textAlign = 'left';
  c.textBaseline = 'top';
  c.font = `${fs}px ${CODE_FONT}`;
  const lines = s.code.split('\n');
  lines.forEach((line, li) => {
    let x = s.x + pad.x;
    const y = s.y + pad.top + li * fs * CODE_LINE + fs * 0.2;
    for (const t of tokenizeLine(line.replace(/\t/g, '    '), s.lang)) {
      c.fillStyle = CODE_COLORS[t.kind];
      c.fillText(t.text, x, y);
      x += c.measureText(t.text).width;
    }
  });
}
