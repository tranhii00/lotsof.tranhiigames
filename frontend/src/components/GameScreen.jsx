import { useState } from 'react';
import { sanitizeAvatar } from '../constants';
import GameShell from './GameShell';
import Board from './Board';
import Timer from './Timer';
import styles from './GameScreen.module.css';

export default function GameScreen({
  roomId,
  caro,
  players,
  mePlayer,
  oppPlayer,
  socketId,
  timerInfo,
  chatMsgs,
  settings,
  onMove,
  onChat,
  onForfeit,
  onLeave,
}) {
  // Default tap-to-confirm ON for touch devices, OFF for mouse desktop (always user-toggleable)
  const [confirmMode, setConfirmMode] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  );

  const xPlayer = players?.[caro.xPlayerId];
  const oPlayer = players?.[caro.oPlayerId];
  const xAv = sanitizeAvatar(xPlayer?.avatar);
  const oAv = sanitizeAvatar(oPlayer?.avatar);

  const isMyTurn = caro.turn === caro.symbol && !caro.gameEnded;

  return (
    <GameShell
      title="Cờ Caro"
      roomId={roomId}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      onForfeit={onForfeit}
      canForfeit={!caro.gameEnded}
      compactLandscape
      headerCenter={<Timer timerInfo={timerInfo} turnDuration={caro.turnDuration} />}
    >
      <div className={styles.arena} data-board-stage>
        {/* Player Turn Strip */}
        <div className={styles.turnBar}>
          <div className={`${styles.playerChip} ${caro.turn === 'X' && !caro.gameEnded ? styles.activeX : ''}`}>
            <span className={styles.symX} aria-hidden="true">
              ✕
            </span>
            <span className={styles.avatar} style={{ background: xAv.color }} aria-hidden="true">
              {xAv.emoji}
            </span>
            <span className={styles.pName}>
              {xPlayer?.name || 'Người chơi X'}
              {caro.xPlayerId === socketId ? ' (Bạn)' : ''}
            </span>
          </div>

          <div className={`${styles.turnBadge} ${isMyTurn ? styles.myTurnBadge : ''}`}>
            {caro.gameEnded
              ? 'Kết thúc'
              : isMyTurn
                ? 'Lượt của bạn'
                : caro.symbol
                  ? 'Đợi đối thủ'
                  : `Lượt ${caro.turn}`}
          </div>

          <div
            className={`${styles.playerChip} ${styles.chipRight} ${
              caro.turn === 'O' && !caro.gameEnded ? styles.activeO : ''
            }`}
          >
            <span className={styles.pName}>
              {oPlayer?.name || 'Người chơi O'}
              {caro.oPlayerId === socketId ? ' (Bạn)' : ''}
            </span>
            <span className={styles.avatar} style={{ background: oAv.color }} aria-hidden="true">
              {oAv.emoji}
            </span>
            <span className={styles.symO} aria-hidden="true">
              ◯
            </span>
          </div>
        </div>

        {/* 15x15 Board */}
        <Board
          board={caro.board}
          mySymbol={caro.symbol}
          isMyTurn={isMyTurn}
          lastMove={caro.lastMove}
          winningLine={caro.winningLine}
          gameEnded={caro.gameEnded}
          confirmMode={confirmMode}
          onMove={onMove}
        />

        {/* Subtle Helper Footer */}
        <div className={styles.footerBar}>
          <span className={styles.rulePill}>
            15×15 • Chặn 2 đầu • 30s/lượt
          </span>
          {caro.symbol && (
            <button
              type="button"
              className={`${styles.confirmToggle} ${confirmMode ? styles.confirmToggleOn : ''}`}
              aria-pressed={confirmMode}
              onClick={() => setConfirmMode((v) => !v)}
            >
              {confirmMode ? 'Xác nhận 2 chạm: Bật' : 'Chế độ 2 chạm: Tắt'}
            </button>
          )}
        </div>
      </div>
    </GameShell>
  );
}
