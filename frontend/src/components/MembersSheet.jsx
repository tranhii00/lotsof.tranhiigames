import { useEffect, useState } from 'react';
import { MAX_PLAYERS, sanitizeAvatar } from '../constants';
import { useRoom } from '../state/RoomContext';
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
  const [sure, setSure] = useState(null); // id of the person whose "remove" was tapped once
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!sure) return undefined;
    const t = setTimeout(() => setSure(null), SURE_MS);
    return () => clearTimeout(t);
  }, [sure]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const kick = (id) => {
    if (sure === id) {
      setSure(null);
      actions.kickMember(id);
    } else setSure(id);
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?room=${roomId}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // The code is still visible in the title
    }
  };
  const kickBtn = (id) => (
    <button type="button" className={`${styles.btn} ${styles.kick}`} onClick={() => kick(id)}>
      {sure === id ? 'Chắc chưa?' : 'Đá'}
    </button>
  );

  return (
    <div className={styles.backdrop} onClick={onClose} role="dialog" aria-modal="true" aria-label="Người trong phòng">
      <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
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
                  <button type="button" className={styles.btn} onClick={() => actions.transferHost(p.id)}>
                    Đưa chủ phòng
                  </button>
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

        <div className={styles.foot}>
          <button type="button" className={styles.footBtn} onClick={copyLink}>
            {copied ? 'Đã chép link' : 'Chép link mời'}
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
    </div>
  );
}
