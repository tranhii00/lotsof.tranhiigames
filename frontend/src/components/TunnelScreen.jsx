import { useEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, PLAYER_COLORS, sanitizeAvatar } from '../constants';
import { socket } from '../socket';
import { sfx } from '../utils/sfx';
import { RemoteRace } from '../utils/tunnelSource';
import { timeText } from '../utils/tunnelStore';
import GameShell from './GameShell';
import TunnelStage from './TunnelStage';
import styles from './TunnelScreen.module.css';

/** "Đèn Kéo Quân" for 2–4 people in a room. */
export default function TunnelScreen({ roomId, tunnel, players, playersList = [], mePlayer, oppPlayer, socketId, chatMsgs, onInput, onChat, onForfeit, onLeave }) {
  const { roster, quit, phase, syncToken, race, standing, scores, mode, rounds } = tunnel;
  const meId = roster.some((r) => r.id === socketId) ? socketId : null;
  const send = useRef(null);
  send.current = onInput;
  const [source] = useState(() => new RemoteRace(meId, (m) => send.current(m)));
  source.meId = meId;
  const [home, setHome] = useState([]); // Who has reached the finish, in order

  // A new race, or back after a lost connection
  useEffect(() => {
    setHome([]);
    if (!race?.options) {
      source.stop();
      return;
    }
    const byId = Object.fromEntries(roster.map((r) => [r.id, r]));
    source.start(race.options, race.runners.map((id) => ({ id, shoe: byId[id]?.shoe || 0 })), race.startAt - (socket.getRttMs() || 0) / 2, race);
    // syncToken changes exactly when a new race arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncToken, source]);

  useEffect(() => {
    source.resting = Boolean(standing) || phase !== 'fighting';
  }, [standing, phase, syncToken, source]);

  useEffect(() => {
    if (source.race) source.race.gone = { ...quit };
  }, [quit, syncToken, source]);

  useEffect(() => {
    const onState = ({ r, e }) => source.receive(r, e);
    socket.on(EVENTS.TUNNEL_STATE, onState);
    return () => socket.off(EVENTS.TUNNEL_STATE, onState);
  }, [source]);

  const people = useMemo(() => roster.map((r) => ({ ...r, color: PLAYER_COLORS[r.slot % PLAYER_COLORS.length] })), [roster]);
  const byId = Object.fromEntries(people.map((p) => [p.id, p]));
  const iQuit = Boolean(quit?.[socketId]);
  const fighting = phase === 'fighting';

  const onEvent = (e) => {
    if (e.k === 'done') setHome((old) => (old.includes(e.id) ? old : [...old, e.id]));
  };

  useEffect(() => {
    if (standing && meId && standing[0]?.id === meId) sfx.playWin();
  }, [standing, meId]);

  const total = (id) => scores?.[id] || 0;
  const shownRound = Math.max(1, Math.min(rounds, tunnel.round - (standing ? 1 : 0))); // The board still speaks of the race before

  return (
    <GameShell
      title="Đèn Kéo Quân"
      roomId={roomId}
      playersList={playersList.length > 0 ? playersList : Object.values(players || {})}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!iQuit && fighting}
      compactLandscape
      wideStage
    >
      <div className={styles.page}>
        <div className={styles.hud}>
          {people.map((p) => (
            <div key={p.id} className={`${styles.side} ${p.id === meId ? styles.mine : ''} ${quit?.[p.id] ? styles.out : ''}`} style={{ '--color': p.color }}>
              <span aria-hidden="true">{sanitizeAvatar({ id: p.avatar }).emoji}</span>
              <span className={styles.name}>{p.name}</span>
              <strong className="tabular-nums">{total(p.id)}</strong>
            </div>
          ))}
          <span className={styles.round}>
            {mode === 'last' ? 'Vòng' : 'Đường'} {shownRound}/{rounds}
          </span>
        </div>
        <TunnelStage source={source} meId={meId} people={people} look={(race?.options?.seed || 0) % 4} playing={fighting && !iQuit && !standing} onEvent={onEvent}>
          {fighting && !standing && home.length > 0 && (
            <div className={styles.home} role="status">
              {home.map((id, i) => (
                <span key={id}>
                  {i + 1}. {id === meId ? 'Bạn' : byId[id]?.name}
                </span>
              ))}
            </div>
          )}
          {iQuit && fighting && <div className={styles.pill}>Bạn đã bỏ cuộc, đang xem</div>}
          {standing && fighting && (
            <div className={styles.board} role="status">
              <p className={styles.boardTitle}>{standing[0]?.id === meId ? 'Bạn về nhất!' : `${byId[standing[0]?.id]?.name || ''} về nhất!`}</p>
              <ol>
                {standing.map((s, i) => (
                  <li key={s.id} className={s.id === meId ? styles.boardMe : ''} style={{ '--color': byId[s.id]?.color }}>
                    <b>{i + 1}</b>
                    <span aria-hidden="true">{sanitizeAvatar({ id: byId[s.id]?.avatar }).emoji}</span>
                    <span className={styles.name}>{byId[s.id]?.name}</span>
                    <span className="tabular-nums">{mode === 'last' ? `${s.meters} m` : s.time ? timeText(s.time) : 'chưa tới'}</span>
                    <strong>+{s.points}</strong>
                    <span className={`${styles.sum} tabular-nums`}>{total(s.id)}</span>
                  </li>
                ))}
              </ol>
              <p className={styles.boardNext}>{tunnel.round > rounds ? 'Đang cộng điểm...' : `${mode === 'last' ? 'Vòng' : 'Đường'} ${tunnel.round}/${rounds} sắp bắt đầu`}</p>
            </div>
          )}
        </TunnelStage>
      </div>
    </GameShell>
  );
}
