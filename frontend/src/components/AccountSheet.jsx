import { useEffect, useState } from 'react';
import { GAME_META, sanitizeAvatar } from '../constants';
import { useRoom } from '../state/RoomContext';
import { deleteAccount, fetchProfile, logout, useAccount } from '../utils/account';
import Dialog from './Dialog';
import styles from './AccountSheet.module.css';

const SURE_MS = 4000;
const RESULTS = { win: 'Thắng', loss: 'Thua', draw: 'Hòa', coop: 'Cùng chơi' };

const timeOf = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function whenText(ms) {
  const day = new Date(ms);
  if (day.toDateString() === new Date().toDateString()) return timeOf(ms);
  return day.toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
const counted = (r) => [`${r.played} trận`, r.wins && `${r.wins} thắng`, r.losses && `${r.losses} thua`, r.draws && `${r.draws} hòa`].filter(Boolean).join(' • ');

function Face({ id }) {
  const av = sanitizeAvatar({ id });
  return (
    <span className={styles.face} style={{ background: av.color }} aria-hidden="true">
      {av.emoji}
    </span>
  );
}

function Mine() {
  const { user, savedAt, trouble, paused } = useAccount();
  const [book, setBook] = useState(null); // null: still loading, false: could not
  const [sure, setSure] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let here = true;
    fetchProfile().then(
      (data) => here && setBook(data),
      () => here && setBook(false)
    );
    return () => {
      here = false;
    };
  }, []);

  useEffect(() => {
    if (!sure) return undefined;
    const timer = setTimeout(() => setSure(''), SURE_MS);
    return () => clearTimeout(timer);
  }, [sure]);

  const act = async (fn) => {
    setBusy(true);
    setProblem('');
    try {
      await fn();
    } catch {
      setProblem('Chưa làm được, bạn thử lại nha.');
      setBusy(false);
    }
  };
  const twice = (key, fn) => {
    if (sure !== key) setSure(key);
    else {
      setSure('');
      act(fn);
    }
  };

  const saved = trouble || (paused ? 'Hôm nay lưu nhiều quá rồi, mai lưu tiếp. Tiến trình vẫn còn trên máy này.' : savedAt ? `Đã lưu lúc ${whenText(savedAt)}` : 'Có tiến trình là tự lưu');

  return (
    <>
      <div className={styles.me}>
        <Face id={user.avatar} />
        <span className={styles.who}>
          <strong>{user.name || sanitizeAvatar({ id: user.avatar }).name}</strong>
          <span className={styles.small}>{saved}</span>
        </span>
      </div>

      <div className={styles.scroll}>
        {book === null && <p className={styles.note}>Đang tải...</p>}
        {book === false && <p className={styles.note}>Chưa tải được lịch sử. Đóng lại rồi mở ra để thử lần nữa.</p>}
        {book && book.recent.length === 0 && <p className={styles.note}>Chưa có trận nào. Chơi xong một trận với bạn bè là thấy ở đây.</p>}

        {book && book.rivals.length > 0 && (
          <section>
            <h3>Đối đầu</h3>
            <ul>
              {book.rivals.map((r, i) => (
                <li key={i} className={styles.item}>
                  <Face id={r.avatar} />
                  <span className={styles.who}>
                    <strong>{r.name || sanitizeAvatar({ id: r.avatar }).name}</strong>
                    <span className={styles.small}>
                      {r.draws > 0 ? `${r.draws} trận hòa • ` : ''}gần nhất {whenText(r.last)}
                    </span>
                  </span>
                  <span className={`${styles.score} tabular-nums`} aria-label={`Bạn thắng ${r.wins}, thua ${r.losses}`}>
                    <b>{r.wins}</b> – {r.losses}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {book && book.games.length > 0 && (
          <section>
            <h3>Từng game</h3>
            <ul>
              {book.games.map((g) => (
                <li key={g.game} className={styles.item}>
                  <span className={styles.who}>
                    <strong>{GAME_META[g.game]?.title || g.game}</strong>
                    <span className={styles.small}>{counted(g)}</span>
                  </span>
                  {g.best > 1 && <span className={styles.small}>Thắng liền {g.best}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {book && book.recent.length > 0 && (
          <section>
            <h3>Trận gần đây</h3>
            <ul>
              {book.recent.map((m, i) => (
                <li key={i} className={styles.item}>
                  <span className={`${styles.result} ${styles[m.result] || ''}`}>{RESULTS[m.result]}</span>
                  <span className={styles.who}>
                    <strong>{GAME_META[m.game]?.title || m.game}</strong>
                    <span className={styles.small}>với {m.others.map((o) => o.name).join(', ')}</span>
                  </span>
                  <span className={styles.small}>{whenText(m.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <div className={styles.row}>
        <button type="button" className={styles.quiet} disabled={busy} onClick={() => act(() => logout())}>
          Đăng xuất
        </button>
        <button type="button" className={styles.quiet} disabled={busy} onClick={() => twice('all', () => logout(true))}>
          {sure === 'all' ? 'Bấm lần nữa' : 'Đăng xuất mọi máy'}
        </button>
        <button type="button" className={`${styles.quiet} ${styles.danger}`} disabled={busy} onClick={() => twice('delete', deleteAccount)}>
          {sure === 'delete' ? 'Xóa hẳn luôn?' : 'Xóa tài khoản'}
        </button>
      </div>
      <p className={styles.note}>
        Chỉ mình bạn xem được trang này. <a href="/quyen-rieng-tu.html" target="_blank" rel="noreferrer">Quyền riêng tư</a>
      </p>
    </>
  );
}

/** My own numbers, and signing out. */
export default function AccountSheet({ onClose }) {
  return (
    <Dialog className={styles.backdrop} onClose={onClose} aria-label="Hồ sơ của bạn">
      <div className={styles.sheet}>
        <div className={styles.head}>
          <h2>Hồ sơ của bạn</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </div>
        <Mine />
      </div>
    </Dialog>
  );
}
