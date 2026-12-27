import { SKILL_IDS, SOCCER_SKILLS } from '../../shared/soccerRules.js';
import styles from './SoccerPicks.module.css';

/** My skill for the next match. */
export default function SoccerPicks({ skill, onPick }) {
  return (
    <div className={styles.box}>
      <div className={styles.skills} role="radiogroup" aria-label="Chọn skill">
        {SKILL_IDS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={skill === id}
            className={`${styles.skill} ${skill === id ? styles.skillOn : ''}`}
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
      <p className={styles.hint}>{SOCCER_SKILLS[skill]?.hint}</p>
    </div>
  );
}
