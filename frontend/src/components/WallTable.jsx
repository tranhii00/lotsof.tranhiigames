import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FAR, actWall, alive, colOf, fenceAt, fenceFits, fenceId, fenceProblem, gridOf, pawnMoves, rewind, rowOf, setFence, stepsLeft, turned, wallEventMs, wayOf,
} from '../../shared/wallRules.js';
import { sanitizeAvatar } from '../constants';
import { useFitHeight } from '../hooks/useFitHeight';
import { usePlayback } from '../hooks/usePlayback';
import { useStillTouch } from '../hooks/useStillTouch';
import { WallScene } from '../three/wallScene';
import { detectTouch } from '../utils/touch';
import { isUiFocused, pressesButton } from '../utils/uiFocus';
import { playWall, wallMusic } from '../utils/wallAudio';
import { problemText, wallShout } from '../utils/wallText';
import { Shout, useShout } from './TableTalk';
import { CheckIcon, CrossIcon, FenceIcon, HammerIcon, PlayerPanel, Replay, TurnIcon, ViewButton, colorOf } from './WallParts';
import styles from './WallTable.module.css';

const NONE = [];
const NO_CLOCK = { deadline: 0, turnMs: 1 };
const LAND_MS = 240; // A fence falls this long
const REPLAY_MS = 620;

/** The board right after one event; the last one is followed by the real view from the server. */
function applyWallEvent(view, e, final) {
  if (!view) return final;
  switch (e.t) {
    case 'move':
      return { ...view, pawns: { ...view.pawns, [e.by]: e.to } };
    case 'fence':
      return { ...view, fences: [...view.fences, { id: e.id, by: e.by }], left: { ...view.left, [e.by]: view.left[e.by] - 1 } };
    case 'smash':
      return { ...view, fences: view.fences.filter((f) => f.id !== e.id), hammers: { ...view.hammers, [e.by]: 0 } };
    case 'quit':
      return { ...view, quit: { ...view.quit, [e.who]: 'left' } };
    default:
      return view;
  }
}

const keyOf = (e) => `${e.t}/${e.by}/${e.to ?? e.id}`;
const loadTop = () => {
  try {
    return localStorage.getItem('chan_tuong_top') === '1';
  } catch {
    return false;
  }
};

/** The fence closest to a place on the floor. vertical: null = the groove that is nearest decides. */
function fenceNear(pos, size, grid, vertical = null, before = null) {
  const k = size - 1;
  const clamp = (v) => Math.max(0, Math.min(k - 1, v));
  const r = clamp(Math.round(pos.row - 0.5));
  const c = clamp(Math.round(pos.col - 0.5));
  let v = vertical;
  if (v === null) {
    const across = 0.5 - Math.abs(pos.col - Math.round(pos.col)); // To the groove beside the square
    const along = 0.5 - Math.abs(pos.row - Math.round(pos.row));
    v = Math.abs(across - along) < 0.09 && before !== null ? before : across < along;
  }
  const id = fenceId(r, c, v, size);
  if (fenceFits(grid, id)) return id;
  // A place that is taken: the next one along the same groove, when the pointer is nearly there
  const toward = v ? Math.sign(pos.row - 0.5 - r) || 1 : Math.sign(pos.col - 0.5 - c) || 1;
  for (const d of [toward, -toward]) {
    const [rr, cc] = v ? [r + d, c] : [r, c + d];
    if (rr < 0 || cc < 0 || rr >= k || cc >= k) continue;
    const other = fenceId(rr, cc, v, size);
    if (fenceFits(grid, other)) return other;
  }
  return id;
}

/**
 * The board with everything around it, online and on one device.
 * hands: whose moves are made here; me: who "you" is ('' when two people share the device).
 * maze: only fences are placed, no turns. advice: { to }, { id } or { smash }, a move to point at, or { text }.
 * paused: something lies over the board, nothing may be moved.
 */
export default function WallTable({
  walls, me, hands, players, awayIds = NONE, talk = {}, tools = null, emotes = null, tip = '', maze = false, reviewing = false, paused = false, advice = null, runRef = null, onAction, children,
}) {
  const tableRef = useRef(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [touchUi, setTouchUi] = useState(detectTouch);
  const [failed, setFailed] = useState(false);
  const [shout, setShout] = useShout();
  const [toast, setToast] = useState(null);
  const [top, setTop] = useState(loadTop);
  const [mode, setMode] = useState(null); // null | 'fence' | 'smash'
  const [ghost, setGhost] = useState(null); // { id, pinned }: pinned waits for a confirmation
  const [hot, setHot] = useState(-1); // Square under the mouse
  const [target, setTarget] = useState(-1); // Fence the hammer is on
  const [tipCell, setTipCell] = useState(-1); // Square the advice points at
  const [mine, setMine] = useState(null); // My move, shown before the server has answered
  const [floats, setFloats] = useState(NONE);
  const [settled, setSettled] = useState(0); // Counts up when the camera stands still again
  const [replay, setReplay] = useState(null); // { at, playing }
  const shownEvents = useRef(new Set());
  useFitHeight(tableRef);
  useStillTouch(tableRef);
  const [size, setSize] = useState({ w: 360, h: 520 });
  // Measured in the next frame and not to the pixel: the layout inside must never answer a measurement with another one
  useLayoutEffect(() => {
    const el = tableRef.current;
    let frame = 0;
    const measure = () => setSize((s) => (Math.abs(s.w - el.clientWidth) < 2 && Math.abs(s.h - el.clientHeight) < 2 ? s : { w: el.clientWidth, h: el.clientHeight }));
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

  const live = walls.packets.at(-1) || null;
  const order = live?.view.order || NONE;
  const orderKey = order.join();
  const nameOf = useCallback((id) => (id === me ? 'bạn' : players[id]?.name || 'người chơi'), [me, players]);
  const Name = useCallback((id) => (id === me ? 'Bạn' : players[id]?.name || 'Người chơi'), [me, players]);
  const guide = live?.view.settings.guide !== false;

  const say = useCallback((text) => setToast({ text, key: Math.random() }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  // ── What happens on the board ─────────────────────────────────
  const latest = useRef({});
  const sound = useCallback((e) => {
    const { touchUi: isTouch, me: who, hands: own } = latest.current;
    const buzz = (pattern) => isTouch && navigator.userActivation?.hasBeenActive && navigator.vibrate?.(pattern);
    if (e.t === 'move') {
      if (e.jump) playWall('jump');
      else playWall('step', { delay: 190 });
    }
    if (e.t === 'fence') {
      playWall('fence', { delay: LAND_MS - 20 });
      const hit = Object.entries(e.more).filter(([id]) => id !== e.by);
      if (hit.some(([, n]) => n >= 4)) playWall('detour', { delay: LAND_MS + 180 });
      if (e.more[who] && !own.includes(e.by)) setTimeout(() => buzz(35), LAND_MS);
    }
    if (e.t === 'smash') {
      playWall('smash');
      buzz([50, 40, 90]);
    }
  }, []);

  /** Small numbers over the pawns whose way got longer. */
  const float = useCallback((more) => {
    const scene = sceneRef.current;
    if (!scene || !latest.current.guide) return;
    const list = Object.entries(more).map(([id, n]) => ({ key: Math.random(), text: `+${n}`, color: latest.current.colors[id], ...scene.project(latest.current.view.pawns[id], 0.85) }));
    if (!list.length) return;
    setTimeout(() => setFloats((now) => [...now, ...list]), LAND_MS);
    setTimeout(() => setFloats((now) => now.filter((f) => !list.includes(f))), LAND_MS + 1500);
  }, []);

  const onEvent = useCallback((e, { hurry }) => {
    const known = shownEvents.current.delete(keyOf(e)); // My own move, already heard
    const text = wallShout(e, Name, me, guide);
    if (text) setShout({ ...text, key: Math.random() });
    if (!known && !hurry) {
      sound(e);
      if (e.t === 'fence') float(e.more);
    }
    if (e.t === 'win') {
      const won = e.winners.includes(me) || !order.includes(me);
      playWall(won && e.winners.length ? 'win' : 'lose', { delay: 260 });
    }
  }, [Name, float, guide, me, order, setShout, sound]);

  const { shown, busy } = usePlayback(
    { list: walls.packets, syncToken: walls.syncToken },
    { apply: applyWallEvent, eventMs: (e) => (shownEvents.current.has(keyOf(e)) ? 0 : wallEventMs(e)), onEvent }
  );

  useEffect(() => {
    setMine(null);
    setReplay(null);
    shownEvents.current.clear();
  }, [walls.syncToken]);

  const now = mine && shown && shown.n <= mine.from ? mine.view : shown;
  const view = useMemo(() => (replay && now ? rewind(now, replay.at) : now), [now, replay]);
  const boardSize = view?.settings.size ?? 9;

  // Where to go, once at the very beginning
  const isFresh = Boolean(shown) && shown.log.length === 0 && shown.phase === 'play' && !maze && !tip;
  useEffect(() => {
    if (!isFresh) return;
    const crown = latest.current.view?.settings.mode === 'crown';
    setShout({ big: 'XUẤT PHÁT!', text: crown ? 'Ai vào ô vương miện ở giữa trước là thắng' : hands.length > 1 ? 'Ai cũng chạy tới dải ô cùng màu với mình' : order.includes(me) ? 'Chạy tới dải ô cùng màu với bạn ở bờ bên kia' : 'Ai tới dải ô cùng màu với mình trước là thắng', kind: 'uno', key: Math.random() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFresh, walls.syncToken]);

  useEffect(() => {
    if (!live?.error) return;
    say(live.error);
    setMine(null);
    shownEvents.current.clear();
    playWall('no');
  }, [live, say]);

  // ── What I may do right now ───────────────────────────────────
  const myTurn = Boolean(view) && !busy && !replay && view === shown && view.phase === 'play' && hands.includes(view.turn) && !view.quit[view.turn] && !reviewing && !paused;
  const by = view?.turn;
  const grid = useMemo(() => (view ? gridOf(view.fences, view.settings.size) : null), [view]);
  const steps = useMemo(() => (view ? stepsLeft(view, grid) : {}), [view, grid]);
  const cells = useMemo(() => (myTurn && !maze ? pawnMoves(view, by, grid) : NONE), [myTurn, maze, view, by, grid]);
  const canFence = myTurn && view.left[by] > 0;
  const canSmash = myTurn && view.hammers[by] > 0 && view.fences.length > 0;

  const ghostId = ghost?.id ?? -1;
  const trial = useMemo(() => {
    if (ghostId < 0 || !myTurn) return null;
    const problem = fenceProblem(view, by, ghostId, grid);
    if (problem === 'taken' || problem === 'none') return { ok: false, problem, next: {} };
    setFence(grid, ghostId, 1);
    const next = stepsLeft(view, grid);
    const ways = alive(view).filter((id) => next[id] !== steps[id] && next[id] < FAR).map((id) => ({ id, cells: wayOf(view, grid, id) }));
    setFence(grid, ghostId, 0);
    return { ok: !problem, problem, next, ways };
  }, [ghostId, myTurn, view, by, grid, steps]);

  // My turn: a small bell. Everything half done is dropped when it is over.
  useEffect(() => {
    if (myTurn) {
      if (!maze) playWall('mine');
      return;
    }
    setMode(null);
    setGhost(null);
    setHot(-1);
    setTarget(-1);
    setTipCell(-1);
  }, [myTurn, by, maze]);

  // Somebody is about to arrive
  const closest = view && view.phase === 'play' && !replay && !maze ? Math.min(FAR, ...alive(view).map((id) => steps[id])) : FAR;
  const wasClose = useRef(false);
  useEffect(() => {
    wallMusic.setTension(closest <= 3 ? 1 : 0);
    const close = closest <= 2;
    if (close && !wasClose.current) playWall('alarm', { delay: 420 });
    wasClose.current = close;
  }, [closest]);
  useEffect(() => () => wallMusic.setTension(0), []);

  // ── The scene ─────────────────────────────────────────────────
  // Before the effects that fill it: after a reload the first position is already here
  const shownKey = useRef('');
  const shownAt = useRef(null); // Which move of the replay is on the board
  useLayoutEffect(() => {
    let scene;
    try {
      scene = new WallScene(canvasRef.current, { lowPower: detectTouch(), reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches });
    } catch {
      setFailed(true); // No 3D graphics on this device
      return undefined;
    }
    sceneRef.current = scene;
    shownKey.current = '';
    canvasRef.current.scene = scene; // The test scripts ask it where a square is in the picture
    return () => {
      sceneRef.current = null;
      scene.dispose();
    };
  }, []);

  const colors = useMemo(() => Object.fromEntries(order.map((id) => [id, colorOf(players[id])])), [orderKey, players]); // eslint-disable-line react-hooks/exhaustive-deps
  const colorKey = Object.values(colors).join();
  const home = order.includes(me) ? me : order[0];
  const side = live?.view.sides[home] ?? 0;

  // Free part of the picture: the stage between names and buttons
  const wide = size.w > size.h * 1.12;
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    const table = tableRef.current?.getBoundingClientRect();
    const stage = stageRef.current?.getBoundingClientRect();
    if (!scene || !table || !stage) return undefined;
    const edge = tableRef.current.clientLeft;
    scene.resize(size.w, size.h, {
      left: stage.left - table.left - edge, top: stage.top - table.top - edge,
      right: table.right - stage.right - edge, bottom: table.bottom - stage.bottom - edge,
    });
    const frame = requestAnimationFrame(() => setSettled((n) => n + 1));
    return () => cancelAnimationFrame(frame);
  }, [size, wide, order.length, reviewing, Boolean(view)]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !view) return;
    const key = `${walls.syncToken}|${orderKey}|${colorKey}|${view.settings.size}|${view.settings.mode}`;
    if (key !== shownKey.current) {
      shownKey.current = key;
      scene.setMatch(view, { colors, avatars: Object.fromEntries(order.map((id) => [id, sanitizeAvatar(players[id]?.avatar).id])), side });
      scene.setView({ side, top });
    } else {
      const jumped = replay ? shownAt.current === null || replay.at !== shownAt.current + 1 : shownAt.current !== null;
      scene.show(view, { instant: jumped });
    }
    shownAt.current = replay ? replay.at : null;
    if (view.phase === 'over' && !replay && !busy) scene.celebrate(view.winners || NONE);
    else scene.celebrate(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, busy, walls.syncToken, orderKey, colorKey, side]);

  useEffect(() => {
    sceneRef.current?.setView({ side, top });
    const id = setTimeout(() => setSettled((n) => n + 1), 950);
    return () => clearTimeout(id);
  }, [side, top]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !view) return;
    scene.setActive(view.phase === 'play' && !maze ? view.turn : null);
  }, [view, maze]);

  useEffect(() => {
    sceneRef.current?.setMarks(mode || (ghost?.pinned ?? false) ? NONE : cells, colors[by], hot >= 0 ? hot : tipCell);
  }, [cells, colors, by, hot, tipCell, mode, ghost]);

  useEffect(() => {
    sceneRef.current?.setTargets(mode === 'smash' ? view?.fences.map((f) => f.id) : null, target);
  }, [mode, target, view]);

  useEffect(() => {
    sceneRef.current?.setGhost(trial ? { id: ghostId, ok: trial.ok } : null);
  }, [trial, ghostId]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !view) return;
    let ways = NONE;
    if (guide && trial?.ways) ways = trial.ways.map((w) => ({ cells: w.cells, color: colors[w.id] }));
    else if (guide && myTurn && mode !== 'smash') ways = [{ cells: wayOf(view, grid, maze ? order[0] : by), color: colors[by] }];
    scene.setWays(ways);
  }, [guide, trial, myTurn, view, grid, by, colors, mode, maze, order]);

  // ── My moves ──────────────────────────────────────────────────
  const act = useCallback((action) => {
    const { view: v, myTurn: may } = latest.current;
    if (!may) return;
    const next = structuredClone(v);
    const { ok, error, events } = actWall(next, v.turn, action);
    if (!ok) {
      say(error);
      playWall('no');
      return;
    }
    setMode(null);
    setGhost(null);
    setHot(-1);
    setTarget(-1);
    setTipCell(-1);
    setToast(null); // What was wrong a moment ago is settled
    if (!maze) {
      setMine({ from: v.n, view: next });
      shownEvents.current.add(keyOf(events[0]));
    }
    sound(events[0]);
    if (events[0].t === 'fence') float(events[0].more);
    onAction(action);
  }, [float, maze, onAction, say, sound]);

  const placeGhost = useCallback(() => {
    const { ghost: g, trial: t, nameOf: name, me: who } = latest.current;
    if (!g || !t) return;
    if (t.ok) act({ t: 'fence', id: g.id });
    else {
      say(problemText(t.problem, name, who));
      playWall('no');
    }
  }, [act, say]);

  const aimFence = useCallback((id, pinned) => {
    const before = latest.current.ghost;
    if (before?.id === id && before.pinned === pinned) return;
    if (before && before.id !== id) playWall('slide');
    setGhost({ id, pinned });
  }, []);

  const turnGhost = useCallback(() => {
    const { ghost: g, boardSize: n } = latest.current;
    if (!g) return;
    playWall('turn');
    setGhost({ ...g, id: turned(g.id, n), held: true, fixed: false });
  }, []);

  /** The button: a fence right in front of whoever is closest, ready to be dragged. */
  const startFence = useCallback(() => {
    const { view: v, grid: g, by: who, steps: left, mode: m, maze: isMaze } = latest.current;
    if (m === 'fence') {
      setMode(null);
      setGhost(null);
      return;
    }
    const foes = isMaze ? v.order : alive(v).filter((id) => id !== who && (!v.teams || v.teams[id] !== v.teams[who]));
    const foe = foes.reduce((a, b) => (left[b] < left[a] ? b : a));
    const [a, b] = wayOf(v, g, foe);
    const n = v.settings.size;
    const pos = { row: (rowOf(a, n) + rowOf(b, n)) / 2, col: (colOf(a, n) + colOf(b, n)) / 2 };
    const vertical = rowOf(a, n) === rowOf(b, n);
    playWall('turn');
    setTarget(-1);
    setMode('fence');
    setGhost({ id: fenceNear({ row: pos.row + (vertical ? 0.2 : 0), col: pos.col + (vertical ? 0 : 0.2) }, n, g, vertical), pinned: true });
  }, []);

  const startSmash = useCallback(() => {
    setGhost(null);
    setTarget(-1);
    setMode((m) => (m === 'smash' ? null : 'smash'));
    playWall('turn');
  }, []);

  const cancel = useCallback(() => {
    setMode(null);
    setGhost(null);
    setTarget(-1);
  }, []);

  const flipTop = useCallback(() => setTop((v) => !v), []);
  useEffect(() => {
    try {
      localStorage.setItem('chan_tuong_top', top ? '1' : '0');
    } catch {
      // ignore
    }
  }, [top]);

  useEffect(() => {
    if (!advice || !latest.current.myTurn) return;
    if (advice.text) say(advice.text);
    else if (advice.to !== undefined) {
      cancel();
      setTipCell(advice.to);
      say('Thử đi vào ô đang sáng to');
    } else if (advice.smash !== undefined) {
      setGhost(null);
      setMode('smash');
      setTarget(advice.smash);
      say('Thử phá hàng rào này');
    } else {
      setMode('fence');
      setGhost({ id: advice.id, pinned: true, fixed: true }); // Stays there until it is touched
      say('Thử cắm rào ở đây');
    }
  }, [advice, cancel, say]);

  latest.current = { view, grid, steps, myTurn, by, cells, mode, ghost, trial, target, canFence, canSmash, boardSize, side, touchUi, guide, colors, nameOf, me, hands, maze };

  // ── Pointer ───────────────────────────────────────────────────
  const drag = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const place = (e) => {
      const box = canvas.getBoundingClientRect();
      return sceneRef.current?.pick(e.clientX - box.left, e.clientY - box.top) || null;
    };
    /** What is under this place: { cell } to walk to, { fence }, { target } for the hammer, or null outside the board. */
    const under = (pos, { vertical = null, sloppy = false } = {}) => {
      const s = latest.current;
      const n = s.boardSize;
      if (!pos || pos.row < -1 || pos.col < -1 || pos.row > n || pos.col > n) return null;
      if (s.mode === 'smash') {
        let best = null;
        for (const f of s.view.fences) {
          const { r, c, vertical: v } = fenceAt(f.id, n);
          const [dr, dc] = [Math.abs(pos.row - r - 0.5), Math.abs(pos.col - c - 0.5)];
          const d = v ? Math.hypot(dc, Math.max(0, dr - 0.9)) : Math.hypot(dr, Math.max(0, dc - 0.9));
          if (d < 0.55 && (!best || d < best.d)) best = { target: f.id, d };
        }
        return best;
      }
      const row = Math.round(pos.row);
      const col = Math.round(pos.col);
      if (s.mode !== 'fence' && row >= 0 && col >= 0 && row < n && col < n) {
        const cell = row * n + col;
        const inner = 0.5 - Math.max(Math.abs(pos.row - row), Math.abs(pos.col - col));
        if (s.cells.includes(cell) && inner > (sloppy ? 0.1 : 0.17)) return { cell };
      }
      if (!s.canFence) return null;
      const g = s.ghost;
      const before = g ? fenceAt(g.id, n) : null;
      return { fence: fenceNear(pos, n, s.grid, vertical, before?.vertical ?? null) };
    };

    const hover = (e) => {
      const s = latest.current;
      if (!s.myTurn || s.ghost?.fixed || (s.ghost?.pinned && s.mode !== 'fence')) return;
      const pos = place(e);
      let hit = under(pos);
      // Turned by hand: stays so until the pointer goes to another crossing
      if (hit?.fence !== undefined && s.ghost?.held) {
        const was = fenceAt(s.ghost.id, s.boardSize);
        const next = fenceAt(hit.fence, s.boardSize);
        if (Math.abs(was.r - next.r) + Math.abs(was.c - next.c) < 1 || s.mode === 'fence') hit = under(pos, { vertical: was.vertical });
      }
      setHot(hit?.cell ?? -1);
      setTarget(hit?.target ?? -1);
      if (hit?.fence !== undefined) {
        if (hit.fence !== s.ghost?.id) {
          if (s.ghost) playWall('slide');
          setGhost({ id: hit.fence, pinned: false, held: s.mode === 'fence' && s.ghost?.held });
        } else if (s.ghost.pinned) setGhost({ ...s.ghost, pinned: false });
      } else if (s.ghost && s.mode !== 'fence') setGhost(null);
      canvas.style.cursor = hit ? 'pointer' : 'default';
    };

    const down = (e) => {
      if (e.pointerType === 'mouse') {
        setTouchUi(false);
        if (e.button === 0) {
          hover(e);
          drag.current = { mouse: true, x: e.clientX, y: e.clientY };
        }
        return;
      }
      setTouchUi(true);
      if (drag.current || !latest.current.myTurn) return; // Only the first finger
      const s = latest.current;
      const pos = place(e);
      if (!pos) return;
      canvas.setPointerCapture(e.pointerId);
      let off = null;
      if (s.ghost) {
        const { r, c } = fenceAt(s.ghost.id, s.boardSize);
        off = { row: r + 0.5 - pos.row, col: c + 0.5 - pos.col };
        if (Math.hypot(off.row, off.col) > 1.6) off = null; // Far away from the fence: it comes to the finger
      }
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, pos, off, moved: false };
    };

    const move = (e) => {
      if (e.pointerType === 'mouse') {
        hover(e);
        return;
      }
      const d = drag.current;
      const s = latest.current;
      if (!d || d.id !== e.pointerId || !s.myTurn) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9) return;
      const pos = place(e);
      if (!pos) return;
      if (s.mode === 'smash') {
        d.moved = true;
        const hit = under(pos);
        if (hit) setTarget(hit.target);
        return;
      }
      if (!s.canFence) return;
      if (!d.moved) {
        d.moved = true;
        // Above the finger, where it can be seen
        if (!d.off) d.off = [{ row: -1, col: 0 }, { row: 0, col: 1 }, { row: 1, col: 0 }, { row: 0, col: -1 }][s.side];
      }
      const n = s.boardSize;
      const vertical = s.ghost ? fenceAt(s.ghost.id, n).vertical : null;
      aimFence(fenceNear({ row: pos.row + d.off.row, col: pos.col + d.off.col }, n, s.grid, vertical), true);
      setMode('fence');
    };

    const up = (e) => {
      const d = drag.current;
      if (!d || (!d.mouse && d.id !== e.pointerId)) return;
      drag.current = null;
      const s = latest.current;
      if (!s.myTurn || e.type !== 'pointerup') return;
      if (d.mouse) {
        if (e.button !== 0) return;
        if (s.ghost?.fixed) {
          // The advice: a click on it places it, a click elsewhere takes it along again
          const at = under(place(e), { vertical: fenceAt(s.ghost.id, s.boardSize).vertical });
          if (at?.fence === s.ghost.id) placeGhost();
          else setGhost({ ...s.ghost, fixed: false });
          return;
        }
        const hit = under(place(e));
        if (hit?.cell !== undefined) act({ t: 'move', to: hit.cell });
        else if (hit?.target !== undefined) act({ t: 'smash', id: hit.target });
        else if (s.ghost && hit) placeGhost();
        return;
      }
      if (d.moved) return;
      const hit = under(d.pos, { sloppy: true });
      if (hit?.cell !== undefined && !s.ghost) act({ t: 'move', to: hit.cell });
      else if (hit?.target !== undefined) setTarget(hit.target);
      else if (hit?.cell !== undefined) act({ t: 'move', to: hit.cell });
      else if (hit?.fence !== undefined) {
        setMode('fence');
        if (s.ghost && hit.fence === s.ghost.id) turnGhost(); // Tapped again: turn it
        else aimFence(hit.fence, true);
      }
    };
    const leave = (e) => {
      if (e.pointerType !== 'mouse') return;
      setHot(-1);
      setTarget(-1);
      if (latest.current.mode !== 'fence') setGhost((g) => (g?.pinned ? g : null));
    };
    const menu = (e) => {
      e.preventDefault(); // Right click turns; a long press on a phone does nothing
      if (e.pointerType !== 'touch' && latest.current.ghost && !drag.current) turnGhost();
    };
    const wheel = (e) => {
      if (!latest.current.ghost) return;
      e.preventDefault();
      const t = performance.now();
      if (t - (wheel.at || 0) < 220) return;
      wheel.at = t;
      turnGhost();
    };
    const drop = () => {
      drag.current = null;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('contextmenu', menu);
    canvas.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('blur', drop);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('lostpointercapture', up);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('contextmenu', menu);
      canvas.removeEventListener('wheel', wheel);
      window.removeEventListener('blur', drop);
    };
  }, [act, aimFence, placeGhost, turnGhost]);

  // ── Keyboard ──────────────────────────────────────────────────
  useEffect(() => {
    const ARROWS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
    let bent = null; // Waiting for the second key of a sideways jump
    const onKey = (e) => {
      if (isUiFocused() || pressesButton(e) || e.ctrlKey || e.metaKey || e.altKey || document.activeElement?.type === 'range') return;
      const s = latest.current;
      if (e.code === 'KeyV' && !e.repeat) {
        flipTop();
        return;
      }
      if (!s.myTurn) return;
      const n = s.boardSize;
      const arrow = ARROWS[e.code];
      if (arrow !== undefined) {
        const dir = (arrow + s.side) % 4;
        const [dr, dc] = [[-1, 0], [0, 1], [1, 0], [0, -1]][dir];
        if (s.mode === 'fence' && s.ghost) {
          const { r, c, vertical } = fenceAt(s.ghost.id, n);
          const [rr, cc] = [Math.max(0, Math.min(n - 2, r + dr)), Math.max(0, Math.min(n - 2, c + dc))];
          aimFence(fenceId(rr, cc, vertical, n), true);
        } else if (s.mode === 'smash') {
          const at = s.target >= 0 ? fenceAt(s.target, n) : { r: (n - 1) / 2, c: (n - 1) / 2 };
          const others = s.view.fences.filter((f) => f.id !== s.target).map((f) => {
            const p = fenceAt(f.id, n);
            const ahead = (p.r - at.r) * dr + (p.c - at.c) * dc;
            return { id: f.id, d: ahead > 0 ? ahead + 2 * Math.abs((p.r - at.r) * dc + (p.c - at.c) * dr) : 99 + Math.abs(p.r - at.r) + Math.abs(p.c - at.c) };
          });
          if (others.length) setTarget(others.sort((a, b) => a.d - b.d)[0].id);
        } else if (!e.repeat) {
          const here = s.view.pawns[s.by];
          const [r, c] = [rowOf(here, n), colOf(here, n)];
          const goes = (rr, cc) => rr >= 0 && cc >= 0 && rr < n && cc < n && s.cells.includes(rr * n + cc);
          if (bent && bent.dir !== dir && goes(r + bent.dr + dr, c + bent.dc + dc)) act({ t: 'move', to: (r + bent.dr + dr) * n + c + bent.dc + dc });
          else if (goes(r + dr, c + dc)) act({ t: 'move', to: (r + dr) * n + c + dc });
          else if (goes(r + 2 * dr, c + 2 * dc)) act({ t: 'move', to: (r + 2 * dr) * n + c + 2 * dc });
          else if (goes(r + dr + dc, c + dc + dr) || goes(r + dr - dc, c + dc - dr)) {
            bent = { dir, dr, dc };
            say('Nhảy xéo: bấm thêm một phím sang hai bên');
            e.preventDefault();
            return;
          } else playWall('no');
          bent = null;
        }
      } else if (e.code === 'KeyF' && !e.repeat && s.canFence) startFence();
      else if (e.code === 'KeyH' && !e.repeat && s.canSmash) startSmash();
      else if ((e.code === 'KeyR' || e.code === 'Space') && !e.repeat && s.ghost) turnGhost();
      else if (e.code === 'Enter' && !e.repeat && s.mode === 'smash' && s.target >= 0) act({ t: 'smash', id: s.target });
      else if (e.code === 'Enter' && !e.repeat && s.ghost) placeGhost();
      else if (e.code === 'Escape' && (s.mode || s.ghost)) cancel();
      else return;
      e.preventDefault();
      document.activeElement?.blur?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act, aimFence, cancel, flipTop, placeGhost, say, startFence, startSmash, turnGhost]);

  // ── Watching again ────────────────────────────────────────────
  const end = now?.log.length ?? 0;
  const mayReplay = reviewing && now?.phase === 'over' && end > 0;
  useEffect(() => {
    if (!mayReplay) setReplay(null);
  }, [mayReplay]);
  const goTo = useCallback((at) => setReplay({ at: Math.max(0, Math.min(end, at)), playing: false }), [end]);
  const replayAt = replay?.at ?? end;
  const playReplay = () => setReplay(replay?.playing ? { ...replay, playing: false } : { at: replayAt >= end ? 0 : replayAt, playing: true });
  useEffect(() => {
    if (!replay?.playing) return undefined;
    if (replay.at >= end) {
      setReplay({ at: end, playing: false });
      return undefined;
    }
    const id = setTimeout(() => {
      const [, kind] = now.log[replay.at];
      playWall(['step', 'fence', 'smash'][kind] || 'slide', { delay: kind === 1 ? LAND_MS : 160 });
      setReplay({ at: replay.at + 1, playing: true });
    }, REPLAY_MS);
    return () => clearTimeout(id);
  }, [replay, end, now]);

  // The solved maze is walked by its animal; the screen around asks for it
  if (runRef) {
    runRef.current = (id, way, onStep) => {
      setMode(null);
      setGhost(null);
      return sceneRef.current?.run(id, way, 175, (i) => {
        playWall('step', { delay: 110, speed: 1 + Math.min(i, 24) * 0.02 });
        onStep?.(i);
      });
    };
  }

  // ── Picture ───────────────────────────────────────────────────
  const clock = useMemo(() => (live?.deadline ? { deadline: live.deadline, turnMs: live.turnMs || 45_000 } : NO_CLOCK), [live]);
  const tick = useCallback(() => playWall('turn'), []);
  const upstairs = order.filter((id) => id !== home);
  // Clockwise from my left, so names stand on the side where their pawns came from
  upstairs.sort((a, b) => ((live.view.sides[a] - side + 4) % 4) - ((live.view.sides[b] - side + 4) % 4));
  const panel = (id) => (
    <PlayerPanel
      key={id}
      id={id}
      view={view}
      player={players[id]}
      isMe={id === me}
      steps={guide || view.phase === 'over' ? steps[id] ?? null : null}
      next={guide ? trial?.next?.[id] : undefined}
      clock={clock}
      away={awayIds.includes(id)}
      said={talk[id]}
      below={id !== home || wide}
      tick={hands.includes(id) ? tick : undefined}
      showHammer={view.settings.hammer}
    />
  );

  const tags = useMemo(() => {
    const scene = sceneRef.current;
    if (!scene || !guide || !trial || !view || busy) return NONE;
    return Object.keys(trial.next).filter((id) => trial.next[id] < FAR && trial.next[id] !== steps[id]).map((id) => ({ id, n: trial.next[id] - steps[id], ...scene.project(view.pawns[id], 0.85) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trial, guide, view, steps, settled, busy]);

  let hint = tip;
  if (toast) hint = toast.text;
  else if (!tip && view && !replay) {
    if (view.phase === 'over') hint = '';
    else if (!myTurn) hint = mine || busy ? '' : `Lượt của ${Name(view.turn)}`;
    else if (trial && !trial.ok) hint = problemText(trial.problem, nameOf, me);
    else if (mode === 'smash') hint = target >= 0 ? 'Phá hàng rào này?' : 'Chọn hàng rào muốn phá';
    else if (ghost?.pinned) hint = touchUi ? 'Kéo để dời, bấm Xoay để đổi chiều' : 'Phím mũi tên để dời, R để xoay, Enter để cắm';
    else if (ghost) hint = 'Bấm để cắm, chuột phải để xoay';
    else {
      const who = hands.length > 1 ? `${Name(by)}: ` : '';
      hint = who + (canFence ? (touchUi ? 'Chạm ô sáng để đi, chạm khe gạch để cắm rào' : 'Bấm ô sáng để đi, rê vào khe gạch để cắm rào') : 'Hết rào rồi, chạm ô sáng để đi');
    }
  }
  const showConfirm = myTurn && ((mode === 'fence' && ghost) || (ghost?.pinned ?? false));

  return (
    <div ref={tableRef} className={styles.table} data-bleed data-wide={wide || undefined} data-low={size.h < 380 || undefined} data-many={order.length > 2 || undefined}>
      <canvas ref={canvasRef} className={styles.canvas} aria-label="Bàn cờ chặn tường" />
      {failed && <p className={styles.failed}>Máy này không mở được hình 3D. Bạn thử bật tăng tốc phần cứng trong cài đặt trình duyệt hoặc đổi trình duyệt khác nha.</p>}
      {!view && !failed && <p className={styles.failed}>Đang lát sân gạch...</p>}

      <div className={styles.others}>{view && !maze && upstairs.map(panel)}</div>
      <div ref={stageRef} className={styles.stage} />
      <div className={styles.own}>
        {view && (mayReplay ? <Replay at={replayAt} end={end} playing={Boolean(replay?.playing)} onGo={goTo} onPlay={playReplay} /> : !maze && home && panel(home))}
      </div>

      {view && (
        <div className={styles.bar} data-empty={(reviewing && !tools) || undefined}>
          <span key={toast?.key} className={styles.hint} data-mine={(myTurn && !toast) || undefined} data-bad={Boolean(toast) || (trial && !trial.ok) || undefined} role="status">{hint}</span>
          <span className={styles.tools} data-tight={(!wide && size.w < 480 && Boolean(tools) && view.settings.hammer) || undefined}>
            {emotes}
            <ViewButton top={top} onClick={flipTop} />
            {(wide || !(showConfirm || mode === 'smash')) && tools}
            {showConfirm ? (
              <>
                <button type="button" className={styles.round} onClick={cancel} aria-label="Thôi, không cắm" title="Thôi (Esc)"><CrossIcon /></button>
                <button type="button" className={styles.side} onClick={turnGhost} title="Xoay (phím R)"><TurnIcon /><span>Xoay</span></button>
                <button type="button" className={styles.main} data-ok={trial?.ok || undefined} disabled={!trial?.ok} onClick={placeGhost}><CheckIcon />Cắm rào</button>
              </>
            ) : mode === 'smash' ? (
              <>
                <button type="button" className={styles.round} onClick={cancel} aria-label="Thôi, không phá" title="Thôi (Esc)"><CrossIcon /></button>
                <button type="button" className={styles.main} disabled={target < 0} onClick={() => act({ t: 'smash', id: target })}><HammerIcon />Phá rào</button>
              </>
            ) : view.phase === 'play' && hands.some((id) => order.includes(id) && !view.quit[id]) && (
              <>
                {view.settings.hammer && (
                  <button type="button" className={styles.side} disabled={!canSmash} onClick={startSmash} title="Phá một hàng rào (phím H)"><HammerIcon /><span>Búa</span></button>
                )}
                <button type="button" className={styles.main} disabled={!canFence} onClick={startFence} title="Cắm một hàng rào (phím F)">
                  <FenceIcon />Cắm rào<b className="tabular-nums">{view.left[hands.includes(view.turn) ? view.turn : hands[0]]}</b>
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {tags.map((t) => <span key={t.id} className={styles.tag} data-up={t.n > 0 || undefined} style={{ left: t.x, top: t.y, '--seat': colors[t.id] }}>{t.n > 0 ? `+${t.n}` : t.n}</span>)}
      {floats.map((f) => <span key={f.key} className={styles.float} style={{ left: f.x, top: f.y, '--seat': f.color }} aria-hidden="true">{f.text}</span>)}
      <Shout shout={shout} low={size.h < 380} />
      {children}
    </div>
  );
}
