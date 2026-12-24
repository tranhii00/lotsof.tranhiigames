import { useState, useEffect } from 'react';
import { BOARD_SIZE } from '../constants';
import styles from './Board.module.css';

const COL_LABELS = Array.from({ length: BOARD_SIZE }, (_, i) => String.fromCharCode(65 + i));
const STAR_POINTS = new Set(['3-3', '3-11', '7-7', '11-3', '11-11']);

export default function Board({
  board,
  mySymbol,
  isMyTurn,
  lastMove,
  winningLine,
  gameEnded,
  confirmMode,
  onMove,
}) {
  const [pendingCell, setPendingCell] = useState(null);

  // Clear preview selection whenever turn changes, board updates, or game ends
  useEffect(() => {
    setPendingCell(null);
  }, [isMyTurn, lastMove, gameEnded, confirmMode]);

  const winSet = new Set((winningLine || []).map((p) => `${p.r}-${p.c}`));
  const canInteract = isMyTurn && !gameEnded;

  const handleCellClick = (r, c) => {
    if (!canInteract || board[r][c] !== null) return;
    if (confirmMode) {
      if (pendingCell && pendingCell.r === r && pendingCell.c === c) {
        onMove(r, c);
        setPendingCell(null);
      } else {
        setPendingCell({ r, c });
      }
    } else {
      onMove(r, c);
    }
  };

  let lineCoords = null;
  if (winningLine && winningLine.length >= 2) {
    const sorted = [...winningLine].sort((a, b) => a.r - b.r || a.c - b.c);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    lineCoords = {
      x1: ((first.c + 0.5) / BOARD_SIZE) * 100,
      y1: ((first.r + 0.5) / BOARD_SIZE) * 100,
      x2: ((last.c + 0.5) / BOARD_SIZE) * 100,
      y2: ((last.r + 0.5) / BOARD_SIZE) * 100,
    };
  }

  const ghostChar = mySymbol === 'X' ? '✕' : '◯';

  return (
    <div className={styles.wrapper}>
      <div className={styles.boardFrame}>
        {/* Top Column Coordinates A..O */}
        <div className={styles.colHeader} aria-hidden="true">
          <span className={styles.cornerSpacer} />
          {COL_LABELS.map((lbl) => (
            <span key={lbl} className={styles.coordLabel}>
              {lbl}
            </span>
          ))}
        </div>

        <div className={styles.boardRow}>
          {/* Left Row Coordinates 1..15 */}
          <div className={styles.rowHeader} aria-hidden="true">
            {Array.from({ length: BOARD_SIZE }, (_, r) => (
              <span key={r} className={`${styles.coordLabel} tabular-nums`}>
                {r + 1}
              </span>
            ))}
          </div>

          {/* 15x15 Grid */}
          <div
            className={`${styles.grid} ${canInteract ? styles.activeBoard : ''}`}
            role="grid"
            aria-label="Bàn cờ Caro 15 nhân 15"
            data-ghost={ghostChar}
          >
            {board.map((row, r) =>
              row.map((val, c) => {
                const key = `${r}-${c}`;
                const isLast = lastMove && lastMove.r === r && lastMove.c === c;
                const isWin = winSet.has(key);
                const isPending = pendingCell && pendingCell.r === r && pendingCell.c === c;
                const isStar = !val && STAR_POINTS.has(key);
                const disabled = !canInteract || val !== null;

                return (
                  <button
                    key={key}
                    type="button"
                    role="gridcell"
                    disabled={disabled}
                    aria-label={`Cột ${COL_LABELS[c]} hàng ${r + 1}${val ? `, quân ${val}` : ', trống'}`}
                    className={[
                      styles.cell,
                      !disabled ? styles.playable : '',
                      val === 'X' ? styles.cellX : '',
                      val === 'O' ? styles.cellO : '',
                      isLast ? styles.lastMove : '',
                      isWin ? styles.winCell : '',
                      isPending ? styles.pendingCell : '',
                      mySymbol === 'X' ? styles.ghostX : styles.ghostO,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => handleCellClick(r, c)}
                  >
                    {isStar && <span className={styles.starDot} aria-hidden="true" />}
                    {val && (
                      <span className={styles.marker} aria-hidden="true">
                        {val === 'X' ? '✕' : '◯'}
                      </span>
                    )}
                    {!val && isPending && (
                      <span className={styles.pendingMarker} aria-hidden="true">
                        {ghostChar}
                      </span>
                    )}
                  </button>
                );
              })
            )}

            {lineCoords && (
              <svg
                className={styles.winSvg}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <line
                  x1={lineCoords.x1}
                  y1={lineCoords.y1}
                  x2={lineCoords.x2}
                  y2={lineCoords.y2}
                  pathLength="1"
                  className={styles.winLine}
                />
              </svg>
            )}
          </div>
        </div>
      </div>

      {/* Tap-to-confirm action bar for mobile precision */}
      {confirmMode && pendingCell && canInteract && (
        <div className={styles.confirmStrip}>
          <span className={`${styles.confirmCoord} tabular-nums`}>
            Ô đang chọn: <strong>{COL_LABELS[pendingCell.c]}{pendingCell.r + 1}</strong>
          </span>
          <div className={styles.confirmActions}>
            <button
              type="button"
              className={styles.confirmCancelBtn}
              onClick={() => setPendingCell(null)}
            >
              Hủy
            </button>
            <button
              type="button"
              className={styles.confirmPlaceBtn}
              onClick={() => {
                onMove(pendingCell.r, pendingCell.c);
                setPendingCell(null);
              }}
            >
              Đánh ô này
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
