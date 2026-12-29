import { useState } from 'react';
import { sanitizeAvatar } from '../constants';
import { useServerNow } from '../hooks/useServerNow';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import { PLAN_KEEP_MS } from '../../shared/friends.js';
import { myAnswer, nameOf, useFriends } from '../utils/friends';
import { planTime, planTitle } from '../utils/plans';
import Critter from './Critter';
import FriendsSheet from './FriendsSheet';
import styles from './OnlineFriends.module.css';

const SHOWN = 5; // More than this are in the window

function Face({ id }) {
  const av = sanitizeAvatar({ id });
  return <Critter kind={av.id} color={av.color} size={34} head className={styles.face} />;
}

/** In a room: friends who are online and not here yet, one tap away. Nothing at all when there is nobody to call. */
export function InviteChips() {
  const { friends, called } = useFriends();
  const { players, spectators, callFriend } = useRoom();
  const here = new Set([...players, ...spectators].map((p) => p.acc));
  const online = friends.filter((f) => f.on && !here.has(f.pub));
  if (online.length === 0) return null;
  return (
    <div className={styles.chips} role="group" aria-label="Mời bạn bè đang online">
      <span>Đang online:</span>
      {online.slice(0, SHOWN).map((f) => (
        <button key={f.pub} type="button" disabled={called[f.pub]} onClick={() => callFriend(f.pub)}>
          <span className={styles.chipName}>{nameOf(f)}</span>
          <strong>{called[f.pub] ? 'Đã mời' : 'Mời'}</strong>
        </button>
      ))}
      {online.length > SHOWN && <span>và {online.length - SHOWN} bạn nữa</span>}
    </div>
  );
}

/** In the lobby: who is online, who wants to be friends, and the next date. */
export default function OnlineFriends({ busy }) {
  const { status, user, known } = useAccount();
  const { on, friends, asks, plans, called } = useFriends();
  const { callFriend } = useRoom();
  const now = useServerNow();
  const [open, setOpen] = useState(''); // Which side of the window

  const online = friends.filter((f) => f.on).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'vi'));
  const next = plans.filter((p) => p.at + PLAN_KEEP_MS > now && myAnswer(p, user?.pub) !== 'no').sort((a, b) => a.at - b.at)[0];
  const note =
    status !== 'in'
      ? known
        ? 'Chưa nối được tài khoản. Có mạng lại là danh sách bạn bè hiện ra.'
        : 'Đang nối...'
      : !on
        ? 'Đang nối...'
        : friends.length === 0
          ? 'Chưa có bạn nào. Vào chung phòng, bấm vào nhân vật của người có dấu ✓ rồi bấm Kết bạn.'
          : online.length === 0
            ? 'Chưa có bạn nào online.'
            : '';

  return (
    <section className={styles.panel} aria-labelledby="online-heading">
      <div className={styles.head}>
        <h2 id="online-heading">
          Bạn bè đang online
          {online.length > 0 && <span className={`${styles.count} tabular-nums`}>{online.length}</span>}
        </h2>
        {status === 'in' && (
          <button type="button" className={styles.all} aria-haspopup="dialog" onClick={() => setOpen('friends')}>
            Tất cả
          </button>
        )}
      </div>

      {note && <p className={styles.note}>{note}</p>}
      {online.length > 0 && (
        <ul className={styles.list}>
          {online.slice(0, SHOWN).map((f) => (
            <li key={f.pub}>
              <Face id={f.avatar} />
              <strong className={styles.name}>{nameOf(f)}</strong>
              <button type="button" className={styles.invite} disabled={busy || called[f.pub]} onClick={() => callFriend(f.pub)}>
                {called[f.pub] ? 'Đã mời' : 'Mời'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {online.length > SHOWN && <p className={styles.note}>Và {online.length - SHOWN} bạn nữa, bấm Tất cả để xem.</p>}

      {asks.length > 0 && (
        <button type="button" className={styles.news} aria-haspopup="dialog" onClick={() => setOpen('friends')}>
          <span>
            <strong>{asks.length === 1 ? nameOf(asks[0]) : `${asks.length} người`}</strong> muốn kết bạn
          </span>
          <b>Xem</b>
        </button>
      )}
      {next && (
        <button type="button" className={styles.news} aria-haspopup="dialog" onClick={() => setOpen('plans')}>
          <span>
            <strong>Kèo {planTitle(next)}</strong>, {planTime(next.at, now)}
          </span>
          <b>Xem</b>
        </button>
      )}
      {status === 'in' && on && !next && friends.length > 0 && (
        <button type="button" className={styles.news} aria-haspopup="dialog" onClick={() => setOpen('plans')}>
          <span>Hẹn giờ chơi với bạn bè</span>
          <b>Lên kèo</b>
        </button>
      )}

      {open && status === 'in' && <FriendsSheet first={open} onClose={() => setOpen('')} />}
    </section>
  );
}
