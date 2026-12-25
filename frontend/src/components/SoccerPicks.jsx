import { TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { SKILL_IDS, SOCCER_SKILLS, TEAMS, normalizePicks, usesBots } from '../../shared/soccerRules.js';
import styles from './SoccerPicks.module.css';

/** Teams and skills on the rules screen. Everybody changes only their own. */
export default function SoccerPicks({ settings, playersList, socketId, onPick }) {
  const ids = playersList.map((p) => p.id);
  const picks = normalizePicks(ids, settings.picks);
  const mine = picks[socketId];
  const size = usesBots(settings.bots, ids.length) ? 2 : 0;

  return (
    <div className={styles.box}>
      <div className={styles.teams}>
        {TEAMS.map((team) => {
          const members = playersList.filter((p) => picks[p.id].team === team);
          return (
            <div key={team} className={styles.team} style={{ '--team': TEAM_COLORS[team] }}>
              <span className={styles.teamName}>{TEAM_LABELS[team]}</span>
              {members.map((p) => (
                <span key={p.id} className={styles.member}>
                  <span aria-hidden="true">{sanitizeAvatar(p.avatar).emoji}</span>
                  <span className={styles.memberName}>{p.id === socketId ? 'Bạn' : p.name}</span>
                  <span title={SOCCER_SKILLS[picks[p.id].skill].name}>{SOCCER_SKILLS[picks[p.id].skill].icon}</span>
                </span>
              ))}
              {Array.from({ length: Math.max(0, size - members.length) }, (_, i) => (
                <span key={i} className={`${styles.member} ${styles.bot}`}>
                  <span aria-hidden="true">🤖</span>
                  <span className={styles.memberName}>Máy</span>
                </span>
              ))}
              {mine?.team !== team && (
                <button type="button" className={styles.switchBtn} onClick={() => onPick({ switchTeam: true })}>
                  Qua đội này
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className={styles.skills} role="radiogroup" aria-label="Chọn skill">
        {SKILL_IDS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={mine?.skill === id}
            className={`${styles.skill} ${mine?.skill === id ? styles.skillOn : ''}`}
            style={{ '--skill': SOCCER_SKILLS[id].color }}
            onClick={() => onPick({ skill: id })}
          >
            <span className={styles.skillIcon} aria-hidden="true">
              {SOCCER_SKILLS[id].icon}
            </span>
            <span>{SOCCER_SKILLS[id].name}</span>
          </button>
        ))}
      </div>
      <p className={styles.hint}>{SOCCER_SKILLS[mine?.skill]?.hint}</p>
    </div>
  );
}
