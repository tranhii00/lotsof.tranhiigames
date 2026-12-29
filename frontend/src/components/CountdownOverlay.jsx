import { GAME_META, PLAYER_COLORS, sanitizeAvatar } from '../constants';
import styles from './CountdownOverlay.module.css';

export default function CountdownOverlay({
  gameType,
  durationMs = 2400,
  isRematch = false,
  playersList = [],
  mePlayer,
  oppPlayer,
}) {
  const modeTitle = GAME_META[gameType]?.title || 'TRẬN ĐẤU MỚI';
  const meAv = sanitizeAvatar(mePlayer?.avatar);
  const oppAv = sanitizeAvatar(oppPlayer?.avatar);
  const isMultiplayer = playersList.length > 2;

  return (
    <div
      className={styles.overlay}
      style={{ '--val-dur': `${durationMs}ms` }}
      role="status"
      aria-live="assertive"
      aria-label={`Vào trận: ${modeTitle}`}
    >
      <div className={styles.gridBackdrop} aria-hidden="true" />
      <div className={styles.flashLayer} aria-hidden="true" />

      <div className={styles.bannerWrap}>
        <div className={styles.topRule} aria-hidden="true" />

        <div className={styles.frame}>
          <div className={styles.cornerTL} aria-hidden="true" />
          <div className={styles.cornerBR} aria-hidden="true" />

          <div className={styles.eyebrow}>
            {isRematch ? 'ĐẤU LẠI' : 'TRẬN ĐẤU ĐÃ SẴN SÀNG'}
          </div>

          <div className={styles.headline}>VÀO TRẬN!</div>

          <div className={styles.accentBar} aria-hidden="true" />

          <div className={styles.modeName}>{modeTitle}</div>

          {isMultiplayer ? (
            <div className={`${styles.multiRoster} ${playersList.length > 4 ? styles.crowd : ''}`}>
              {playersList.map((p, idx) => {
                const av = sanitizeAvatar(p.avatar);
                const col = PLAYER_COLORS[(p.slotIndex ?? idx) % PLAYER_COLORS.length];
                return (
                  <div
                    key={p.id}
                    className={styles.playerTag}
                    style={{ borderLeft: `3px solid ${col}` }}
                  >
                    <span className={styles.pAvatar} style={{ background: av.color }} aria-hidden="true">
                      {av.emoji}
                    </span>
                    <span className={styles.pName}>{p.name}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            (mePlayer || oppPlayer) && (
              <div className={styles.matchupRow}>
                <div className={`${styles.playerTag} ${styles.playerMe}`}>
                  <span className={styles.pAvatar} style={{ background: meAv.color }} aria-hidden="true">
                    {meAv.emoji}
                  </span>
                  <span className={styles.pName}>{mePlayer?.name || 'Bạn'}</span>
                </div>

                <span className={styles.vsBadge}>VS</span>

                <div className={`${styles.playerTag} ${styles.playerOpp}`}>
                  <span className={styles.pName}>{oppPlayer?.name || 'Đối thủ'}</span>
                  <span className={styles.pAvatar} style={{ background: oppAv.color }} aria-hidden="true">
                    {oppAv.emoji}
                  </span>
                </div>
              </div>
            )
          )}

          <div className={styles.progressWrap} aria-hidden="true">
            <div className={styles.progressTrack}>
              <div className={styles.progressFill} />
            </div>
            <span className={styles.progressCaption}>ĐANG VÀO TRẬN...</span>
          </div>
        </div>

        <div className={styles.bottomRule} aria-hidden="true" />
      </div>
    </div>
  );
}
