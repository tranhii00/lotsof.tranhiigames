import { useState } from 'react';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import AudioControl from './AudioControl';
import Dialog from './Dialog';
import InviteBar from './InviteBar';
import styles from './SoloBar.module.css';

/** Top of every single-player game: the way back, and the room that stays open meanwhile. */
export default function SoloBar({ onExit, className = '' }) {
  const { roomId, inside, players } = useRoom();
  const { status } = useAccount();
  const [open, setOpen] = useState(false);

  return (
    <>
    <header className={`${styles.bar} ${className}`}>
      <div className={styles.row}>
      <button type="button" className={`${styles.back} ${roomId ? styles.beforeRoom : ''}`} onClick={onExit}>
        ← <span>{inside ? 'Về phòng' : status === 'in' ? 'Về sảnh' : 'Trang chủ'}</span>
      </button>
      {roomId && (
        <button type="button" className={styles.room} onClick={() => setOpen(true)} aria-haspopup="dialog" title="Mời bạn bè vào phòng">
          <span className={styles.roomLabel}>{players.length > 1 ? `${players.length} người` : 'Mời'}</span>
          <strong className="tabular-nums">{roomId}</strong>
        </button>
      )}
      <AudioControl compact />
      </div>
    </header>

      {open && roomId && (
        <Dialog className={styles.backdrop} onClose={() => setOpen(false)} aria-label="Mời bạn bè">
          <div className={styles.sheet}>
            <div className={styles.head}>
              <strong>Mời bạn bè vào phòng</strong>
              <button type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="Đóng">
                ×
              </button>
            </div>
            <p>Bạn cứ chơi tiếp. Có người vào là game báo ngay.</p>
            <InviteBar roomId={roomId} />
          </div>
        </Dialog>
      )}
    </>
  );
}
