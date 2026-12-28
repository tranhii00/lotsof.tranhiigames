import { useState, useRef, useEffect } from 'react';
import styles from './ChatPanel.module.css';

export default function ChatPanel({
  messages = [],
  socketId,
  onSend,
  compact = false,
}) {
  const [text, setText] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.at(-1)?.seq ?? messages.length]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  };

  return (
    <div className={`${styles.panel} ${compact ? styles.compact : ''}`}>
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
              <div key={key} className={`${styles.msgRow} ${isMine ? styles.mine : styles.theirs}`}>
                <div className={styles.meta}>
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

      <form className={styles.inputBar} onSubmit={handleSubmit}>
        <input
          type="text"
          className={styles.input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Nhập tin nhắn..."
          maxLength={200}
          aria-label="Nhập tin nhắn trò chuyện"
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
