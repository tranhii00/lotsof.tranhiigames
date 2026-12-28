import { useEffect, useState } from 'react';
import { MAX_PLAYERS, sanitizeAvatar } from '../constants';
import { useRoom } from '../state/RoomContext';
import { useInvite } from '../utils/invite';
import Dialog from './Dialog';
import styles from './MembersSheet.module.css';

const SURE_MS = 3000; // The second tap must follow soon, so nobody is removed by accident

function Person({ person, away, tag, children }) {
  const { me } = useRoom();
  const av = sanitizeAvatar(person.avatar);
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
        <span className={styles.tag}>{away ? 'Mất mạng, đang chờ...' : tag}</span>
      </span>
      {children}
    </li>
  );
}

/** Everybody in the room. The host can remove people, hand the room over and lock it. */
export default function MembersSheet({ onClose }) {
  const { roomId, me, players, spectators, awayIds, isHost, locked, actions } = useRoom();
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
            Phòng {roomId} • {players.length}/{MAX_PLAYERS} người chơi
          </span>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </div>

        <ul className={styles.list}>
          {players.map((p) => (
            <Person key={p.id} person={p} away={awayIds.includes(p.id)} tag={p.role === 'host' ? '👑 Chủ phòng' : 'Người chơi'}>
              {isHost && p.id !== me && (
                <span className={styles.btns}>
                  {!awayIds.includes(p.id) && (
                    <button type="button" className={`${styles.btn} ${styles.crown}`} onClick={() => twice(`host:${p.id}`, () => actions.transferHost(p.id))}>
                      {sure === `host:${p.id}` ? 'Chắc chưa?' : 'Đưa chủ phòng'}
                    </button>
                  )}
                  {kickBtn(p.id)}
                </span>
              )}
            </Person>
          ))}
          {spectators.map((s) => (
            <Person key={s.id} person={s} tag={s.wantsSeat ? '👁 Đang xem, ván sau vào chơi' : '👁 Đang xem'}>
              {isHost && <span className={styles.btns}>{kickBtn(s.id)}</span>}
            </Person>
          ))}
        </ul>

        {isHost && players.length + spectators.length < 2 && <p className={styles.lockNote}>Có người vào thì bạn mời ra hoặc đưa chủ phòng cho họ ở đây.</p>}

        <div className={styles.foot}>
          <button type="button" className={styles.footBtn} onClick={copyLink}>
            {done === 'link' ? 'Đã chép link' : done === 'failed' ? 'Không chép được' : 'Chép link mời'}
          </button>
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
