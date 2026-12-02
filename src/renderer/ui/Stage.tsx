// The audience window: only the board, exactly as the presenter sees it. Share THIS window in Zoom / Meet / Teams.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Board } from '../engine/board';
import { emptyBoard } from '../../shared/model';

export function Stage() {
  const ref = useRef<HTMLDivElement>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [connected, setConnected] = useState(false);
  const [watermark, setWatermark] = useState(true);

  useEffect(() => {
    // This is the name you pick in Zoom / Meet / Teams › Share › Window.
    document.title = 'Tarkika Board — Stage';
    const b = new Board({ mode: 'stage', doc: emptyBoard('stage00', ''), container: ref.current! });
    (window as unknown as { __tkbStage: Board }).__tkbStage = b; // diagnostics & end-to-end tests
    setBoard(b);
    const off = window.tkb.stage.onMessage((msg) => {
      if (msg.kind === 'snapshot') setConnected(true);
      if (msg.kind === 'prefs') setWatermark(msg.watermark);
      b.receive(msg);
    });
    void document.fonts.ready.then(() => b.refresh());
    window.tkb.stage.ready();
    return () => {
      off();
      b.dispose();
    };
  }, []);

  const theme = useSyncExternalStore(
    (cb) => (board ? board.subscribe(cb) : () => {}),
    () => board?.ui.theme ?? 'dark',
  );

  return (
    <div className="stage">
      <div className="stage-canvas" ref={ref} />
      {connected && watermark && <img className="stage-mark" src={theme === 'light' ? './kik-mark-ink.svg' : './kik-mark-paper.svg'} alt="" />}
      {!connected && (
        <div className="stage-wait">
          <img src="./tarkika-logo-paper.svg" alt="Tarkika" />
          <span>Connecting to the board…</span>
        </div>
      )}
    </div>
  );
}
