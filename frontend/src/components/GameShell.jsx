import { useState, useEffect, useRef } from 'react';
import { PLAYER_COLORS, sanitizeAvatar } from '../constants';
import AudioControl from './AudioControl';
import ChatPanel from './ChatPanel';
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
  headerCenter = null,
  children,
}) {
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
    const oppCount = newMsgs.filter((m) => !m.system && !m.isMine && m.senderId !== socketId).length;
    if (oppCount > 0) {
      setUnread((u) => u + oppCount);
    }
    lastSeenCountRef.current = chatMsgs.length;
  }, [chatMsgs, chatOpenMobile, socketId]);

  const myWins = mePlayer?.score || 0;
  const oppWins = oppPlayer?.score || 0;
  const activePlayers = Array.isArray(playersList) && playersList.length > 0 ? playersList : null;
  const isMultiplayer = Boolean(activePlayers && activePlayers.length > 2);

  return (
    <div className={`${styles.shell} ${compactLandscape ? styles.compactLandscape : ''}`}>
      {/* Unified Top Bar */}
      <header className={`${styles.topBar} ${canForfeit && onForfeit ? styles.topBarWithForfeit : ''}`}>
        <div className={styles.leftGroup}>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => setConfirmAction('leave')}
            title="Rời phòng chơi"
            aria-label="Rời phòng chơi"
          >
            <span className={styles.btnText}>Thoát</span>
          </button>

          {canForfeit && onForfeit && (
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
          {isMultiplayer ? (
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

          <AudioControl compact />
        </div>
      </header>

      {/* Main Responsive Arena + Desktop Sidebar Chat */}
      <div className={`${styles.workspace} ${wideStage ? styles.wideStage : ''}`}>
        <main className={styles.stage}>{children}</main>

        <aside className={styles.desktopSidebar} aria-label="Trò chuyện phòng">
          <div className={styles.sidebarHeader}>
            <span className={styles.sidebarTitle}>Trò chuyện</span>
            {roomId && <span className={`${styles.sidebarRoom} tabular-nums`}>Phòng {roomId}</span>}
          </div>
          <div className={styles.sidebarBody}>
            <ChatPanel messages={chatMsgs} socketId={socketId} onSend={onChat} />
          </div>
        </aside>
      </div>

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
              <ChatPanel messages={chatMsgs} socketId={socketId} onSend={onChat} />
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
              {confirmAction === 'leave' ? 'Rời khỏi phòng chơi?' : 'Nhận thua ván này?'}
            </h3>
            <p className={styles.confirmDesc}>
              {confirmAction === 'leave'
                ? isMultiplayer
                  ? 'Bạn sẽ rời khỏi phòng. Những người chơi còn lại vẫn tiếp tục chơi bình thường.'
                  : 'Phòng sẽ đóng lại và đối thủ cũng sẽ bị ngắt kết nối.'
                : isMultiplayer
                  ? 'Bạn sẽ rút khỏi trận đấu này (những người còn lại vẫn tiếp tục), nhưng vẫn ở trong phòng chờ ván sau.'
                  : 'Đối thủ sẽ thắng ván hiện tại, nhưng hai bạn vẫn ở nguyên trong phòng để chơi lại hoặc đổi game khác.'}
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
                {confirmAction === 'leave' ? 'Rời phòng' : 'Xác nhận đầu hàng'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
