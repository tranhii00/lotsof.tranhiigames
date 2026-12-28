import { useEffect, useRef, useState } from 'react';
import { useRoom } from '../state/RoomContext';
import { useVoice } from '../utils/voice';
import { MicIcon } from './Icons';
import VoiceBar from './VoiceBar';
import styles from './Voice.module.css';

/** One button in the bar of every game: shows whether I am heard, opens the switches. */
export default function VoiceControl() {
  const { me } = useRoom();
  const { mic, ear, states, talking } = useVoice();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const waiting = !ear && Object.entries(states).some(([id, s]) => id !== me && s.mic);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => !wrapRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        type="button"
        className={`${styles.button} ${mic ? styles.on : ear ? styles.hearing : ''} ${talking ? styles.loud : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Trò chuyện bằng giọng nói: mic ${mic ? 'đang mở' : 'tắt'}, loa ${ear ? 'đang mở' : 'tắt'}`}
        title="Mic và loa trò chuyện"
      >
        <MicIcon off={!mic} size={18} />
        {waiting && <span className={styles.dot} />}
      </button>
      {open && (
        <div className={styles.popover} role="dialog" aria-label="Trò chuyện bằng giọng nói">
          <VoiceBar />
        </div>
      )}
    </div>
  );
}
