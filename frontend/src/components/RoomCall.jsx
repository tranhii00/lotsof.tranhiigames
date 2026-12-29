import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GAME_META, soloGame } from '../constants';
import { useRoom } from '../state/RoomContext';
import { sfx } from '../utils/sfx';
import { noteBeside } from '../utils/soloNotes';
import Critter from './Critter';
import styles from './RoomCall.module.css';

/**
 * While I play alone somebody came into my room, chose a game or wrote to me. One small note at the top, never a
 * window in the way of the running game; put away, it only comes back for something new.
 */
export default function RoomCall({ solo, screen, rulesGameType, chatMsgs, onJoin }) {
  const { me, players, spectators, isHost } = useRoom();
  const others = players.filter((p) => p.id !== me);
  const waiting = screen === 'rules_ready';
  const lastSaid = chatMsgs.filter((m) => !m.system && m.senderId !== me).at(-1);
  const [oldId] = useState(lastSaid?.id); // Written before this game began
  const said = lastSaid?.id === oldId ? null : lastSaid;
  const key = others.length === 0 ? '' : [others.map((p) => p.id).join(), waiting ? rulesGameType : '', said?.id].join('|');
  const [putAway, setPutAway] = useState(key);

  useEffect(() => {
    if (waiting) sfx.playChat();
  }, [waiting]);

  // The note of a friend stands below this one, however many lines this one has
  const box = useRef(null);
  const shown = Boolean(key) && key !== putAway;
  useLayoutEffect(() => {
    if (!shown) return undefined;
    const el = box.current;
    const page = document.documentElement.style;
    const tell = () => page.setProperty('--room-note', `${el.offsetHeight + 6}px`);
    tell();
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    return () => {
      watch.disconnect();
      page.removeProperty('--room-note');
    };
  }, [shown]);

  if (!shown) return null;

  const face = (said && [...players, ...spectators].find((p) => p.id === said.senderId)) || others[0];
  const names = others.map((p) => p.name).join(', ');
  const sameGame = isHost ? soloGame(solo)?.gameType : null; // Only the host chooses the game
  const news = said
    ? `“${said.message}”`
    : waiting
      ? `đang chờ bạn chơi ${GAME_META[rulesGameType]?.title || 'game mới'}`
      : 'đã vào phòng';

  return (
    <aside ref={box} className={`${styles.call} ${styles.solo} ${noteBeside(solo) ? styles.beside : ''}`} role="status" data-ui data-beside={noteBeside(solo) || undefined}>
      <Critter kind={face.avatar?.id} color="#fb7185" size={34} head className={styles.face} />
      <p className={styles.text}>
        <strong>{said ? said.sender : names}</strong> {news}
      </p>
      <div className={styles.buttons}>
        <button type="button" className={styles.join} onClick={() => onJoin(waiting ? null : sameGame)}>
          {waiting ? 'Vào chơi' : sameGame ? 'Chơi cùng' : 'Về phòng'}
        </button>
        <button type="button" className={styles.later} onClick={() => setPutAway(key)}>
          Để sau
        </button>
      </div>
    </aside>
  );
}
