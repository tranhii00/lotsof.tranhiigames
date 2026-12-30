import { useEffect, useState } from 'react';
import { PLAYER_COLORS, sanitizeAvatar } from '../constants';
import { RESULT_CHOICE_MS } from '../../shared/protocol.js';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import { tellApart } from '../utils/names';
import Dialog from './Dialog';
import styles from './Modal.module.css';

const VOTE = {
  rematch: { icon: '🔁', text: 'Chơi lại' },
  lobby: { icon: '🎮', text: 'Menu game' },
};

function useMsLeft(endsAt, totalMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return undefined;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 100);
    return () => clearInterval(t);
  }, [endsAt]);
  return endsAt ? Math.max(0, Math.min(totalMs, endsAt - now)) : null;
}

function Clock({ msLeft, totalMs, chosen, spectating, late }) {
  const secs = Math.ceil(msLeft / 1000);
  const text = msLeft === 0 ? 'Đang chốt...' : spectating ? 'Chờ mọi người chọn' : chosen ? 'Chờ người khác chọn' : late;
  return (
    <div className={`${styles.clock} ${!chosen && !spectating && secs <= 3 ? styles.clockHot : ''}`} role="timer">
      <strong className="tabular-nums">{secs}</strong>
      <span className={styles.clockText}>{text}</span>
      <span className={styles.clockTrack} aria-hidden="true">
        <span style={{ transform: `scaleX(${msLeft / totalMs})` }} />
      </span>
    </div>
  );
}

export default function Modal({
  title,
  msg,
  detail,
  type = 'info',
  roomClosed = false,
  coop = false,
  canReviewBoard = false,
  reviewingBoard = false,
  playersList = [],
  socketId = null,
  choice,
  onRematch,
  onBackToLobby,
  onLeaveRoom,
  onToggleReview,
}) {
  const { spectating, seat, actions } = useRoom();
  const { status } = useAccount();
  const totalMs = choice?.totalMs || RESULT_CHOICE_MS;
  const msLeft = useMsLeft(roomClosed ? null : choice?.endsAt, totalMs);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && canReviewBoard && !roomClosed) {
        onToggleReview?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canReviewBoard, roomClosed, onToggleReview]);

  const votes = choice?.votes || {};
  const myVote = votes[socketId];
  const count = (vote) => playersList.filter((p) => votes[p.id] === vote).length;
  const label = (vote) => {
    const n = count(vote);
    return `${myVote === vote ? '✓ ' : ''}${VOTE[vote].text}${n > 0 ? ` (${n}/${playersList.length})` : ''}`;
  };
  const clock = msLeft !== null && <Clock msLeft={msLeft} chosen={Boolean(myVote)} spectating={spectating} late={playersList.length > 2 ? 'Không chọn thì ván sau bạn ngồi xem' : 'Hết giờ là về Menu game'} />;
  const choose = (vote, className) => (
    <button
      type="button"
      className={`${className} ${myVote === vote ? styles.chosen : ''}`}
      aria-pressed={myVote === vote}
      disabled={msLeft === 0}
      onClick={vote === 'rematch' ? onRematch : onBackToLobby}
    >
      {label(vote)}
    </button>
  );
  const seatButton = (className) => (
    <button type="button" className={className} aria-pressed={seat?.wanted} onClick={() => actions.takeSeat(!seat?.wanted)}>
      {seat?.wanted ? '✓ Ván sau bạn vào chơi' : 'Vào chơi ván sau'}
    </button>
  );

  // Compact floating post-game bar when inspecting final Caro board
  if (reviewingBoard) {
    return (
      <div className={styles.reviewBar} role="region" aria-label="Đang xem lại bàn cờ">
        <div className={styles.reviewMeta}>
          <span className={styles.reviewText}>
            <strong>{title}</strong>
          </span>
          {msLeft !== null && <span className={`${styles.reviewClock} tabular-nums`}>{Math.ceil(msLeft / 1000)}s</span>}
        </div>

        <div className={styles.reviewActions}>
          {!spectating && choose('rematch', styles.reviewRematchBtn)}
          {!spectating && choose('lobby', styles.reviewLobbyBtn)}
          <button type="button" className={styles.reviewRestoreBtn} onClick={onToggleReview}>
            Chi tiết
          </button>
        </div>
      </div>
    );
  }

  const ranked = [...playersList].sort((a, b) => (b.score || 0) - (a.score || 0));
  const crowd = ranked.length > 5; // Two narrow columns: the frame alone marks my own row, "(Bạn)" would push out the name
  // In a crowded list names are cut short: those that begin alike keep the part that differs
  const labels = ranked.length > 4 ? tellApart(ranked) : {};

  return (
    <Dialog className={styles.backdrop} aria-labelledby="result-modal-title">
      <div className={`${styles.card} ${styles[`type_${type}`]} ${roomClosed ? '' : styles.fittedCard}`}>
        <div className={styles.accentStripe} aria-hidden="true" />
        <h2 id="result-modal-title" className={styles.title}>
          {title}
        </h2>
        <p className={styles.msg}>{msg}</p>

        {(detail || !roomClosed) && (
          <div className={styles.statsPanel}>
            {detail && <div className={styles.detailRow}>{detail}</div>}

            {!roomClosed && (
              <div className={styles.multiBoard}>
                <div className={styles.multiBoardTitle}>{coop ? 'Cả nhóm' : 'Tỉ số phiên'}</div>
                <div className={`${styles.multiBoardList} ${crowd ? styles.crowd : ''}`}>
                  {ranked.map((p, idx) => {
                    const av = sanitizeAvatar(p.avatar);
                    const col = PLAYER_COLORS[(p.slotIndex ?? idx) % PLAYER_COLORS.length];
                    const vote = VOTE[votes[p.id]];
                    return (
                      <div key={p.id} className={`${styles.multiBoardRow} ${p.id === socketId ? styles.multiBoardSelf : ''}`} aria-current={p.id === socketId || undefined}>
                        <span className={styles.multiBoardAvatar} style={{ background: av.color }}>
                          {av.emoji}
                        </span>
                        <span className={styles.multiBoardName}>
                          {labels[p.id] || p.name} {p.id === socketId && !crowd ? '(Bạn)' : ''}
                        </span>
                        <span className={`${styles.vote} ${vote ? styles.voteDone : ''}`}>
                          {crowd ? <span title={vote?.text || 'Đang chọn'}>{vote?.icon || '…'}</span> : vote ? `${vote.icon} ${vote.text}` : 'đang chọn...'}
                        </span>
                        {!coop && (
                          <strong className={`${styles.multiBoardPts} tabular-nums`} style={{ color: col }}>
                            {p.score || 0}
                          </strong>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {clock}

        <div className={styles.actions}>
          {!roomClosed && !spectating && choose('rematch', styles.primaryBtn)}
          {!roomClosed && !spectating && choose('lobby', styles.secondaryBtn)}
          {!roomClosed && spectating && seat?.free && seatButton(styles.secondaryBtn)}
          {!roomClosed && spectating && !seat?.free && (
            <p className={styles.seatNote}>Game này đủ người rồi. Khi mọi người về Menu game, còn chỗ là bạn được vào chơi.</p>
          )}

          {!roomClosed && canReviewBoard ? (
            <div className={styles.utilityRow}>
              <button type="button" className={styles.ghostBtn} onClick={onToggleReview}>
                Xem lại bàn cờ
              </button>
              <button type="button" className={styles.exitBtn} onClick={onLeaveRoom}>
                Rời phòng
              </button>
            </div>
          ) : (
            <button type="button" className={styles.exitBtn} onClick={onLeaveRoom}>
              {!roomClosed ? 'Rời phòng' : status === 'in' ? 'Về sảnh' : 'Quay về Trang chủ'}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
