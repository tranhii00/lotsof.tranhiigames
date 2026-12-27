import { useCallback, useEffect, useState } from 'react';
import { GAME_META } from '../constants';
import { fetchRoomStatus } from '../socket';
import { forgetRoom, loadRecentRooms } from '../utils/recentRooms';
import styles from './RecentRooms.module.css';

function describe(info) {
  if (info === undefined) return 'Đang kiểm tra...';
  if (info === null) return 'Phòng đã đóng';
  if (info.locked) return '🔒 Phòng đang khóa';
  if (info.players === 0) return 'Phòng còn giữ, đang trống';
  const people = `${info.players} người`;
  const game = GAME_META[info.game]?.title;
  if (game && ['playing', 'countdown', 'finished'].includes(info.status)) return `${people} • đang chơi ${game}`;
  return `${people} • đang chờ`;
}

/** Rooms I was in, with a way back into those that still exist. */
export default function RecentRooms({ busy, onJoin }) {
  const [rooms, setRooms] = useState(loadRecentRooms);
  const [info, setInfo] = useState({});

  const refresh = useCallback(async () => {
    const saved = loadRecentRooms();
    setRooms(saved);
    if (saved.length === 0) return;
    try {
      setInfo(await fetchRoomStatus(saved.map((r) => r.id)));
    } catch {
      // Offline: the banner already says so, and the next look at the page asks again
    }
  }, []);

  useEffect(() => {
    refresh();
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  if (rooms.length === 0) return null;

  return (
    <section className={styles.box} aria-label="Phòng gần đây">
      <div className={styles.head}>
        <h2 className={styles.title}>Phòng gần đây</h2>
        <button type="button" className={styles.refresh} onClick={refresh}>
          Cập nhật
        </button>
      </div>
      <ul className={styles.list}>
        {rooms.map((r) => {
          const state = info[r.id];
          const open = Boolean(state) && !state.locked;
          return (
            <li key={r.id} className={`${styles.room} ${open ? '' : styles.closed}`}>
              <span className={styles.meta}>
                <span className={styles.line}>
                  <strong className={styles.code}>{r.id}</strong>
                  {r.names.length > 0 && <span className={styles.names}>với {r.names.join(', ')}</span>}
                </span>
                <span className={styles.status}>{describe(state)}</span>
              </span>
              {open ? (
                <button type="button" className={styles.join} disabled={busy} onClick={() => onJoin(r.id)}>
                  Vào lại
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={`Xóa phòng ${r.id} khỏi danh sách`}
                  onClick={() => {
                    forgetRoom(r.id);
                    setRooms(loadRecentRooms());
                  }}
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
