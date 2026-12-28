import { useRoom } from '../state/RoomContext';
import { useVoice, voice } from '../utils/voice';
import { MicIcon, SpeakerIcon } from './Icons';
import styles from './Voice.module.css';

/** Microphone and speaker switches, and who can be heard right now. */
export default function VoiceBar() {
  const { me, players, spectators } = useRoom();
  const { supported, mic, ear, busy, problem, states, talking, links } = useVoice();
  const loud = new Set(talking.split(','));
  const others = [...players, ...spectators].filter((p) => p.id !== me);
  const speakers = others.filter((p) => states[p.id]?.mic);
  const blocked = others.filter((p) => links[p.id] === 'blocked');

  if (!supported) return <p className={styles.note}>Trình duyệt này chưa trò chuyện bằng giọng nói được.</p>;

  return (
    <div className={styles.bar}>
      <div className={styles.switches}>
        <button type="button" className={`${styles.switch} ${mic ? styles.on : ''} ${loud.has(me) ? styles.loud : ''}`} aria-pressed={mic} disabled={busy} onClick={() => voice.setMic(!mic)}>
          <MicIcon off={!mic} />
          {busy ? 'Đang mở...' : mic ? 'Đang mở mic' : 'Mở mic'}
        </button>
        <button type="button" className={`${styles.switch} ${ear ? styles.on : ''} ${!ear && speakers.length ? styles.call : ''}`} aria-pressed={ear} onClick={() => voice.setEar(!ear)}>
          <SpeakerIcon off={!ear} />
          {ear ? 'Đang mở loa' : 'Mở loa'}
        </button>
      </div>
      {speakers.length > 0 && (
        <ul className={styles.speakers} aria-label="Đang mở mic">
          {speakers.map((p) => (
            <li key={p.id} className={loud.has(p.id) ? styles.loud : ''}>
              <MicIcon size={14} />
              <span>{p.name}</span>
              {ear && links[p.id] === 'connecting' && <small>đang nối...</small>}
            </li>
          ))}
        </ul>
      )}
      {!ear && speakers.length > 0 && <p className={styles.note}>Có người đang nói, mở loa để nghe.</p>}
      {problem && (
        <p className={styles.warn} role="alert">
          {problem}
        </p>
      )}
      {blocked.length > 0 && (
        <p className={styles.warn} role="alert">
          Không nối được tiếng với {blocked.map((p) => p.name).join(', ')}, có thể do mạng của một bên chặn.{' '}
          <button type="button" onClick={() => voice.retry()}>
            Thử lại
          </button>
        </p>
      )}
    </div>
  );
}
