import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ANIMAL_NAMES, DENS, ELEPHANT, LEAPS, RAT, STEPS, TRAP_OF, WATER, aboutAnimal, applyEvent, canLeap, colOf, eventMs, movesFrom, pointsOf, rankOf, reachable, rowOf, sideOf, squaresInDanger,
} from '../../shared/jungleRules.js';
import { SIDE_COLORS, animalIcon } from '../canvas/jungleAnimals';
import { EDGE, JungleStage } from '../canvas/jungleStage';
import { sanitizeAvatar } from '../constants';
import { useFitHeight } from '../hooks/useFitHeight';
import { usePlayback } from '../hooks/usePlayback';
import { useStillTouch } from '../hooks/useStillTouch';
import { bgm } from '../utils/bgm';
import { jungleMusic, playJungle, playVoice, warmUpJungle } from '../utils/jungleAudio';
import { jungleShout } from '../utils/jungleText';
import { sfx } from '../utils/sfx';
import { detectTouch } from '../utils/touch';
import { isUiFocused, pressesButton } from '../utils/uiFocus';
import JungleRules from './JungleRules';
import { ClockRing, QuickEmotes, Shout, TalkBubble, useShout } from './TableTalk';
import styles from './JungleTable.module.css';

const EMPTY = [];
const UPRIGHT = [7, 9];
const LOW = 460; // Lower than this the board lies on its side
const ALARM_KEY = 'cothu_canhbao';

const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

function loadAlarm() {
  try {
    return localStorage.getItem(ALARM_KEY) !== '0';
  } catch {
    return true; // Storage can be blocked
  }
}

/** Steps an animal still has to go to the den it attacks. */
const stepsToDen = (sq, side) => Math.abs(rowOf(sq) - rowOf(DENS[1 - side])) + Math.abs(colOf(sq) - colOf(DENS[1 - side]));

function Panel({ place, side, look, person, isMe, turn, over, taken, clock, tick, away, said }) {
  const colors = SIDE_COLORS[look];
  const av = person?.rank ? null : sanitizeAvatar(person?.avatar);
  return (
    <div className={styles.panel} data-place={place} data-turn={turn || undefined} data-won={over?.winner === side || undefined} style={{ '--side': colors.rim, '--deep': colors.dark, '--light': colors.light }}>
      <TalkBubble said={said} below={place === 'foe'} />
      <span className={styles.ring}>
        {turn && clock && <ClockRing deadline={clock.deadline} turnMs={clock.turnMs} tick={tick} />}
        {av ? <span className={styles.face} style={{ background: av.color }} aria-hidden="true">{av.emoji}</span> : <img className={styles.face} src={animalIcon(person.rank)} alt="" />}
      </span>
      <span className={styles.about}>
        <span className={styles.name}>{isMe ? 'Bạn' : person?.name || 'Người chơi'}{away ? ' ⏳' : ''}</span>
        <span className={styles.state}>{over ? (over.winner === side ? 'Thắng!' : over.winner === null ? 'Hòa' : 'Thua') : `${pointsOf(taken)} điểm`}</span>
      </span>
      <span className={styles.taken} aria-label={taken.length ? `Đã ăn: ${taken.map((p) => ANIMAL_NAMES[rankOf(p)]).join(', ')}` : 'Chưa ăn con nào'}>
        {taken.map((p, i) => <img key={i} src={animalIcon(rankOf(p), 1 - look, 'dizzy')} alt="" />)}
      </span>
    </div>
  );
}

/** Animals from strong to weak; the ones `side` has lost are crossed out. */
function Ladder({ lost, look }) {
  return (
    <div className={styles.ladder}>
      <strong>Con lớn ăn con nhỏ</strong>
      <ol>
        {[8, 7, 6, 5, 4, 3, 2, 1].map((rank) => (
          <li key={rank} data-lost={lost.includes(rank) || undefined}>
            <img src={animalIcon(rank, look)} alt="" />
            <span>{ANIMAL_NAMES[rank]}</span>
            <b className="tabular-nums">{rank}</b>
          </li>
        ))}
      </ol>
      <p>Chuột ăn được Voi</p>
    </div>
  );
}

/**
 * The board with everything around it, for a room and for playing alone.
 * jungle: { packets, syncToken } as the server sends them; hands: sides this device may move ([] for spectators).
 */
export default function JungleTable({
  jungle, me, hands = EMPTY, players = {}, talk = {}, awayIds = EMPTY, timed = false, hint = null, tip = '', tools = null, onMove, onChat, quiet = false, paused = false, children,
}) {
  const tableRef = useRef(null);
  const holeRef = useRef(null);
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const [size, setSize] = useState({ w: 360, h: 560 });
  const [selected, setSelected] = useState(-1);
  const [cursor, setCursor] = useState(-1);
  const [sent, setSent] = useState(null); // { n, sq }: a move on its way to the server
  const [toast, setToast] = useState('');
  const [rules, setRules] = useState(false);
  const [alarm, setAlarm] = useState(loadAlarm);
  const [touchUi] = useState(detectTouch);
  const [shout, setShout] = useShout();
  const dropped = useRef(false);
  useFitHeight(tableRef);
  useStillTouch(tableRef);

  const live = jungle.packets.at(-1) || null;
  const sides = live?.sides || EMPTY;
  const blue = live?.blue ?? 0;
  const bottom = hands.length === 1 ? hands[0] : hands.length === 0 ? blue : 0;
  const lookOf = useCallback((side) => (side === blue ? 0 : 1), [blue]);
  const nameOf = useCallback((side) => {
    const id = sides[side];
    return id === me ? 'Bạn' : players[id]?.name || live?.people?.[id]?.name || 'Đối thủ';
    // Names do not change during a game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sides.join(), me, players]);

  // ── Music and canvas live as long as the table ────────────────
  useLayoutEffect(() => {
    bgm.visit(jungleMusic);
    warmUpJungle();
    return () => {
      jungleMusic.setTension(0);
      bgm.visit(null);
    };
  }, []);

  useLayoutEffect(() => {
    const stage = new JungleStage(canvasRef.current, { still: reducedMotion() });
    stageRef.current = stage;
    return () => stage.destroy();
  }, []);

  useLayoutEffect(() => {
    const el = tableRef.current;
    let frame = 0;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  // People beside the board or above and below it: whatever leaves the board more room
  const beside = Math.min((size.w - 416) / 780, (size.h - 14) / 980);
  const stacked = Math.min((size.w - 6) / 780, (size.h - 212) / 980);
  const lying = size.w > size.h * 1.12 && size.h < LOW;
  const wide = lying || beside > stacked;
  const [cols, rows] = lying ? [UPRIGHT[1], UPRIGHT[0]] : UPRIGHT;
  const units = [cols * 100 + EDGE * 2, rows * 100 + EDGE * 2];
  const sideW = lying ? 112 : 190;
  const boardW = wide ? Math.floor(Math.min(size.w - sideW * 2 - 36, ((size.h - 14) * units[0]) / units[1])) : 0;

  const fit = useCallback(() => {
    const table = tableRef.current.getBoundingClientRect();
    const hole = holeRef.current.getBoundingClientRect();
    const k = Math.min(hole.width / units[0], hole.height / units[1]);
    stageRef.current.setSize({
      w: size.w, h: size.h, dpr: Math.min(2, window.devicePixelRatio || 1), lying, bottom, blue, k,
      x: Math.round(hole.left - table.left - tableRef.current.clientLeft + (hole.width - units[0] * k) / 2),
      y: Math.round(hole.top - table.top - tableRef.current.clientTop + (hole.height - units[1] * k) / 2),
    });
    // units follow from lying
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, lying, bottom, blue]);

  useLayoutEffect(() => {
    fit();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => stageRef.current?.raf && fit());
    });
    observer.observe(holeRef.current);
    return () => {
      cancelAnimationFrame(frame); // It still knows the old size
      observer.disconnect();
    };
  }, [fit]);

  // ── Playing back what the server says ─────────────────────────
  const onEvent = useCallback((e, { hurry }) => {
    const stage = stageRef.current;
    const speed = hurry ? 0.3 : 1;
    const byHand = dropped.current && hands.includes(e.side);
    dropped.current = false;
    stage.setDrag(null);
    stage.play(e, { speed, dropped: byHand });
    setSelected(-1);
    const rank = rankOf(e.piece);
    const prey = e.prey ? rankOf(e.prey) : 0;
    const at = byHand ? 90 : (e.leap ? 620 : 300) * speed;
    const pan = ((stage.layout.centres[e.to][0] / stage.layout.w) * 2 - 1) * 0.6;
    const text = jungleShout(e, nameOf);
    if (text) setShout({ ...text, key: Math.random() });
    if (hurry) {
      playJungle('step', { pan });
      return;
    }
    if (e.leap && !byHand) playJungle('whoosh', { pan });
    if (e.leap || (prey && !quiet)) playVoice(rank, { pan, gain: 0.95 });
    if (WATER[e.to]) playJungle('splash', { delay: at, pan });
    else playJungle(e.leap ? 'land' : rank === ELEPHANT ? 'stomp' : 'step', { delay: at, pan });
    if (prey) {
      playJungle('bite', { delay: at, pan });
      playVoice(prey, { delay: at + 170, pan, gain: 0.5 });
      if (touchUi) navigator.vibrate?.(hands.includes(e.side) ? 40 : [60, 40, 120]);
    } else if (TRAP_OF[e.to] === 1 - e.side) playJungle('trap', { delay: at + 40, pan });
  }, [hands, nameOf, quiet, setShout, touchUi]);

  const { shown: view, busy } = usePlayback({ list: jungle.packets, syncToken: jungle.syncToken }, { apply: applyEvent, eventMs, onEvent });

  const token = jungle.syncToken;
  const seen = useRef({ token: null, over: null, drawn: null });
  useLayoutEffect(() => {
    if (!view) return;
    const stage = stageRef.current;
    stage.setBoard(view.board);
    if (seen.current.drawn !== token) {
      seen.current.drawn = token;
      stage.setDrag(null);
      stage.acts = [];
      stage.party = null;
      setSelected(-1);
      setSent(null);
      if (view.n === 0 && !view.over) stage.enter();
    }
  }, [view, token]);

  // The end: fireworks and a tune, but not when the page was opened after it
  const over = view?.over || null;
  useEffect(() => {
    const last = seen.current;
    const fresh = last.token === token && !last.over && over;
    seen.current = { ...last, token, over };
    if (over) jungleMusic.setTension(0);
    if (!over || quiet) return;
    if (over.winner !== null) stageRef.current.celebrate(over.winner);
    if (!fresh) return;
    const mine = hands.length !== 1 || hands[0] === over.winner;
    jungleMusic.bow(2.6);
    playJungle(over.winner === null ? 'turn' : mine ? 'win' : 'lose', { gain: 1.1 });
    if (over.winner !== null && over.how !== 'forfeit') setShout(jungleShout({ t: 'over', ...over }, nameOf));
    // Only the moment it ends counts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, token]);

  // ── What I may do right now ───────────────────────────────────
  const mover = view && !busy && !paused && !view.over && hands.includes(view.turn) ? view.turn : null;
  const waiting = mover !== null && sent?.n === view.n && sent?.token === token;
  const myTurn = mover !== null && !waiting;
  const allTargets = useMemo(() => {
    if (!myTurn || selected < 0 || !view.board[selected]) return EMPTY;
    const open = movesFrom(view, selected);
    return reachable(view.board, selected).map((to) => ({
      to,
      leap: !STEPS[selected].includes(to),
      kind: !open.includes(to) ? 'banned' : view.board[to] ? 'eat' : to === DENS[1 - mover] ? 'den' : 'go',
    }));
  }, [mover, myTurn, selected, view]);

  const danger = useMemo(() => {
    if (!alarm || !view || view.over || busy || hands.length === 0 || quiet) return EMPTY;
    return squaresInDanger(view.board, hands.length === 1 ? hands[0] : view.turn);
  }, [alarm, busy, hands, quiet, view]);

  useEffect(() => {
    if (!view) return;
    stageRef.current.setUi({
      selected: waiting ? -1 : selected,
      targets: allTargets,
      last: view.last,
      danger,
      cursor: myTurn ? cursor : -1,
      hint: myTurn ? hint : null,
      awake: view.over ? null : view.turn,
    });
  }, [allTargets, cursor, danger, hint, myTurn, selected, view, waiting]);

  useEffect(() => {
    if (!view || view.over) return;
    const near = view.board.some((p, sq) => p && stepsToDen(sq, sideOf(p)) <= 2);
    jungleMusic.setTension(near ? 1 : 0);
  }, [view]);

  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current && hands.length === 1 && view.n > 0) playJungle('turn', { gain: 0.8 });
    wasMyTurn.current = myTurn;
  }, [hands, myTurn, view]);

  const say = useCallback((text) => {
    setToast(text);
    playJungle('no');
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(''), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!live?.error) return;
    setSent(null);
    dropped.current = false;
    stageRef.current.setDrag(null);
    say(live.error);
  }, [live, say]);

  const pick = useCallback((sq) => {
    setSelected(sq);
    setToast('');
    playJungle('lift');
    stageRef.current.setMood(sq, 'roar', 420);
    if (!quiet) playVoice(rankOf(view.board[sq]), { gain: 0.42 });
  }, [quiet, view]);

  /** Tries to go to `to`; false if that is no target. */
  const goTo = useCallback((to, byHand = false) => {
    const target = allTargets.find((t) => t.to === to);
    if (!target) return false;
    if (target.kind === 'banned') {
      say('Thế cờ này lặp lại 3 lần rồi, hãy đi nước khác.');
      return true;
    }
    dropped.current = byHand;
    setSent({ n: view.n, token });
    onMove(selected, to);
    return true;
  }, [allTargets, onMove, say, selected, token, view]);

  const tapSquare = useCallback((sq) => {
    if (sq < 0) {
      setSelected(-1);
      return;
    }
    if (selected >= 0 && goTo(sq)) return;
    const p = view.board[sq];
    if (p && sideOf(p) === mover) {
      if (sq === selected) setSelected(-1);
      else pick(sq);
      return;
    }
    // Say why nothing happens
    if (selected >= 0) {
      const mine = view.board[selected];
      const rank = rankOf(mine);
      const step = STEPS[selected].includes(sq);
      const leap = canLeap(rank) && LEAPS[selected].find((l) => l.to === sq);
      if (step && sq === DENS[mover]) say('Không được vào hang của chính mình.');
      else if (step && WATER[sq] && rank !== RAT) say(canLeap(rank) ? `${ANIMAL_NAMES[rank]} không bơi được, chạm vào bờ bên kia để nhảy qua.` : 'Chỉ Chuột mới bơi được dưới sông.');
      else if (leap && leap.over.some((w) => view.board[w])) say('Có Chuột đang bơi chặn đường nhảy.');
      else if (leap && p) say(`${ANIMAL_NAMES[rank]} không ăn được ${ANIMAL_NAMES[rankOf(p)]}.`);
      else if (step && p) say(WATER[selected] !== WATER[sq] ? (WATER[selected] ? 'Đang ở dưới nước thì không ăn được con trên bờ.' : 'Đứng trên bờ thì không ăn được Chuột dưới nước.') : `${ANIMAL_NAMES[rank]} không ăn được ${ANIMAL_NAMES[rankOf(p)]}.`);
      setSelected(-1);
    } else if (p) setToast(`${ANIMAL_NAMES[rankOf(p)]} (${rankOf(p)}): ${aboutAnimal(rankOf(p))}`);
  }, [goTo, mover, pick, say, selected, view]);

  // Quick people tap while the other animal is still walking: remember it until the board stands still
  const early = useRef([]);
  const soonMine = Boolean(live) && busy && !live.view.over && hands.includes(live.view.turn);
  useEffect(() => {
    if (myTurn && early.current.length) tapSquare(early.current.shift());
    else if (!myTurn && !soonMine) early.current = [];
  }, [myTurn, soonMine, tapSquare]);

  // ── Mouse and fingers: tap twice, or drag ─────────────────────
  const grip = useRef(null);
  const pointAt = (e) => {
    const box = canvasRef.current.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const onPointerDown = (e) => {
    if (!view || (e.pointerType === 'mouse' && e.button !== 0) || grip.current) return;
    document.activeElement?.blur?.();
    setCursor(-1);
    const [px, py] = pointAt(e);
    const sq = stageRef.current.squareAt(px, py);
    if (!myTurn) {
      if (soonMine && sq >= 0) early.current = [...early.current, sq].slice(-2);
      return;
    }
    early.current = [];
    const own = sq >= 0 && view.board[sq] && sideOf(view.board[sq]) === mover;
    grip.current = { id: e.pointerId, sq, px, py, own, wasSelected: sq === selected, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (own && sq !== selected) pick(sq);
  };
  const onPointerMove = (e) => {
    const g = grip.current;
    const [px, py] = pointAt(e);
    if (!g) {
      if (e.pointerType === 'mouse' && view) {
        const sq = myTurn ? stageRef.current.squareAt(px, py) : -1;
        const hot = sq >= 0 && ((view.board[sq] && sideOf(view.board[sq]) === mover) || allTargets.some((t) => t.to === sq));
        canvasRef.current.style.cursor = hot ? 'pointer' : 'default';
      }
      return;
    }
    if (g.id !== e.pointerId || !g.own) return;
    if (!g.moved && Math.hypot(px - g.px, py - g.py) < 9) return;
    g.moved = true;
    if (myTurn) stageRef.current.setDrag({ sq: g.sq, px, py });
  };
  const onPointerUp = (e) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    grip.current = null;
    const stage = stageRef.current;
    const [px, py] = pointAt(e);
    if (e.type !== 'pointerup') {
      stage.setDrag(null);
      return;
    }
    if (!myTurn) {
      stage.setDrag(null);
      return;
    }
    if (g.moved) {
      const to = stage.squareAt(px, py);
      const target = allTargets.find((t) => t.to === to && t.kind !== 'banned');
      if (target) {
        // Lies where it was dropped until the server answers
        const [tx, ty] = stage.pointOf(to);
        stage.dropAt(tx, ty);
        stage.setDrag({ sq: g.sq, px: tx, py: ty });
        goTo(to, true);
      } else {
        stage.setDrag(null);
        if (to !== g.sq) tapSquare(to);
      }
    } else if (!g.own) tapSquare(g.sq);
    else if (g.wasSelected) setSelected(-1);
  };

  // ── Keyboard ──────────────────────────────────────────────────
  const keys = useRef({});
  keys.current = { paused, myTurn, cursor, selected, tapSquare, mover, view };
  useEffect(() => {
    const onKey = (e) => {
      if (isUiFocused() || pressesButton(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keys.current;
      if (k.paused) return;
      const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (dir && k.myTurn) {
        const { centres, squareAt } = stageRef.current.layout;
        const from = k.cursor >= 0 ? k.cursor : k.selected >= 0 ? k.selected : k.view.board.findIndex((p) => p && sideOf(p) === k.mover);
        const [x, y] = centres[from];
        const next = squareAt(x + dir[0] * 100, y + dir[1] * 100);
        setCursor(k.cursor < 0 || next < 0 ? from : next);
      } else if ((e.key === 'Enter' || e.key === ' ') && k.myTurn && k.cursor >= 0) k.tapSquare(k.cursor);
      else if (e.key === 'Escape') {
        setSelected(-1);
        setCursor(-1);
      } else return;
      e.preventDefault();
      document.activeElement?.blur?.();
    };
    const drop = () => {
      if (!grip.current) return;
      grip.current = null;
      stageRef.current?.setDrag(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', drop);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', drop);
    };
  }, []);

  const toggleAlarm = () => {
    setAlarm((on) => !on);
    setToast(alarm ? 'Đã tắt dấu ! báo thú sắp bị ăn' : 'Dấu ! báo con nào sắp bị ăn');
    try {
      localStorage.setItem(ALARM_KEY, alarm ? '0' : '1');
    } catch {
      // ignore
    }
  };

  // ── Words ─────────────────────────────────────────────────────
  const clock = useMemo(() => (timed ? { deadline: live?.deadline || 0, turnMs: live?.turnMs || 30_000 } : null), [live, timed]);
  const tick = useCallback(() => sfx.playTick(), []);
  const chosen = selected >= 0 && view?.board[selected] ? rankOf(view.board[selected]) : 0;
  const status = !view || view.over
    ? ''
    : chosen && myTurn
      ? `${ANIMAL_NAMES[chosen]} (${chosen}): ${aboutAnimal(chosen)}`
      : tip || (myTurn ? (hands.length === 2 ? `Tới lượt ${nameOf(view.turn)}` : 'Tới lượt bạn, chọn một con thú') : waiting || busy ? '' : `${nameOf(view.turn)} đang nghĩ...`);

  const panel = (side, place) => {
    const id = sides[side];
    return (
      <Panel
        place={place}
        side={side}
        look={lookOf(side)}
        person={players[id] || live.people?.[id]}
        isMe={Boolean(me) && id === me}
        turn={!view.over && view.turn === side}
        over={view.over}
        taken={view.taken[side]}
        clock={clock}
        tick={hands.includes(side) ? tick : undefined}
        away={awayIds.includes(id)}
        said={talk[id]}
      />
    );
  };

  // Two people at one device: the animals of whoever moves now
  const ladderSide = hands.length === 2 && view ? view.turn : bottom;

  return (
    <div
      ref={tableRef}
      data-bleed
      className={styles.table}
      data-wide={wide || undefined}
      data-lying={lying || undefined}
      style={wide ? { '--board-w': `${boardW}px` } : undefined}
    >
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        role="img"
        aria-label="Bàn Cờ Thú. Dùng phím mũi tên để chọn ô, Enter để cầm hoặc đặt thú."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      {!view && <p className={styles.waiting}>Đang bày bàn cờ...</p>}
      <div ref={holeRef} className={styles.hole} />
      {view && (
        <>
          {panel(1 - bottom, 'foe')}
          {panel(bottom, 'mine')}
          {wide && !lying && size.h > 560 && <Ladder look={lookOf(ladderSide)} lost={view.taken[1 - ladderSide].map(rankOf)} />}
          <div className={styles.bar}>
            <p className={styles.hint} data-mine={myTurn || undefined} data-bad={Boolean(toast) || undefined} role="status">{toast || status}</p>
            <div className={styles.tools}>
              {onChat && me && <QuickEmotes onSend={onChat} />}
              <button type="button" onClick={() => setRules(true)}><i aria-hidden="true">?</i><span>Luật</span></button>
              {hands.length > 0 && !quiet && (
                <button type="button" aria-pressed={alarm} onClick={toggleAlarm} title="Hiện dấu ! trên con thú sắp bị ăn"><i aria-hidden="true">!</i><span>Báo nguy</span></button>
              )}
              {tools}
            </div>
          </div>
          <Shout shout={shout} high={shout?.key !== 'over'} low={lying} />
        </>
      )}
      {children}
      {rules && <JungleRules look={lookOf(bottom)} onClose={() => setRules(false)} />}
    </div>
  );
}
