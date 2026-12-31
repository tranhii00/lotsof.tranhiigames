import { useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeAvatar } from '../constants';
import {
  getValidOthelloMovesMap,
  othelloCoordLabel,
} from '../../shared/othelloRules.js';
import GameShell from './GameShell';
import Timer from './Timer';
import styles from './OthelloScreen.module.css';

const STAR_INTERSECTIONS_8X8 = [
  { key: '2-2', left: '25%', top: '25%' },
  { key: '2-6', left: '75%', top: '25%' },
  { key: '6-2', left: '25%', top: '75%' },
  { key: '6-6', left: '75%', top: '75%' },
];

export default function OthelloScreen({
  roomId,
  othello,
  players,
  mePlayer,
  oppPlayer,
  socketId,
  timerInfo,
  chatMsgs,
  settings,
  onMove,
  onClearPass,
  onChat,
  onForfeit,
  onLeave,
}) {
  const [confirmMode, setConfirmMode] = useState(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  );
  const [hoveredCell, setHoveredCell] = useState(null); // { r, c } | null
  const [pendingCell, setPendingCell] = useState(null); // { r, c } | null
  const [invalidKey, setInvalidKey] = useState(null); // "r-c" | null

  // Skip replay animation on F5 mid-game mount; animate every new live move afterward
  const mountMoveCountRef = useRef(othello.moveCount || 0);
  useEffect(() => {
    if ((othello.moveCount || 0) < mountMoveCountRef.current) {
      mountMoveCountRef.current = othello.moveCount || 0;
    }
  }, [othello.moveCount]);
  const shouldAnimateLatest = (othello.moveCount || 0) > mountMoveCountRef.current;

  const size = othello.size === 6 ? 6 : 8;
  const board = othello.board;
  const myColor = othello.myColor; // 'B' | 'W' | null
  const isMyTurn = Boolean(myColor && othello.turn === myColor && !othello.gameEnded);
  const showHints = othello.settings?.showHints ?? settings?.othello?.showHints ?? true;

  const blackPlayer = players?.[othello.blackPlayerId];
  const whitePlayer = players?.[othello.whitePlayerId];
  const blackAv = sanitizeAvatar(blackPlayer?.avatar);
  const whiteAv = sanitizeAvatar(whitePlayer?.avatar);

  const counts = othello.counts || { B: 2, W: 2, empty: size * size - 4 };
  const totalDiscs = Math.max(1, counts.B + counts.W);
  const blackPct = (counts.B / totalDiscs) * 100;

  // Clear local interaction previews when board advances or turn ends
  useEffect(() => {
    setPendingCell(null);
    setHoveredCell(null);
  }, [othello.moveCount, othello.turn, othello.gameEnded]);

  // Auto-dismiss non-blocking Forced Pass toast banner
  useEffect(() => {
    if (!othello.passNotice?.id) return undefined;
    const t = setTimeout(() => {
      onClearPass?.();
    }, 2900);
    return () => clearTimeout(t);
  }, [othello.passNotice?.id, onClearPass]);

  // Clear brief illegal-cell shake in Pro mode
  useEffect(() => {
    if (!invalidKey) return undefined;
    const t = setTimeout(() => setInvalidKey(null), 340);
    return () => clearTimeout(t);
  }, [invalidKey]);

  const validMovesMap = useMemo(() => {
    if (!isMyTurn || !myColor) return {};
    return getValidOthelloMovesMap(board, myColor);
  }, [board, isMyTurn, myColor]);

  const legalCount = useMemo(() => Object.keys(validMovesMap).length, [validMovesMap]);

  const lastFlipsDelayMap = useMemo(() => {
    const map = new Map();
    if (!shouldAnimateLatest || !othello.lastFlips?.length) return map;
    const origin = othello.lastMove;
    for (let i = 0; i < othello.lastFlips.length; i++) {
      const f = othello.lastFlips[i];
      const dist = origin
        ? Math.max(Math.abs(f.r - origin.r), Math.abs(f.c - origin.c))
        : 1;
      map.set(`${f.r}-${f.c}`, Math.max(0, dist - 1) * 48);
    }
    return map;
  }, [shouldAnimateLatest, othello.lastFlips, othello.lastMove]);

  const previewOrigin = pendingCell || hoveredCell;
  const previewFlipSet = useMemo(() => {
    const set = new Set();
    if (!showHints || !isMyTurn || !previewOrigin) return set;
    const flips = validMovesMap[`${previewOrigin.r}-${previewOrigin.c}`];
    if (!flips) return set;
    for (let i = 0; i < flips.length; i++) {
      set.add(`${flips[i].r}-${flips[i].c}`);
    }
    return set;
  }, [showHints, isMyTurn, previewOrigin, validMovesMap]);

  const colLabels = useMemo(
    () => Array.from({ length: size }, (_, c) => String.fromCharCode(65 + c)),
    [size]
  );
  const rowLabels = useMemo(() => Array.from({ length: size }, (_, r) => r + 1), [size]);

  const handleCellClick = (r, c) => {
    if (!isMyTurn || board[r]?.[c] !== null) return;
    const key = `${r}-${c}`;
    const flips = validMovesMap[key];
    if (!flips || flips.length === 0) {
      if (!showHints) {
        setInvalidKey(key);
        setPendingCell(null);
      }
      return;
    }

    if (confirmMode) {
      if (pendingCell && pendingCell.r === r && pendingCell.c === c) {
        setPendingCell(null);
        onMove(r, c);
      } else {
        setPendingCell({ r, c });
      }
    } else {
      onMove(r, c);
    }
  };

  const confirmPending = () => {
    if (!pendingCell || !isMyTurn) return;
    const { r, c } = pendingCell;
    setPendingCell(null);
    onMove(r, c);
  };

  const pendingFlipCount = pendingCell
    ? validMovesMap[`${pendingCell.r}-${pendingCell.c}`]?.length || 0
    : 0;

  const passNotice = othello.passNotice;
  const passText = passNotice
    ? passNotice.playerId === socketId
      ? `Bạn không còn nước đi hợp lệ — mất lượt! ${passNotice.nextPlayerName} đi tiếp.`
      : myColor
        ? `${passNotice.playerName} không còn nước đi hợp lệ — bạn được đi tiếp!`
        : `${passNotice.playerName} không còn nước đi hợp lệ — ${passNotice.nextPlayerName} đi tiếp.`
    : '';

  const myColorLabel = myColor === 'B' ? 'Đen' : myColor === 'W' ? 'Trắng' : '';

  return (
    <GameShell
      title="Cờ Lật Othello"
      roomId={roomId}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      onForfeit={onForfeit}
      canForfeit={!othello.gameEnded}
      compactLandscape
      headerCenter={<Timer timerInfo={timerInfo} turnDuration={othello.turnDuration} />}
    >
      <div className={styles.arena} data-board-stage>
        {/* Player Turn & Disc Count Strip */}
        <div className={styles.turnBar}>
          <div
            className={`${styles.playerChip} ${
              othello.turn === 'B' && !othello.gameEnded ? styles.activeBlack : ''
            }`}
          >
            <span className={`${styles.miniDisc} ${styles.miniBlack}`} aria-hidden="true" />
            <span className={styles.avatar} style={{ background: blackAv.color }} aria-hidden="true">
              {blackAv.emoji}
            </span>
            <div className={styles.pMeta}>
              <span className={styles.pName}>
                {blackPlayer?.name || 'Đen'}
              </span>
              <span className={styles.pRoleBlack}>
                {othello.blackPlayerId === socketId ? 'Quân Đen • Bạn' : 'Quân Đen'}
              </span>
            </div>
            <span className={`${styles.discCount} ${styles.countBlack} tabular-nums`}>
              {counts.B}
            </span>
          </div>

          <div
            className={`${styles.turnBadge} ${isMyTurn ? styles.myTurnBadge : ''}`}
            role="status"
            aria-live="polite"
          >
            <span className={styles.turnLabel}>
              {othello.gameEnded
                ? 'Kết thúc'
                : isMyTurn
                  ? 'Lượt của bạn'
                  : myColor
                    ? 'Đợi đối thủ'
                    : `Lượt ${othello.turn === 'B' ? 'Đen' : 'Trắng'}`}
            </span>
            <span className={`${styles.turnSub} tabular-nums`}>
              {othello.gameEnded
                ? `${othello.moveCount} nước`
                : isMyTurn && showHints
                  ? `${legalCount} ô hợp lệ`
                  : `Còn ${counts.empty} ô`}
            </span>
          </div>

          <div
            className={`${styles.playerChip} ${styles.chipRight} ${
              othello.turn === 'W' && !othello.gameEnded ? styles.activeWhite : ''
            }`}
          >
            <span className={`${styles.discCount} ${styles.countWhite} tabular-nums`}>
              {counts.W}
            </span>
            <div className={styles.pMetaRight}>
              <span className={styles.pName}>
                {whitePlayer?.name || 'Trắng'}
              </span>
              <span className={styles.pRoleWhite}>
                {othello.whitePlayerId === socketId ? 'Quân Trắng • Bạn' : 'Quân Trắng'}
              </span>
            </div>
            <span className={styles.avatar} style={{ background: whiteAv.color }} aria-hidden="true">
              {whiteAv.emoji}
            </span>
            <span className={`${styles.miniDisc} ${styles.miniWhite}`} aria-hidden="true" />
          </div>
        </div>

        {/* Live Territory Dominance Bar */}
        <div
          className={styles.dominanceWrap}
          aria-label={`Tỷ lệ quân cờ: Đen ${counts.B}, Trắng ${counts.W}`}
        >
          <div className={styles.dominanceTrack}>
            <div
              className={styles.dominanceBlack}
              style={{ width: `${blackPct}%` }}
            />
            <span className={styles.dominanceMidTick} aria-hidden="true" />
          </div>
        </div>

        {/* Non-blocking Forced Pass Notice */}
        {passNotice && (
          <div className={styles.passBanner} role="status" aria-live="assertive">
            <span className={styles.passTag}>MẤT LƯỢT</span>
            <span className={styles.passMsg}>{passText}</span>
            <button
              type="button"
              className={styles.passClose}
              onClick={onClearPass}
              aria-label="Đóng thông báo mất lượt"
            >
              ×
            </button>
          </div>
        )}

        {/* Emerald-Slate Othello Board */}
        <div
          className={`${styles.boardFrame} ${isMyTurn ? styles.boardFrameActive : ''}`}
          style={{ '--grid-n': size }}
          onMouseLeave={() => setHoveredCell(null)}
        >
          <div className={styles.colHeader} aria-hidden="true">
            <span className={styles.cornerSpacer} />
            {colLabels.map((lbl) => (
              <span key={lbl} className={styles.coordLabel}>
                {lbl}
              </span>
            ))}
          </div>

          <div className={styles.boardRow}>
            <div className={styles.rowHeader} aria-hidden="true">
              {rowLabels.map((lbl) => (
                <span key={lbl} className={styles.coordLabel}>
                  {lbl}
                </span>
              ))}
            </div>

            <div
              className={styles.grid}
              role="grid"
              aria-label={`Bàn cờ Othello ${size}x${size}`}
            >
              {size === 8 &&
                STAR_INTERSECTIONS_8X8.map((dot) => (
                  <span
                    key={dot.key}
                    className={styles.starDot}
                    style={{ left: dot.left, top: dot.top }}
                    aria-hidden="true"
                  />
                ))}

              {board.map((row, r) =>
                row.map((cell, c) => {
                  const key = `${r}-${c}`;
                  const coord = othelloCoordLabel(r, c);
                  const flips = validMovesMap[key];
                  const isLegal = Boolean(flips && flips.length > 0);
                  const isLastMove =
                    othello.lastMove && othello.lastMove.r === r && othello.lastMove.c === c;
                  const isPending =
                    pendingCell && pendingCell.r === r && pendingCell.c === c;
                  const isHovered =
                    hoveredCell && hoveredCell.r === r && hoveredCell.c === c;
                  const flipDelay = lastFlipsDelayMap.get(key);
                  const isJustFlipped = flipDelay !== undefined;
                  const isPreviewFlipped = previewFlipSet.has(key);
                  const isInvalid = invalidKey === key;
                  const canInteract = isMyTurn && cell === null && (showHints ? isLegal : true);
                  const isAltTone = (r + c) % 2 === 1;

                  let ariaLabel = `Ô ${coord}`;
                  if (cell === 'B') ariaLabel += ', quân Đen';
                  else if (cell === 'W') ariaLabel += ', quân Trắng';
                  else if (isMyTurn && isLegal && showHints) {
                    ariaLabel += `, nước đi hợp lệ, lật ${flips.length} quân`;
                  } else {
                    ariaLabel += ', ô trống';
                  }

                  const cellClasses = [
                    styles.cell,
                    isAltTone ? styles.cellAlt : '',
                    canInteract ? styles.cellInteractive : '',
                    isLegal && showHints ? styles.cellHint : '',
                    isLastMove ? styles.cellLastMove : '',
                    isPending ? styles.cellPending : '',
                    isInvalid ? styles.cellInvalid : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  const showGhost =
                    cell === null && isMyTurn && isLegal && (isPending || (showHints && isHovered));

                  return (
                    <button
                      key={key}
                      type="button"
                      className={cellClasses}
                      disabled={!canInteract}
                      aria-label={ariaLabel}
                      data-coord={coord}
                      data-legal={isLegal ? 'true' : undefined}
                      onClick={() => handleCellClick(r, c)}
                      onMouseEnter={() => {
                        if (isMyTurn && cell === null) {
                          setHoveredCell({ r, c });
                        } else if (hoveredCell) {
                          setHoveredCell(null);
                        }
                      }}
                    >
                      {cell && (
                        <span
                          className={`${styles.discWrap} ${
                            isPreviewFlipped
                              ? myColor === 'B'
                                ? styles.previewTargetBlack
                                : styles.previewTargetWhite
                              : ''
                          }`}
                        >
                          <span
                            key={
                              isJustFlipped
                                ? `flip-${othello.moveCount}-${cell}`
                                : isLastMove && shouldAnimateLatest
                                  ? `drop-${othello.moveCount}-${cell}`
                                  : `static-${cell}`
                            }
                            className={`${styles.discInner} ${
                              isJustFlipped ? styles.discFlipping : ''
                            } ${
                              isLastMove && shouldAnimateLatest ? styles.discDropping : ''
                            }`}
                            style={isJustFlipped ? { '--flip-delay': `${flipDelay}ms` } : undefined}
                          >
                            <span
                              className={`${styles.discFace} ${styles.discFront} ${
                                cell === 'B' ? styles.discBlack : styles.discWhite
                              }`}
                            />
                            <span
                              className={`${styles.discFace} ${styles.discBack} ${
                                cell === 'B' ? styles.discWhite : styles.discBlack
                              }`}
                            />
                          </span>
                          {isLastMove && (
                            <span
                              className={`${styles.lastMovePip} ${
                                cell === 'B' ? styles.pipOnBlack : styles.pipOnWhite
                              }`}
                              aria-hidden="true"
                            />
                          )}
                        </span>
                      )}

                      {cell === null && isMyTurn && isLegal && showHints && !showGhost && (
                        <span
                          className={`${styles.hintDot} ${
                            myColor === 'B' ? styles.hintDotBlack : styles.hintDotWhite
                          }`}
                          aria-hidden="true"
                        />
                      )}

                      {showGhost && (
                        <span
                          className={`${styles.ghostDisc} ${
                            myColor === 'B' ? styles.ghostBlack : styles.ghostWhite
                          } ${isPending ? styles.ghostPending : ''}`}
                          aria-hidden="true"
                        >
                          {showHints && (
                            <span className={`${styles.flipBadge} tabular-nums`}>
                              +{flips.length}
                            </span>
                          )}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Mobile 2-Tap Confirmation Strip */}
        {confirmMode && pendingCell && isMyTurn && (
          <div className={styles.confirmStrip}>
            <span className={styles.confirmCoord}>
              Ô <strong>{othelloCoordLabel(pendingCell.r, pendingCell.c)}</strong>
              {showHints && pendingFlipCount > 0 && (
                <span className={`${styles.confirmGain} tabular-nums`}>
                  {' '}
                  (+{pendingFlipCount} quân)
                </span>
              )}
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
                onClick={confirmPending}
              >
                Đặt quân
              </button>
            </div>
          </div>
        )}

        {/* Footer Rule Info & 2-Tap Mode Toggle */}
        <div className={styles.footerBar}>
          <span className={styles.rulePill}>
            Bàn {size}×{size} • 30s/lượt{myColorLabel ? ` • Bạn cầm ${myColorLabel}` : ''}
          </span>
          {myColor && (
            <button
              type="button"
              className={`${styles.confirmToggle} ${confirmMode ? styles.confirmToggleOn : ''}`}
              aria-pressed={confirmMode}
              onClick={() => {
                setPendingCell(null);
                setConfirmMode((v) => !v);
              }}
            >
              {confirmMode ? 'Xác nhận 2 chạm: Bật' : 'Chế độ 2 chạm: Tắt'}
            </button>
          )}
        </div>
      </div>
    </GameShell>
  );
}
