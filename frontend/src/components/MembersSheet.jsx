import { useEffect, useState } from 'react';
import { MAX_MEMBERS, sanitizeAvatar } from '../constants';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import { answerFriend, askFriend, useFriends } from '../utils/friends';
import { useInvite } from '../utils/invite';
import Dialog from './Dialog';
import FriendsButton from './FriendsButton';
import styles from './MembersSheet.module.css';

const SURE_MS = 3000; // The second tap must follow soon, so nobody is removed by accident

/** Between me and somebody here. Only when both of us are signed in. */
function FriendButton({ acc }) {
  const { user } = useAccount();
  const { on, friends, asks, sent } = useFriends();
  if (!on || !acc || acc === user?.pub || friends.some((f) => f.pub === acc)) return null;
  if (asks.some((p) => p.pub === acc)) {
    return (
      <button type="button" className={`${styles.btn} ${styles.accept}`} onClick={() => answerFriend(acc, true)}>
        Đồng ý kết bạn
      </button>
    );
  }
  const asked = sent.includes(acc);
  return (
    <button type="button" className={styles.btn} disabled={asked} onClick={() => askFriend(acc)}>
      {asked ? 'Đã gửi lời mời' : 'Kết bạn'}
    </button>
  );
}

function Person({ person, away, tag, children }) {
  const { me } = useRoom();
  const { friends } = useFriends();
  const av = sanitizeAvatar(person.avatar);
  const known = person.acc && friends.some((f) => f.pub === person.acc);
  return (
    <li className={styles.person}>
      <span className={styles.face} style={{ background: av.color }} aria-hidden="true">
        {av.emoji}
      </span>
      <span className={styles.who}>
        <span className={styles.name}>
          {person.name}
          {person.id === me ? ' (Bạn)' : ''}
        </span>
        <span className={styles.tag}>
          {away ? 'Mất mạng, đang chờ...' : tag}
          {known ? ' • Bạn bè' : ''}
        </span>
      </span>
      <span className={styles.btns}>
        <FriendButton acc={person.acc} />
        {children}
      </span>
    </li>
  );
}

/** Everybody in the room. The host can remove people, hand the room over and lock it. */
export default function MembersSheet({ onClose }) {
  const { roomId, me, players, spectators, awayIds, isHost, locked, resting, limit, actions } = useRoom();
  const [sure, setSure] = useState(null); // The button that was tapped once: 'kick:id' or 'host:id'
  const { done, copyLink } = useInvite(roomId);

  useEffect(() => {
    if (!sure) return undefined;
    const t = setTimeout(() => setSure(null), SURE_MS);
    return () => clearTimeout(t);
  }, [sure]);

  const twice = (key, act) => {
    if (sure === key) {
      setSure(null);
      act();
    } else setSure(key);
  };
  const mayStand = resting && players.length > 2; // Two people must stay, or there is nobody to play with
  const waiting = spectators.some((s) => s.wantsSeat);
  const kickBtn = (id) => (
    <button type="button" className={`${styles.btn} ${styles.kick}`} onClick={() => twice(`kick:${id}`, () => actions.kickMember(id))}>
      {sure === `kick:${id}` ? 'Chắc chưa?' : 'Mời ra'}
    </button>
  );

  return (
    <Dialog className={styles.backdrop} onClose={onClose} aria-label="Người trong phòng">
      <div className={styles.sheet}>
        <div className={styles.head}>
          <span className={styles.title}>
            Phòng {roomId} • {players.length}/{limit} người chơi
            {spectators.length > 0 ? ` • ${players.length + spectators.length}/${MAX_MEMBERS} trong phòng` : ''}
          </span>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </div>

        <ul className={styles.list}>
          {players.map((p) => (
            <Person key={p.id} person={p} away={awayIds.includes(p.id)} tag={p.role === 'host' ? '👑 Chủ phòng' : 'Người chơi'}>
              {p.id === me && mayStand && (
                <button type="button" className={styles.btn} onClick={() => actions.standUp()}>
                  Ngồi xem
                </button>
              )}
              {isHost && p.id !== me && (
                <>
                  {mayStand && waiting && (
                    <button type="button" className={styles.btn} title="Nhường ghế cho người đang chờ" onClick={() => twice(`stand:${p.id}`, () => actions.standUp(p.id))}>
                      {sure === `stand:${p.id}` ? 'Chắc chưa?' : 'Cho ngồi xem'}
                    </button>
                  )}
                  {!awayIds.includes(p.id) && (
                    <button type="button" className={`${styles.btn} ${styles.crown}`} onClick={() => twice(`host:${p.id}`, () => actions.transferHost(p.id))}>
                      {sure === `host:${p.id}` ? 'Chắc chưa?' : 'Đưa chủ phòng'}
                    </button>
                  )}
                  {kickBtn(p.id)}
                </>
              )}
            </Person>
          ))}
          {spectators.map((s) => (
            <Person key={s.id} person={s} tag={s.wantsSeat ? '👁 Đang xem, chờ ghế trống' : '👁 Đang xem'}>
              {isHost && kickBtn(s.id)}
            </Person>
          ))}
        </ul>

        {isHost && players.length + spectators.length < 2 && <p className={styles.lockNote}>Có người vào thì bạn mời ra hoặc đưa chủ phòng cho họ ở đây.</p>}

        <div className={styles.foot}>
          <button type="button" className={styles.footBtn} onClick={copyLink}>
            {done === 'link' ? 'Đã chép link' : done === 'failed' ? 'Không chép được' : 'Chép link mời'}
          </button>
          {/* Not during a match: from a date one goes to another room, and that would lose it */}
          {resting && <FriendsButton planning className={styles.footBtn} />}
          {isHost ? (
            <button
              type="button"
              className={`${styles.footBtn} ${locked ? styles.lockedOn : ''}`}
              aria-pressed={locked}
              onClick={() => actions.lockRoom(!locked)}
            >
              {locked ? '🔒 Đang khóa, bấm để mở' : '🔓 Khóa phòng'}
            </button>
          ) : (
            locked && <span className={styles.lockNote}>🔒 Phòng đang khóa</span>
          )}
        </div>
      </div>
    </Dialog>
  );
}
