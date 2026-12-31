import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EVENTS } from '../constants';
import {
  AIM_UNIT,
  PLACE_UNIT,
  POWER_UNIT,
  PoolSim,
  SPIN_UNIT,
  STEP_S,
  packShot,
  tableOf,
} from '../../shared/poolPhysics.js';
import { POOL_MODE_INFO, canPlaceCue, legalTargets, placeCue } from '../../shared/poolRules.js';
import { useStillTouch } from '../hooks/useStillTouch';
import { socket } from '../socket';
import { PoolScene } from '../three/poolScene';
import { defaultAim, guideReach, traceShot } from '../utils/poolGuide';
import { CAROM_COLORS, IVORY } from '../utils/poolLook';
import { fingerLift, pullTravel, tapAim } from '../utils/poolTouch';
import { describeNotice, describeResult, turnHint } from '../utils/poolText';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { detectTouch } from '../utils/touch';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import { CushionCount, PoolHud, PoolTray, SpinPicker } from './PoolParts';
import styles from './PoolScreen.module.css';

const MIN_ARENA_H = 170;
const PAGE_GAP = 17;
const TABLE_SHAPE = 1.8; // Length : width, wood included
const STRIKE_MS = 95; // The cue swings forward before the ball moves
const PULL_M = 0.24; // How far the cue is drawn back at full power
const GUIDE_POWER = 0.42; // Used for the aiming line until the power bar is pulled
const MIN_POWER = 0.03;
const CANCEL_PX = 110; // This far beside the power bar the shot is called off; a thumb drifts less than that
const AIM_EVERY_MS = 100;
const DEG = Math.PI / 180;

const rotate = ({ dx, dy }, a) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = dx * c - dy * s;
  const y = dx * s + dy * c;
  const len = Math.hypot(x, y);
  return { dx: x / len, dy: y / len };
};

function savedView() {
  try {
    return localStorage.getItem('poolView') === '3d' ? '3d' : '2d';
  } catch {
    return '2d';
  }
}

export default function PoolScreen({
  roomId,
  pool,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onAim,
  onShoot,
  onChat,
  onForfeit,
  onLeave,
}) {
  const wrapRef = useRef(null);
  const arenaRef = useRef(null);
  const tableRef = useRef(null);
  const ringRef = useRef(null);
  const powerRef = useRef(null);
  const wheelRef = useRef(null);
  const cushionRef = useRef(null);

  const [shown, setShown] = useState(null); // { view, phase, turnStartedAt, turnMs }: what the players see right now
  const [toast, setToast] = useState(null);
  const [spin, setSpin] = useState([0, 0]);
  const [spinOpen, setSpinOpen] = useState(false);
  const [viewMode, setViewMode] = useState(savedView);
  const [touchUi] = useState(detectTouch);

  // Everything the frame loop and the listeners share; React only hears about whole turns
  const g = useRef(null);
  if (!g.current) {
    g.current = {
      scene: null,
      mode: null,
      shown: null,
      play: null, // Shot being animated
      aim: { dx: 1, dy: 0 },
      aimed: false, // The player has chosen a direction, so stop suggesting one
      tuned: false, // ...and has turned it by hand on a touch screen: a stray tap must not undo that
      power: 0,
      place: null, // Cue ball while it is in hand
      placing: false, // 3D: look at the whole table until the cue ball lies where the player wants it
      remote: null, // Aim of the player whose turn it is
      drag: null,
      keys: new Set(),
      wheel: 0,
      guideDirty: true,
      sentAim: '',
      sentAt: 0,
      tick: 0,
    };
  }
  const latest = useRef({});
  const powerDrag = useRef(null); // Finger on the power bar
  const wheelDrag = useRef(null); // Finger on the fine wheel
  useStillTouch(wrapRef);
  useStillTouch(arenaRef);
  latest.current = { onAim, onShoot, players, spin, viewMode };

  const view = shown?.view || null;
  const myTurn = Boolean(view && shown.phase === 'aiming' && view.turn === socketId && !view.winners);
  const iQuit = Boolean(view?.quit?.[socketId]);

  const say = useCallback((message) => {
    if (message) setToast({ ...message, id: Math.random() });
  }, []);

  // ── Helpers around the current turn ────────────────────────────
  const isMyShot = useCallback(() => {
    const { shown: s, play } = g.current;
    return Boolean(s && !play && s.phase === 'aiming' && s.view.turn === socketId && !s.view.winners);
  }, [socketId]);

  /** Balls as they lie now, with the cue ball where the player holds it. */
  const layout = useCallback(() => {
    const { shown: s, place, remote } = g.current;
    const at = place || remote?.place;
    if (!at) return s.view.balls;
    return s.view.balls.map((b) => (b.id === s.view.cueId ? { ...b, ...at } : b));
  }, []);

  const setPower = useCallback((p) => {
    const c = g.current;
    c.power = Math.max(0, Math.min(1, p));
    c.guideDirty = true;
    const bar = powerRef.current;
    if (!bar) return;
    bar.style.setProperty('--power', c.power.toFixed(3));
    bar.setAttribute('aria-valuenow', Math.round(c.power * 100));
    bar.dataset.pull = powerDrag.current ? (c.power >= MIN_POWER ? 'shoot' : 'cancel') : '';
  }, []);

  /** Whatever the fingers were holding, they hold it no longer. */
  const letGo = useCallback(() => {
    const c = g.current;
    c.drag = null;
    powerDrag.current = null;
    wheelDrag.current = null;
    c.guideDirty = true;
    setPower(0);
  }, [setPower]);

  const turnAim = useCallback((angle) => {
    const c = g.current;
    if (!isMyShot() || !angle) return;
    c.aim = rotate(c.aim, angle);
    c.aimed = true;
    c.guideDirty = true;
  }, [isMyShot]);

  const setPlace = useCallback((x, y, options) => {
    const c = g.current;
    const { view: v } = c.shown;
    c.place = placeCue(v, x, y, options);
    c.guideDirty = true;
    if (!c.aimed) c.aim = defaultAim(layout(), v.cueId, legalTargets(v));
  }, [layout]);

  // ── Showing server messages ────────────────────────────────────
  const settle = useCallback((packet, { hard = false } = {}) => {
    const c = g.current;
    const { view: v } = packet;
    const before = c.shown;
    c.play = null;
    c.shown = { view: v, phase: packet.phase, turnStartedAt: packet.turnStartedAt, turnMs: packet.turnMs };
    // The same turn again (somebody left meanwhile): keep what the player has set up
    const same = !hard && before?.phase === 'aiming' && packet.phase === 'aiming' && before.view.shotNo === v.shotNo && before.view.turn === v.turn;
    if (!same) {
      c.remote = null;
      c.place = null;
      c.aimed = false;
      c.tuned = false;
      c.sentAim = '';
      c.aim = defaultAim(v.balls, v.cueId, legalTargets(v));
      letGo();
      setSpin([0, 0]);
      setSpinOpen(false);
      if (arenaRef.current) delete arenaRef.current.dataset.busy;
      // Only for the player at the table: everybody else sees the spot that player sends
      if (packet.phase === 'aiming' && v.ballInHand && v.turn === socketId) {
        const cue = v.balls.find((b) => b.id === v.cueId);
        c.place = placeCue(v, cue.x, cue.y, { free: true }); // It may have stopped touching a cushion or a ball
      }
      c.placing = Boolean(c.place);
      c.scene.setBalls(v.balls, { fresh: hard || !before || before.view.rack !== v.rack });
    }
    c.guideDirty = true;
    setShown(c.shown);
    if (!same && packet.phase === 'aiming' && v.turn === socketId && !v.winners && before) sfx.playPoolTurn();
  }, [letGo, socketId]);

  const startPlay = useCallback((shot, packet, elapsedMs = 0) => {
    const c = g.current;
    const table = tableOf(c.mode);
    const sim = new PoolSim(table, shot.before);
    sim.strike(shot.input, shot.cueId);
    const len = Math.hypot(shot.input.a, shot.input.b);
    c.play = {
      sim,
      n: shot.n,
      input: shot.input,
      cueId: shot.cueId,
      packet, // Null while my own shot is on its way to the server
      after: null,
      startedAt: performance.now() + (elapsedMs > 0 ? -elapsedMs : STRIKE_MS),
      seen: 1, // The strike itself has its own sound
      steps: 0,
      struck: elapsedMs > 0,
      cushions: 0,
      touched: new Set(),
      from: shot.before.find((b) => b.id === shot.cueId),
      dir: { dx: shot.input.a / len, dy: shot.input.b / len },
    };
    c.scene.setBalls(shot.before);
    c.scene.beginGuide();
    c.scene.endGuide();
    c.remote = null;
    letGo(); // The bar is empty again while the balls roll
    setSpinOpen(false);
    if (cushionRef.current) cushionRef.current.textContent = '0';
    if (c.shown) {
      c.shown = { ...c.shown, phase: 'rolling' };
      setShown(c.shown);
    }
  }, [letGo]);

  const endPlay = useCallback(() => {
    const c = g.current;
    const { packet, after } = c.play;
    const { result } = packet.shot;
    c.play = null;
    c.shown = { view: packet.view, phase: packet.view.winners ? 'game_over' : 'rolling', turnStartedAt: 0, turnMs: packet.turnMs };
    setPower(0);
    // A won rack stays on the table until the next one starts; otherwise respotted balls come back now
    if (!result.rackEnd) c.scene.setBalls(packet.view.balls);
    setShown(c.shown);
    say(describeResult(result, packet.view, socketId, latest.current.players));
    if (result.rackEnd && !result.rackEnd.over) (result.rackEnd.winners.includes(socketId) ? sfx.playWin() : sfx.playLose());
    else if (result.foul) sfx.playBuzzer();
    else if (result.points && result.by === socketId) sfx.playBombPickup();
    if (after) settle(after);
  }, [say, setPower, settle, socketId]);

  // ── The 3D table and its frame loop ────────────────────────────
  const mode = pool.packet?.view.mode || null;
  useLayoutEffect(() => { // Before the effect that puts the balls on it
    if (!mode) return undefined;
    const c = g.current;
    const wrap = wrapRef.current;
    const arena = arenaRef.current;
    const holder = tableRef.current;
    const scene = new PoolScene(holder, {
      mode,
      lowPower: detectTouch(),
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
    });
    c.scene = scene;
    c.mode = mode;

    let arenaH = 0;
    // The table gets whatever height the plates and cards leave free, so nothing scrolls
    const fitPage = () => {
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      const others = wrap.offsetHeight - arena.offsetHeight;
      const next = Math.max(MIN_ARENA_H, Math.floor(window.innerHeight - top - others - pageGap(wrap, PAGE_GAP)));
      // An upright table gets wider when the tools move below it, if there is height to spare
      const tools = window.innerHeight > window.innerWidth && next - 62 > (wrap.clientWidth - 96) * TABLE_SHAPE ? 'bottom' : 'side';
      if (arena.dataset.tools !== tools) arena.dataset.tools = tools;
      if (Math.abs(next - arenaH) < 2) return;
      arenaH = next;
      wrap.style.setProperty('--arena-h', `${next}px`);
    };
    let drawn = '';
    const fit = () => {
      fitPage();
      const size = `${holder.clientWidth}x${holder.clientHeight}@${window.devicePixelRatio}`;
      if (size === drawn) return;
      drawn = size;
      scene.resize(holder.clientWidth, holder.clientHeight);
    };
    fit();
    let fitting = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(fitting);
      fitting = requestAnimationFrame(fit);
    });
    observer.observe(holder);
    observer.observe(wrap);
    window.addEventListener('resize', fit);

    const runPlay = (now) => {
      const p = c.play;
      const t = (now - p.startedAt) / 1000;
      const spinAt = [p.input.s / SPIN_UNIT, p.input.t / SPIN_UNIT];
      if (t < 0) {
        const k = 1 + (t * 1000) / STRIKE_MS; // 0..1 while the cue swings forward
        const pull = 0.02 + (p.input.p / POWER_UNIT) * PULL_M;
        scene.setCue({ ...p.from, ...p.dir, gap: pull * (1 - k * k), spin: spinAt });
        return;
      }
      if (!p.struck) {
        p.struck = true;
        sfx.playPoolStrike(p.input.p / POWER_UNIT);
        if (touchUi) navigator.vibrate?.(14);
      }
      // Follow through, then take the cue away
      if (t < 0.32) scene.setCue({ ...p.from, ...p.dir, spin: spinAt, gap: t < 0.09 ? -0.05 * (t / 0.09) - 0.03 : -0.08 + (t - 0.09) * 1.1 });
      else scene.hideCue();

      const target = Math.floor(t / STEP_S);
      const late = target - p.steps > 200; // Catching up after a reconnect: no noise for old hits
      while (p.steps < target && !p.sim.done) {
        p.sim.step();
        p.steps += 1;
        scene.spin(p.sim, STEP_S);
      }
      const { events } = p.sim;
      let loudest = 0;
      let cushion = 0;
      for (; p.seen < events.length; p.seen++) {
        const e = events[p.seen];
        if (e.type === 'hit') {
          loudest = Math.max(loudest, e.v);
          if (e.a === p.cueId || e.b === p.cueId) p.touched.add(e.a === p.cueId ? e.b : e.a);
        } else if (e.type === 'cushion') {
          cushion = Math.max(cushion, e.v);
          if (e.a === p.cueId && p.touched.size < 2) {
            p.cushions += 1;
            if (cushionRef.current) cushionRef.current.textContent = String(p.cushions);
          }
        } else if (e.type === 'pocket') {
          scene.drop(e.a, p.sim, e.pocket);
          if (!late) sfx.playPoolPocket();
        }
      }
      if (!late && loudest > 0.05) sfx.playPoolHit(loudest);
      if (!late && cushion > 0.25) sfx.playPoolCushion(cushion);
      scene.follow(p.sim);
      if (p.sim.done && t > p.sim.time + 0.2 && p.packet) endPlay();
    };

    const drawGuide = () => {
      const { view: v } = c.shown;
      const table = tableOf(v.mode);
      const balls = layout();
      const cue = balls.find((b) => b.id === v.cueId);
      const mine = v.turn === socketId;
      const aim = mine ? c.aim : c.remote || c.aim;
      const power = mine ? c.power : c.remote?.power || 0;
      const spinNow = mine ? latest.current.spin : c.remote?.spin || [0, 0];
      const legal = legalTargets(v);
      wheelRef.current?.setAttribute('aria-valuenow', (Math.round(Math.atan2(aim.dy, aim.dx) / DEG) + 360) % 360);
      scene.beginGuide();
      if (mine && v.ballInHand === 'kitchen') scene.area(-table.halfL, -table.halfW, table.headX, table.halfW, '#ffffff', 0.09);
      if (mine && v.ballInHand) {
        const ok = canPlaceCue(v, cue.x, cue.y);
        scene.ring(cue.x, cue.y, table.R * 1.75, 0.006, ok ? '#7dffb0' : '#ff5a5a', 0.95);
      }
      const wanted = v.mode === 'cards' ? (v.hand || []).map((card) => card.n) : legal;
      if (mine && wanted.length > 0 && wanted.length < 9) {
        for (const b of balls) if (wanted.includes(b.id)) scene.ring(b.x, b.y, table.R * 1.3, 0.0035, '#ffffff', 0.5);
      }
      const reach = guideReach(v.settings.guide, v.mode);
      if (reach && !(c.drag?.kind === 'place')) {
        const shot = packShot({ ...aim, power: power > MIN_POWER ? power : GUIDE_POWER, sx: spinNow[0], sy: spinNow[1] });
        const trace = traceShot(table, balls, shot, v.cueId, reach);
        const wrong = trace.hitId !== null && legal.length > 0 && !legal.includes(trace.hitId);
        const color = wrong ? '#ff6b6b' : '#ffffff';
        scene.line(trace.path, 0.0045, color, 0.85);
        if (trace.ghost) {
          scene.ring(trace.ghost[0], trace.ghost[1], table.R - 0.002, 0.004, color, 0.95);
          if (!wrong) {
            scene.line(trace.ball, 0.0055, '#ffe27a', 0.95, 0.25);
            scene.line(trace.cue, 0.004, '#ffffff', 0.7, 0.15);
          }
        }
      }
      scene.endGuide();
      scene.moveBall(v.cueId, cue.x, cue.y, c.drag?.kind === 'place' ? 0.012 : 0);
      scene.setCue({ x: cue.x, y: cue.y, ...aim, gap: 0.02 + power * PULL_M, spin: spinNow, opacity: c.drag?.kind === 'place' ? 0 : 1 });
      scene.setAim(cue.x, cue.y, aim.dx, aim.dy);
    };

    let raf = 0;
    let prev = performance.now();
    let nextFit = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (now > nextFit) {
        nextFit = now + 250;
        fitPage();
      }
      if (c.shown) {
        const want3d = latest.current.viewMode === '3d';
        const rolling = c.play && (!c.play.packet || c.play.packet.shot.by === socketId);
        scene.setView(!want3d ? 'top' : rolling ? 'room' : isMyShot() && !c.placing ? 'cue' : 'side');
      }
      if (c.play) runPlay(now);
      else if (c.shown?.phase === 'aiming' && !c.shown.view.winners) {
        // Held keys turn the cue, faster the longer they are held
        if (c.keys.size > 0 && isMyShot()) {
          c.keyTime = (c.keyTime || 0) + dt;
          const fine = c.keys.has('Shift');
          const speed = fine ? 1.2 : 9 + Math.min(1.5, c.keyTime) * 34;
          const turn = (c.keys.has('ArrowLeft') ? 1 : 0) - (c.keys.has('ArrowRight') ? 1 : 0);
          turnAim(turn * speed * DEG * dt);
          const push = (c.keys.has('ArrowDown') ? 1 : 0) - (c.keys.has('ArrowUp') ? 1 : 0);
          if (push) setPower(c.power + push * dt * (fine ? 0.12 : 0.6));
        } else c.keyTime = 0;
        const r = c.remote;
        if (r?.goal) {
          const k = 1 - Math.exp(-14 * dt);
          const x = r.dx + (r.goal.dx - r.dx) * k;
          const y = r.dy + (r.goal.dy - r.dy) * k;
          const len = Math.hypot(x, y) || 1;
          Object.assign(r, { dx: x / len, dy: y / len, power: r.power + (r.goal.power - r.power) * k });
          let away = 0;
          if (r.goal.place) {
            const from = r.place || c.shown.view.balls.find((b) => b.id === c.shown.view.cueId);
            r.place = { x: from.x + (r.goal.place.x - from.x) * k, y: from.y + (r.goal.place.y - from.y) * k };
            away = Math.abs(r.place.x - r.goal.place.x) + Math.abs(r.place.y - r.goal.place.y);
          }
          if (Math.abs(r.dx - r.goal.dx) + Math.abs(r.dy - r.goal.dy) + Math.abs(r.power - r.goal.power) + away < 1e-4) r.goal = null;
          c.guideDirty = true;
        }
        if (c.guideDirty) {
          c.guideDirty = false;
          drawGuide();
        }
        if (isMyShot() && now - c.sentAt > AIM_EVERY_MS) {
          const [sx, sy] = latest.current.spin;
          const a = packShot({ ...c.aim, power: c.power, sx, sy });
          const out = { ...a, p: Math.round(c.power * POWER_UNIT) };
          if (c.place) Object.assign(out, { x: Math.round(c.place.x * PLACE_UNIT), y: Math.round(c.place.y * PLACE_UNIT) });
          const key = JSON.stringify(out);
          if (key !== c.sentAim) {
            c.sentAim = key;
            c.sentAt = now;
            latest.current.onAim(out);
          }
        }
      } else if (c.shown) scene.hideCue();

      // Clock around the avatar
      const ring = ringRef.current;
      if (ring && c.shown) {
        const { phase, turnStartedAt, turnMs } = c.shown;
        let left = 1;
        if (phase === 'aiming' && turnStartedAt && !c.play) {
          const ms = turnMs - (socket.getServerNow() - turnStartedAt);
          left = Math.max(0, Math.min(1, ms / turnMs));
          const secs = Math.ceil(ms / 1000);
          if (secs !== c.tick) {
            c.tick = secs;
            ring.dataset.secs = secs <= 10 && secs >= 0 ? String(secs) : '';
            if (secs <= 5 && secs > 0 && c.shown.view.turn === socketId) sfx.playTick();
          }
        } else if (ring.dataset.secs) ring.dataset.secs = '';
        ring.style.setProperty('--left', left.toFixed(3));
        ring.dataset.low = String(left < 0.25);
      }
      scene.frame(dt);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(fitting);
      observer.disconnect();
      window.removeEventListener('resize', fit);
      scene.dispose();
      Object.assign(c, { scene: null, shown: null, play: null });
    };
  }, [mode, endPlay, isMyShot, layout, setPower, socketId, touchUi, turnAim]);

  // ── New match or reconnect: the packet replaces everything ─────
  const seenSync = useRef(null);
  useEffect(() => {
    const { packet, syncToken } = pool;
    const c = g.current;
    if (!packet || !c.scene) return;
    const fresh = seenSync.current !== syncToken || !c.shown;
    seenSync.current = syncToken;

    if (fresh) {
      if (packet.phase === 'rolling' && packet.shot) {
        settle(packet, { hard: true });
        startPlay(packet.shot, packet, Math.max(1, socket.getServerNow() - packet.shot.startedAt));
      } else {
        settle(packet, { hard: true });
        say(describeNotice(packet.last, socketId, latest.current.players));
      }
      return;
    }
    const { play } = c;
    if (packet.phase === 'rolling' && packet.shot) {
      const { shot } = packet;
      if (play && play.n === shot.n && ['a', 'b', 'p', 's', 't'].every((k) => play.input[k] === shot.input[k])) {
        play.packet = packet; // My own shot, confirmed
        return;
      }
      startPlay(shot, packet);
      return;
    }
    if (play && packet.view.shotNo > play.n) {
      if (play.packet) play.after = packet; // Let the balls stop first
      else settle(packet);
      return;
    }
    settle(packet, { hard: Boolean(play) }); // While playing: the server did not accept my shot
    if (packet.last?.shotNo === packet.view.shotNo) say(describeNotice(packet.last, socketId, latest.current.players));
  }, [pool, say, settle, socketId, startPlay]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.big ? 3200 : 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  // The spin picker lives in React; the cue and the guide follow it
  useEffect(() => {
    g.current.guideDirty = true;
  }, [spin]);

  useEffect(() => {
    const c = g.current;
    const onAiming = (p) => {
      if (!c.shown || c.play || c.shown.phase !== 'aiming' || p.id !== c.shown.view.turn || p.id === socketId) return;
      const place = p.x === undefined ? null : { x: p.x / PLACE_UNIT, y: p.y / PLACE_UNIT };
      const goal = { dx: p.a / AIM_UNIT, dy: p.b / AIM_UNIT, power: p.p / POWER_UNIT, place };
      c.remote = {
        ...(c.remote || { ...c.aim, power: 0 }),
        goal,
        spin: [p.s / SPIN_UNIT, p.t / SPIN_UNIT],
      };
      c.guideDirty = true;
    };
    socket.on(EVENTS.POOL_AIMING, onAiming);
    return () => socket.off(EVENTS.POOL_AIMING, onAiming);
  }, [socketId]);

  // ── Shooting ───────────────────────────────────────────────────
  const shoot = useCallback(() => {
    const c = g.current;
    if (!isMyShot() || c.power < MIN_POWER) {
      setPower(0);
      return;
    }
    const { view: v } = c.shown;
    if (c.place && !canPlaceCue(v, c.place.x, c.place.y)) {
      setPower(0);
      say({ tone: 'bad', title: 'Chỗ này không đặt bi được', text: 'Kéo bi cái sang chỗ trống.' });
      return;
    }
    const [sx, sy] = latest.current.spin;
    const input = packShot({ ...c.aim, power: c.power, sx, sy });
    const place = c.place && { x: Math.round(c.place.x * PLACE_UNIT), y: Math.round(c.place.y * PLACE_UNIT) };
    latest.current.onShoot({ ...input, n: v.shotNo, ...(place || {}) });
    // Same numbers, same physics: no need to wait for the server
    startPlay({ before: layout(), cueId: v.cueId, input, n: v.shotNo }, null);
  }, [isMyShot, layout, say, setPower, startPlay]);

  // ── Pointer on the table: aim, or move the cue ball ────────────
  const clearHint = () => {
    arenaRef.current.dataset.busy = 'true';
    setToast(null);
  };

  const onTableDown = (e) => {
    const c = g.current;
    if (isMyShot()) clearHint();
    if (spinOpen) {
      setSpinOpen(false);
      return;
    }
    if (!c.scene || c.drag || !isMyShot() || e.button > 0) return;
    const at = c.scene.pick(e.clientX, e.clientY);
    if (!at) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { view: v } = c.shown;
    const cue = layout().find((b) => b.id === v.cueId);
    if (v.ballInHand) {
      const rect = tableRef.current.getBoundingClientRect();
      const px = c.scene.project(cue.x, cue.y);
      const far = Math.hypot(e.clientX - rect.left - px.x, e.clientY - rect.top - px.y);
      if (far < Math.max(26, touchUi ? 38 : 0) || Math.hypot(at.x - cue.x, at.y - cue.y) < tableOf(v.mode).R * 2) {
        // In 3D the first touch goes back to the view of the whole table, the next one moves the ball
        const ready = c.placing || latest.current.viewMode !== '3d';
        c.placing = true;
        if (ready) c.drag = { kind: 'place', id: e.pointerId, ox: cue.x - at.x, oy: cue.y - at.y, x0: e.clientX, y0: e.clientY, far: 0 };
        c.guideDirty = true;
        return;
      }
    }
    c.drag = { kind: 'aim', id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, at, moved: false };
  };

  const onTableMove = (e) => {
    const c = g.current;
    const d = c.drag;
    if (!d || d.id !== e.pointerId || !isMyShot()) return;
    let lift = 0;
    if (d.kind === 'place' && e.pointerType !== 'mouse') {
      d.far = Math.max(d.far, Math.hypot(e.clientX - d.x0, e.clientY - d.y0));
      lift = fingerLift(e.clientY, e.currentTarget.getBoundingClientRect().bottom, d.far);
    }
    const at = c.scene.pick(e.clientX, e.clientY - lift);
    if (d.kind === 'place') {
      if (at) setPlace(at.x + d.ox, at.y + d.oy);
      return;
    }
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
    // In 3D one drag either turns the cue or tilts the view, so tilting never spoils the aim
    if (!d.moved) d.tilts = latest.current.viewMode === '3d' && Math.abs(e.clientY - d.y0) > Math.abs(e.clientX - d.x0) * 1.3;
    d.moved = true;
    c.placing = false;
    if (e.pointerType !== 'mouse' && !d.tilts) c.tuned = true;
    if (latest.current.viewMode === '3d') {
      if (d.tilts) c.scene.tilt((e.clientY - d.y) * 0.004);
      else turnAim(-(e.clientX - d.x) * 0.0021);
    } else if (at) {
      // The table turns with the finger around the cue ball: far away means fine control
      const { view: v } = c.shown;
      const cue = layout().find((b) => b.id === v.cueId);
      const from = Math.atan2(d.at.y - cue.y, d.at.x - cue.x);
      const to = Math.atan2(at.y - cue.y, at.x - cue.x);
      const near = Math.min(Math.hypot(at.x - cue.x, at.y - cue.y), Math.hypot(d.at.x - cue.x, d.at.y - cue.y));
      let turn = to - from;
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      if (near > tableOf(v.mode).R * 1.6) turnAim(turn);
      d.at = at;
    }
    d.x = e.clientX;
    d.y = e.clientY;
  };

  const onTableUp = (e) => {
    const c = g.current;
    const d = c.drag;
    if (!d || d.id !== e.pointerId) return;
    c.drag = null;
    c.guideDirty = true;
    if (!isMyShot()) return;
    const { view: v } = c.shown;
    const table = tableOf(v.mode);
    if (d.kind === 'place') {
      if (c.place) setPlace(c.place.x, c.place.y, { free: true });
      return;
    }
    if (d.moved || e.type !== 'pointerup') return;
    const at = c.scene.pick(e.clientX, e.clientY);
    const cue = layout().find((b) => b.id === v.cueId);
    if (!at) return;
    const near = c.scene.pick(e.clientX + 14, e.clientY); // A fingertip, in metres on the table
    const aim = tapAim({ at, cue, balls: v.balls, aim: c.aim, tuned: c.tuned, R: table.R, slack: near ? Math.hypot(near.x - at.x, near.y - at.y) : 0 });
    if (!aim) return;
    c.aim = aim;
    c.tuned = false;
    c.aimed = true;
    c.placing = false;
  };

  // Mouse wheel: fine aim. Attached by hand because React's own wheel listener cannot stop the page from scrolling
  useEffect(() => {
    const el = tableRef.current;
    const onWheel = (e) => {
      if (!isMyShot()) return;
      e.preventDefault();
      turnAim(-Math.sign(e.deltaY) * (e.shiftKey ? 0.05 : 0.25) * DEG);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isMyShot, turnAim]);

  // ── Power bar and fine wheel ───────────────────────────────────
  const dropPower = (e) => {
    if (powerDrag.current?.id !== e.pointerId) return;
    powerDrag.current = null;
    setPower(0);
  };
  const powerHandlers = {
    onPointerDown: (e) => {
      if (!isMyShot()) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (powerDrag.current) return; // A second finger does not take over
      setSpinOpen(false);
      clearHint();
      const bar = powerRef.current.getBoundingClientRect();
      powerRef.current.dataset.from = e.clientY > bar.top + bar.height / 2 ? 'low' : 'high';
      powerDrag.current = { id: e.pointerId, y: e.clientY, h: pullTravel(e.clientY, bar.height, window.innerHeight) };
      setPower(0);
    },
    onPointerMove: (e) => {
      const d = powerDrag.current;
      if (d?.id !== e.pointerId) return;
      if (!isMyShot()) return;
      const bar = powerRef.current.getBoundingClientRect();
      const aside = Math.max(bar.left - e.clientX, e.clientX - bar.right);
      setPower(aside > CANCEL_PX ? 0 : (e.clientY - d.y) / d.h);
    },
    onPointerUp: (e) => {
      if (powerDrag.current?.id !== e.pointerId) return;
      powerDrag.current = null;
      powerRef.current.dataset.pull = '';
      shoot();
    },
    onPointerCancel: dropPower,
    onLostPointerCapture: dropPower, // Comes after every pointerup too: nothing is held any more by then
    onContextMenu: (e) => e.preventDefault(),
  };

  const dropWheel = (e) => {
    if (wheelDrag.current?.id === e.pointerId) wheelDrag.current = null;
  };
  const wheelHandlers = {
    onPointerDown: (e) => {
      if (!isMyShot() || wheelDrag.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      wheelDrag.current = { id: e.pointerId, at: e.clientX + e.clientY };
    },
    onPointerMove: (e) => {
      const d = wheelDrag.current;
      if (d?.id !== e.pointerId || !isMyShot()) return;
      // Down on the upright wheel, right on the lying one: both turn the cue clockwise
      const by = e.clientX + e.clientY - d.at;
      d.at += by;
      const c = g.current;
      c.wheel += by;
      if (e.pointerType !== 'mouse' && by) c.tuned = true;
      wheelRef.current.style.setProperty('--roll', `${c.wheel}px`);
      turnAim(-by * 0.045 * DEG);
    },
    onPointerUp: dropWheel,
    onPointerCancel: dropWheel,
    onLostPointerCapture: dropWheel,
    onContextMenu: (e) => e.preventDefault(),
  };

  const toggleView = useCallback(() => {
    g.current.scene?.level(); // Coming back to 3D also puts a tilted view right
    setViewMode((v) => {
      const next = v === '3d' ? '2d' : '3d';
      try {
        localStorage.setItem('poolView', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // ── Keyboard ───────────────────────────────────────────────────
  useEffect(() => {
    const c = g.current;
    const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    const onKeyDown = (e) => {
      if (isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Shift') c.keys.add('Shift');
      else if (arrows.includes(e.key)) {
        e.preventDefault();
        c.keys.add(e.key);
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
        if (e.repeat || !isMyShot()) return;
        if (c.power < MIN_POWER) say({ tone: 'info', title: 'Chọn lực trước', text: 'Bấm ↓ hoặc kéo thanh lực bên trái.' });
        else shoot();
      } else if (e.code === 'KeyV' && !e.repeat) toggleView();
      else if (e.key === 'Escape') {
        setSpinOpen(false);
        if (!powerDrag.current) setPower(0);
      }
    };
    const onKeyUp = (e) => {
      c.keys.delete(e.key);
      if (![...c.keys].some((k) => k !== 'Shift')) c.keyTime = 0;
    };
    const releaseAll = () => {
      c.keys.clear();
      if (c.drag?.kind === 'place' && c.place) setPlace(c.place.x, c.place.y, { free: true });
      letGo();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
    };
  }, [isMyShot, letGo, say, setPlace, setPower, shoot, toggleView]);

  const activePlayers = useMemo(
    () => (playersList.length > 0 ? playersList : Object.values(players || {})),
    [playersList, players]
  );
  const awayIds = activePlayers.filter((p) => p.connected === false).map((p) => p.id);
  const cueColor = view?.mode === 'carom' ? CAROM_COLORS[view.cueId] : IVORY;
  const hint = turnHint(view, socketId, players);

  return (
    <GameShell
      title={view ? `Bida • ${POOL_MODE_INFO[view.mode].name}` : 'Bida'}
      roomId={roomId}
      playersList={activePlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={Boolean(view) && !iQuit && !view.winners}
      compactLandscape
      wideStage
      foldingChat
    >
      <div ref={wrapRef} className={styles.wrap}>
        {view && <PoolHud view={view} players={players} me={socketId} ringRef={ringRef} awayIds={awayIds} />}

        <div ref={arenaRef} className={styles.arena} data-mine={myTurn || undefined} data-watching={!socketId || undefined}>
          {/* The whole column takes the thumb, not only the bar */}
          <div className={styles.left} {...powerHandlers}>
            <div ref={powerRef} className={styles.power} role="slider" aria-label="Lực đánh" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} tabIndex={-1}>
              <span className={styles.powerFill} />
              <span className={styles.powerCue} />
              <span className={styles.powerText}>{touchUi ? 'Kéo' : 'LỰC'}</span>
              <span className={styles.powerGo}><small>▲ Hủy</small>Thả là đánh</span>
              <span className={styles.powerNo}>Thả là hủy</span>
            </div>
          </div>

          <div
            ref={tableRef}
            className={styles.table}
            role="img"
            aria-label="Bàn bida"
            onPointerDown={onTableDown}
            onPointerMove={onTableMove}
            onPointerUp={onTableUp}
            onPointerCancel={onTableUp}
            onLostPointerCapture={onTableUp}
            onContextMenu={(e) => e.preventDefault()}
          />

          <div className={styles.right}>
            <button type="button" className={styles.spinBtn} style={{ '--ball': cueColor }} onClick={() => setSpinOpen((v) => !v)} disabled={!myTurn} aria-label="Chọn xoáy" aria-expanded={spinOpen} title="Chọn điểm chạm trên bi cái">
              <span className={styles.spinMark} style={{ left: `${50 + spin[0] * 34}%`, top: `${50 - spin[1] * 34}%` }} />
            </button>
            <div ref={wheelRef} className={styles.wheel} role="slider" aria-label="Chỉnh góc thật nhẹ" aria-valuemin={0} aria-valuemax={359} aria-valuenow={0} tabIndex={-1} {...wheelHandlers} />
            <button type="button" className={styles.viewBtn} onClick={toggleView} title="Đổi góc nhìn (V)" aria-label={`Đang xem ${viewMode.toUpperCase()}, bấm để đổi`}>
              {viewMode === '3d' ? '2D' : '3D'}
            </button>
          </div>

          {view && !view.winners && !toast && shown.phase === 'aiming' && (
            <div key={`${view.shotNo}-${view.turn}`} className={`${styles.hintPill} ${myTurn ? styles.hintMine : ''}`} role="status">{hint}</div>
          )}
          {view?.mode === 'carom' && shown.phase === 'rolling' && !toast && (
            <CushionCount need={view.settings.cushions} countRef={cushionRef} cueId={view.cueId} />
          )}
          {toast && (
            <div key={toast.id} className={`${toast.big ? styles.toast : styles.flash} ${styles[`toast_${toast.tone}`]}`} role="status">
              <strong>{toast.title}</strong>
              {toast.text && <span>{toast.text}</span>}
            </div>
          )}
          {spinOpen && myTurn && (
            <SpinPicker spin={spin} color={cueColor} onChange={setSpin} onClose={() => setSpinOpen(false)} />
          )}
        </div>

        {view && <PoolTray view={view} me={socketId} />}
        {!touchUi && socketId && (
          <div className={styles.keys}>
            <span><strong>Kéo chuột / bấm</strong>: Ngắm</span>
            <span><strong>← →</strong>: Xoay (Shift: thật nhẹ)</span>
            <span><strong>↑ ↓</strong>: Lực</span>
            <span><strong>Space</strong>: Đánh</span>
            <span><strong>V</strong>: 2D / 3D</span>
          </div>
        )}
      </div>
    </GameShell>
  );
}
