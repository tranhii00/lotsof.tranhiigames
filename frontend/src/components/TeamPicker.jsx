import { TEAM_COLORS, TEAM_ICONS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { ALL_TEAMS } from '../../shared/teams.js';
import styles from './TeamPicker.module.css';

/** One box per team, like a lobby in Valorant: tap another side to move there, as often as you like. */
export default function TeamPicker({ playersList, teams, socketId, isHost, readyStatus, problem, teamCount = 2, bots = 0, badgeOf, onPick, onShuffle }) {
  const sides = ALL_TEAMS.slice(0, teamCount);
  const canMove = (p) => p.id === socketId || isHost;
  return (
    <div className={styles.box}>
      <div className={`${styles.teams} ${teamCount > 2 ? styles.many : ''}`}>
        {sides.map((team, i) => {
          const members = playersList.filter((p) => teams[p.id] === team);
          const mine = teams[socketId] === team;
          const other = sides[(i + 1) % teamCount]; // With more than two teams, tapping on goes through all of them
          return (
            <div key={team} className={`${styles.team} ${mine ? styles.mine : ''}`} style={{ '--team': TEAM_COLORS[team] }} data-team={team}>
              <span className={styles.teamName}>
                <span>
                  <span aria-hidden="true">{TEAM_ICONS[team]}</span> {TEAM_LABELS[team]}
                </span>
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
