import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './ConnectionBanner.module.css';

// The game screens shrink by this height, so the banner never pushes the controls off the screen
function publishHeight(el) {
  document.documentElement.style.setProperty('--banner-h', `${el ? el.offsetHeight : 0}px`);
}

/** Follows the banner while it changes: a turned phone or a longer text can need a second line. */
function useBannerHeight() {
  const observer = useRef(null);
  return useCallback((el) => {
    observer.current?.disconnect();
    observer.current = null;
    publishHeight(el);
    if (!el) return;
    observer.current = new ResizeObserver(() => publishHeight(el));
    observer.current.observe(el, { box: 'border-box' });
  }, []);
}

export default function ConnectionBanner({ status, reconnectingPlayers }) {
  const entries = Object.values(reconnectingPlayers || {});
  const [nowMs, setNowMs] = useState(Date.now);
  const bannerRef = useBannerHeight();

  useEffect(() => {
    if (entries.length === 0) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, [entries.length]);

  if (status !== 'connected' && status !== 'connecting') {
    return (
      <div ref={bannerRef} className={`${styles.banner} ${styles.danger}`} role="status" aria-live="polite">
        <span className={styles.dot} aria-hidden="true" />
        {status === 'reconnecting'
          ? 'Đang tự động kết nối lại phòng chơi...'
          : 'Mất kết nối máy chủ — đang thử nối lại...'}
      </div>
    );
  }

  if (entries.length > 0) {
    return (
      <div ref={bannerRef} className={`${styles.banner} ${styles.warning}`} role="status" aria-live="polite">
        <span className={styles.dot} aria-hidden="true" />
        <span>
          {entries.map((item, idx) => {
            const secsLeft = Math.max(0, Math.ceil((item.deadline - nowMs) / 1000));
            return (
              <span key={item.clientId || item.playerName}>
                {idx > 0 ? ' • ' : ''}
                <strong>{item.playerName}</strong> bị rớt mạng — chờ nối lại (
                <span className="tabular-nums">{secsLeft}s</span>)
              </span>
            );
          })}
        </span>
      </div>
    );
  }

  return null;
}
