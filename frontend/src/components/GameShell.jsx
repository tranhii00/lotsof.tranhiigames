import { useState, useEffect, useRef } from 'react';
import { PLAYER_COLORS, sanitizeAvatar } from '../constants';
import AudioControl from './AudioControl';
import ChatPanel from './ChatPanel';
import MembersSheet from './MembersSheet';
import { useRoom } from '../state/RoomContext';
import styles from './GameShell.module.css';

export default function GameShell({
  title,
  roomId,
  playersList = null,
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs = [],
  onChat,
  onLeave,
  onForfeit,
  canForfeit = true,
  wideStage = false,
  compactLandscape = false,
  solo = false, // Played alone on this device: no room, no chat, no session score
  forfeitText = null, // Instead of "your opponent wins"
  headerCenter = null,
  children,
}) {
  const { me, players, spectators, spectating, seat, actions } = useRoom();
  const [membersOpen, setMembersOpen] = useState(false);
  const [chatOpenMobile, setChatOpenMobile] = useState(false);
  const [unread, setUnread] = useState(0);
  const [confirmAction, setConfirmAction] = useState(null); // 'leave' | 'forfeit' | null
  const lastSeenCountRef = useRef(chatMsgs.length);

  // Track unread opponent messages when mobile chat drawer is closed
  useEffect(() => {
    if (chatOpenMobile) {
      lastSeenCountRef.current = chatMsgs.length;
      setUnread(0);
      return;
    }
    const newMsgs = chatMsgs.slice(lastSeenCountRef.current);
    const oppCount = newMsgs.filter((m) => !m.system && !m.isMine && m.senderId !== me).length;
    if (oppCount > 0) {
      setUnread((u) => u + oppCount);
    }
    lastSeenCountRef.current = chatMsgs.length;
  }, [chatMsgs, chatOpenMobile, me]);

  const myWins = mePlayer?.score || 0;
  const oppWins = oppPlayer?.score || 0;
  const activePlayers = Array.isArray(playersList) && playersList.length > 0 ? playersList : null;
  const isMultiplayer = Boolean(activePlayers && activePlayers.length > 2);
  const hasSecondButton = spectating || (canForfeit && Boolean(onForfeit));
  const seatText = !seat?.free ? '👁 Đang xem' : seat.now ? '+ Vào chơi' : seat.wanted ? '✓ Ván sau vào' : '+ Chơi ván sau';

  return (
    <div className={`${styles.shell} ${compactLandscape ? styles.compactLandscape : ''}`}>
      {/* Unified Top Bar */}
      <header className={`${styles.topBar} ${hasSecondButton ? styles.topBarWithForfeit : ''}`}>
        <div className={styles.leftGroup}>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => setConfirmAction('leave')}
            title={solo ? 'Bỏ ván này' : 'Rời phòng chơi'}
            aria-label={solo ? 'Bỏ ván này' : 'Rời phòng chơi'}
          >
            <span className={styles.btnText}>Thoát</span>
          </button>

          {spectating && (
            <button
              type="button"
              className={`${styles.ghostBtn} ${styles.seatBtn}`}
              disabled={!seat?.free}
              aria-pressed={seat?.wanted}
              title={seat?.free ? 'Bạn đang xem. Bấm để vào chơi.' : 'Bạn đang xem, phòng đã đủ người chơi'}
              onClick={() => actions.takeSeat(!seat.wanted)}
            >
              {seatText}
            </button>
          )}

          {!spectating && canForfeit && onForfeit && (
            <button
              type="button"
              className={`${styles.ghostBtn} ${styles.forfeitBtn}`}
              onClick={() => setConfirmAction('forfeit')}
              title="Đầu hàng ván này (giữ nguyên phòng)"
              aria-label="Đầu hàng ván này"
            >
              <span className={styles.btnText}>Đầu hàng</span>
            </button>
          )}
        </div>

        <div className={styles.centerGroup}>
          {headerCenter || (
            <div className={styles.titlePill}>
              <span className={styles.titleText}>{title}</span>
              {roomId && <span className={`${styles.roomTag} tabular-nums`}>#{roomId}</span>}
            </div>
          )}
        </div>

        <div className={styles.rightGroup}>
          {!solo && (
          <button
            type="button"
            className={styles.membersBtn}
            onClick={() => setMembersOpen(true)}
            title="Người trong phòng"
            aria-label="Người trong phòng"
          >
            <svg viewBox="0 0 20 16" width="17" height="14" fill="currentColor" aria-hidden="true">
              <circle cx="7" cy="4.2" r="3.4" />
              <path d="M0.6 15.4a6.4 6.4 0 0 1 12.8 0z" />
              <path d="M12.6 7.4a3.2 3.2 0 1 0-.9-6.2 5 5 0 0 1 0 5.9zM14.9 15.4h4.5a5.6 5.6 0 0 0-6.2-6 8 8 0 0 1 1.7 6z" />
            </svg>
            <span className="tabular-nums">{players.length + spectators.length}</span>
          </button>
          )}

          {solo ? null : isMultiplayer ? (
            <div className={`${styles.multiScoreStrip} tabular-nums`} title="Điểm phiên của từng người chơi">
              {activePlayers.map((p, idx) => {
                const av = sanitizeAvatar(p.avatar);
                const col = PLAYER_COLORS[(p.slotIndex ?? idx) % PLAYER_COLORS.length];
                return (
                  <span
                    key={p.id}
                    className={`${styles.multiScoreChip} ${p.id === socketId ? styles.multiScoreSelf : ''}`}
                    style={{ '--p-col': col }}
                    title={p.name}
                  >
                    <span aria-hidden="true">{av.emoji}</span>
                    <span>{p.score || 0}</span>
                  </span>
                );
              })}
            </div>
          ) : (
            <div className={`${styles.sessionScore} tabular-nums`} title="Tỉ số tổng các trận trong phòng">
              <span className={styles.mePts}>{myWins}</span>
              <span className={styles.scoreSep}>–</span>
              <span className={styles.oppPts}>{oppWins}</span>
            </div>
          )}

          {!solo && (
          <button
            type="button"
            className={`${styles.mobileChatBtn} ${chatOpenMobile ? styles.mobileChatActive : ''}`}
            onClick={() => setChatOpenMobile((v) => !v)}
            aria-label="Mở hoặc đóng khung chat"
            aria-expanded={chatOpenMobile}
          >
            <span>Chat</span>
            {unread > 0 && <span className={`${styles.unreadBadge} tabular-nums`}>{unread}</span>}
          </button>
          )}

          <AudioControl compact />
        </div>
      </header>

      {/* Main Responsive Arena + Desktop Sidebar Chat */}
      <div className={`${styles.workspace} ${wideStage ? styles.wideStage : ''} ${solo ? styles.soloStage : ''}`}>
        <main className={styles.stage}>{children}</main>

        {!solo && (
        <aside className={styles.desktopSidebar} aria-label="Trò chuyện phòng">
          <div className={styles.sidebarHeader}>
            <span className={styles.sidebarTitle}>Trò chuyện</span>
            {roomId && <span className={`${styles.sidebarRoom} tabular-nums`}>Phòng {roomId}</span>}
          </div>
          <div className={styles.sidebarBody}>
            <ChatPanel messages={chatMsgs} socketId={me} onSend={onChat} />
          </div>
        </aside>
        )}
      </div>

      {membersOpen && <MembersSheet onClose={() => setMembersOpen(false)} />}

      {/* Mobile Slide-Up Chat Sheet */}
      {chatOpenMobile && (
        <div
          className={styles.mobileSheetBackdrop}
          onClick={() => setChatOpenMobile(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Trò chuyện"
        >
          <div className={styles.mobileSheet} onClick={(e) => e.stopPropagation()}>
            <div className={styles.sheetHandleBar}>
              <span className={styles.sidebarTitle}>Trò chuyện • Phòng {roomId}</span>
              <button
                type="button"
                className={styles.sheetCloseBtn}
                onClick={() => setChatOpenMobile(false)}
                aria-label="Đóng khung chat"
              >
                ×
              </button>
            </div>
            <div className={styles.sheetContent}>
              <ChatPanel messages={chatMsgs} socketId={me} onSend={onChat} />
            </div>
          </div>
        </div>
      )}

      {/* Inline Lightweight Confirmation Dialog */}
      {confirmAction && (
        <div
          className={styles.confirmBackdrop}
          onClick={() => setConfirmAction(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-action-title"
        >
          <div className={styles.confirmCard} onClick={(e) => e.stopPropagation()}>
            <h3 id="confirm-action-title" className={styles.confirmTitle}>
              {confirmAction !== 'leave' ? 'Nhận thua ván này?' : solo ? 'Bỏ ván này?' : 'Rời khỏi phòng chơi?'}
            </h3>
            <p className={styles.confirmDesc}>
              {confirmAction === 'leave' && solo
                ? 'Ván đang chơi sẽ không được lưu lại.'
                : confirmAction === 'forfeit' && forfeitText
                ? forfeitText
                : confirmAction === 'leave'
                ? 'Phòng vẫn mở khi còn người. Muốn vào lại thì ra Trang chủ, mục Phòng gần đây.'
                : isMultiplayer
                  ? 'Bạn sẽ rút khỏi trận đấu này (những người còn lại vẫn tiếp tục), nhưng vẫn ở trong phòng chờ ván sau.'
                  : 'Đối thủ sẽ thắng ván hiện tại, nhưng hai bạn vẫn ở nguyên trong phòng để chơi lại hoặc về Menu game.'}
            </p>
            <div className={styles.confirmBtns}>
              <button
                type="button"
                className={styles.confirmCancel}
                onClick={() => setConfirmAction(null)}
              >
                Quay lại
              </button>
              <button
                type="button"
                className={styles.confirmDanger}
                onClick={() => {
                  const act = confirmAction;
                  setConfirmAction(null);
                  if (act === 'leave') onLeave();
                  else if (act === 'forfeit') onForfeit();
                }}
              >
                {confirmAction !== 'leave' ? 'Xác nhận đầu hàng' : solo ? 'Bỏ ván' : 'Rời phòng'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
