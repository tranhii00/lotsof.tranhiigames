import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { doingText } from '../../shared/activity.js';
import { GAME_META, sanitizeAvatar } from '../constants';
import { fetchAdmin, useAccount } from '../utils/account';
import { agoText, dayText, spanText, timeText } from '../utils/adminText';
import { copyText } from '../utils/invite';
import Dialog from './Dialog';
import base from './AccountSheet.module.css';
import styles from './AdminSheet.module.css';

const LOOK_MS = 20_000; // How often the list of people online is asked for again
const RESULTS = { win: 'thắng', loss: 'thua', draw: 'hòa', coop: 'chơi chung' };
const TABS = [
  ['online', 'Đang online'],
  ['people', 'Người chơi'],
  ['matches', 'Trận đấu'],
];

const nameOf = (p) => p.name || sanitizeAvatar({ id: p.avatar }).name;
const titleOf = (game) => GAME_META[game]?.title || game;

/** data: null while loading. problem: '' | 'owner' | 'net'. An answer that comes too late is dropped. */
function useAdmin(what, query = '', every = 0) {
  const key = `${what}?${query}`;
  const [state, setState] = useState({ key, data: null, problem: '' });
  const turn = useRef(0);
  const load = useCallback(() => {
    const mine = ++turn.current;
    const put = (next) => mine === turn.current && setState((old) => ({ key, ...next(old.key === key ? old.data : null) }));
    fetchAdmin(what, Object.fromEntries(new URLSearchParams(query))).then(
      (data) => put(() => ({ data, problem: '' })),
      (err) => put((data) => ({ data, problem: err.message === 'HTTP 403' ? 'owner' : 'net' }))
    );
  }, [key, what, query]);
  useEffect(() => {
    load();
    const timer = every ? setInterval(() => document.visibilityState === 'visible' && load(), every) : 0;
    return () => {
      turn.current += 1;
      clearInterval(timer);
    };
  }, [load, every]);
  // Right after changing the tab this still holds the answer for the other one, which has another shape
  return state.key === key ? { data: state.data, problem: state.problem, load } : { data: null, problem: '', load };
}

function Face({ id }) {
  const av = sanitizeAvatar({ id });
  return (
    <span className={base.face} style={{ background: av.color }} aria-hidden="true">
      {av.emoji}
    </span>
  );
}

function Wait({ data, problem }) {
  if (problem) return <p className={base.problem} role="alert">Chưa tải được. Bấm Tải lại để thử lần nữa.</p>;
  return data ? null : <p className={base.note}>Đang tải...</p>;
}

function PersonRow({ person, text, onPick }) {
  return (
    <li>
      <button type="button" className={`${base.item} ${styles.pick}`} onClick={() => onPick(person.pub)}>
        <Face id={person.avatar} />
        <span className={base.who}>
          <strong>{nameOf(person)}</strong>
          <span className={base.small}>{text}</span>
        </span>
        <span className={styles.go} aria-hidden="true">
          ›
        </span>
      </button>
    </li>
  );
}

function Online({ page, onPick }) {
  const { data } = page;
  return (
    <>
      <Wait {...page} />
      {data?.online.length === 0 && <p className={base.note}>Chưa có ai đăng nhập đang mở trang. Khách không đăng nhập thì không hiện ở đây.</p>}
      <ul>
        {data?.online.map((p) => (
          <PersonRow key={p.pub} person={p} onPick={onPick} text={`${doingText(p.doing) || 'Ở sảnh'}${p.came ? ` • vào lúc ${timeText(p.came)} (${spanText(data.now - p.came)})` : ''}`} />
        ))}
      </ul>
    </>
  );
}

function People({ page, onPick }) {
  const { data } = page;
  const [find, setFind] = useState('');
  const wanted = find.trim().toLocaleLowerCase('vi');
  const found = data?.people.filter((p) => nameOf(p).toLocaleLowerCase('vi').includes(wanted)) || [];
  return (
    <>
      <Wait {...page} />
      {data && <input className={styles.field} type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Tìm trong ${data.people.length} người`} aria-label="Tìm người chơi" autoComplete="off" />}
      {data && found.length === 0 && <p className={base.note}>Không có ai tên vậy.</p>}
      <ul>
        {found.map((p) => (
          <PersonRow key={p.pub} person={p} onPick={onPick} text={`${agoText(p)} • ${p.played} trận`} />
        ))}
      </ul>
    </>
  );
}

function MatchRow({ match, people }) {
  return (
    <li className={base.item}>
      <span className={base.who}>
        <strong>{titleOf(match.game)}</strong>
        <span className={styles.people}>{people}</span>
      </span>
      <span className={`${base.small} ${styles.when}`}>{match.when}</span>
    </li>
  );
}

const sayWho = (list) => list.map((p) => `${nameOf(p)} ${RESULTS[p.result] || ''}`.trim()).join(', ');

function Matches({ page, game, onGame }) {
  const [older, setOlder] = useState([]); // Pages after the first
  const [busy, setBusy] = useState(false);
  const { data } = page;
  useEffect(() => {
    setOlder([]);
  }, [data]);
  const pages = data ? [data, ...older] : [];
  const all = pages.flatMap((p) => p.matches);
  const more = async () => {
    setBusy(true);
    try {
      const next = await fetchAdmin('matches', { game, before: all.at(-1).ended });
      setOlder((old) => [...old, next]);
    } catch {
      // The button stays, to try again
    }
    setBusy(false);
  };
  return (
    <>
      <select className={styles.field} value={game} onChange={(e) => onGame(e.target.value)} aria-label="Lọc theo game">
        <option value="">Tất cả game</option>
        {Object.values(GAME_META).map((g) => (
          <option key={g.id} value={g.id}>
            {g.title}
          </option>
        ))}
      </select>
      <Wait {...page} />
      {data && all.length === 0 && <p className={base.note}>Chưa có trận nào.</p>}
      <ul>
        {all.map((m) => (
          <MatchRow key={m.id} match={{ game: m.game, when: `${dayText(m.ended)} ${timeText(m.ended)} • ${spanText(m.ended - m.began)}` }} people={sayWho(m.people)} />
        ))}
      </ul>
      {pages.at(-1)?.more && (
        <button type="button" className={`${base.quiet} ${styles.more}`} disabled={busy} onClick={more}>
          Xem trận cũ hơn
        </button>
      )}
    </>
  );
}

function Person({ page }) {
  const { data } = page;
  return (
    <>
      <Wait {...page} />
      {data && (
        <>
          <div className={base.me}>
            <Face id={data.avatar} />
            <span className={base.who}>
              <strong>{nameOf(data)}</strong>
              <span className={base.small}>Tạo tài khoản {dayText(data.since).toLowerCase()}</span>
            </span>
          </div>

          <section>
            <h3>Vào ra 30 ngày qua</h3>
            {data.visits.length === 0 && <p className={base.note}>Chưa ghi được lần nào.</p>}
            <ul>
              {data.visits.map((v) => (
                <li key={v.came} className={base.item}>
                  <span className={base.who}>
                    <strong className="tabular-nums">
                      {dayText(v.came)}: {timeText(v.came)} – {v.gone ? timeText(v.gone) : 'đang online'}
                    </strong>
                    <span className={base.small}>{spanText((v.gone || Date.now()) - v.came)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {data.games.length > 0 && (
            <section>
              <h3>Từng game</h3>
              <ul>
                {data.games.map((g) => (
                  <li key={g.game} className={base.item}>
                    <span className={base.who}>
                      <strong>{titleOf(g.game)}</strong>
                    </span>
                    <span className={base.small}>
                      {g.played} trận • {g.wins} thắng • {g.losses} thua
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h3>Trận đã chơi</h3>
            {data.recent.length === 0 && <p className={base.note}>Chưa có trận nào.</p>}
            <ul>
              {data.recent.map((m, i) => (
                <MatchRow key={i} match={{ game: m.game, when: `${dayText(m.at)} ${timeText(m.at)}` }} people={`${nameOf(data)} ${RESULTS[m.result] || ''} • với ${m.others.map(nameOf).join(', ') || 'người đã rời'}`} />
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function Closed({ pub }) {
  const [copied, setCopied] = useState('');
  return (
    <>
      <p className={base.text}>Trang này chỉ dành cho người quản lý. Tài khoản đang dùng chưa được cấp quyền.</p>
      <p className={base.text}>
        Mã tài khoản: <b className={styles.code}>{pub}</b>
      </p>
      <button type="button" className={base.quiet} onClick={async () => setCopied((await copyText(pub)) ? 'Đã chép' : 'Không chép được')}>
        {copied || 'Chép mã'}
      </button>
    </>
  );
}

function Inside({ user }) {
  const [tab, setTab] = useState('online');
  const [picked, setPicked] = useState('');
  const [game, setGame] = useState('');
  const what = picked ? 'person' : tab;
  const query = picked ? `pub=${picked}` : tab === 'matches' && game ? `game=${game}` : '';
  const page = useAdmin(what, query, what === 'online' ? LOOK_MS : 0);
  const scroll = useRef(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [what, query]);

  if (page.problem === 'owner') return <Closed pub={user.pub} />;
  return (
    <>
      <div className={styles.bar}>
        {picked ? (
          <button type="button" className={styles.back} onClick={() => setPicked('')}>
            ‹ Quay lại
          </button>
        ) : (
          <div className={styles.tabs} role="group" aria-label="Xem gì">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? styles.tabOn : ''} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <button type="button" className={styles.back} onClick={page.load}>
          Tải lại
        </button>
      </div>
      <div ref={scroll} className={base.scroll}>
        {picked ? (
          <Person page={page} />
        ) : tab === 'online' ? (
          <Online page={page} onPick={setPicked} />
        ) : tab === 'people' ? (
          <People page={page} onPick={setPicked} />
        ) : (
          <Matches page={page} game={game} onGame={setGame} />
        )}
      </div>
    </>
  );
}

/** For the owner of the site, behind the room code 00: who is online, who came when, who played what with whom. */
export default function AdminSheet({ onClose }) {
  const { status, user } = useAccount();
  return createPortal(
    <Dialog className={base.backdrop} onClose={onClose} aria-label="Quản lý trang">
      <div className={`${base.sheet} ${styles.wide}`}>
        <div className={base.head}>
          <h2>Quản lý trang</h2>
          <button type="button" className={base.close} onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </div>
        {status === 'in' ? <Inside user={user} /> : <p className={base.text}>Bạn đăng nhập bằng tài khoản quản lý trước, rồi nhập lại mã này nha.</p>}
      </div>
    </Dialog>,
    document.body
  );
}
