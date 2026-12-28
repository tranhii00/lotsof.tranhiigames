import { useEffect, useState } from 'react';
import { GAME_META, sanitizeAvatar } from '../constants';
import { useRoom } from '../state/RoomContext';
import { deleteAccount, fetchProfile, loginUrl, logout, useAccount } from '../utils/account';
import { inApp } from '../utils/inApp';
import Dialog from './Dialog';
import { OpenOutside } from './InAppCard';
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

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function Guest() {
  const { google } = useAccount();
  const { roomId, players, actions } = useRoom();
  const [app] = useState(inApp);
  const [leaving, setLeaving] = useState(false);

  const go = (url) => {
    if (leaving) return;
    setLeaving(true);
    if (roomId) actions.signingIn?.();
    setTimeout(() => window.location.assign(url), 150); // The room hears it before this page goes away
  };

  return (
    <>
      <p className={styles.text}>
        Đăng nhập thì sao, kỷ lục và các ải đã qua đi theo bạn sang máy khác, và biết bạn thắng thua với từng người bao nhiêu trận. Không đăng nhập vẫn chơi đủ mọi game.
      </p>
      {app ? (
        <OpenOutside app={app} />
      ) : (
        <>
          {google && (
            <button type="button" className={styles.google} disabled={leaving} onClick={() => go(loginUrl())}>
              <GoogleMark />
              {leaving ? 'Đang mở Google...' : 'Tiếp tục với Google'}
            </button>
          )}
          {import.meta.env.DEV && (
            <div className={styles.row}>
              {['Huy', 'Minh'].map((name) => (
                <button key={name} type="button" className={styles.quiet} onClick={() => go(`${loginUrl().replace('google/start', 'dev-login')}&as=${name}`)}>
                  Thử trên máy này: {name}
                </button>
              ))}
            </div>
          )}
          {roomId && players.length > 1 && <p className={styles.note}>Trang này sẽ rời đi một chút. Phòng giữ chỗ cho bạn trong 5 phút.</p>}
        </>
      )}
      <p className={styles.note}>
        Google chỉ cho game biết một mã số của bạn, không kèm tên, email hay danh bạ. <a href="/quyen-rieng-tu.html" target="_blank" rel="noreferrer">Quyền riêng tư</a>
      </p>
    </>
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

/** Signing in, or my own numbers once signed in. */
export default function AccountSheet({ onClose }) {
  const { status } = useAccount();
  return (
    <Dialog className={styles.backdrop} onClose={onClose} aria-label={status === 'in' ? 'Hồ sơ của bạn' : 'Lưu tiến trình'}>
      <div className={styles.sheet}>
        <div className={styles.head}>
          <h2>{status === 'in' ? 'Hồ sơ của bạn' : 'Lưu tiến trình'}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </div>
        {status === 'in' ? <Mine /> : <Guest />}
      </div>
    </Dialog>
  );
}
