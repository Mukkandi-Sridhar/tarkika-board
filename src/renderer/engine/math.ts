// LaTeX → SVG with MathJax (fully offline; glyphs are vector paths, so no fonts are needed).
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import type { MathShape } from '../../shared/model';

/** 1 ex in MathJax's TeX fonts ≈ 0.442 em. */
const EX_PER_EM = 0.442;

interface Rendered {
  svg: string;
  wEx: number;
  hEx: number;
  error: string | null;
}

let mj: { convert: (tex: string) => string } | null = null;
function engine() {
  if (!mj) {
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const doc = mathjax.document('', {
      InputJax: new TeX({ packages: AllPackages.filter((p: string) => p !== 'bussproofs'), formatError: (_jax: unknown, err: Error) => { throw err; } }),
      OutputJax: new SVG({ fontCache: 'local' }),
    });
    mj = { convert: (tex) => adaptor.innerHTML(doc.convert(tex, { display: true }) as never) };
  }
  return mj;
}

const cache = new Map<string, Rendered>();

export function renderTex(tex: string): Rendered {
  const key = tex.trim();
  let r = cache.get(key);
  if (r) return r;
  try {
    const svg = engine().convert(key || '\\square');
    const w = /width="([\d.]+)ex"/.exec(svg);
    const h = /height="([\d.]+)ex"/.exec(svg);
    r = { svg, wEx: w ? parseFloat(w[1]) : 4, hEx: h ? parseFloat(h[1]) : 2, error: null };
  } catch (err) {
    // Show the mistake instead of failing: red text with the message.
    const msg = (err as Error).message || 'Invalid LaTeX';
    const safe = msg.replace(/[<>&]/g, '');
    r = {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(8, safe.length * 0.55)}ex" height="2.2ex" viewBox="0 0 ${Math.max(8, safe.length * 0.55) * 10} 22"><text x="0" y="16" font-size="14" font-family="sans-serif" fill="#ff453a">${safe}</text></svg>`,
      wEx: Math.max(8, safe.length * 0.55),
      hEx: 2.2,
      error: msg,
    };
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, r);
  return r;
}

export function mathSize(s: Pick<MathShape, 'tex' | 'fontSize'>): { w: number; h: number } {
  const r = renderTex(s.tex);
  const ex = s.fontSize * EX_PER_EM;
  return { w: r.wEx * ex, h: r.hEx * ex };
}

const images = new Map<string, HTMLImageElement>();

/** A ready-to-draw image of the formula in the given colour (null while it decodes). */
export function mathImage(s: MathShape, onLoad: () => void): HTMLImageElement | null {
  const key = `${s.color}|${s.tex}`;
  let img = images.get(key);
  if (!img) {
    const r = renderTex(s.tex);
    const svg = r.svg.replace(/currentColor/g, s.color).replace(/style="[^"]*"/, '');
    img = new Image();
    img.onload = onLoad;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    if (images.size > 400) images.clear();
    images.set(key, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}
