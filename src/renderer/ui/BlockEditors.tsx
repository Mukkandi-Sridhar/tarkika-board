// Editors for code blocks (in place, monospace) and math formulas (LaTeX with a live preview).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Board, CodeEditRequest, MathEditRequest } from '../engine/board';
import { CODE_LANGS, type CodeLang } from '../../shared/model';
import { CODE_FONT, CODE_LINE, codePadding } from '../engine/code';
import { renderTex } from '../engine/math';

export function CodeEditor({ board, req, onDone }: { board: Board; req: CodeEditRequest; onDone: (code: string, lang: CodeLang) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [code, setCode] = useState(req.code);
  const [lang, setLang] = useState<CodeLang>(req.lang);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone(ref.current?.value ?? code, lang);
  };
  useEffect(() => {
    ref.current?.focus();
    if (req.isNew) ref.current?.select();
  }, [req.isNew]);

  const z = board.cam.z;
  const fs = req.fontSize * z;
  const pad = codePadding(fs);
  const p = board.worldToScreen(req.x, req.y);
  const lines = code.split('\n');
  const cols = Math.max(24, ...lines.map((l) => l.length + 2));

  return (
    <div className="code-editor" style={{ left: p.x, top: p.y }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="code-editor-bar">
        <select className="select" value={lang} onChange={(e) => setLang(e.target.value as CodeLang)} onMouseDown={(e) => e.stopPropagation()} aria-label="Language">
          {CODE_LANGS.map((l) => (
            <option key={l} value={l}>
              {l === 'text' ? 'Plain text' : l[0].toUpperCase() + l.slice(1)}
            </option>
          ))}
        </select>
        <button className="btn small primary" onMouseDown={(e) => e.preventDefault()} onClick={finish}>
          Done
        </button>
      </div>
      <textarea
        ref={ref}
        value={code}
        spellCheck={false}
        onChange={(e) => setCode(e.target.value)}
        onBlur={(e) => {
          // Clicking the language menu or Done keeps the editor open.
          if (e.relatedTarget && (e.currentTarget.parentElement?.contains(e.relatedTarget as Node) ?? false)) return;
          finish();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            finish();
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: a, selectionEnd: b } = t;
            const next = code.slice(0, a) + '    ' + code.slice(b);
            setCode(next);
            requestAnimationFrame(() => t.setSelectionRange(a + 4, a + 4));
          }
        }}
        style={{
          fontFamily: CODE_FONT,
          fontSize: fs,
          lineHeight: CODE_LINE,
          padding: `${pad.top}px ${pad.x}px ${pad.bottom}px`,
          width: `calc(${cols}ch + ${pad.x * 2}px)`,
          height: lines.length * fs * CODE_LINE + pad.top + pad.bottom + fs,
        }}
      />
    </div>
  );
}

const SNIPPETS: { label: string; tex: string }[] = [
  { label: 'Fraction', tex: '\\frac{a}{b}' },
  { label: 'Softmax', tex: '\\mathrm{softmax}(z_i) = \\frac{e^{z_i}}{\\sum_j e^{z_j}}' },
  { label: 'Attention', tex: '\\mathrm{Attention}(Q,K,V) = \\mathrm{softmax}\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right)V' },
  { label: 'Neuron', tex: 'y = f\\left(\\sum_i w_i x_i + b\\right)' },
  { label: 'Cross-entropy', tex: '\\mathcal{L} = -\\sum_i y_i \\log \\hat{y}_i' },
  { label: 'Gradient step', tex: '\\theta \\leftarrow \\theta - \\eta \\nabla_\\theta \\mathcal{L}' },
  { label: 'Cosine similarity', tex: '\\cos(\\mathbf{a},\\mathbf{b}) = \\frac{\\mathbf{a}\\cdot\\mathbf{b}}{\\lVert\\mathbf{a}\\rVert\\,\\lVert\\mathbf{b}\\rVert}' },
  { label: 'Bayes', tex: 'P(A \\mid B) = \\frac{P(B \\mid A)\\,P(A)}{P(B)}' },
  { label: 'Sigmoid', tex: '\\sigma(x) = \\frac{1}{1 + e^{-x}}' },
  { label: 'Matrix', tex: '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}' },
];

export function MathEditor({ req, onDone, onCancel }: { req: MathEditRequest; onDone: (tex: string) => void; onCancel: () => void }) {
  const [tex, setTex] = useState(req.tex);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const preview = useMemo(() => renderTex(tex || '\\square'), [tex]);
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg.replace(/currentColor/g, '#f5f5f7'))}`, [preview]);

  return (
    <div className="modal-backdrop" onPointerDown={onCancel}>
      <div className="modal wide math-modal" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Math formula">
        <div className="modal-head">
          <h2>{req.isNew ? 'Insert a formula' : 'Edit formula'}</h2>
        </div>
        <div className="math-preview">{tex.trim() ? <img src={src} alt="Formula preview" style={{ height: `${Math.max(2, preview.hEx) * 0.9}em` }} /> : <span className="muted">Preview appears here</span>}</div>
        {preview.error && tex.trim() && <div className="math-error">{preview.error}</div>}
        <textarea
          ref={ref}
          className="input math-input"
          value={tex}
          spellCheck={false}
          placeholder="LaTeX, e.g. \frac{QK^T}{\sqrt{d_k}}"
          onChange={(e) => setTex(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') onCancel();
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
              e.preventDefault();
              onDone(tex);
            }
          }}
        />
        <div className="snippets">
          {SNIPPETS.map((s) => (
            <button key={s.label} className="btn small" onClick={() => setTex(s.tex)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onDone(tex)} disabled={!tex.trim() && req.isNew}>
            {req.isNew ? 'Insert' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
