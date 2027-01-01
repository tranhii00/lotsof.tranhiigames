import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DOOR, HOP_MS, STABLE, cellOf, legalMoves, ludoEventMs, pathOf, riderOf, stableCentre } from '../../shared/ludoRules.js';
import { useElementSize, useFitHeight } from '../hooks/useFitHeight';
import { usePlayback } from '../hooks/usePlayback';
import { useStillTouch } from '../hooks/useStillTouch';
import { useRoom } from '../state/RoomContext';
import { SKILL_INFO, applyLudoEvent, ludoHint, ludoShout, moveLabel } from '../utils/ludoPlayback';
import { sfx } from '../utils/sfx';
import { detectTouch } from '../utils/touch';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import { Board, Die, Horse, PlayerPanel, colorOf, reducedMotion } from './LudoParts';
import { QuickEmotes, Shout, useShout, useTableTalk } from './TableTalk';
import styles from './LudoScreen.module.css';

const PLACES = ['tr', 'br', 'bl', 'tl']; // Corner of each quarter on screen
const EMPTY = [];
const ASK_TEXT = { shield: 'Bật khiên cho ngựa nào?', choose: 'Muốn đổ ra số mấy?' };

export default function LudoScreen({
  roomId,
  ludo,
  players: inRoom,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId: me,
  chatMsgs,
  onAction,
  onChat,
  onForfeit,
  onLeave,
}) {
  const { awayIds } = useRoom();
  const tableRef = useRef(null);
  const boardRef = useRef(null);
  const motion = useRef({}); // Horses about to hop: { 'player/horse': { cells, ms, delay, kicked } }
  const [touchUi] = useState(detectTouch);
  const [shout, setShout] = useShout();
  const [thrown, setThrown] = useState({ face: 1, key: 0 });
  const [toast, setToast] = useState('');
  const [asking, setAsking] = useState(null); // 'shield' | 'choose': a skill that needs a choice
  const [sent, setSent] = useState(-1); // Number of the position I already answered, so a double tap does nothing
  const talk = useTableTalk(chatMsgs);
  useFitHeight(tableRef);
  useStillTouch(tableRef);
  const size = useElementSize(tableRef, { w: 360, h: 520 });

  // Horses keep their colour and name after their player has left the room
  const people = ludo.packets.at(-1)?.people;
  const players = useMemo(() => ({ ...people, ...inRoom }), [people, inRoom]);
  const nameOf = useCallback((id) => (id === me ? 'Bạn' : players[id]?.name || 'Người chơi'), [me, players]);

  const shortName = (id) => {
    const name = nameOf(id);
    return name.length > 11 ? `${name.slice(0, 10).trimEnd()}…` : name;
  };

  // My own corner is at the bottom left; a spectator sees the first player there
  const live = ludo.packets.at(-1) || null;
  const order = live?.view.order || EMPTY;
  const bottom = order.includes(me) ? me : order[0];
  const quarterOf = useCallback(
    (id) => (live ? (live.view.quarters[id] - live.view.quarters[bottom] + 6) % 4 : 0),
    // Seats never change during a match
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order.join(), bottom]
  );

  const onEvent = useCallback((e, { hurry }) => {
    const text = ludoShout(e, nameOf, me);
    if (text) setShout({ ...text, key: Math.random() });
    if (hurry && e.t !== 'roll') return;
    const cell = (id, pos, i) => cellOf(quarterOf(id), pos, i);
    const buzz = (pattern) => touchUi && navigator.vibrate?.(pattern);
    switch (e.t) {
      case 'roll':
        setThrown({ face: e.die, key: Math.random() });
        if (!hurry) sfx.playDice();
        break;
      case 'move': {
        const path = pathOf(e.from, e.to);
        const ms = e.from === STABLE ? 420 : Math.min(1740, (path.length - 1) * HOP_MS);
        motion.current[`${e.id}/${e.i}`] = { cells: path.map((p) => cell(e.id, p, e.i)), ms };
        if (e.from === STABLE) sfx.playHorseOut();
        else for (let k = 1; k < path.length; k++) sfx.playHop(k, (k * ms) / (path.length - 1) / 1000);
        if (e.to > DOOR) sfx.playHorseHome();
        break;
      }
      case 'kick':
        motion.current[`${e.id}/${e.i}`] = { cells: [cell(e.id, e.from, e.i), cell(e.id, STABLE, e.i)], ms: 700, kicked: true };
        sfx.playHorseKick();
        if (e.id === me) buzz([60, 40, 120]);
        if (!reducedMotion()) {
          boardRef.current?.animate(
            [{ translate: '0 0' }, { translate: '-7px 4px' }, { translate: '6px -5px' }, { translate: '-4px -3px' }, { translate: '0 0' }],
            { duration: 280 }
          );
        }
        break;
      case 'skill':
      case 'gift':
        sfx.playMagic();
        break;
      case 'stuck':
        if (e.by === me) sfx.playSkip();
        break;
      case 'home':
      case 'win':
        sfx.playHorseHome();
        break;
      default:
    }
  }, [me, nameOf, quarterOf, setShout, touchUi]);

  const { shown: view, busy } = usePlayback(
    { list: ludo.packets, syncToken: ludo.syncToken },
    { apply: applyLudoEvent, eventMs: ludoEventMs, onEvent }
  );

  // ── What I may do right now ───────────────────────────────────
  const myTurn = Boolean(view) && !busy && view.turn === me && view.phase !== 'over' && !view.quit[me];
  const waiting = myTurn && sent === view.n; // Sent, the answer is on its way
  const canRoll = myTurn && !waiting && view.phase === 'roll';
  const moves = useMemo(() => (myTurn && !waiting && view.phase === 'move' ? legalMoves(view) : EMPTY), [myTurn, waiting, view]);
  const rider = view && order.includes(me) ? riderOf(view, me) : null;
  const shieldable = useMemo(
    () => (asking === 'shield' && canRoll ? view.horses[rider].flatMap((p, i) => (p >= 0 && p <= DOOR && !view.shields[rider][i] ? [i] : [])) : EMPTY),
    [asking, canRoll, rider, view]
  );

  useEffect(() => {
    if (!myTurn) setAsking(null);
    else sfx.playPoolTurn();
  }, [myTurn]);

  useEffect(() => {
    if (!live?.error) return undefined;
    setToast(live.error);
    setSent(-1);
    sfx.playBuzzer();
    const id = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(id);
  }, [live]);

  const doAct = useCallback((action) => {
    setAsking(null);
    setSent(view.n);
    onAction(action);
  }, [onAction, view]);

  const roll = useCallback(() => {
    if (canRoll) doAct({ t: 'roll' });
  }, [canRoll, doAct]);

  const pickHorse = useCallback((i) => {
    if (shieldable.includes(i)) doAct({ t: 'skill', skill: 'shield', i });
    else if (moves.some((m) => m.i === i || (m.from === STABLE && view.horses[m.id][i] === STABLE))) doAct({ t: 'move', i });
  }, [doAct, moves, shieldable, view]);

  /** Two horses one above the other share their touch areas: the finger means the one it is closest to. */
  const tapHorse = (e, i) => {
    let best = i;
    let least = Infinity;
    if (e.detail > 0) { // 0: pressed with a key, there is no finger
      for (const el of boardRef.current.querySelectorAll('[data-movable]')) {
        const b = el.getBoundingClientRect();
        const far = Math.hypot(e.clientX - (b.left + b.right) / 2, e.clientY - (b.top + b.bottom) / 2);
        if (far < least) [least, best] = [far, Number(el.dataset.i)];
      }
    }
    pickHorse(best);
  };

  const useSkill = (skill) => {
    if (asking === skill) setAsking(null);
    else if (skill === 'choose') setAsking('choose');
    else if (skill !== 'shield') doAct({ t: 'skill', skill });
    else if (view.horses[rider].some((p, i) => p >= 0 && p <= DOOR && !view.shields[rider][i])) setAsking('shield');
    else {
      setToast('Chưa có ngựa nào trên đường đua để bật khiên');
      setTimeout(() => setToast(''), 2200);
    }
  };

  const keys = useRef({});
  keys.current = { roll, pickHorse, asking, canRoll, doAct };
  useEffect(() => {
    const onKey = (e) => {
      if (isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keys.current;
      if (e.key === ' ' || e.key === 'Enter') k.roll();
      else if (/^[1-6]$/.test(e.key)) {
        if (k.asking === 'choose' && k.canRoll) k.doAct({ t: 'skill', skill: 'choose', die: Number(e.key) });
        else k.pickHorse(Number(e.key) - 1);
      } else if (e.key === 'Escape') setAsking(null);
      else return;
      e.preventDefault();
      document.activeElement?.blur?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Sizes ─────────────────────────────────────────────────────
  const wide = size.w > size.h * 1.12;
  // 1.06: a horse on the top row stands out above the board (see .boardBox)
  const boardPx = Math.floor(wide ? Math.min((size.h - 16) / 1.06, size.w - (size.w < 700 ? 300 : 380)) : Math.min(size.w - 12, (size.h - 222) / 1.06));
  const cellPx = boardPx / 15;

  const clock = useMemo(() => ({ deadline: live?.deadline || 0, turnMs: live?.turnMs || 15_000 }), [live]);
  const tick = useCallback(() => sfx.playTick(), []);

  const colors = [undefined, undefined, undefined, undefined];
  for (const id of order) colors[quarterOf(id)] = colorOf(players[id]);
  const [dx, dy] = view ? stableCentre(quarterOf(view.turn)) : [0, 0];
  const numbered = new Set([...moves.map((m) => m.i), ...shieldable]);
  const isOut = (i) => view.horses[rider][i] === STABLE;

  return (
    <GameShell
      title="Cờ Cá Ngựa"
      roomId={roomId}
      playersList={playersList}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={me}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!view?.quit[me]}
      compactLandscape
    >
      <div ref={tableRef} className={styles.table} data-wide={wide || undefined} data-low={size.h < 400 || undefined} style={{ '--board': `${boardPx}px`, '--die': `${Math.round(cellPx * 1.7)}px` }}>
        {!view && <p className={styles.waiting}>Đang bày bàn cờ...</p>}
        {view && (
          <>
            {order.map((id) => (
              <PlayerPanel
                key={id}
                id={id}
                view={view}
                me={me}
                player={players[id]}
                place={PLACES[quarterOf(id)]}
                said={talk[id]}
                clock={clock}
                away={awayIds.includes(id)}
                tick={id === me ? tick : undefined}
              />
            ))}

            <div ref={boardRef} className={styles.boardBox}>
              <Board c0={colors[0]} c1={colors[1]} c2={colors[2]} c3={colors[3]} slots={view.horses[order[0]].length} gifts={view.settings.mode === 'skill'} />
              {moves.map((m) => {
                const [x, y] = cellOf(quarterOf(m.id), m.to, m.i);
                return <span key={m.i} className={styles.target} data-kick={Boolean(m.kick) || undefined} style={{ left: `${(x / 15) * 100}%`, top: `${(y / 15) * 100}%` }} />;
              })}
              {order.flatMap((id) =>
                view.horses[id].map((pos, i) => {
                  const movable = id === rider && (numbered.has(i) || (moves.length > 0 && isOut(i) && moves.some((m) => m.from === STABLE)));
                  if (view.quit[id] && !view.teams && pos === STABLE) return null;
                  return (
                    <Horse
                      key={`${id}/${i}`}
                      ident={`${id}/${i}`}
                      index={i}
                      cell={cellOf(quarterOf(id), pos, i)}
                      color={colorOf(players[id])}
                      number={i + 1}
                      shield={view.shields[id][i]}
                      movable={movable}
                      home={pos > DOOR}
                      motion={motion}
                      cellPx={cellPx}
                      onPick={(e) => tapHorse(e, i)}
                    />
                  );
                })
              )}
              {view.phase !== 'over' && (
                <Die
                  face={view.die || thrown.face}
                  throwKey={thrown.key}
                  active={canRoll}
                  hot={canRoll}
                  onRoll={roll}
                  label={canRoll ? 'Đổ xúc xắc' : `Xúc xắc: ${thrown.face}`}
                  style={{ left: `${((dx + 0.5) / 15) * 100}%`, top: `${((dy + 0.5) / 15) * 100}%` }}
                />
              )}
            </div>

            <div className={styles.bar}>
              <span className={styles.hint} data-mine={(myTurn && !waiting) || undefined} role="status">
                {toast || (asking ? ASK_TEXT[asking] : busy || waiting ? '' : ludoHint(view, me, nameOf, { tries: view.tries, isTouch: touchUi, riding: Boolean(rider) && rider !== me }))}
              </span>
              <span className={styles.tools}>
                {me && <QuickEmotes onSend={onChat} />}
                {canRoll && !view.using && view.skills[me].map((s, i) => (
                  <button key={i} type="button" className={styles.skillBtn} aria-pressed={asking === s} title={SKILL_INFO[s].about} onClick={() => useSkill(s)}>
                    <i>{SKILL_INFO[s].icon}</i>{size.h < 400 ? SKILL_INFO[s].short : SKILL_INFO[s].name}
                  </button>
                ))}
                {canRoll && asking === null && <button type="button" className={styles.rollBtn} onClick={roll}>Đổ xúc xắc</button>}
                {moves.map((m) => (
                  <button key={m.i} type="button" className={styles.moveBtn} data-kick={Boolean(m.kick) || undefined} onClick={() => pickHorse(m.i)}>
                    {m.from !== STABLE && <b className="tabular-nums">{m.i + 1}</b>}{moveLabel(m, shortName)}
                  </button>
                ))}
              </span>
              {asking === 'shield' && (
                <span className={styles.ask}>
                  <em>{ASK_TEXT.shield}</em>
                  {shieldable.map((i) => <button key={i} type="button" className="tabular-nums" onClick={() => pickHorse(i)}>{i + 1}</button>)}
                </span>
              )}
              {asking === 'choose' && canRoll && (
                <span className={styles.ask}>
                  <em>{ASK_TEXT.choose}</em>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <button key={n} type="button" className="tabular-nums" onClick={() => doAct({ t: 'skill', skill: 'choose', die: n })}>{n}</button>
                  ))}
                </span>
              )}
            </div>
            <Shout shout={shout} low={size.h < 400} />
          </>
        )}
      </div>
    </GameShell>
  );
}
