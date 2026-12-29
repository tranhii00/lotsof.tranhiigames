import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, PLAYER_COLORS } from '../constants';
import { socket } from '../socket';
import { alleyMusic } from '../utils/alleyAudio';
import { RemoteAlley } from '../utils/alleySource';
import { bgm } from '../utils/bgm';
import AlleyStage from './AlleyStage';
import GameShell from './GameShell';
import styles from './AlleyStage.module.css';

const NOBODY = [];

/** "Hẻm Lắm Bẫy" for 2–4 people in a room. */
export default function AlleyScreen({ roomId, alley, players, playersList = [], mePlayer, oppPlayer, socketId, chatMsgs, onInput, onAction, onChat, onForfeit, onLeave }) {
  const { view, seq, syncToken, heard, phase } = alley;
  const roster = view?.roster || NOBODY;
  const quit = view?.quit || {};
  const inMatch = roster.some((r) => r.id === socketId);
  const meId = inMatch ? socketId : null;
  const send = useRef({});
  send.current = { onInput, onAction };
  const [source] = useState(() => new RemoteAlley(meId, { sendKeys: (m) => send.current.onInput(m), sendAction: (a) => send.current.onAction(a) }));
  const synced = useRef(-1);

  useLayoutEffect(() => {
    source.meId = meId;
    if (!view) return;
    // The message was half a round trip old when it arrived
    const late = (socket.getRttMs() || 0) / 2;
    source.apply(view, { startAt: view.startAt - late, deadline: view.deadline && view.deadline - late, heard, fresh: synced.current !== syncToken });
    synced.current = syncToken;
    // seq changes with every message
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq, syncToken, meId, source]);

  useEffect(() => {
    const onState = (p) => source.receive(p);
    socket.on(EVENTS.ALLEY_STATE, onState);
    return () => socket.off(EVENTS.ALLEY_STATE, onState);
  }, [source]);

  useLayoutEffect(() => {
    bgm.visit(alleyMusic);
    return () => bgm.visit(null);
  }, []);

  // The same people as long as nobody new comes: AlleyStage starts its picture again when this list changes
  const cast = JSON.stringify(roster.map(({ id, name, avatar, slot }) => ({ id, name, avatar, color: PLAYER_COLORS[slot % PLAYER_COLORS.length] })));
  const people = useMemo(() => JSON.parse(cast), [cast]);
  const seats = useMemo(() => (meId ? [meId] : NOBODY), [meId]);
  const iQuit = Boolean(quit[socketId]);
  const fighting = phase === 'fighting';

  return (
    <GameShell
      title="Hẻm Lắm Bẫy"
      roomId={roomId}
      playersList={playersList.length > 0 ? playersList : Object.values(players || {})}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={inMatch && !iQuit && fighting}
      compactLandscape
      wideStage
    >
      {view ? (
        <AlleyStage source={source} seats={seats} people={people} fill before={iQuit && fighting ? <span className={styles.gone}>Đang xem</span> : null} />
      ) : (
        <p className={styles.wait}>Đang dọn hẻm...</p>
      )}
    </GameShell>
  );
}
