// Ready-made AI teaching diagrams. Each one is built from normal, editable shapes (boxes, circles,
// text and sticky arrows), so you can move, recolour and draw on any part after inserting it.
import type { ArrowShape, MathShape, RectShape, Shape, TextShape, Theme } from '../../shared/model';
import { newId } from '../../shared/model';
import { measureText } from './render';

export interface DiagramTemplate {
  id: string;
  name: string;
  description: string;
  build: (theme: Theme) => Shape[];
}

type Accent = 'blue' | 'orange' | 'green' | 'purple' | 'pink' | 'grey';
const ACCENT: Record<Accent, { stroke: string; fill: string }> = {
  blue: { stroke: '#2997ff', fill: 'rgba(41,151,255,0.16)' },
  orange: { stroke: '#ff9f0a', fill: 'rgba(255,159,10,0.18)' },
  green: { stroke: '#30d158', fill: 'rgba(48,209,88,0.16)' },
  purple: { stroke: '#bf5af2', fill: 'rgba(191,90,242,0.16)' },
  pink: { stroke: '#ff375f', fill: 'rgba(255,55,95,0.14)' },
  grey: { stroke: '#8e8e93', fill: 'rgba(142,142,147,0.14)' },
};

/** Small builder that keeps ids so arrows can be attached by name. */
class Builder {
  shapes: Shape[] = [];
  ink: string;
  muted: string;
  constructor(theme: Theme) {
    this.ink = theme === 'dark' ? '#f5f5f7' : '#1d1d1f';
    this.muted = theme === 'dark' ? '#a1a1a6' : '#6e6e73';
  }
  text(x: number, y: number, text: string, fontSize = 22, opts: { center?: boolean; color?: string; font?: TextShape['font'] } = {}): TextShape {
    const t: TextShape = { id: newId(), type: 'text', x, y, text, font: opts.font ?? 'inter', fontSize, color: opts.color ?? this.ink };
    if (opts.center) {
      const m = measureText(t);
      t.x = x - m.w / 2;
      t.y = y - m.h / 2;
    }
    this.shapes.push(t);
    return t;
  }
  box(cx: number, cy: number, w: number, h: number, label: string, accent: Accent = 'blue', fontSize = 22): RectShape {
    const a = ACCENT[accent];
    const r: RectShape = { id: newId(), type: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, color: a.stroke, size: 2.5, fill: a.fill };
    this.shapes.push(r);
    if (label) this.text(cx, cy, label, fontSize, { center: true });
    return r;
  }
  circle(cx: number, cy: number, r: number, label: string, accent: Accent = 'blue', fontSize = 22): RectShape {
    const a = ACCENT[accent];
    const c: RectShape = { id: newId(), type: 'ellipse', x: cx - r, y: cy - r, w: r * 2, h: r * 2, color: a.stroke, size: 2.5, fill: a.fill };
    this.shapes.push(c);
    if (label) this.text(cx, cy, label, fontSize, { center: true });
    return c;
  }
  arrow(from: RectShape, to: RectShape, opts: { heads?: ArrowShape['heads']; dashed?: boolean; color?: string; size?: number } = {}): ArrowShape {
    const a: ArrowShape = {
      id: newId(),
      type: 'arrow',
      x1: from.x + from.w / 2,
      y1: from.y + from.h / 2,
      x2: to.x + to.w / 2,
      y2: to.y + to.h / 2,
      start: from.id,
      end: to.id,
      heads: opts.heads ?? 'end',
      color: opts.color ?? this.muted,
      size: opts.size ?? 2.5,
      ...(opts.dashed ? { dashed: true } : {}),
    };
    this.shapes.push(a);
    return a;
  }
  math(x: number, y: number, tex: string, fontSize = 30): MathShape {
    const m: MathShape = { id: newId(), type: 'math', x, y, tex, fontSize, color: this.ink };
    this.shapes.push(m);
    return m;
  }
  line(x1: number, y1: number, x2: number, y2: number, color = this.muted, heads: ArrowShape['heads'] = 'end'): void {
    this.shapes.push({ id: newId(), type: 'arrow', x1, y1, x2, y2, heads, color, size: 2.5 });
  }
}

export const DIAGRAMS: DiagramTemplate[] = [
  {
    id: 'neuron',
    name: 'Neuron',
    description: 'Inputs × weights → sum → activation → output',
    build(theme) {
      const b = new Builder(theme);
      const xs = [-120, 0, 120].map((y, i) => b.circle(-320, y, 36, `x${'₁₂₃'[i]}`, 'blue'));
      const sum = b.circle(0, 0, 54, 'Σ', 'orange', 34);
      const act = b.box(200, 0, 110, 80, 'f( )', 'purple', 26);
      const out = b.circle(380, 0, 40, 'y', 'green');
      xs.forEach((x, i) => {
        b.arrow(x, sum);
        b.text(-190, -78 + i * 70, `w${'₁₂₃'[i]}`, 20, { color: b.muted });
      });
      b.arrow(sum, act);
      b.arrow(act, out);
      b.text(0, 82, '+ b (bias)', 18, { center: true, color: b.muted });
      b.math(-150, 170, 'y = f\\left(\\sum_i w_i x_i + b\\right)', 30);
      return b.shapes;
    },
  },
  {
    id: 'mlp',
    name: 'Neural network',
    description: 'Input, two hidden layers, output — fully connected',
    build(theme) {
      const b = new Builder(theme);
      const layers = [3, 4, 4, 2];
      const names = ['Input', 'Hidden', 'Hidden', 'Output'];
      const accents: Accent[] = ['blue', 'purple', 'purple', 'green'];
      const nodes = layers.map((n, li) =>
        Array.from({ length: n }, (_, i) => b.circle(li * 220, (i - (n - 1) / 2) * 100, 30, '', accents[li])),
      );
      for (let li = 0; li < nodes.length - 1; li++)
        for (const a of nodes[li]) for (const c of nodes[li + 1]) b.arrow(a, c, { heads: 'none', size: 1.5 });
      names.forEach((n, li) => b.text(li * 220, 250, n, 20, { center: true, color: b.muted }));
      return b.shapes;
    },
  },
  {
    id: 'transformer',
    name: 'Transformer block',
    description: 'Embedding → attention → feed-forward → next token',
    build(theme) {
      const b = new Builder(theme);
      const W = 320,
        H = 62;
      const frame: RectShape = { id: newId(), type: 'rect', x: -210, y: -330, w: 420, h: 400, color: b.muted, size: 2, fill: 'rgba(142,142,147,0.08)' };
      b.shapes.push(frame);
      b.text(250, -130, '× N', 28, { center: true, color: b.muted });
      const input = b.box(0, 300, W, H, 'Input tokens', 'grey');
      const emb = b.box(0, 170, W, H, 'Embedding + position', 'blue');
      const attn = b.box(0, 20, W, H, 'Multi-head attention', 'orange');
      const n1 = b.box(0, -80, W, 46, 'Add & norm', 'grey', 18);
      const ff = b.box(0, -180, W, H, 'Feed-forward', 'purple');
      const n2 = b.box(0, -280, W, 46, 'Add & norm', 'grey', 18);
      const lin = b.box(0, -420, W, H, 'Linear + softmax', 'blue');
      const out = b.box(0, -540, W, H, 'Next-token probabilities', 'green');
      [input, emb, attn, n1, ff, n2, lin, out].reduce((a, c) => (b.arrow(a, c), c));
      return b.shapes;
    },
  },
  {
    id: 'attention',
    name: 'Attention matrix',
    description: 'How much each word looks at earlier words',
    build(theme) {
      const b = new Builder(theme);
      const toks = ['The', 'cat', 'sat', 'on', 'the', 'mat'];
      const weights = [
        [1],
        [0.35, 0.65],
        [0.1, 0.6, 0.3],
        [0.05, 0.2, 0.55, 0.2],
        [0.15, 0.1, 0.1, 0.35, 0.3],
        [0.05, 0.3, 0.15, 0.1, 0.1, 0.3],
      ];
      const c = 70;
      toks.forEach((t, i) => {
        // Row label, right-aligned against the grid.
        const probe: TextShape = { id: '', type: 'text', x: 0, y: 0, text: t, font: 'inter', fontSize: 22, color: '' };
        const m = measureText(probe);
        b.text(-16 - m.w, i * c + (c - 6) / 2 - m.h / 2, t, 22);
        b.text(i * c + (c - 6) / 2, -30, t, 22, { center: true });
        toks.forEach((_, j) => {
          const w = weights[i][j];
          b.shapes.push({
            id: newId(),
            type: 'rect',
            x: j * c,
            y: i * c,
            w: c - 6,
            h: c - 6,
            color: w === undefined ? b.muted : '#2997ff',
            size: 1,
            fill: w === undefined ? 'rgba(142,142,147,0.08)' : `rgba(41,151,255,${(0.08 + w * 0.85).toFixed(2)})`,
          });
          if (w !== undefined) b.text(j * c + (c - 6) / 2, i * c + (c - 6) / 2, w.toFixed(2), 15, { center: true });
        });
      });
      b.text(0, toks.length * c + 20, 'Each row adds up to 1. Grey = a word cannot look ahead.', 18, { color: b.muted });
      return b.shapes;
    },
  },
  {
    id: 'encdec',
    name: 'Encoder–decoder',
    description: 'Reads the input, then writes the output',
    build(theme) {
      const b = new Builder(theme);
      const enc = b.box(-220, 0, 260, 200, 'Encoder\nreads', 'blue', 26);
      const dec = b.box(220, 0, 260, 200, 'Decoder\nwrites', 'orange', 26);
      const inp = b.box(-220, 220, 260, 60, 'Input sentence', 'grey', 20);
      const outp = b.box(220, -220, 260, 60, 'Output, word by word', 'green', 20);
      const prev = b.box(220, 220, 260, 60, 'Words written so far', 'grey', 20);
      b.arrow(inp, enc);
      b.arrow(enc, dec);
      b.arrow(prev, dec);
      b.arrow(dec, outp);
      return b.shapes;
    },
  },
  {
    id: 'rag',
    name: 'RAG pipeline',
    description: 'Prepare documents once; answer each question from them',
    build(theme) {
      const b = new Builder(theme);
      b.text(-480, -170, 'PREPARE (once)', 18, { color: b.muted });
      b.text(-480, 50, 'ANSWER (every question)', 18, { color: b.muted });
      const row1 = [
        b.box(-390, -90, 170, 70, 'Documents', 'grey', 20),
        b.box(-170, -90, 170, 70, 'Split into\nchunks', 'blue', 18),
        b.box(50, -90, 170, 70, 'Embed', 'purple', 20),
        b.box(270, -90, 170, 70, 'Vector store', 'orange', 20),
      ];
      const row2 = [
        b.box(-390, 130, 170, 70, 'Question', 'grey', 20),
        b.box(-170, 130, 170, 70, 'Embed', 'purple', 20),
        b.box(50, 130, 170, 70, 'Search\ntop-k chunks', 'orange', 18),
        b.box(270, 130, 170, 70, 'LLM + chunks', 'blue', 20),
        b.box(490, 130, 170, 70, 'Answer\nwith sources', 'green', 18),
      ];
      row1.reduce((a, c) => (b.arrow(a, c), c));
      row2.reduce((a, c) => (b.arrow(a, c), c));
      b.arrow(row1[3], row2[2], { dashed: true });
      return b.shapes;
    },
  },
  {
    id: 'agent',
    name: 'Agent loop',
    description: 'Think → act with a tool → observe → repeat',
    build(theme) {
      const b = new Builder(theme);
      const goal = b.box(-380, 0, 170, 70, 'Goal', 'grey', 22);
      const think = b.box(-80, -150, 200, 80, 'Think\n(model)', 'blue', 20);
      const act = b.box(200, 0, 200, 80, 'Act\n(call a tool)', 'orange', 20);
      const obs = b.box(-80, 150, 200, 80, 'Observe\n(tool result)', 'purple', 20);
      const ans = b.box(-80, -330, 200, 70, 'Answer', 'green', 22);
      b.arrow(goal, think);
      b.arrow(think, act);
      b.arrow(act, obs);
      b.arrow(obs, think);
      b.arrow(think, ans, { dashed: true });
      b.text(-60, -235, 'done?', 16, { color: b.muted });
      b.text(-80, 0, 'repeat until\ndone or limit', 18, { center: true, color: b.muted });
      return b.shapes;
    },
  },
  {
    id: 'tokens',
    name: 'Tokens',
    description: 'A sentence split into tokens, each with an id',
    build(theme) {
      const b = new Builder(theme);
      const toks = ['Your', ' refund', ' will', ' reach', ' you', ' within', ' 7', ' days'];
      const ids = [7927, 35258, 738, 7627, 481, 3518, 220, 2849];
      let x = 0;
      toks.forEach((t, i) => {
        const w = Math.max(70, measureText({ id: '', type: 'text', x: 0, y: 0, text: t, font: 'mono', fontSize: 24, color: '' }).w + 28);
        b.box(x + w / 2, 0, w, 60, '', i % 2 ? 'blue' : 'orange');
        b.text(x + w / 2, 0, t.replace(/^ /, '␣'), 24, { center: true, font: 'mono' });
        b.text(x + w / 2, 58, String(ids[i]), 16, { center: true, color: b.muted, font: 'mono' });
        x += w + 8;
      });
      b.text(0, 100, 'token ids (illustrative)', 16, { color: b.muted });
      return b.shapes;
    },
  },
  {
    id: 'embedding',
    name: 'Embedding vector',
    description: 'A word becomes a list of numbers',
    build(theme) {
      const b = new Builder(theme);
      const word = b.box(-330, 0, 150, 70, '“refund”', 'grey', 24);
      const model = b.box(-120, 0, 160, 70, 'Embedding\nmodel', 'purple', 18);
      const vals = ['0.21', '-1.37', '0.88', '0.04', '…', '0.05'];
      const cells = vals.map((v, i) => b.box(80 + i * 78, 0, 74, 60, v, 'blue', 18));
      b.arrow(word, model);
      b.arrow(model, cells[0]);
      b.text(80 + 2.5 * 78, 58, '768 numbers — similar meanings land close together', 16, { center: true, color: b.muted });
      return b.shapes;
    },
  },
  {
    id: 'training',
    name: 'Training loop',
    description: 'Predict → measure the loss → adjust the weights',
    build(theme) {
      const b = new Builder(theme);
      const data = b.box(-360, 0, 170, 70, 'Training data', 'grey', 20);
      const model = b.box(-120, 0, 170, 70, 'Model', 'blue', 22);
      const pred = b.box(120, 0, 170, 70, 'Prediction', 'purple', 20);
      const loss = b.box(360, 0, 170, 70, 'Loss\n(how wrong)', 'pink', 18);
      const label = b.box(360, -150, 170, 60, 'Right answer', 'green', 18);
      const grad = b.box(120, 160, 220, 70, 'Gradients\nupdate weights', 'orange', 18);
      b.arrow(data, model);
      b.arrow(model, pred);
      b.arrow(pred, loss);
      b.arrow(label, loss);
      b.arrow(loss, grad);
      b.arrow(grad, model);
      return b.shapes;
    },
  },
  {
    id: 'loss',
    name: 'Loss curve',
    description: 'Training loss falling over steps',
    build(theme) {
      const b = new Builder(theme);
      b.line(0, 300, 0, -20, b.muted);
      b.line(0, 300, 620, 300, b.muted);
      const pts: number[] = [];
      for (let i = 0; i <= 40; i++) {
        const x = 20 + i * 14.5;
        const y = 40 + 230 * Math.exp(-i / 8) + 12 * Math.sin(i * 1.7) * Math.exp(-i / 20);
        pts.push(Math.round(x), Math.round(y));
      }
      b.shapes.push({ id: newId(), type: 'poly', points: pts, closed: false, arrow: false, color: '#ff9f0a', size: 4 });
      b.text(310, 330, 'training step', 20, { center: true, color: b.muted });
      b.text(-40, -50, 'loss', 20, { color: b.muted });
      return b.shapes;
    },
  },
];
