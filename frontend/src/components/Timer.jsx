import { useState, useEffect, useRef } from 'react';
import { socket } from '../socket';
import { sfx } from '../utils/sfx';
import styles from './Timer.module.css';

export default function Timer({ timerInfo, turnDuration = 30_000 }) {
  const durationMs = timerInfo?.duration || turnDuration;
  const totalSecs = Math.max(1, Math.round(durationMs / 1000));
  const [secs, setSecs] = useState(totalSecs);
  const lastBeepRef = useRef(null);

  useEffect(() => {
    if (!timerInfo || !timerInfo.timestamp || !durationMs) {
      setSecs(totalSecs);
      lastBeepRef.current = null;
      return;
    }

    const update = () => {
      const serverNow = socket.getServerNow();
      const elapsedSec = (serverNow - timerInfo.timestamp) / 1000;
      const rem = Math.max(0, Math.ceil(durationMs / 1000 - elapsedSec));
      setSecs(rem);

      if (rem > 0 && rem <= 3 && lastBeepRef.current !== rem) {
        lastBeepRef.current = rem;
        sfx.playTick();
      }
    };

    update();
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [timerInfo, durationMs, totalSecs]);

  if (!timerInfo || !durationMs) {
    return (
      <div className={styles.wrap} aria-label="Không giới hạn thời gian">
        <div className={styles.unlimited}>Tự do</div>
      </div>
    );
  }

  const pct = Math.max(0, Math.min(100, (secs / totalSecs) * 100));
  // Adaptive danger threshold: <= 30% of turn duration (min 3s, max 8s) — fixes Word Chain always-red bug!
  const dangerThreshold = Math.min(8, Math.max(3, Math.floor(totalSecs * 0.3)));
  const danger = secs <= dangerThreshold;

  return (
    <div className={`${styles.wrap} ${danger ? styles.danger : ''}`} aria-live="off">
      <div className={`${styles.num} tabular-nums`}>
        <span>{secs}s</span>
      </div>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.bar} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
