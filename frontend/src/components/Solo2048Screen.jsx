import { useCallback, useEffect, useRef, useState } from 'react';
import { GOAL, SIZE, canUndo, isWaiting, keepPlaying, move, newGame, undo } from '../utils/rules2048';
import { loadBest, loadGame, saveGame } from '../utils/store2048';
import { isUiFocused } from '../utils/uiFocus';
import { sfx } from '../utils/sfx';
import AudioControl from './AudioControl';
import styles from './Solo2048Screen.module.css';

// Physical keys, so WASD also works while a Vietnamese input method is on
const KEYS = {
  ArrowUp: 'up',
  ArrowRight: 'right',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  KeyW: 'up',
  KeyD: 'right',
  KeyS: 'down',
  KeyA: 'left',
};
const SWIPE_PX = 18;
const MESSAGE_MS = 600; // The win and game-over messages wait this long (`.late` in the CSS)
const CELLS = Array.from({ length: SIZE * SIZE }, (_, i) => i);

const freshSeed = () => Math.floor(Math.random() * 2 ** 32);
const showNumber = (n) => n.toLocaleString('vi-VN');

function Tile({ tile, leaving = false }) {
  const { value, r, c, kind } = tile;
  const look = value > GOAL ? styles.beyond : styles[`v${value}`];
  return (
    <div
      className={`${styles.tile} ${leaving ? styles.leaving : ''} ${kind ? styles[kind] : ''}`}
      style={{ '--r': r, '--c': c }}
      data-value={value}
      aria-hidden={leaving || undefined}
    >
      <span className={`${styles.face} ${look}`} data-digits={String(value).length} data-exp={Math.log2(value)}>
        {value}
      </span>
    </div>
  );
}

/** 2048 for one player. Runs entirely on this device: no room, no server. */
export default function Solo2048Screen({ onExit }) {
  const [game, setGame] = useState(() => loadGame() || newGame(freshSeed(), 1, loadBest()));
  const [best, setBest] = useState(() => Math.max(loadBest(), game.score));
  const [asking, setAsking] = useState(false); // "Throw this game away?"
  const playRef = useRef(null);
  // Always the latest game, also between two quick swipes that come before React has drawn the first
  const gameRef = useRef(game);
  const askingRef = useRef(asking);
  askingRef.current = asking;
  const bestRef = useRef(best);
  const messageAt = useRef(performance.now() + MESSAGE_MS);

  const apply = useCallback((next) => {
    gameRef.current = next;
    setGame(next);
    bestRef.current = saveGame(next, bestRef.current);
    setBest(bestRef.current);
  }, []);

  const push = useCallback(
    (dir) => {
      const now = gameRef.current;
      if (askingRef.current) return;
      const next = move(now, dir);
      if (next === now) return;
      apply(next);
      if (isWaiting(next)) messageAt.current = performance.now() + MESSAGE_MS;
      if (next.won && !now.won) sfx.playWin();
      else if (next.over) sfx.playLose();
      else sfx.playTiles(Math.max(0, ...next.tiles.filter((t) => t.kind === 'merged').map((t) => Math.log2(t.value))));
    },
    [apply]
  );

  const restart = useCallback(() => {
    setAsking(false);
    apply(newGame(freshSeed(), gameRef.current.nextId, bestRef.current));
  }, [apply]);

  const askRestart = useCallback(() => {
    const now = gameRef.current;
    if (now.score === 0 || now.over) restart();
    else setAsking(true);
  }, [restart]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isUiFocused()) return;
      if (e.key === 'Escape') setAsking(false);
      const now = gameRef.current;
      if (e.key === 'Enter') {
        // Answers the message on the board, once it can be read and unless a button has the focus
        if (e.repeat || askingRef.current || !isWaiting(now) || document.activeElement !== document.body) return;
        if (performance.now() < messageAt.current) return;
        if (now.over) restart();
        else apply(keepPlaying(now));
        return;
      }
      const dir = KEYS[e.code];
      if (!dir) return;
      e.preventDefault();
      if (!e.repeat) push(dir); // A key held down would run the board full in a second
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [apply, push, restart]);

  // Swipes count anywhere below the header, as soon as the finger has clearly gone one way
  useEffect(() => {
    const el = playRef.current;
    let start = null;
    const down = (e) => {
      // A second finger cancels the swipe; a touch that closes the volume panel is not one
      const counts = e.isPrimary && e.button === 0 && !e.target.closest('button') && !isUiFocused();
      start = counts ? { x: e.clientX, y: e.clientY } : null;
    };
    const track = (e) => {
      if (!start || !e.isPrimary) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
      start = null;
      if (Math.abs(dx) > Math.abs(dy)) push(dx > 0 ? 'right' : 'left');
      else push(dy > 0 ? 'down' : 'up');
    };
    const end = () => {
      start = null;
    };
    // Without this the browser takes a fast swipe for a scroll and swallows the next tap, e.g. on "Hoàn tác"
    const noScroll = (e) => e.preventDefault();
    el.addEventListener('touchmove', noScroll, { passive: false });
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', track);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      el.removeEventListener('touchmove', noScroll);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', track);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [push]);

  // One stable order, so React never moves a tile in the page: that would cut its slide short
  const tiles = [...game.leaving.map((tile) => ({ tile, leaving: true })), ...game.tiles.map((tile) => ({ tile }))].sort(
    (a, b) => a.tile.id - b.tile.id
  );
  const wonNow = game.won && !game.keepPlaying; // Also when that very move left no other
  const newRecord = game.score === best && game.score > game.bestBefore;
  const undoButton = (className) => (
    <button type="button" className={className} disabled={asking || !canUndo(game)} onClick={() => apply(undo(gameRef.current))}>
      Hoàn tác ({game.undosLeft})
    </button>
  );

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={styles.quiet} onClick={onExit}>
          ← Trang chủ
        </button>
        <AudioControl compact />
      </header>

      <main className={styles.play} ref={playRef}>
        <div className={styles.info}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>2048</h1>
            <dl className={styles.scores}>
              <div className={styles.score}>
                <dt>Điểm</dt>
                <dd className="tabular-nums" data-testid="score">{showNumber(game.score)}</dd>
                {game.gained > 0 && (
                  <span key={game.moves} className={styles.gain} aria-hidden="true">
                    +{showNumber(game.gained)}
                  </span>
                )}
              </div>
              <div className={styles.score}>
                <dt>Kỷ lục</dt>
                <dd className="tabular-nums" data-testid="best">{showNumber(best)}</dd>
              </div>
            </dl>
          </div>
          <div className={styles.buttons}>
            {undoButton(styles.quiet)}
            <button type="button" className={styles.primary} onClick={askRestart}>
              Ván mới
            </button>
          </div>
          <p className={styles.hint}>Vuốt hoặc bấm phím mũi tên để dồn các ô. Hai ô cùng số chạm nhau thì gộp lại.</p>
        </div>

        <div className={styles.slot}>
          <div className={styles.board} role="group" aria-label="Bàn 2048">
            {CELLS.map((i) => (
              <div key={i} className={styles.cell} style={{ '--r': Math.floor(i / SIZE), '--c': i % SIZE }} />
            ))}
            {tiles.map(({ tile, leaving }) => (
              <Tile key={tile.id} tile={tile} leaving={leaving} />
            ))}

            {asking && (
              <div className={styles.overlay} role="alertdialog" aria-label="Bỏ ván này?">
                <p className={styles.overlayTitle}>Bỏ ván này?</p>
                <div className={styles.overlayButtons}>
                  <button type="button" className={styles.primary} autoFocus onClick={() => setAsking(false)}>
                    Chơi tiếp
                  </button>
                  <button type="button" className={styles.quiet} onClick={restart}>
                    Ván mới
                  </button>
                </div>
              </div>
            )}
            {!asking && game.over && (
              <div className={`${styles.overlay} ${styles.late} ${wonNow ? styles.win : ''}`} role="status">
                <p className={styles.overlayTitle}>{wonNow ? 'Bạn đã ghép được 2048!' : 'Hết nước đi'}</p>
                <p className={styles.overlayText}>
                  {wonNow && 'Bàn cũng vừa hết nước đi. '}
                  {newRecord ? 'Kỷ lục mới: ' : 'Bạn được '}
                  {showNumber(game.score)} điểm
                </p>
                <div className={styles.overlayButtons}>
                  <button type="button" className={styles.primary} onClick={restart}>
                    Ván mới
                  </button>
                  {canUndo(game) && undoButton(styles.quiet)}
                </div>
              </div>
            )}
            {!asking && wonNow && !game.over && (
              <div className={`${styles.overlay} ${styles.late} ${styles.win}`} role="status">
                <p className={styles.overlayTitle}>Bạn đã ghép được 2048!</p>
                <div className={styles.overlayButtons}>
                  <button type="button" className={styles.primary} onClick={() => apply(keepPlaying(gameRef.current))}>
                    Chơi tiếp
                  </button>
                  <button type="button" className={styles.quiet} onClick={restart}>
                    Ván mới
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
