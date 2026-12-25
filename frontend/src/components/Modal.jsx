import { useEffect } from 'react';
import { PLAYER_COLORS, sanitizeAvatar } from '../constants';
import styles from './Modal.module.css';

export default function Modal({
  title,
  msg,
  detail,
  type = 'info',
  roomClosed = false,
  canReviewBoard = false,
  reviewingBoard = false,
  playersList = [],
  socketId = null,
  meScore = 0,
  oppScore = 0,
  rematchStatus,
  lobbyStatus,
  onRematch,
  onBackToLobby,
  onLeaveRoom,
  onToggleReview,
}) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && canReviewBoard && !roomClosed) {
        onToggleReview?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canReviewBoard, roomClosed, onToggleReview]);

  const rematchClickedByMe = Boolean(rematchStatus?.byMe);
  const rematchRequestedByOpp = Boolean(rematchStatus?.requested && !rematchStatus?.byMe);
  const lobbyClickedByMe = Boolean(lobbyStatus?.byMe);
  const lobbyRequestedByOpp = Boolean(lobbyStatus?.requested && !lobbyStatus?.byMe);
  const isMultiplayer = playersList.length > 2;
  // Once I voted, the button itself shows the waiting state, so the notice would only repeat it
  const rematchNotice = rematchClickedByMe ? null : rematchStatus?.msg;
  const lobbyNotice = lobbyClickedByMe ? null : lobbyStatus?.msg;
  const voteCount = (status) => (status?.count && status?.total ? ` (${status.count}/${status.total})` : '');
  const rankedPlayers = isMultiplayer
    ? [...playersList].sort((a, b) => (b.score || 0) - (a.score || 0))
    : [];

  // Compact floating post-game bar when inspecting final Caro board
  if (reviewingBoard) {
    return (
      <div className={styles.reviewBar} role="region" aria-label="Đang xem lại bàn cờ">
        <div className={styles.reviewMeta}>
          <span className={styles.reviewText}>
            <strong>{title}</strong>
          </span>
          {(rematchRequestedByOpp || lobbyRequestedByOpp) && (
            <span className={styles.reviewInviteNote}>
              {rematchRequestedByOpp ? 'Đối thủ mời chơi lại' : 'Đối thủ muốn đổi game'}
            </span>
          )}
        </div>

        <div className={styles.reviewActions}>
          {!roomClosed && onRematch && (
            <button
              type="button"
              className={styles.reviewRematchBtn}
              onClick={onRematch}
              disabled={rematchClickedByMe}
            >
              {rematchClickedByMe
                ? 'Đang đợi...'
                : rematchRequestedByOpp
                  ? 'Đồng ý chơi lại'
                  : 'Chơi lại'}
            </button>
          )}

          {!roomClosed && onBackToLobby && (
            <button
              type="button"
              className={styles.reviewLobbyBtn}
              onClick={onBackToLobby}
              disabled={lobbyClickedByMe}
            >
              {lobbyClickedByMe
                ? 'Đang đợi...'
                : lobbyRequestedByOpp
                  ? 'Đồng ý đổi game'
                  : 'Đổi game'}
            </button>
          )}

          <button type="button" className={styles.reviewRestoreBtn} onClick={onToggleReview}>
            Chi tiết
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby="result-modal-title">
      <div className={`${styles.card} ${styles[`type_${type}`]}`}>
        <div className={styles.accentStripe} aria-hidden="true" />
        <h2 id="result-modal-title" className={styles.title}>
          {title}
        </h2>
        <p className={styles.msg}>{msg}</p>

        {(detail || !roomClosed) && (
          <div className={styles.statsPanel}>
            {detail && <div className={styles.detailRow}>{detail}</div>}

            {detail && !roomClosed && <div className={styles.statsDivider} aria-hidden="true" />}

            {!roomClosed &&
              (isMultiplayer ? (
                <div className={styles.multiBoard}>
                  <div className={styles.multiBoardTitle}>Bảng điểm phiên</div>
                  <div className={styles.multiBoardList}>
                    {rankedPlayers.map((p, idx) => {
                      const av = sanitizeAvatar(p.avatar);
                      const col = PLAYER_COLORS[(p.slotIndex ?? idx) % PLAYER_COLORS.length];
                      return (
                        <div
                          key={p.id}
                          className={`${styles.multiBoardRow} ${p.id === socketId ? styles.multiBoardSelf : ''}`}
                        >
                          <span className={styles.multiBoardAvatar} style={{ background: av.color }}>
                            {av.emoji}
                          </span>
                          <span className={styles.multiBoardName}>
                            {p.name} {p.id === socketId ? '(Bạn)' : ''}
                          </span>
                          <strong className={`${styles.multiBoardPts} tabular-nums`} style={{ color: col }}>
                            {p.score || 0}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className={`${styles.sessionBar} tabular-nums`}>
                  <span className={styles.sessionLabel}>Tỉ số phiên</span>
                  <span className={styles.sessionScore}>
                    <strong className={styles.mePts}>{meScore}</strong>
                    <span className={styles.sep}>–</span>
                    <strong className={styles.oppPts}>{oppScore}</strong>
                  </span>
                </div>
              ))}
          </div>
        )}

        {(rematchNotice || lobbyNotice) && (
          <div className={styles.noticeStack}>
            {rematchNotice && (
              <div className={styles.statusNotice}>
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{rematchNotice}</span>
              </div>
            )}
            {lobbyNotice && (
              <div className={styles.statusNotice}>
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{lobbyNotice}</span>
              </div>
            )}
          </div>
        )}

        <div className={styles.actions}>
          {!roomClosed && onRematch && (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={onRematch}
              disabled={rematchClickedByMe}
            >
              {rematchClickedByMe
                ? isMultiplayer
                  ? `Đang đợi người khác chơi lại${voteCount(rematchStatus)}...`
                  : 'Đang đợi đối thủ chơi lại...'
                : rematchRequestedByOpp
                  ? 'Đồng ý chơi ván nữa'
                  : 'Chơi ván nữa'}
            </button>
          )}

          {!roomClosed && onBackToLobby && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={onBackToLobby}
              disabled={lobbyClickedByMe}
            >
              {lobbyClickedByMe
                ? isMultiplayer
                  ? `Đang đợi người khác về Sảnh${voteCount(lobbyStatus)}...`
                  : 'Đang chờ đối thủ về Sảnh...'
                : lobbyRequestedByOpp
                  ? 'Đồng ý chọn game khác'
                  : 'Chọn game khác'}
            </button>
          )}

          {!roomClosed && canReviewBoard && onToggleReview ? (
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
              {roomClosed ? 'Quay về Trang chủ' : 'Rời phòng về Trang chủ'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
