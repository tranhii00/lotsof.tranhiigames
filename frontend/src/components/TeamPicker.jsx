import { TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { TEAMS } from '../../shared/teams.js';
import styles from './TeamPicker.module.css';

/** Two columns like a lobby in Valorant: tap the other side to move there, as often as you like. */
export default function TeamPicker({ playersList, teams, socketId, isHost, readyStatus, problem, bots = 0, badgeOf, onPick, onShuffle }) {
  const canMove = (p) => p.id === socketId || isHost;
  return (
    <div className={styles.box}>
      <div className={styles.teams}>
        {TEAMS.map((team, i) => {
          const members = playersList.filter((p) => teams[p.id] === team);
          const mine = teams[socketId] === team;
          const other = TEAMS[1 - i];
          return (
            <div key={team} className={`${styles.team} ${mine ? styles.mine : ''}`} style={{ '--team': TEAM_COLORS[team] }} data-team={team}>
              <span className={styles.teamName}>
                {TEAM_LABELS[team]}
                <span className="tabular-nums">{members.length}</span>
              </span>
              {members.map((p) => (
                <span key={p.id} className={styles.member}>
                  <span aria-hidden="true">{sanitizeAvatar(p.avatar).emoji}</span>
                  <span className={styles.memberName}>{p.id === socketId ? 'Bạn' : p.name}</span>
                  {badgeOf?.(p.id)}
                  {readyStatus?.[p.id] && <span title="Đã sẵn sàng">✅</span>}
                  {canMove(p) && p.id !== socketId && (
                    <button
                      type="button"
                      className={styles.move}
                      onClick={() => onPick(other, p.id)}
                      aria-label={`Chuyển ${p.name} qua ${TEAM_LABELS[other]}`}
                      title={`Chuyển qua ${TEAM_LABELS[other]}`}
                    >
                      ⇄
                    </button>
                  )}
                </span>
              ))}
              {Array.from({ length: Math.max(0, bots - members.length) }, (_, n) => (
                <span key={n} className={`${styles.member} ${styles.bot}`}>
                  <span aria-hidden="true">🤖</span>
                  <span className={styles.memberName}>Máy</span>
                </span>
              ))}
              {socketId && (
                <button type="button" className={styles.join} disabled={mine} onClick={() => onPick(team)}>
                  {mine ? 'Đội của bạn' : 'Qua đội này'}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {isHost && playersList.length > 2 && onShuffle && (
        <button type="button" className={styles.shuffle} onClick={onShuffle}>
          Xáo đội ngẫu nhiên
        </button>
      )}
      {problem && (
        <p className={styles.problem} role="status">
          ⚠ {problem}
        </p>
      )}
    </div>
  );
}
