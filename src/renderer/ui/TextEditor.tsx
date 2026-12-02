// In-place text editing on the board. Enter adds a line; Esc or clicking away finishes.
import { useEffect, useRef, useState } from 'react';
import type { Board, TextEditRequest } from '../engine/board';
import { fontCss } from '../../shared/model';
import { LINE_HEIGHT } from '../engine/render';

export function TextEditor({ board, req, onDone }: { board: Board; req: TextEditRequest; onDone: (text: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(req.text);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone(ref.current?.value ?? text);
  };

  useEffect(() => {
    // Focus now, and once more after the click that opened the editor has fully finished.
    ref.current?.focus();
    const id = requestAnimationFrame(() => {
      const el = ref.current;
      if (el && document.activeElement !== el) el.focus();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const p = board.worldToScreen(req.x, req.y);
  const fs = req.fontSize * board.cam.z;
  const lines = (text || ' ').split('\n');
  const cols = Math.max(4, ...lines.map((l) => l.length + 2));

  return (
    <textarea
      ref={ref}
      className="text-editor"
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) finish();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: p.x,
        top: p.y,
        fontFamily: fontCss(req.font),
        fontSize: fs,
        lineHeight: LINE_HEIGHT,
        color: req.color,
        width: `${cols * 0.62}em`,
        height: `${lines.length * LINE_HEIGHT + 0.3}em`,
      }}
      placeholder="Type…"
    />
  );
}
