import { useEffect, useRef, useState } from 'react';
import styles from './TableTalk.module.css';

const EMOTES = ['😂', '😭', '😡', '😎', '🤡', '👏', '🙏', '💀'];
const SHOW_MS = 3_200;
const MAX_CHARS = 42;

/** The newest thing each player said: { [playerId]: { text, key } }. Disappears after a few seconds. */
export function useTableTalk(chatMsgs) {
  const [talk, setTalk] = useState({});
  const seen = useRef(chatMsgs.at(-1)?.seq ?? 0);
  const timers = useRef(new Map());

  useEffect(() => {
    const last = chatMsgs.at(-1)?.seq ?? 0;
    if (last < seen.current) seen.current = 0; // Another room, counted anew
    const fresh = chatMsgs.filter((m) => m.seq > seen.current && !m.system && m.senderId);
    seen.current = last;
    for (const m of fresh) {
      const text = String(m.message ?? m.text ?? '');
      const key = Math.random();
      setTalk((t) => ({ ...t, [m.senderId]: { text: text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}…` : text, key } }));
      clearTimeout(timers.current.get(m.senderId));
      timers.current.set(
        m.senderId,
        setTimeout(() => setTalk(({ [m.senderId]: _gone, ...rest }) => rest), SHOW_MS)
      );
    }
  }, [chatMsgs]);

  useEffect(() => {
    const running = timers.current;
    return () => running.forEach(clearTimeout);
  }, []);
  return talk;
}

export function TalkBubble({ said, below = false }) {
  if (!said) return null;
  const isEmote = /^\p{Extended_Pictographic}+$/u.test(said.text);
  return (
    <span key={said.key} className={`${styles.bubble} ${isEmote ? styles.emote : ''} ${below ? styles.below : ''}`} role="status">
      {said.text}
    </span>
  );
}

/** Quick emojis. They travel as chat messages, so nothing new is needed on the server. words: sentences for my team only. */
export function QuickEmotes({ onSend, up = true, words = null }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <span className={styles.root} ref={rootRef}>
      <button type="button" className={styles.toggle} aria-label="Gửi emoji nhanh" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        😀
      </button>
      {open && (
        <span className={`${styles.panel} ${up ? '' : styles.panelDown}`}>
          {EMOTES.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onSend(emoji);
                setOpen(false);
              }}
            >
              {emoji}
            </button>
          ))}
          {words?.map((text) => (
            <button
              key={text}
              type="button"
              className={styles.word}
              onClick={() => {
                onSend(text, true);
                setOpen(false);
              }}
            >
              {text}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** Seconds left as a ring around an avatar. */
export function ClockRing({ deadline, turnMs, tick }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!deadline) return undefined;
    let last = 99;
    const draw = () => {
      const left = Math.max(0, deadline - Date.now());
      ref.current?.style.setProperty('--left', String(Math.min(1, left / turnMs)));
      const s = Math.ceil(left / 1000);
      if (ref.current) ref.current.dataset.low = String(left < 5000);
      if (tick && s < last && s <= 5 && s > 0) tick();
      last = s;
    };
    draw();
    const id = setInterval(draw, 100);
    return () => clearInterval(id);
  }, [deadline, turnMs, tick]);
  return <span ref={ref} className={styles.clock} aria-hidden="true" />;
}

/** What just happened: { big?, text, kind, key }. Big moments get big letters, the rest one small line. */
export function Shout({ shout, high = false, low = false }) {
  if (!shout) return null;
  return (
    <div
      key={shout.key}
      className={shout.big ? styles.shout : styles.note}
      data-kind={shout.kind}
      data-high={high || undefined}
      data-low={low || undefined}
      role="status"
    >
      {shout.big && <strong>{shout.big}</strong>}
      <span>{shout.text}</span>
    </div>
  );
}

const SHOUT_MS = 1_500;

export function useShout() {
  const [shout, setShout] = useState(null);
  useEffect(() => {
    if (!shout) return undefined;
    const id = setTimeout(() => setShout(null), SHOUT_MS);
    return () => clearTimeout(id);
  }, [shout]);
  return [shout, setShout];
}
