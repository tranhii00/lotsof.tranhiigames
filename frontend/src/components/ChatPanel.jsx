import { useState, useRef, useEffect } from 'react';
import { TEAM_COLORS } from '../constants';
import { useRoom } from '../state/RoomContext';
import { phrasesFor } from '../utils/teamPhrases';
import styles from './ChatPanel.module.css';

export default function ChatPanel({
  messages = [],
  socketId,
  onSend,
  compact = false,
}) {
  const { me, sides, game } = useRoom();
  const side = sides?.[me];
  const [text, setText] = useState('');
  const [wantsTeam, setWantsTeam] = useState(false);
  const toTeam = Boolean(side) && wantsTeam; // Without teams everything goes to the whole room again
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.at(-1)?.seq ?? messages.length]);

  // The next match starts with the whole room, so nobody writes to the wrong people out of habit
  useEffect(() => {
    if (!side) setWantsTeam(false);
  }, [side]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed, toTeam);
    setText('');
  };

  return (
    <div className={`${styles.panel} ${compact ? styles.compact : ''}`} style={side ? { '--team': TEAM_COLORS[side] } : undefined}>
      <div className={styles.messages} role="log" aria-live="polite" aria-label="Tin nhắn phòng">
        {messages.length === 0 ? (
          <div className={styles.empty}>
            <span>Nhắn tin với đối thủ tại đây.</span>
          </div>
        ) : (
          messages.map((m, idx) => {
            const key = m.id || `${idx}_${m.time || ''}`;
            if (m.system) {
              return (
                <div key={key} className={styles.sysRow}>
                  <span className={styles.sysText}>{m.message}</span>
                </div>
              );
            }
            const isMine = typeof m.isMine === 'boolean' ? m.isMine : m.senderId === socketId;
            return (
              <div
                key={key}
                className={`${styles.msgRow} ${isMine ? styles.mine : styles.theirs} ${m.team ? styles.private : ''}`}
                style={m.team ? { '--team': TEAM_COLORS[m.team] } : undefined}
              >
                <div className={styles.meta}>
                  {m.team && <span className={styles.teamTag}>Đội</span>}
                  <span className={styles.sender}>{isMine ? 'Bạn' : m.sender}</span>
                  {m.time && <span className={`${styles.time} tabular-nums`}>{m.time}</span>}
                </div>
                <div className={styles.bubble}>{m.message}</div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {side && (
        <div className={styles.channelRow}>
          <div className={styles.channels} role="group" aria-label="Gửi cho ai">
            <button type="button" aria-pressed={!toTeam} onClick={() => setWantsTeam(false)}>
              Cả phòng
            </button>
            <button type="button" className={styles.teamBtn} aria-pressed={toTeam} onClick={() => setWantsTeam(true)}>
              Chỉ đội
            </button>
          </div>
          {toTeam && (
            <div className={styles.phrases}>
              {phrasesFor(game).map((phrase) => (
                <button key={phrase} type="button" onClick={() => onSend(phrase, true)}>
                  {phrase}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <form className={`${styles.inputBar} ${toTeam ? styles.inputTeam : ''}`} onSubmit={handleSubmit}>
        <input
          type="text"
          className={styles.input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={toTeam ? 'Nhắn riêng cho đội...' : 'Nhập tin nhắn...'}
          maxLength={200}
          aria-label={toTeam ? 'Nhập tin nhắn riêng cho đội' : 'Nhập tin nhắn trò chuyện'}
        />
        <button
          type="submit"
          className={styles.sendBtn}
          disabled={!text.trim()}
          aria-label="Gửi tin nhắn"
        >
          Gửi
        </button>
      </form>
    </div>
  );
}
