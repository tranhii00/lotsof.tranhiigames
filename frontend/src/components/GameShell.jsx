import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { PLAYER_COLORS, sanitizeAvatar } from '../constants';
import AudioControl from './AudioControl';
import ChatPanel from './ChatPanel';
import Dialog from './Dialog';
import { ChatIcon, FlagIcon, LeaveIcon } from './Icons';
import MembersSheet from './MembersSheet';
import VoiceControl from './VoiceControl';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import { useGlow } from '../hooks/useGlow';
import { ROOM_BACK } from '../hooks/useRoomBack';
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
  alone = false, // In a room, but nobody else is there yet: nobody to chat with or to score against
  forfeitText = null, // Instead of "your opponent wins"
  leaveSaved = false, // solo: the match can be continued later
  leaveFree = false, // solo: nothing is lost by leaving, so nobody is asked
  foldingChat = false, // On a computer the chat can be put away, for a bigger picture
  headerCenter = null,
  children,
}) {
  const { me, players, spectators, spectating, seat, actions, covered } = useRoom();
  const { status } = useAccount();
  const [membersOpen, setMembersOpen] = useState(false);
  const [chatOpenMobile, setChatOpenMobile] = useState(false);
  const [folded, setFolded] = useState(false);
  const [unread, setUnread] = useState(0);
  const [confirmAction, setConfirmAction] = useState(null); // 'leave' | 'forfeit' | null
  const lastSeenRef = useRef(chatMsgs.at(-1)?.seq ?? 0);

  // In a game a finger that misses the controls must not drag the page or pull it to reload (see index.css)
  useEffect(() => {
    document.documentElement.classList.add('in-game');
    return () => document.documentElement.classList.remove('in-game');
  }, []);

  // On a phone held sideways the buttons lie in the upper corners of the picture (GameShell.module.css). A score bar that
  // shares that line has to know how much of it they take: --chrome-l and --chrome-r
  const shellRef = useRef(null);
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const glowRef = useRef(null);
  useGlow(glowRef, compactLandscape);
  useLayoutEffect(() => {
    if (!compactLandscape) return undefined;
    document.documentElement.classList.add('in-match');
    const measure = () => {
      for (const [name, ref] of [['--chrome-l', leftRef], ['--chrome-r', rightRef]]) shellRef.current?.style.setProperty(name, `${ref.current.offsetWidth + 6}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(leftRef.current);
    observer.observe(rightRef.current);
    measure();
    return () => {
      observer.disconnect();
      document.documentElement.classList.remove('in-match');
    };
  }, [compactLandscape]);

  // The match is over or the next one begins: "give up?" is no longer a question
  useEffect(() => {
    if (covered) setConfirmAction(null);
  }, [covered]);

  // The phone's Back button: the same question as Thoát, and once more takes it away
  useEffect(() => {
    if (solo) return undefined;
    const onBack = () => {
      if (covered) return;
      if (alone && !roomId) onLeave();
      else setConfirmAction((now) => (now ? null : 'leave'));
    };
    window.addEventListener(ROOM_BACK, onBack);
    return () => window.removeEventListener(ROOM_BACK, onBack);
  }, [solo, covered, alone, roomId, onLeave]);

  // Track unread opponent messages when mobile chat drawer is closed
  useEffect(() => {
    const last = chatMsgs.at(-1)?.seq ?? 0;
    if (chatOpenMobile) {
      lastSeenRef.current = last;
      setUnread(0);
      return;
    }
    if (last < lastSeenRef.current) lastSeenRef.current = 0; // Another room, counted anew
    const newMsgs = chatMsgs.filter((m) => m.seq > lastSeenRef.current);
    const oppCount = newMsgs.filter((m) => !m.system && !m.isMine && m.senderId !== me).length;
    if (oppCount > 0) {
      setUnread((u) => u + oppCount);
    }
    lastSeenRef.current = last;
  }, [chatMsgs, chatOpenMobile, me]);

  const myWins = mePlayer?.score || 0;
  const oppWins = oppPlayer?.score || 0;
  const activePlayers = Array.isArray(playersList) && playersList.length > 0 ? playersList : null;
  const isMultiplayer = Boolean(activePlayers && activePlayers.length > 2);
  const bare = solo || alone;
  const isFolded = foldingChat && folded;
  const foldChat = (next) => {
    setFolded(next);
    setUnread(0); // All of it stood in the column until now, or does from now on
  };
  const hasSecondButton = spectating || (canForfeit && Boolean(onForfeit));
  const seatText = !seat?.free ? '👁 Đang xem' : seat.now ? '+ Vào chơi' : seat.wanted ? '✓ Ván sau vào' : '+ Chơi ván sau';

  return (
    <div ref={shellRef} className={`${styles.shell} ${compactLandscape ? styles.compactLandscape : ''} ${isFolded ? styles.foldedChat : ''}`}>
      {compactLandscape && <canvas ref={glowRef} className={styles.glow} aria-hidden="true" />}
      {/* Unified Top Bar */}
      <header className={`${styles.topBar} ${hasSecondButton ? styles.topBarWithForfeit : ''}`}>
        <div ref={leftRef} className={styles.leftGroup}>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => ((alone && !roomId) || leaveFree ? onLeave() : setConfirmAction('leave'))}
            title={solo ? 'Thoát ra menu' : 'Rời phòng chơi'}
            aria-label={solo ? 'Thoát ra menu' : 'Rời phòng chơi'}
          >
            <span className={styles.btnIcon}><LeaveIcon size={17} /></span>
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
              <span className={styles.btnIcon}><FlagIcon size={17} /></span>
              <span className={styles.btnText}>Đầu hàng</span>
            </button>
          )}
        </div>

        <div className={`${styles.centerGroup} ${headerCenter ? styles.ownCenter : ''}`}>
          {headerCenter || (
            <div className={styles.titlePill}>
              <span className={styles.titleText}>{title}</span>
              {roomId && <span className={`${styles.roomTag} tabular-nums`}>#{roomId}</span>}
            </div>
          )}
        </div>

        <div ref={rightRef} className={styles.rightGroup}>
          {!bare && (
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

          {bare ? null : isMultiplayer ? (
            <div className={`${styles.multiScoreStrip} tabular-nums`} title="Điểm phiên của từng người chơi">
              {(activePlayers.length > 4 ? activePlayers.filter((p) => p.id === socketId) : activePlayers).map((p, idx) => {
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

          {!bare && (
          <button
            type="button"
            className={`${styles.mobileChatBtn} ${chatOpenMobile ? styles.mobileChatActive : ''}`}
            onClick={() => (isFolded && window.matchMedia('(min-width: 1021px)').matches ? foldChat(false) : setChatOpenMobile((v) => !v))}
            aria-label="Mở hoặc đóng khung chat"
            aria-expanded={chatOpenMobile}
            data-lit={unread > 0 || undefined}
          >
            <span className={styles.btnIcon}><ChatIcon size={17} /></span>
            <span className={styles.btnText}>Chat</span>
            {unread > 0 && <span className={`${styles.unreadBadge} tabular-nums`}>{unread}</span>}
          </button>
          )}

          {!bare && roomId && <VoiceControl />}

          <AudioControl compact />
        </div>
      </header>

      {/* Main Responsive Arena + Desktop Sidebar Chat */}
      <div className={`${styles.workspace} ${wideStage ? styles.wideStage : ''} ${bare ? styles.soloStage : ''}`} data-workspace>
        <main className={styles.stage}>{children}</main>

        {!bare && (
        <aside className={styles.desktopSidebar} aria-label="Trò chuyện phòng">
          <div className={styles.sidebarHeader}>
            <span className={styles.sidebarTitle}>Trò chuyện</span>
            {roomId && <span className={`${styles.sidebarRoom} tabular-nums`}>Phòng {roomId}</span>}
            {foldingChat && (
              <button type="button" className={styles.foldBtn} onClick={() => foldChat(true)} title="Ẩn khung chat để màn chơi to hơn">
                Ẩn
              </button>
            )}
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
        <Dialog className={styles.mobileSheetBackdrop} onClose={() => setChatOpenMobile(false)} aria-label="Trò chuyện">
          <div className={styles.mobileSheet}>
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
        </Dialog>
      )}

      {/* Inline Lightweight Confirmation Dialog */}
      {confirmAction && (
        <Dialog className={styles.confirmBackdrop} onClose={() => setConfirmAction(null)} aria-labelledby="confirm-action-title">
          <div className={styles.confirmCard}>
            <h3 id="confirm-action-title" className={styles.confirmTitle}>
              {confirmAction !== 'leave' ? 'Nhận thua ván này?' : solo ? (leaveSaved ? 'Tạm nghỉ ván này?' : 'Bỏ ván này?') : 'Rời khỏi phòng chơi?'}
            </h3>
            <p className={styles.confirmDesc}>
              {confirmAction === 'leave' && solo
                ? leaveSaved
                  ? 'Ván được giữ lại trên máy này, lần sau bấm Chơi tiếp ván dở là đi tiếp.'
                  : 'Ván đang chơi sẽ không được lưu lại.'
                : confirmAction === 'forfeit' && forfeitText
                ? forfeitText
                : confirmAction === 'leave'
                ? alone
                  ? 'Chỉ có mình bạn nên phòng sẽ đóng lại, link đã gửi cũng không dùng được nữa.'
                  : `Phòng vẫn mở khi còn người. Muốn vào lại thì ra ${status === 'in' ? 'sảnh' : 'Trang chủ'}, mục Phòng gần đây.`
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
                {confirmAction !== 'leave' ? 'Xác nhận đầu hàng' : solo ? (leaveSaved ? 'Tạm nghỉ' : 'Bỏ ván') : 'Rời phòng'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
