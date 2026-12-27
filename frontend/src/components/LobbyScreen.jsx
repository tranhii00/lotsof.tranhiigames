import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  GAME_CATEGORIES,
  GAME_META,
  GAME_TYPES,
  MAX_PLAYERS,
  PLAYER_COLORS,
  sanitizeAvatar,
} from '../constants';
import { POOL_MODE_INFO } from '../../shared/poolRules.js';
import { useRoom } from '../state/RoomContext';
import GameShell from './GameShell';
import MembersSheet from './MembersSheet';
import styles from './LobbyScreen.module.css';

// Drawn by scripts/make-covers.mjs, one picture per game type
const COVERS = import.meta.glob('../assets/covers/*.webp', { eager: true, import: 'default' });

function summarizeSettings(gameType, s) {
  if (!s) return '';
  if (gameType === GAME_TYPES.CARO) {
    return '30s/lượt • Chặn 2 đầu';
  }
  if (gameType === GAME_TYPES.OTHELLO) {
    const sz = s.boardSize === 6 ? '6×6' : '8×8';
    return `Bàn ${sz} • 30s/lượt`;
  }
  if (gameType === GAME_TYPES.SENTENCE_SCRAMBLE) {
    return `Đích ${s.targetScore} câu`;
  }
  if (gameType === GAME_TYPES.WORD_CHAIN) {
    return '10s/lượt • 3 HP';
  }
  if (gameType === GAME_TYPES.ENGLISH_WORD_BUILDER) {
    return `Đích ${s.targetScore} điểm`;
  }
  if (gameType === GAME_TYPES.RICOCHET_TANKS) {
    return `Đích ${s.targetScore}đ${s.teamMode === '2v2' ? ' • Đội 2v2' : ' • 1 HP • Item'}`;
  }
  if (gameType === GAME_TYPES.SUMO_ARENA) {
    return `Đích ${s.targetScore}đ • Sàn rụng dần`;
  }
  if (gameType === GAME_TYPES.BOMB_ARENA) {
    return `Đích ${s.targetScore}đ • 5 loại đồ`;
  }
  if (gameType === GAME_TYPES.ICE_CREAM) {
    if (s.mode === 'hunt') return `Hái & Bắt • ${s.turns} lượt`;
    return s.mode === 'ffa' ? 'Tranh trái cây • 3 sân' : `Vượt ải cùng nhau • ${s.levels} ải`;
  }
  if (gameType === GAME_TYPES.HEAD_SOCCER) {
    return `${s.targetScore} bàn • ${s.matchS} giây`;
  }
  if (gameType === GAME_TYPES.LANTERN_RUN) {
    return s.mode === 'last' ? `${s.targetScore} vòng • Ai trụ lâu nhất` : `${s.targetScore} đường đua${s.items ? ' • 5 loại đồ' : ''}`;
  }
  if (gameType === GAME_TYPES.PUPPET_ARCHERS) {
    return s.teamMode === 'coop' ? 'Cả nhóm vượt đợt' : `Đích ${s.targetScore} round${s.teamMode === '2v2' ? ' • Đội 2v2' : ''}`;
  }
  if (gameType === GAME_TYPES.POOL) {
    return `${POOL_MODE_INFO[s.mode].name} • ${s.turnMs / 1000}s/cú`;
  }
  if (gameType === GAME_TYPES.JUNGLE) {
    return `Bàn 7×9 • ${s.turnMs / 1000}s/lượt`;
  }
  if (gameType === GAME_TYPES.LUDO) {
    return `${s.quick === false ? 'Truyền thống, 4 ngựa' : 'Ván nhanh, 2 ngựa'} • ${s.teamMode === '2v2' ? 'Đội 2v2' : s.mode === 'skill' ? 'Có phép' : 'Không phép'}`;
  }
  if (gameType === GAME_TYPES.UNO) {
    return `${s.mode === 'nomercy' ? 'No Mercy' : 'Cổ điển'} • ${s.teamMode === '2v2' ? 'Đội 2v2' : s.target ? `Đích ${s.target}đ` : '1 ván'}`;
  }
  return '';
}

export default function LobbyScreen({
  roomId,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  settings,
  chatMsgs,
  onSelectGame,
  onChat,
  onLeave,
}) {
  const [copied, setCopied] = useState(null); // 'link' | 'code' | null
  const { isHost, spectators, locked } = useRoom();
  const [showMembers, setShowMembers] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [qrSvg, setQrSvg] = useState('');

  const inviteUrl = `${window.location.origin}/?room=${roomId}`;
  const activePlayers =
    playersList.length > 0 ? playersList : [mePlayer, oppPlayer].filter(Boolean);
  const playerCount = activePlayers.length;
  const canInviteMore = playerCount < MAX_PLAYERS;
  const isMultiplayer = playerCount > 2;

  const meAv = sanitizeAvatar(mePlayer?.avatar);
  const oppAv = sanitizeAvatar(oppPlayer?.avatar);
  const membersPill = (
    <button type="button" className={styles.roomCopyPill} onClick={() => setShowMembers(true)}>
      {locked ? '🔒 ' : ''}
      {isHost ? 'Quản lý phòng' : 'Thành viên'}
      {spectators.length > 0 ? ` • ${spectators.length} người xem` : ''}
    </button>
  );

  useEffect(() => {
    if (!showInvite) return;
    let active = true;
    QRCode.toString(inviteUrl, {
      type: 'svg',
      margin: 1,
      width: 156,
      color: { dark: '#f1f5f9', light: '#00000000' },
    })
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [showInvite, inviteUrl]);

  const copyText = async (kind, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setTimeout(() => setCopied((c) => (c === kind ? null : c)), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <GameShell
      title="Sảnh Chờ"
      roomId={roomId}
      playersList={activePlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      canForfeit={false}
    >
      <div className={styles.container}>
        {/* Matchup Card (2P) or Roster Card (3–4P) */}
        {!isMultiplayer ? (
          <section className={styles.versusCard} aria-label="Thông tin người chơi">
            <div className={styles.versusTopRow}>
              <div className={styles.playerCol}>
                <div className={styles.avatarRing} style={{ '--ring': 'var(--cyan)' }}>
                  <span className={styles.avatar} style={{ background: meAv.color }} aria-hidden="true">
                    {meAv.emoji}
                  </span>
                </div>
                <div className={styles.pMeta}>
                  <span className={styles.pName}>{mePlayer?.name || 'Bạn'}</span>
                  <span className={styles.pTag}>
                    {mePlayer?.role === 'host' ? 'Bạn • Chủ phòng' : 'Bạn'}
                  </span>
                </div>
              </div>

              <div className={styles.scoreCenter}>
                <div className={`${styles.scoreRow} tabular-nums`}>
                  <span className={styles.scoreCyan}>{mePlayer?.score || 0}</span>
                  <span className={styles.scoreDash}>–</span>
                  <span className={styles.scoreRose}>{oppPlayer?.score || 0}</span>
                </div>
              </div>

              <div className={`${styles.playerCol} ${styles.playerRight}`}>
                <div className={styles.pMetaRight}>
                  <span className={styles.pName}>{oppPlayer?.name || 'Đối thủ'}</span>
                  <span className={styles.pTagOpp}>
                    {oppPlayer?.role === 'host' ? 'Chủ phòng' : 'Đối thủ'}
                  </span>
                </div>
                <div className={styles.avatarRing} style={{ '--ring': 'var(--rose)' }}>
                  <span className={styles.avatar} style={{ background: oppAv.color }} aria-hidden="true">
                    {oppAv.emoji}
                  </span>
                </div>
              </div>
            </div>

            <div className={styles.versusBottomRow}>
              <button
                type="button"
                className={styles.roomCopyPill}
                onClick={() => copyText('link', inviteUrl)}
              >
                {copied === 'link' ? 'Đã chép link' : `Phòng #${roomId}`}
              </button>
              {canInviteMore && (
                <button
                  type="button"
                  className={styles.inviteMorePill}
                  onClick={() => setShowInvite((v) => !v)}
                  aria-expanded={showInvite}
                >
                  + Mời ({playerCount}/{MAX_PLAYERS})
                </button>
              )}
              {membersPill}
            </div>
          </section>
        ) : (
          <section className={styles.rosterCard} aria-label="Danh sách người chơi trong phòng">
            <div className={styles.rosterHeader}>
              <div className={styles.rosterTitleWrap}>
                <span className={styles.rosterTitle}>Phòng nhóm</span>
                <span className={`${styles.rosterCount} tabular-nums`}>
                  {playerCount}/{MAX_PLAYERS} người
                </span>
              </div>
              <div className={styles.roomActionsRow}>
                <button
                  type="button"
                  className={styles.roomCopyPill}
                  onClick={() => copyText('link', inviteUrl)}
                >
                  {copied === 'link' ? 'Đã chép link' : `Phòng #${roomId}`}
                </button>
                {canInviteMore && (
                  <button
                    type="button"
                    className={styles.inviteMorePill}
                    onClick={() => setShowInvite((v) => !v)}
                    aria-expanded={showInvite}
                  >
                    + Mời bạn
                  </button>
                )}
                {membersPill}
              </div>
            </div>

            <div className={styles.rosterGrid}>
              {activePlayers.map((p, idx) => {
                const av = sanitizeAvatar(p.avatar);
                const col = PLAYER_COLORS[(p.slotIndex ?? idx) % PLAYER_COLORS.length];
                const isSelf = p.id === socketId;
                return (
                  <div
                    key={p.id}
                    className={`${styles.rosterItem} ${isSelf ? styles.rosterSelf : ''}`}
                    style={{ '--ring': col }}
                  >
                    <div className={styles.avatarRing} style={{ '--ring': col }}>
                      <span className={styles.avatarSm} style={{ background: av.color }} aria-hidden="true">
                        {av.emoji}
                      </span>
                    </div>
                    <div className={styles.pMeta}>
                      <span className={styles.pName}>
                        {p.name} {isSelf ? '(Bạn)' : ''}
                      </span>
                      <span className={styles.rosterRole} style={{ color: col }}>
                        {p.role === 'host' ? 'Chủ phòng' : `Người chơi ${(p.slotIndex ?? idx) + 1}`}
                      </span>
                    </div>
                    <span className={`${styles.rosterPts} tabular-nums`} style={{ color: col }}>
                      {p.score || 0}
                    </span>
                  </div>
                );
              })}

              {canInviteMore && (
                <button
                  type="button"
                  className={styles.emptySlotBtn}
                  onClick={() => setShowInvite((v) => !v)}
                >
                  <span>+ Chờ người thứ {playerCount + 1} (Bấm để mời)</span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Expandable Inline Invite Drawer (Copy Code / Link / QR) */}
        {showInvite && canInviteMore && (
          <div className={styles.invitePanel}>
            <div className={styles.inviteTextCol}>
              <div className={styles.inviteTitle}>
                Mời thêm bạn bè vào phòng #{roomId} (tối đa {MAX_PLAYERS} người)
              </div>
              <p className={styles.inviteSub}>
                Người thứ 3 và 4 có thể vào thẳng Sảnh Chờ này để chơi <strong>Bida</strong>,{' '}
                <strong>Bóng Đá Đầu To</strong>, <strong>Đặt Bom</strong>, <strong>Sumo Rớt Đài</strong> và <strong>Xe Tăng Nảy Đạn</strong>!
              </p>
              <div className={styles.inviteBtnRow}>
                <button
                  type="button"
                  className={styles.inviteActionBtn}
                  onClick={() => copyText('code', roomId)}
                >
                  {copied === 'code' ? 'Đã chép mã' : `Copy mã ${roomId}`}
                </button>
                <button
                  type="button"
                  className={`${styles.inviteActionBtn} ${styles.inviteActionPrimary}`}
                  onClick={() => copyText('link', inviteUrl)}
                >
                  {copied === 'link' ? 'Đã chép link mời' : 'Copy link mời'}
                </button>
                <button
                  type="button"
                  className={styles.inviteCloseBtn}
                  onClick={() => setShowInvite(false)}
                >
                  Đóng
                </button>
              </div>
            </div>
            {qrSvg && (
              <div
                className={styles.inviteQr}
                dangerouslySetInnerHTML={{ __html: qrSvg }}
                aria-label={`Mã QR vào phòng ${roomId}`}
              />
            )}
          </div>
        )}

        {showMembers && <MembersSheet onClose={() => setShowMembers(false)} />}

        {/* Game Selection Sections */}
        <section className={styles.gamesSection} aria-label="Chọn trò chơi">
          <div className={styles.sectionHead}>
            <h2 className={styles.heading}>Chọn trò chơi để bắt đầu</h2>
            <p className={styles.hint}>
              {isMultiplayer
                ? `Phòng đang có ${playerCount} người — chọn game có ghi 2–4 người bên dưới nha.`
                : 'Muốn chơi 3–4 người? Bấm “+ Mời” ở trên, đợi đủ người rồi hãy chọn game có ghi 2–4 người.'}
            </p>
          </div>

          <div className={styles.categoryList}>
            {(isMultiplayer
              ? [
                  ...GAME_CATEGORIES.filter((c) => c.id === 'action'),
                  ...GAME_CATEGORIES.filter((c) => c.id !== 'action'),
                ]
              : GAME_CATEGORIES
            ).map((cat) => {
              return (
                <div
                  key={cat.id}
                  className={`${styles.categoryGroup} ${styles[`accent_${cat.accent}`]}`}
                >
                  <div className={styles.categoryHeader}>
                    <span className={styles.catDot} aria-hidden="true" />
                    <h3 className={styles.categoryTitle}>{cat.title}</h3>
                    <span className={styles.categoryMeta}>{cat.subtitle}</span>
                    <span className={styles.categoryRule} aria-hidden="true" />
                  </div>

                  <div className={styles.grid}>
                    {cat.games.map((gt) => {
                      const meta = GAME_META[gt];
                      const summary = summarizeSettings(gt, settings?.[gt]);
                      const maxAllowed = meta.maxPlayers ?? 2;
                      const isLocked = playerCount > maxAllowed;

                      return (
                        <button
                          key={gt}
                          type="button"
                          disabled={isLocked}
                          className={`${styles.gameCard} ${styles[`accent_${meta.accent}`]} ${
                            isLocked ? styles.gameCardLocked : ''
                          }`}
                          onClick={() => {
                            if (!isLocked) onSelectGame(gt);
                          }}
                        >
                          <span className={styles.coverWrap}>
                            <img
                              className={styles.cover}
                              src={COVERS[`../assets/covers/${gt}.webp`]}
                              alt=""
                              width="640"
                              height="360"
                              loading="lazy"
                              decoding="async"
                            />
                            {isLocked && <span className={styles.lockChip}>Chỉ {maxAllowed} người</span>}
                          </span>
                          <span className={styles.cardBody}>
                            <span className={styles.gameTitle}>{meta.title}</span>
                            <span className={styles.gameDesc}>{meta.tagline}</span>
                            <span className={styles.settingChip}>{summary}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </GameShell>
  );
}
