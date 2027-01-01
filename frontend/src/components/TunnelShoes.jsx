import { SHOES } from '../../shared/tunnelRules.js';
import styles from './TunnelShoes.module.css';

/** Choosing the magic shoes, before a race and on the page for one player. */
export default function TunnelShoes({ shoe = 0, onPick }) {
  return (
    <div className={styles.fit}>
      <div className={styles.shoes} role="radiogroup" aria-label="Đôi hài">
        {SHOES.map((s, i) => (
          <button key={s.id} type="button" role="radio" aria-checked={shoe === i} className={`${styles.shoe} ${shoe === i ? styles.on : ''}`} onClick={() => onPick({ shoe: i })}>
            <span aria-hidden="true">{s.icon}</span>
            <strong>{s.name}</strong>
            <small>{s.hint}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
