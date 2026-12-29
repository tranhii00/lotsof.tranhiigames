import { useEffect, useState } from 'react';
import { PLAYER_COLORS, soloGame } from '../constants';
import { useRoom } from '../state/RoomContext';
import Critter from './Critter';
import Dialog from './Dialog';
import FriendButton from './FriendButton';
import styles from './PersonCard.module.css';

const SURE_MS = 3000; // The second tap must follow soon, so nobody is removed by accident

/** Somebody in this room, opened from their seat: becoming friends for everybody, the powers of the host for the host. */
export default function PersonCard({ id, versus, onClose }) {
  const { players, awayIds, isHost, actions } = useRoom();
  const person = players.find((p) => p.id === id);
  const [sure, setSure] = useState('');

  useEffect(() => {
    if (!sure) return undefined;
    const timer = setTimeout(() => setSure(''), SURE_MS);
    return () => clearTimeout(timer);
  }, [sure]);

  const gone = !person;
  useEffect(() => {
    if (gone) onClose(); // Left while I was looking
  }, [gone, onClose]);
  if (gone) return null;

  const away = awayIds.includes(id);
  const twice = (key, act) => {
    if (sure !== key) {
      setSure(key);
      return;
    }
    onClose();
    act();
  };
  const tag = away ? 'Mất mạng, đang chờ...' : person.role === 'host' ? '👑 Chủ phòng' : person.solo ? `Đang chơi ${soloGame(person.solo)?.title ?? 'một mình'}` : 'Người chơi';

  return (
    <Dialog className={styles.backdrop} onClose={onClose} aria-label={person.name}>
      <div className={styles.card}>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Đóng">
          ×
        </button>
        <Critter kind={person.avatar?.id} color={PLAYER_COLORS[(person.slotIndex ?? 0) % PLAYER_COLORS.length]} size={76} />
        <strong className={styles.name}>{person.name}</strong>
        <span className={styles.tag}>{tag}</span>
        {versus && (
          <span className={`${styles.versus} tabular-nums`}>
            Bạn thắng {versus.wins}, thua {versus.losses}
            {versus.draws > 0 ? `, hòa ${versus.draws}` : ''}
          </span>
        )}
        <div className={styles.friend}>
          <FriendButton acc={person.acc} explain className={styles.btn} yesClass={styles.yes} noteClass={styles.note} />
        </div>
        {isHost && (
          <div className={styles.host}>
            {!away && (
              <button type="button" className={styles.btn} onClick={() => twice('host', () => actions.transferHost(id))}>
                {sure === 'host' ? 'Chắc chưa?' : 'Đưa chủ phòng'}
              </button>
            )}
            <button type="button" className={`${styles.btn} ${styles.kick}`} onClick={() => twice('kick', () => actions.kickMember(id))}>
              {sure === 'kick' ? 'Chắc chưa?' : 'Mời ra'}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
