import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ARROWS, BLESSINGS } from '../../shared/archerData.js';
import { EVENTS, PLAYER_COLORS, TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { socket } from '../socket';
import { RemoteSource } from '../utils/archerSource';
import { sfx } from '../utils/sfx';
import ArcherBlessings from './ArcherBlessings';
import ArcherStage from './ArcherStage';
import GameShell from './GameShell';
import styles from './ArcherScreen.module.css';

const CUE_MS = { go: 800, flood: 1800 };

/** "Rối Gỗ Bắn Cung" for 2–4 people in a room: everybody for themselves, two teams, or together against waves. */
export default function ArcherScreen({ roomId, archers, players, playersList = [], mePlayer, oppPlayer, socketId, chatMsgs, onInput, onShoot, onBless, onChat, onForfeit, onLeave }) {
  const { roster, mode, quit, phase, syncToken } = archers;
  const mine = roster.find((r) => r.id === socketId);
  const meId = mine ? socketId : null;
  const send = useRef({});
  send.current = { onInput, onShoot };
  const [source] = useState(() => new RemoteSource(meId, { send: (m) => send.current.onInput(m), fire: (m) => send.current.onShoot(m) }));
  source.meId = meId;

  const [setup, setSetup] = useState(null);
  const [scores, setScores] = useState({});
  const [points, setPoints] = useState(0);
  const [offers, setOffers] = useState(null);
  const [cue, setCue] = useState(null); // { id, text, big }
  const cueTimer = useRef(0);

  const flash = useCallback((text, { big = false, ms = 0 } = {}) => {
    clearTimeout(cueTimer.current);
    setCue({ id: Math.random(), text, big });
    if (ms) cueTimer.current = setTimeout(() => setCue(null), ms);
  }, []);
  useEffect(() => () => clearTimeout(cueTimer.current), []);

  // New match, or back after a lost connection
  useEffect(() => {
    source.reset(archers.setup, archers.packed);
    setSetup(archers.setup);
    setScores(archers.scores || {});
    setPoints(archers.packed?.pts || 0);
    setOffers(archers.offers || null);
    clearTimeout(cueTimer.current);
    setCue(null);
    // syncToken changes exactly when a new snapshot arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncToken, source]);

  useEffect(() => {
    const onState = ({ s, e }) => source.receive(s, e);
    socket.on(EVENTS.ARCHER_STATE, onState);
    return () => socket.off(EVENTS.ARCHER_STATE, onState);
  }, [source]);

  const colors = useMemo(() => Object.fromEntries(roster.map((r) => [r.id, mode === '2v2' ? TEAM_COLORS[r.team] : PLAYER_COLORS[r.slot % PLAYER_COLORS.length]])), [roster, mode]);
  const coop = mode === 'coop';
  const nameOf = (team) => (mode === '2v2' ? TEAM_LABELS[team] : roster.find((r) => r.team === team)?.name) || '';

  const onSetup = (next, view) => {
    setSetup(next);
    if (view?.phase !== 'ready') return; // Back in the middle of a round
    const arrow = ARROWS[next.special];
    flash(`${coop ? `Đợt ${next.wave}` : 'Sẵn sàng'}: ${arrow.icon} ${arrow.name}`);
  };

  const onEvent = (e) => {
    // In the order of the events: the last choice may be reported in the very step that starts the next wave
    if (e.k === 'setup') setOffers(null);
    else if (e.k === 'go') flash('BẮN!', { big: true, ms: CUE_MS.go });
    else if (e.k === 'flood') flash('Nước đang dâng!', { ms: CUE_MS.flood });
    else if (e.k === 'roundEnd') {
      setScores(e.scores);
      flash(e.winner ? (e.winner === mine?.team ? 'Bạn thắng round này!' : `${nameOf(e.winner)} thắng round này`) : 'Round này hòa');
      if (e.winner && e.winner === mine?.team) sfx.playWin();
    } else if (e.k === 'waveEnd') {
      setPoints(e.points);
      if (e.won) sfx.playWin();
    } else if (e.k === 'death') {
      if (coop && e.id === meId) flash('Bạn gục rồi, qua đợt sẽ đứng dậy', { ms: 2600 });
    } else if (e.k === 'offers') {
      setCue(null);
      setOffers(e.offers);
      if (e.offers[meId]?.picked) sfx.playMagic();
    }
  };

  const iQuit = Boolean(quit?.[socketId]);
  const groups = mode === '2v2' ? ['A', 'B'].map((t) => ({ team: t, people: roster.filter((r) => r.team === t) })) : roster.map((r) => ({ team: r.team, people: [r] }));
  const myOffer = meId && !iQuit ? offers?.[meId] : null;
  const owned = Object.entries(setup?.roster.find((r) => r.id === meId)?.blessings || {});

  return (
    <GameShell
      title="Rối Gỗ Bắn Cung"
      roomId={roomId}
      playersList={playersList.length > 0 ? playersList : Object.values(players || {})}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!iQuit && phase !== 'game_over'}
      compactLandscape
      wideStage
    >
      <div className={styles.page}>
        <div className={styles.hud}>
          {groups.map((g) => (
            <div key={g.people[0]?.id ?? g.team} className={`${styles.side} ${g.team === mine?.team && !coop ? styles.mine : ''}`} style={{ '--color': colors[g.people[0]?.id] }}>
              <span className={styles.crew}>
                {g.people.map((r) => (
                  <span key={r.id} className={`${styles.person} ${quit?.[r.id] ? styles.out : ''}`}>
                    <span aria-hidden="true">{sanitizeAvatar({ id: r.avatar }).emoji}</span>
                    <span className={styles.name}>{r.id === meId ? 'Bạn' : r.name}</span>
                  </span>
                ))}
              </span>
              {!coop && (
                <strong key={scores[g.team] || 0} className={`${styles.score} tabular-nums`}>
                  {scores[g.team] || 0}
                </strong>
              )}
            </div>
          ))}
          <div className={styles.middle}>
            <strong>{coop ? `Đợt ${setup?.wave ?? 1}` : `Đích ${archers.targetScore}`}</strong>
            {coop && <span className="tabular-nums">{points.toLocaleString('vi-VN')} điểm</span>}
            {setup ? (
              <span className={styles.arrow} title={ARROWS[setup.special].hint}>
                {ARROWS[setup.special].icon} {ARROWS[setup.special].name}
              </span>
            ) : null}
            {setup?.wind ? (
              <span>
                Gió {setup.wind > 0 ? '→' : '←'} {Math.abs(setup.wind)}
              </span>
            ) : null}
            {owned.length > 0 && (
              <span className={styles.owned}>
                {owned.map(([id, n]) => (
                  <span key={id} title={`${BLESSINGS[id].name}: ${BLESSINGS[id].hint}`}>
                    {BLESSINGS[id].icon}
                    {n > 1 && <small>{n}</small>}
                  </span>
                ))}
              </span>
            )}
          </div>
        </div>

        <ArcherStage source={source} syncToken={syncToken} meId={meId} colors={colors} playing={phase === 'fighting' && !iQuit && !offers} onEvent={onEvent} onSetup={onSetup}>
          {cue && phase === 'fighting' && !offers && (
            <div key={cue.id} className={`${styles.cue} ${cue.big ? styles.big : ''}`} role="status">
              {cue.text}
            </div>
          )}
          {myOffer && phase === 'fighting' && <ArcherBlessings offer={myOffer} wave={setup?.wave} waiting onPick={onBless} />}
          {offers && !myOffer && phase === 'fighting' && <div className={styles.cue}>Mọi người đang chọn quà...</div>}
          {iQuit && phase === 'fighting' && <div className={styles.pill}>Bạn đã bỏ cuộc, đang xem</div>}
        </ArcherStage>
      </div>
    </GameShell>
  );
}
