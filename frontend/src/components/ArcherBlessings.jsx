import { BLESSINGS } from '../../shared/archerData.js';
import styles from './SoloArcherScreen.module.css';

/** The choice of one blessing out of three between two waves. */
export default function ArcherBlessings({ offer, wave, waiting = false, onPick }) {
  if (!offer) return null;
  return (
    <div className={styles.overlay} data-ui role="group" aria-label="Chọn một món quà">
      <p className={styles.overlayTitle}>Xong đợt {wave}!</p>
      <p className={styles.overlayText}>{offer.picked && waiting ? 'Chờ đồng đội chọn quà...' : offer.options.length ? 'Chọn một món mang theo' : 'Bạn đã có đủ mọi món rồi'}</p>
      <div className={styles.blessings}>
        {offer.options.map((id) => (
          <button key={id} type="button" className={`${styles.blessing} ${offer.picked === id ? styles.chosen : ''}`} disabled={Boolean(offer.picked)} onClick={() => onPick(id)}>
            <span aria-hidden="true">{BLESSINGS[id].icon}</span>
            <strong>{BLESSINGS[id].name}</strong>
            <small>{BLESSINGS[id].hint}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
