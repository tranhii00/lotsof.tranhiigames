import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EVENTS,
  PLAYER_COLORS,
  TANK_CONFIG,
  TEAM_COLORS,
  TEAM_LABELS,
  sanitizeAvatar,
} from '../constants';
import {
  buildWallRects,
  moveTankStep,
  resolveCircleWallCollisions,
  shotComesBack,
  traceBounceRay,
} from '../../shared/tankGeometry.js';
import { socket } from '../socket';
import { useStillTouch } from '../hooks/useStillTouch';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { detectHybrid, detectTouch } from '../utils/touch';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import styles from './RicochetTanksScreen.module.css';
import { holdStill } from '../utils/lostTouch';

const ITEM_META = {
  laser: { label: 'Laser', short: '⚡', color: '#c084fc' },
  triple: { label: '3 Tia', short: '✦', color: '#fbbf24' },
  shield: { label: 'Khiên', short: '🛡', color: '#34d399' },
  speed: { label: 'Tốc', short: '»', color: '#38bdf8' },
};

const BASE_INTERP_DELAY_MS = 72; // Adapts up to 130ms automatically under Wi-Fi/5G jitter
const MAX_INTERP_DELAY_MS = 130;
const RECON_DEADZONE_PX = 7; // Smooth zero-cliff deadzone absorbs ±16.5ms tick phase variance
const RECON_SNAP_PX = 115;
const MIN_ARENA_H = 170;
const PAGE_GAP = 17; // Free space kept below the last element
const JOY_DEADZONE = 0.1;
const JOY_SATURATION = 0.86; // Reaches 100% speed cleanly on all 4 diagonal corners

const KEY_TO_AXIS = {
  KeyA: { axis: 'x', dir: -1 },
  ArrowLeft: { axis: 'x', dir: -1 },
  KeyD: { axis: 'x', dir: 1 },
  ArrowRight: { axis: 'x', dir: 1 },
  KeyW: { axis: 'y', dir: -1 },
  ArrowUp: { axis: 'y', dir: -1 },
  KeyS: { axis: 'y', dir: 1 },
  ArrowDown: { axis: 'y', dir: 1 },
};

const FALLBACK_KEY_MAP = {
  a: 'KeyA',
  A: 'KeyA',
  d: 'KeyD',
  D: 'KeyD',
  w: 'KeyW',
  W: 'KeyW',
  s: 'KeyS',
  S: 'KeyS',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
};

function resolveMoveKeyCode(e) {
  if (e.code && KEY_TO_AXIS[e.code]) return e.code;
  if ((!e.code || e.code === 'Unidentified') && e.key && FALLBACK_KEY_MAP[e.key]) {
    return FALLBACK_KEY_MAP[e.key];
  }
  return null;
}

function shapeJoystickVector(dx, dy, maxR) {
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-4 || maxR <= 1e-4) {
    return { x: 0, y: 0, knobX: 0, knobY: 0 };
  }
  const ux = dx / dist;
  const uy = dy / dist;
  const clamped = Math.min(maxR, dist);
  const rawNorm = clamped / maxR;
  if (rawNorm <= JOY_DEADZONE) {
    return { x: 0, y: 0, knobX: ux * clamped * 0.5, knobY: uy * clamped * 0.5 };
  }
  const scaled = Math.min(1, (rawNorm - JOY_DEADZONE) / (JOY_SATURATION - JOY_DEADZONE));
  return {
    x: ux * scaled,
    y: uy * scaled,
    knobX: ux * clamped,
    knobY: uy * clamped,
  };
}

function lerpAngle(a, b, t) {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Shortest-axis alignment (modulo PI) for symmetric tank treads:
 * reversing 180° (A<->D or W<->S) drives backwards smoothly instead of pirouetting sideways into walls,
 * while 45° diagonal & 90° corner turns pivot smoothly along the shortest arc.
 */
function lerpAxisAngle(a, b, t) {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI / 2) diff -= Math.PI;
  else if (diff < -Math.PI / 2) diff += Math.PI;
  return a + diff * t;
}

function shortName(name, max) {
  const chars = [...(name || 'Tank')];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('');
}

const isTouchPointer = (e) => e.pointerType === 'touch';

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export default function RicochetTanksScreen({
  roomId,
  tank,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSendInput,
  onFire,
  onChat,
  onForfeit,
  onLeave,
}) {
  const wrapRef = useRef(null);
  const arenaRef = useRef(null);
  const canvasRef = useRef(null);
  const canvasCssWidthRef = useRef(TANK_CONFIG.WIDTH);
  const stageRef = useRef(null);
  const moveBaseRef = useRef(null);
  const moveKnobRef = useRef(null);
  const aimBaseRef = useRef(null);
  const aimKnobRef = useRef(null);

  // Live 60-144fps simulation/interpolation buffers (ZERO React rerenders per frame!)
  const liveRef = useRef({
    wallRects: [],
    serverTanks: {},
    renderTanks: {},
    snapshots: [], // { serverT, recvPerf, tanks, bullets }
    serverOffsetPerf: null, // Asymmetric EMA mapping performance.now() -> server payload.t
    lastSnapRecvPerf: null,
    jitterMs: 8,
    lastRenderT: null,
    crates: [],
    zoneRadius: TANK_CONFIG.ZONE_START_RADIUS,
    corrX: 0,
    corrY: 0,
    lastLocalFireAt: 0,
    particles: [],
    beams: [],
    rings: [],
  });

  // Stable prop refs so RAF loop & keyboard bindings never tear down mid-movement
  const playersRef = useRef(players);
  playersRef.current = players;
  const phaseRef = useRef(tank.phase);
  phaseRef.current = tank.phase;
  const onSendInputRef = useRef(onSendInput);
  onSendInputRef.current = onSendInput;
  const onFireRef = useRef(onFire);
  onFireRef.current = onFire;

  // Local input & twin-stick state (per-axis SOCD stacks for crisp 8-way diagonal + instant jukes)
  const inputRef = useRef({
    xStack: [], // Ordered active horizontal key codes (last pressed wins)
    yStack: [], // Ordered active vertical key codes (last pressed wins)
    joyMove: { active: false, pointerId: null, x: 0, y: 0, ox: 0, oy: 0, maxR: 34 },
    joyAim: { active: false, pointerId: null, x: 0, y: 0, ox: 0, oy: 0, maxR: 34 },
    fireHeldPointers: new Set(),
    mouseWorld: null,
    localAim: 0,
    hasLocalAim: false,
    seq: 0,
    pendingSteps: [], // { perfAt, mx, my, dt, speed, seq }
    lastSentMx: 0,
    lastSentMy: 0,
    lastSentAim: null,
    lastSentAt: 0,
    lastMoveSentAt: 0,
    mouseDown: false,
    lastHoldFireAt: 0,
  });

  // Low-frequency HUD snapshot (updated only when HP/alive/buff/zone seconds change)
  const [hudTanks, setHudTanks] = useState({});
  const [zoneSecLeft, setZoneSecLeft] = useState(Math.round(TANK_CONFIG.ZONE_DELAY_MS / 1000));
  const [touchUiVisible, setTouchUiVisible] = useState(() => Boolean(socketId) && detectTouch());
  const [isHybrid] = useState(() => Boolean(socketId) && detectHybrid());
  const [firePressed, setFirePressed] = useState({ left: false, right: false });
  const [landscapeBox, setLandscapeBox] = useState(null); // { width, height, wingW, gap } | null
  const manualTouchToggleRef = useRef(false);
  useStillTouch(wrapRef);
  useStillTouch(stageRef);

  // A finger on the screen is the only sure sign that someone needs the gamepad
  useEffect(() => {
    const onFirstTouch = () => {
      if (socketId && !manualTouchToggleRef.current) setTouchUiVisible(true);
    };
    window.addEventListener('touchstart', onFirstTouch, { once: true, passive: true });
    return () => window.removeEventListener('touchstart', onFirstTouch);
  }, [socketId]);

  // The arena gets whatever height the score bar and controls leave free, so nothing scrolls
  useEffect(() => {
    const wrap = wrapRef.current;
    const stage = stageRef.current;
    const arena = arenaRef.current;
    let arenaH = 0;
    const fitPage = () => {
      canvasCssWidthRef.current = canvasRef.current?.clientWidth || TANK_CONFIG.WIDTH;
      if (window.innerWidth > window.innerHeight && window.innerHeight <= 560) return; // Sized by the effect below
      const wing = stage.querySelector('[data-wing]');
      const beside = wing && wing.offsetTop < arena.offsetTop + arena.offsetHeight;
      const others = wrap.offsetHeight - (beside ? stage : arena).offsetHeight;
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(MIN_ARENA_H, Math.floor(window.innerHeight - top - others - pageGap(wrap, PAGE_GAP)));
      if (Math.abs(next - arenaH) < 2) return; // Rounding must not make it flip back and forth
      arenaH = next;
      wrap.style.setProperty('--arena-h', `${next}px`);
    };
    fitPage();
    let fitting = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(fitting);
      fitting = requestAnimationFrame(fitPage);
    });
    observer.observe(wrap);
    observer.observe(arena);
    window.addEventListener('resize', fitPage);
    const timer = setInterval(fitPage, 250); // Things above the arena can change too, like the connection banner
    return () => {
      cancelAnimationFrame(fitting);
      observer.disconnect();
      window.removeEventListener('resize', fitPage);
      clearInterval(timer);
    };
  }, [touchUiVisible]);

  // Pixel-exact Landscape Canvas + Inward Wings sizing via ResizeObserver
  // Completely bypasses iOS Safari's CSS Grid/Flex + aspect-ratio stretching bug!
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const computeBox = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isLandscapeMobile = vw > vh && vh <= 560;
      if (!isLandscapeMobile) {
        setLandscapeBox(null);
        return;
      }

      const rect = el.getBoundingClientRect();
      const stageW = rect.width;
      const stageH = rect.height;
      if (stageW < 200 || stageH < 100) return;

      const wingW = Math.round(Math.max(102, Math.min(122, stageW * 0.14)));
      const gap = Math.round(Math.max(8, Math.min(24, stageW * 0.02)));
      const edgePad = 2; // GameShell already keeps clear of the notch
      const availW = Math.max(
        180,
        stageW - (touchUiVisible ? wingW * 2 + gap * 2 + edgePad * 2 : edgePad * 2)
      );

      let fitH = stageH;
      let fitW = (fitH * 13) / 9;
      if (fitW > availW) {
        fitW = availW;
        fitH = (fitW * 9) / 13;
      }

      const next = {
        width: Math.floor(fitW),
        height: Math.floor(fitH),
        wingW,
        gap,
      };
      setLandscapeBox((prev) =>
        prev &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.wingW === next.wingW &&
        prev.gap === next.gap
          ? prev
          : next
      );
    };

    computeBox();
    let boxFrame = 0;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            cancelAnimationFrame(boxFrame);
            boxFrame = requestAnimationFrame(computeBox);
          })
        : null;
    if (ro) ro.observe(el);
    window.addEventListener('resize', computeBox);
    window.addEventListener('orientationchange', computeBox);
    return () => {
      cancelAnimationFrame(boxFrame);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', computeBox);
      window.removeEventListener('orientationchange', computeBox);
    };
  }, [touchUiVisible]);

  const activePlayers = useMemo(
    () => (playersList.length > 0 ? playersList : Object.values(players || {})),
    [playersList, players]
  );

  // Sync round start / F5 reconnect snapshot into live Canvas buffers
  useEffect(() => {
    const live = liveRef.current;
    const nowPerf = performance.now();
    live.wallRects = buildWallRects(tank.maze);
    live.serverTanks = tank.initialTanks || {};
    live.renderTanks = {};
    for (const [id, t] of Object.entries(tank.initialTanks || {})) {
      live.renderTanks[id] = {
        ...t,
        vx: t.vx || 0,
        vy: t.vy || 0,
        hullAngle: t.aim || 0,
        treadOffset: 0,
      };
    }
    live.snapshots = [
      {
        serverT: tank.roundStartedAt || socket.getServerNow(),
        recvPerf: nowPerf,
        tanks: tank.initialTanks || {},
        bullets: tank.initialBullets || [],
      },
    ];
    live.serverOffsetPerf = null;
    live.lastSnapRecvPerf = null;
    live.jitterMs = 8;
    live.lastRenderT = null;
    live.crates = tank.initialCrates || [];
    live.zoneRadius = tank.zoneRadius ?? TANK_CONFIG.ZONE_START_RADIUS;
    live.corrX = 0;
    live.corrY = 0;
    live.particles = [];
    live.beams = [];
    live.rings = [];

    inputRef.current.pendingSteps = [];
    inputRef.current.lastSentMx = 0;
    inputRef.current.lastSentMy = 0;
    inputRef.current.lastSentAim = null;
    inputRef.current.lastMoveSentAt = 0;

    const mine = tank.initialTanks?.[socketId];
    if (mine) inputRef.current.localAim = mine.aim ?? 0;
    setHudTanks(tank.initialTanks || {});
  }, [
    tank.syncToken,
    tank.maze,
    tank.initialTanks,
    tank.initialBullets,
    tank.initialCrates,
    tank.zoneRadius,
    tank.roundStartedAt,
    socketId,
  ]);

  // Countdown to shrinking zone
  useEffect(() => {
    const updateZoneClock = () => {
      if (!tank.roundStartedAt || tank.phase !== 'fighting') {
        setZoneSecLeft(Math.round(TANK_CONFIG.ZONE_DELAY_MS / 1000));
        return;
      }
      const nowServer = socket.getServerNow();
      const elapsed = Math.max(0, nowServer - tank.roundStartedAt);
      const rem = Math.max(0, Math.ceil((TANK_CONFIG.ZONE_DELAY_MS - elapsed) / 1000));
      setZoneSecLeft(rem);
    };
    updateZoneClock();
    const id = setInterval(updateZoneClock, 500);
    return () => clearInterval(id);
  }, [tank.roundStartedAt, tank.phase]);

  // Helper: read normalized 8-way (or 360° analog joystick) movement vector
  // Per-axis Last-Input-Priority prevents dead-stops when fingers overlap during fast jukes or diagonal rolls!
  const readMoveVector = () => {
    const inp = inputRef.current;
    if (inp.joyMove.active) {
      return { mx: inp.joyMove.x, my: inp.joyMove.y };
    }
    const lastX = inp.xStack.length > 0 ? inp.xStack[inp.xStack.length - 1] : null;
    const lastY = inp.yStack.length > 0 ? inp.yStack[inp.yStack.length - 1] : null;
    let mx = lastX ? KEY_TO_AXIS[lastX].dir : 0;
    let my = lastY ? KEY_TO_AXIS[lastY].dir : 0;
    if (mx !== 0 && my !== 0) {
      mx *= Math.SQRT1_2;
      my *= Math.SQRT1_2;
    }
    return { mx, my };
  };

  // Flush movement immediately (0ms delay on key press/release, diagonal chord, or joystick start/stop!)
  const flushMoveInputNow = (force = false) => {
    const inp = inputRef.current;
    const { mx, my } = readMoveVector();
    const rx = Math.round(mx * 1000) / 1000;
    const ry = Math.round(my * 1000) / 1000;
    const stoppedNow = rx === 0 && ry === 0 && (inp.lastSentMx !== 0 || inp.lastSentMy !== 0);
    if (force || stoppedNow || Math.abs(rx - inp.lastSentMx) > 0.005 || Math.abs(ry - inp.lastSentMy) > 0.005) {
      const nowPerf = performance.now();
      inp.seq += 1;
      inp.lastSentMx = rx;
      inp.lastSentMy = ry;
      inp.lastSentAim = Math.round(inp.localAim * 1000) / 1000;
      inp.lastSentAt = nowPerf;
      inp.lastMoveSentAt = nowPerf;
      onSendInputRef.current(rx, ry, inp.lastSentAim, inp.seq);
    }
  };

  // Subscribe directly to 30Hz TANK_STATE and discrete TANK_EVENT (zero App-level re-renders!)
  useEffect(() => {
    const spawnParticles = (x, y, color, count = 12, speed = 150) => {
      const live = liveRef.current;
      const now = performance.now();
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.35 + Math.random() * 0.85) * speed;
        live.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 2 + Math.random() * 3,
          color,
          bornAt: now,
          lifeMs: 260 + Math.random() * 240,
        });
      }
      if (live.particles.length > 140) {
        live.particles.splice(0, live.particles.length - 140);
      }
    };

    const onTankState = (payload) => {
      if (!payload) return;
      const live = liveRef.current;
      const inp = inputRef.current;
      const recvPerf = performance.now();
      const prevTanks = live.serverTanks;

      live.serverTanks = payload.tanks || {};
      live.crates = payload.crates || [];
      live.zoneRadius = payload.zoneRadius ?? live.zoneRadius;

      // Measure inter-arrival jitter for adaptive snapshot interpolation buffer
      if (live.lastSnapRecvPerf !== null) {
        const gap = recvPerf - live.lastSnapRecvPerf;
        if (gap > 0 && gap < 300) {
          const dev = Math.abs(gap - TANK_CONFIG.TICK_MS);
          live.jitterMs = live.jitterMs * 0.85 + dev * 0.15;
        }
      }
      live.lastSnapRecvPerf = recvPerf;

      // Asymmetric clock-offset EMA: tracks tighter min-latency faster so late packets don't pull renderT backward
      const serverT = typeof payload.t === 'number' ? payload.t : socket.getServerNow();
      const sampleOffset = serverT - recvPerf;
      if (
        live.serverOffsetPerf === null ||
        Math.abs(sampleOffset - live.serverOffsetPerf) > 250
      ) {
        live.serverOffsetPerf = sampleOffset;
        live.lastRenderT = null;
      } else {
        const alpha = sampleOffset > live.serverOffsetPerf ? 0.14 : 0.04;
        live.serverOffsetPerf += (sampleOffset - live.serverOffsetPerf) * alpha;
      }

      live.snapshots.push({
        serverT,
        recvPerf,
        tanks: payload.tanks || {},
        bullets: payload.bullets || [],
      });
      if (live.snapshots.length > 14) {
        live.snapshots.splice(0, live.snapshots.length - 14);
      }

      // Sync discrete metadata on renderTanks
      for (const [id, st] of Object.entries(live.serverTanks)) {
        if (!live.renderTanks[id]) {
          live.renderTanks[id] = {
            ...st,
            vx: st.vx || 0,
            vy: st.vy || 0,
            hullAngle: st.aim || 0,
            treadOffset: 0,
          };
        } else {
          const rt = live.renderTanks[id];
          rt.hp = st.hp;
          rt.maxHp = st.maxHp;
          rt.alive = st.alive;
          rt.weapon = st.weapon;
          rt.shield = st.shield;
          rt.speed = st.speed;
          rt.color = st.color;
          rt.team = st.team;
        }
      }

      // Exact Full-RTT + seq-aware Client-Side Prediction Reconciliation!
      // A server snapshot received at recvPerf reflects client inputs sent up to (recvPerf - RTT + 0.5 * TICK_MS).
      // Any step with step.seq > ackSeq has not been applied by the server yet and is ALWAYS replayed.
      const mySt = live.serverTanks[socketId];
      const myRt = live.renderTanks[socketId];
      if (mySt && myRt && mySt.alive) {
        const rttMs = socket.getRttMs();
        const replayWindowMs = Math.max(0, rttMs - TANK_CONFIG.TICK_MS * 0.5);
        const simCutoffPerf = recvPerf - replayWindowMs;
        const maxAgePerf = recvPerf - 650;
        const ackSeq = typeof mySt.seq === 'number' ? mySt.seq : 0;
        const seqValid = inp.seq >= ackSeq;

        inp.pendingSteps = inp.pendingSteps.filter(
          (step) =>
            step.perfAt >= maxAgePerf &&
            (step.perfAt >= simCutoffPerf || (seqValid && step.seq > ackSeq))
        );

        let sim = {
          x: mySt.x,
          y: mySt.y,
          vx: mySt.vx || 0,
          vy: mySt.vy || 0,
        };
        for (let i = 0; i < inp.pendingSteps.length; i++) {
          const s = inp.pendingSteps[i];
          const spd = TANK_CONFIG.TANK_SPEED * (s.speed ? TANK_CONFIG.SPEED_MULT : 1);
          const stepped = moveTankStep(sim, s.mx, s.my, spd, s.dt, live.wallRects);
          sim.x = stepped.x;
          sim.y = stepped.y;
          sim.vx = stepped.vx;
          sim.vy = stepped.vy;
        }

        const errX = sim.x - myRt.x;
        const errY = sim.y - myRt.y;
        const errDist = Math.hypot(errX, errY);
        if (errDist > RECON_SNAP_PX) {
          // Hard snap only on extreme disconnect / round reset divergence
          myRt.x = sim.x;
          myRt.y = sim.y;
          myRt.vx = sim.vx;
          myRt.vy = sim.vy;
          live.corrX = 0;
          live.corrY = 0;
        } else if (errDist > RECON_DEADZONE_PX) {
          // Continuous smooth deadzone: bleeds ONLY excess above 7px -> ZERO cliff jump or rhythmic stutter!
          const excessRatio = (errDist - RECON_DEADZONE_PX) / errDist;
          live.corrX = errX * excessRatio;
          live.corrY = errY * excessRatio;
        } else {
          live.corrX *= 0.5;
          live.corrY *= 0.5;
        }
      }

      // Only trigger lightweight HUD re-render if any discrete HUD stat changed
      let hudDirty = Object.keys(prevTanks).length !== Object.keys(live.serverTanks).length;
      if (!hudDirty) {
        for (const [id, st] of Object.entries(live.serverTanks)) {
          const pt = prevTanks[id];
          if (
            !pt ||
            pt.hp !== st.hp ||
            pt.alive !== st.alive ||
            pt.weapon !== st.weapon ||
            pt.shield !== st.shield ||
            pt.speed !== st.speed
          ) {
            hudDirty = true;
            break;
          }
        }
      }
      if (hudDirty) {
        setHudTanks({ ...live.serverTanks });
      }
    };

    const onTankEvent = (evt) => {
      if (!evt) return;
      const live = liveRef.current;
      const now = performance.now();

      if (evt.type === 'fire') {
        const isRecentSelfFire = evt.playerId === socketId && now - live.lastLocalFireAt < 260;
        if (!isRecentSelfFire) {
          sfx.playTankFire(evt.weapon === 'triple');
          spawnParticles(evt.x, evt.y, '#fbbf24', 5, 90);
        }
      } else if (evt.type === 'bounce') {
        sfx.playTankBounce();
        spawnParticles(evt.x, evt.y, '#38bdf8', 5, 85);
      } else if (evt.type === 'pickup') {
        sfx.playTankPickup();
        const col = ITEM_META[evt.item]?.color || '#38bdf8';
        spawnParticles(evt.x, evt.y, col, 14, 140);
        live.rings.push({ x: evt.x, y: evt.y, color: col, bornAt: now, maxR: 34 });
      } else if (evt.type === 'laser') {
        sfx.playTankLaser();
        live.beams.push({ points: evt.points || [], color: evt.color || '#c084fc', bornAt: now });
      } else if (evt.type === 'shield_break') {
        sfx.playTankBounce();
        spawnParticles(evt.x, evt.y, '#34d399', 16, 160);
        live.rings.push({ x: evt.x, y: evt.y, color: '#34d399', bornAt: now, maxR: 42 });
      } else if (evt.type === 'hit') {
        sfx.playBuzzer();
        spawnParticles(evt.x, evt.y, '#fb7185', 14, 155);
      } else if (evt.type === 'kill') {
        sfx.playTankExplosion();
        spawnParticles(evt.x, evt.y, '#f97316', 28, 220);
        spawnParticles(evt.x, evt.y, '#fb7185', 16, 140);
        live.rings.push({ x: evt.x, y: evt.y, color: '#f97316', bornAt: now, maxR: 58 });
      }
    };

    socket.on(EVENTS.TANK_STATE, onTankState);
    socket.on(EVENTS.TANK_EVENT, onTankEvent);
    return () => {
      socket.off(EVENTS.TANK_STATE, onTankState);
      socket.off(EVENTS.TANK_EVENT, onTankEvent);
    };
  }, [socketId]);

  const countShellsLeft = () => {
    const { snapshots } = liveRef.current;
    const flying = snapshots[snapshots.length - 1]?.bullets.filter((b) => b.ownerId === socketId).length || 0;
    return Math.max(0, TANK_CONFIG.MAX_ACTIVE_BULLETS - flying);
  };

  // Instant local fire helper (immediate muzzle feedback + server fire command)
  const triggerLocalFire = (aimAngle) => {
    const live = liveRef.current;
    const myRt = live.renderTanks[socketId];
    const mySt = live.serverTanks[socketId];
    const now = performance.now();
    if (
      phaseRef.current === 'fighting' &&
      myRt &&
      mySt?.alive &&
      (mySt.weapon === 'laser' || countShellsLeft() > 0) && // The server refuses the shot: no bang either
      now - live.lastLocalFireAt >= TANK_CONFIG.FIRE_COOLDOWN_MS - 15
    ) {
      live.lastLocalFireAt = now;
      if (mySt.weapon !== 'laser') {
        sfx.playTankFire(mySt.weapon === 'triple');
        const mx = myRt.x + Math.cos(aimAngle) * TANK_CONFIG.BARREL_LENGTH;
        const my = myRt.y + Math.sin(aimAngle) * TANK_CONFIG.BARREL_LENGTH;
        for (let i = 0; i < 4; i++) {
          const ang = aimAngle + (Math.random() - 0.5) * 0.9;
          const spd = 65 + Math.random() * 65;
          live.particles.push({
            x: mx,
            y: my,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            r: 2 + Math.random() * 2,
            color: '#fbbf24',
            bornAt: now,
            lifeMs: 180 + Math.random() * 110,
          });
        }
      }
    }
    onFireRef.current(aimAngle);
  };

  // The gamepad can disappear under a finger, in which case no pointerup ever arrives
  const releaseGamepad = () => {
    const inp = inputRef.current;
    const idle = { active: false, pointerId: null, x: 0, y: 0, ox: 0, oy: 0, maxR: 34 };
    inp.joyMove = { ...idle };
    inp.joyAim = { ...idle };
    inp.fireHeldPointers.clear();
    setFirePressed({ left: false, right: false });
    setMoveKnobDom(0, 0, false);
    setAimKnobDom(0, 0, false);
    if (phaseRef.current === 'fighting') flushMoveInputNow();
  };

  // Keyboard bindings (8-way WASD / Arrows with per-axis Last-Input-Priority + Unikey-safe e.code)
  useEffect(() => {
    const removeFromStack = (arr, code) => {
      const idx = arr.indexOf(code);
      if (idx !== -1) {
        arr.splice(idx, 1);
        return true;
      }
      return false;
    };

    const clearAllInputs = () => {
      const inp = inputRef.current;
      inp.xStack.length = 0;
      inp.yStack.length = 0;
      inp.mouseDown = false;
      releaseGamepad();
    };

    const onContextMenu = (e) => {
      // Android also reports a long press this way, which must not cut off a held stick or SHOT button
      if (wrapRef.current?.contains(e.target)) e.preventDefault();
      else clearAllInputs();
    };

    const onKeyDown = (e) => {
      if (isUiFocused()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const moveCode = resolveMoveKeyCode(e);
      if (moveCode) {
        e.preventDefault();
        if (e.repeat) return;
        const info = KEY_TO_AXIS[moveCode];
        const stack = info.axis === 'x' ? inputRef.current.xStack : inputRef.current.yStack;
        removeFromStack(stack, moveCode);
        stack.push(moveCode);
        if (phaseRef.current === 'fighting') flushMoveInputNow();
      } else if (e.code === 'Space') {
        e.preventDefault();
        // Space must shoot, not re-click the header button that was used last
        if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
        if (!e.repeat && phaseRef.current === 'fighting') {
          inputRef.current.fireHeldPointers.add('Space');
          inputRef.current.lastHoldFireAt = performance.now();
          triggerLocalFire(inputRef.current.localAim);
        }
      }
    };

    const onKeyUp = (e) => {
      if (e.code === 'Space') inputRef.current.fireHeldPointers.delete('Space');
      const moveCode = resolveMoveKeyCode(e);
      if (!moveCode) return;
      const info = KEY_TO_AXIS[moveCode];
      const stack = info.axis === 'x' ? inputRef.current.xStack : inputRef.current.yStack;
      if (removeFromStack(stack, moveCode) && phaseRef.current === 'fighting') {
        flushMoveInputNow();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) clearAllInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllInputs);
    window.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      window.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socketId]);

  // Main 60-144fps requestAnimationFrame loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();

    const renderFrame = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      const live = liveRef.current;
      const inp = inputRef.current;
      const canvas = canvasRef.current;
      const curPhase = phaseRef.current;
      const curPlayers = playersRef.current;

      // 1. Local Tank: Exact Shared-Physics Client-Side Prediction (60-144fps, corner-assist, zero stutter!)
      const myRender = live.renderTanks[socketId];
      const myServer = live.serverTanks[socketId];
      if (curPhase === 'fighting' && myRender && myServer?.alive) {
        const { mx, my } = readMoveVector();

        // Update local aim from mouse or right virtual joystick
        if (inp.joyAim.active && Math.hypot(inp.joyAim.x, inp.joyAim.y) > 0.15) {
          inp.localAim = Math.atan2(inp.joyAim.y, inp.joyAim.x);
          inp.hasLocalAim = true;
        } else if (inp.mouseWorld) {
          inp.localAim = Math.atan2(inp.mouseWorld.y - myRender.y, inp.mouseWorld.x - myRender.x);
          inp.hasLocalAim = true;
        } else if (Math.hypot(mx, my) > 0.2 && !inp.hasLocalAim) {
          inp.localAim = Math.atan2(my, mx);
        }

        // Hold-to-fire for both PC mouse hold AND mobile L/R SHOT triggers
        if (
          (inp.mouseDown || inp.fireHeldPointers.size > 0) &&
          now - inp.lastHoldFireAt >= TANK_CONFIG.FIRE_COOLDOWN_MS + 35
        ) {
          inp.lastHoldFireAt = now;
          triggerLocalFire(inp.localAim);
        }

        // Send movement instantaneously on stop/sharp flip/round-start; throttle continuous analog stick at 40Hz (25ms)
        const moveDelta = Math.hypot(mx - inp.lastSentMx, my - inp.lastSentMy);
        const stoppedNow =
          mx === 0 && my === 0 && (inp.lastSentMx !== 0 || inp.lastSentMy !== 0);
        const sharpMoveChange = moveDelta > 0.35;
        const analogMoveReady = moveDelta > 0.035 && now - inp.lastMoveSentAt >= 25;
        const aimChanged =
          inp.lastSentAim === null || angleDiff(inp.localAim, inp.lastSentAim) > 0.05;

        if (stoppedNow || sharpMoveChange || analogMoveReady || (aimChanged && now - inp.lastSentAt >= 40)) {
          inp.seq += 1;
          inp.lastSentMx = Math.round(mx * 1000) / 1000;
          inp.lastSentMy = Math.round(my * 1000) / 1000;
          inp.lastSentAim = Math.round(inp.localAim * 1000) / 1000;
          inp.lastSentAt = now;
          if (stoppedNow || sharpMoveChange || analogMoveReady) {
            inp.lastMoveSentAt = now;
          }
          onSendInputRef.current(inp.lastSentMx, inp.lastSentMy, inp.lastSentAim, inp.seq);
        }

        const isSpeed = Boolean(myServer.speed);
        const spd = TANK_CONFIG.TANK_SPEED * (isSpeed ? TANK_CONFIG.SPEED_MULT : 1);
        const stepped = moveTankStep(myRender, mx, my, spd, dt, live.wallRects);
        myRender.x = stepped.x;
        myRender.y = stepped.y;
        myRender.vx = stepped.vx;
        myRender.vy = stepped.vy;

        // Align tank treads along ACTUAL slide direction (so sliding along a wall stays flush, 45° diagonals stay crisp!)
        const actualSpd = Math.hypot(stepped.movedX, stepped.movedY) / dt;
        if (actualSpd > 14) {
          const moveAng = Math.atan2(stepped.movedY, stepped.movedX);
          myRender.hullAngle = lerpAxisAngle(
            myRender.hullAngle ?? moveAng,
            moveAng,
            1 - Math.exp(-16 * dt)
          );
          // Animate treads forward or backward based on motion projection onto hullAngle
          const forwardProj =
            stepped.movedX * Math.cos(myRender.hullAngle) +
            stepped.movedY * Math.sin(myRender.hullAngle);
          myRender.treadOffset = ((myRender.treadOffset || 0) + forwardProj) % 6;
        }

        inp.pendingSteps.push({
          perfAt: now,
          mx,
          my,
          dt,
          speed: isSpeed,
          seq: inp.seq,
        });
        const pruneBefore = now - 1200;
        if (inp.pendingSteps.length > 60 && inp.pendingSteps[0].perfAt < pruneBefore) {
          let cut = 0;
          while (cut < inp.pendingSteps.length && inp.pendingSteps[cut].perfAt < pruneBefore) {
            cut++;
          }
          if (cut > 0) inp.pendingSteps.splice(0, cut);
        }

        // Smooth continuous drift bleed when genuinely divergent (e.g. tank-to-tank bump)
        if (Math.hypot(live.corrX, live.corrY) > 0.1) {
          const ease = 1 - Math.exp(-8 * dt);
          const stepX = live.corrX * ease;
          const stepY = live.corrY * ease;
          const eased = resolveCircleWallCollisions(
            myRender.x + stepX,
            myRender.y + stepY,
            TANK_CONFIG.TANK_RADIUS,
            live.wallRects
          );
          myRender.x = eased.x;
          myRender.y = eased.y;
          live.corrX -= stepX;
          live.corrY -= stepY;
        } else {
          live.corrX = 0;
          live.corrY = 0;
        }
        myRender.aim = inp.localAim;
      }

      // 2. Adaptive Monotonic Snapshot Interpolation Buffer for Remote Tanks & Bullets
      const snaps = live.snapshots;
      let renderBullets = [];

      if (snaps.length > 0) {
        const interpDelay = Math.max(
          BASE_INTERP_DELAY_MS,
          Math.min(MAX_INTERP_DELAY_MS, 62 + live.jitterMs * 1.4)
        );
        const estServerNow =
          live.serverOffsetPerf !== null ? now + live.serverOffsetPerf : snaps[snaps.length - 1].serverT;
        const rawRenderT = estServerNow - interpDelay;
        if (live.lastRenderT === null || Math.abs(rawRenderT - live.lastRenderT) > 350) {
          live.lastRenderT = rawRenderT;
        } else {
          // Strictly monotonic so remote tanks & bullets never twitch backward on jitter adjustments
          live.lastRenderT = Math.max(live.lastRenderT, rawRenderT);
        }
        const renderT = live.lastRenderT;

        // Find bracketing pair (s0, s1) where s0.serverT <= renderT <= s1.serverT
        let s0 = snaps[0];
        let s1 = snaps[snaps.length - 1];
        let bracketed = false;

        if (snaps.length >= 2 && renderT <= snaps[snaps.length - 1].serverT) {
          for (let i = snaps.length - 2; i >= 0; i--) {
            if (snaps[i].serverT <= renderT) {
              s0 = snaps[i];
              s1 = snaps[i + 1];
              bracketed = true;
              break;
            }
          }
          if (!bracketed) {
            s0 = snaps[0];
            s1 = snaps[1];
            bracketed = true;
          }
        }

        if (bracketed) {
          const span = Math.max(1, s1.serverT - s0.serverT);
          const alpha = Math.max(0, Math.min(1, (renderT - s0.serverT) / span));

          // Interpolate remote tanks
          for (const [id, t1] of Object.entries(s1.tanks || {})) {
            if (id === socketId) continue;
            const rt = live.renderTanks[id];
            if (!rt) continue;
            const t0 = s0.tanks?.[id];
            const nx = t0 ? t0.x + (t1.x - t0.x) * alpha : t1.x;
            const ny = t0 ? t0.y + (t1.y - t0.y) * alpha : t1.y;
            const dx = nx - rt.x;
            const dy = ny - rt.y;
            const stepSpd = Math.hypot(dx, dy) / dt;
            if (stepSpd > 14) {
              const ang = Math.atan2(dy, dx);
              rt.hullAngle = lerpAxisAngle(rt.hullAngle ?? t1.aim, ang, 1 - Math.exp(-15 * dt));
              const proj = dx * Math.cos(rt.hullAngle) + dy * Math.sin(rt.hullAngle);
              rt.treadOffset = ((rt.treadOffset || 0) + proj) % 6;
            } else if (Math.hypot(t1.vx || 0, t1.vy || 0) > 14) {
              rt.hullAngle = lerpAxisAngle(
                rt.hullAngle ?? t1.aim,
                Math.atan2(t1.vy, t1.vx),
                1 - Math.exp(-12 * dt)
              );
            }
            rt.x = nx;
            rt.y = ny;
            rt.aim = t0 ? lerpAngle(t0.aim, t1.aim, alpha) : t1.aim;
          }

          // Interpolate bullets cleanly by id
          const b0Map = new Map();
          for (const b of s0.bullets || []) b0Map.set(b.id, b);
          for (const b1 of s1.bullets || []) {
            const b0 = b0Map.get(b1.id);
            if (b0 && b0.bounces === b1.bounces) {
              renderBullets.push({
                rx: b0.x + (b1.x - b0.x) * alpha,
                ry: b0.y + (b1.y - b0.y) * alpha,
                vx: b1.vx,
                vy: b1.vy,
                color: b1.color,
              });
            } else {
              // Just spawned or bounced within this 33ms tick: step gently backward from s1
              const deltaSec = Math.max(-0.033, Math.min(0, (renderT - s1.serverT) / 1000));
              renderBullets.push({
                rx: b1.x + b1.vx * deltaSec,
                ry: b1.y + b1.vy * deltaSec,
                vx: b1.vx,
                vy: b1.vy,
                color: b1.color,
              });
            }
          }
        } else {
          // Latest snapshot ahead of buffer: gently extrapolate up to 65ms
          const last = snaps[snaps.length - 1];
          const extraSec = Math.max(0, Math.min(0.065, (renderT - last.serverT) / 1000));
          for (const [id, st] of Object.entries(last.tanks || {})) {
            if (id === socketId) continue;
            const rt = live.renderTanks[id];
            if (!rt) continue;
            const vx = st.vx || 0;
            const vy = st.vy || 0;
            const target =
              Math.hypot(vx, vy) > 1
                ? resolveCircleWallCollisions(
                    st.x + vx * extraSec,
                    st.y + vy * extraSec,
                    TANK_CONFIG.TANK_RADIUS,
                    live.wallRects
                  )
                : { x: st.x, y: st.y };
            const smooth = 1 - Math.exp(-16 * dt);
            const dx = (target.x - rt.x) * smooth;
            const dy = (target.y - rt.y) * smooth;
            rt.x += dx;
            rt.y += dy;
            if (Math.hypot(vx, vy) > 14) {
              rt.hullAngle = lerpAxisAngle(
                rt.hullAngle ?? st.aim,
                Math.atan2(vy, vx),
                1 - Math.exp(-14 * dt)
              );
              const proj = dx * Math.cos(rt.hullAngle) + dy * Math.sin(rt.hullAngle);
              rt.treadOffset = ((rt.treadOffset || 0) + proj) % 6;
            }
            rt.aim = lerpAngle(rt.aim ?? st.aim, st.aim, 1 - Math.exp(-20 * dt));
          }
          for (const b of last.bullets || []) {
            renderBullets.push({
              rx: b.x + b.vx * extraSec,
              ry: b.y + b.vy * extraSec,
              vx: b.vx,
              vy: b.vy,
              color: b.color,
            });
          }
        }
      }

      // 3. Draw Canvas (zero expensive shadowBlur!)
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const W = TANK_CONFIG.WIDTH;
        const H = TANK_CONFIG.HEIGHT;
        const cssScale = canvasCssWidthRef.current / W;
        const scale = cssScale * Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(W * scale);
        const targetH = Math.round(H * scale);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        ctx.save();
        ctx.scale(targetW / W, targetH / H);

        // Arena Floor
        ctx.fillStyle = '#090e1a';
        ctx.fillRect(0, 0, W, H);

        // Tactical Grid
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = TANK_CONFIG.CELL; gx < W; gx += TANK_CONFIG.CELL) {
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, H);
        }
        for (let gy = TANK_CONFIG.CELL; gy < H; gy += TANK_CONFIG.CELL) {
          ctx.moveTo(0, gy);
          ctx.lineTo(W, gy);
        }
        ctx.stroke();

        // Shrinking Danger Zone overlay
        if (live.zoneRadius < TANK_CONFIG.ZONE_START_RADIUS - 1) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, W, H);
          ctx.arc(W / 2, H / 2, live.zoneRadius, 0, Math.PI * 2, true);
          ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
          ctx.fill('evenodd');

          ctx.beginPath();
          ctx.arc(W / 2, H / 2, live.zoneRadius, 0, Math.PI * 2);
          ctx.setLineDash([10, 6]);
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#fb7185';
          ctx.stroke();
          ctx.restore();
        }

        // Item Crates
        for (const cr of live.crates) {
          const meta = ITEM_META[cr.type] || ITEM_META.triple;
          const pulse = 1 + Math.sin(now * 0.006 + cr.x) * 0.08;
          ctx.save();
          ctx.translate(cr.x, cr.y);
          ctx.scale(pulse, pulse);

          ctx.fillStyle = 'rgba(14, 20, 36, 0.92)';
          ctx.strokeStyle = meta.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(-13, -13, 26, 26, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = meta.color;
          ctx.font = '700 14px "Be Vietnam Pro", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(meta.short, 0, 1);
          ctx.restore();
        }

        // 1-Bounce Aim Preview Ray (Local alive tank)
        if (curPhase === 'fighting' && myRender && myServer?.alive && live.wallRects.length > 0) {
          const hasLaser = myServer.weapon === 'laser';
          const rayPts = traceBounceRay(myRender.x, myRender.y, myRender.aim, live.wallRects, {
            maxBounces: hasLaser ? TANK_CONFIG.LASER_BOUNCES : 1,
            maxTotalDist: hasLaser ? TANK_CONFIG.LASER_RANGE : 620,
            postBounceCap: hasLaser ? null : 185,
            inflate: hasLaser ? 0 : TANK_CONFIG.BULLET_RADIUS,
          });
          if (rayPts.length >= 2) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(rayPts[0].x, rayPts[0].y);
            for (let i = 1; i < rayPts.length; i++) {
              ctx.lineTo(rayPts[i].x, rayPts[i].y);
            }
            ctx.setLineDash(hasLaser ? [8, 4] : [6, 7]);
            ctx.lineWidth = hasLaser ? 2 : 1.5;
            const suicidal = !hasLaser && !myServer.shield && shotComesBack(myRender.x, myRender.y, myRender.aim, live.wallRects);
            const guide = suicidal ? 'rgba(251, 80, 100, 0.95)' : 'rgba(34, 211, 238, 0.34)';
            ctx.strokeStyle = hasLaser ? 'rgba(192, 132, 252, 0.6)' : guide;
            ctx.stroke();

            if (rayPts.length >= 3) {
              ctx.setLineDash([]);
              ctx.fillStyle = hasLaser ? '#c084fc' : suicidal ? guide : 'rgba(34, 211, 238, 0.65)';
              ctx.beginPath();
              ctx.arc(rayPts[1].x, rayPts[1].y, 3.2, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
        }

        // Maze Walls
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        for (const r of live.wallRects) ctx.fillRect(r.x1, r.y1 + 4, r.x2 - r.x1, r.y2 - r.y1);
        ctx.fillStyle = '#3d5183';
        for (const r of live.wallRects) ctx.fillRect(r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1);
        ctx.fillStyle = '#7189c4';
        for (const r of live.wallRects) ctx.fillRect(r.x1, r.y1, r.x2 - r.x1, 2);

        // Active Laser Beams
        for (let i = live.beams.length - 1; i >= 0; i--) {
          const bm = live.beams[i];
          const age = now - bm.bornAt;
          if (age > 300) {
            live.beams.splice(i, 1);
            continue;
          }
          const alpha = 1 - age / 300;
          if (bm.points.length >= 2) {
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(bm.points[0].x, bm.points[0].y);
            for (let k = 1; k < bm.points.length; k++) ctx.lineTo(bm.points[k].x, bm.points[k].y);
            ctx.globalAlpha = alpha * 0.55;
            ctx.lineWidth = 10;
            ctx.strokeStyle = bm.color;
            ctx.stroke();

            ctx.globalAlpha = alpha;
            ctx.lineWidth = 3.2;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
            ctx.restore();
          }
        }

        // Ricochet Bullets (GPU-friendly halo instead of slow shadowBlur)
        for (const b of renderBullets) {
          const col = b.color || '#22d3ee';
          ctx.save();
          ctx.strokeStyle = col;
          ctx.globalAlpha = 0.36;
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(b.rx, b.ry);
          ctx.lineTo(b.rx - b.vx * 0.024, b.ry - b.vy * 0.024);
          ctx.stroke();

          ctx.globalAlpha = 0.28;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(b.rx, b.ry, TANK_CONFIG.BULLET_RADIUS + 4.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = 1;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(b.rx, b.ry, TANK_CONFIG.BULLET_RADIUS, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Tanks
        for (const [id, rt] of Object.entries(live.renderTanks)) {
          if (!rt.alive) continue;
          const isSelf = id === socketId;
          const pInfo = curPlayers?.[id];
          const col = rt.color || PLAYER_COLORS[0];

          ctx.save();
          ctx.translate(rt.x, rt.y);

          if (rt.speed) {
            ctx.beginPath();
            ctx.arc(0, 0, TANK_CONFIG.TANK_RADIUS + 6, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          if (rt.shield) {
            ctx.beginPath();
            ctx.arc(0, 0, TANK_CONFIG.TANK_RADIUS + 8, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(52, 211, 153, 0.12)';
            ctx.strokeStyle = '#34d399';
            ctx.lineWidth = 2;
            ctx.fill();
            ctx.stroke();
          }

          if (isSelf) {
            ctx.beginPath();
            ctx.arc(0, 0, TANK_CONFIG.TANK_RADIUS + 3.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(248, 250, 252, 0.14)';
            ctx.fill();
          }

          // Snug body: stays inside the 15px hit circle at any angle
          ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
          ctx.beginPath();
          ctx.ellipse(1.5, 4, 14, 13, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.save();
          ctx.rotate(rt.hullAngle ?? rt.aim ?? 0);
          ctx.fillStyle = '#1a2338';
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.lineWidth = 0.8;
          for (const ty of [-12, 6]) {
            ctx.beginPath();
            ctx.roundRect(-13.5, ty, 27, 6, 2.5);
            ctx.fill();
            ctx.stroke();
          }

          // Tread ticks roll along both tracks while driving
          ctx.fillStyle = 'rgba(203, 213, 225, 0.6)';
          const tOff = (((rt.treadOffset || 0) % 6) + 6) % 6;
          for (let tx = -10 + tOff; tx <= 10; tx += 6) {
            ctx.fillRect(tx - 0.8, -11, 1.6, 4);
            ctx.fillRect(tx - 0.8, 7, 1.6, 4);
          }

          ctx.fillStyle = col;
          ctx.strokeStyle = 'rgba(5, 8, 16, 0.75)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(-12, -8, 24, 16, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = 'rgba(5, 8, 16, 0.28)';
          ctx.fillRect(-10.5, -5, 3, 10); // Engine grille marks the back
          ctx.restore();

          // Rotating Turret & Barrel
          ctx.save();
          ctx.rotate(rt.aim ?? 0);
          ctx.fillStyle = ITEM_META[rt.weapon]?.color || '#e8eefc';
          ctx.strokeStyle = 'rgba(5, 8, 16, 0.8)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(4, -3.2, TANK_CONFIG.BARREL_LENGTH - 3, 6.4, 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
          ctx.beginPath();
          ctx.arc(-1.5, -1.5, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Name tag: readable on small screens too, never cut off by the arena edge
          const nameSize = Math.max(11, 9.5 / cssScale);
          const name = shortName(pInfo?.name, cssScale < 0.65 ? 9 : 16);
          ctx.font = `${isSelf ? '800' : '700'} ${nameSize}px "Be Vietnam Pro", sans-serif`;
          ctx.textAlign = 'center';
          const drawBelow = rt.y < TANK_CONFIG.TANK_RADIUS + 12 + nameSize;
          ctx.textBaseline = drawBelow ? 'top' : 'bottom';
          const belowTank = TANK_CONFIG.TANK_RADIUS + 6 + (rt.maxHp > 1 ? 7 : 0) + (isSelf ? 7 : 0);
          const ammoOnTop = isSelf && rt.y > H - 40; // No room left under the tank
          const nameY = drawBelow ? belowTank : -TANK_CONFIG.TANK_RADIUS - (ammoOnTop ? 12 : 6);
          const halfW = ctx.measureText(name).width / 2 + 7;
          const nameX = Math.max(halfW, Math.min(W - halfW, rt.x)) - rt.x;
          ctx.lineJoin = 'round';
          ctx.lineWidth = nameSize * 0.28;
          ctx.strokeStyle = 'rgba(5, 8, 16, 0.85)';
          ctx.strokeText(name, nameX, nameY);
          ctx.fillStyle = isSelf ? '#ffffff' : '#cbd5e1';
          ctx.fillText(name, nameX, nameY);

          // Shells you may still fire: five can be in the air at once
          if (isSelf) {
            const left = countShellsLeft();
            const dotY = ammoOnTop
              ? -TANK_CONFIG.TANK_RADIUS - 7
              : TANK_CONFIG.TANK_RADIUS + 8 + (rt.maxHp > 1 ? 7 : 0);
            for (let i = 0; i < TANK_CONFIG.MAX_ACTIVE_BULLETS; i++) {
              ctx.beginPath();
              ctx.arc((i - (TANK_CONFIG.MAX_ACTIVE_BULLETS - 1) / 2) * 6, dotY, 2, 0, Math.PI * 2);
              ctx.fillStyle = i < left ? '#fde68a' : 'rgba(148, 163, 184, 0.3)';
              ctx.fill();
            }
          }

          // HP Pips below tank (when maxHp > 1)
          if (rt.maxHp > 1) {
            const pipW = 8;
            const gap = 3;
            const totalW = rt.maxHp * pipW + (rt.maxHp - 1) * gap;
            const startX = -totalW / 2;
            const yPip = TANK_CONFIG.TANK_RADIUS + 6;
            for (let hpI = 0; hpI < rt.maxHp; hpI++) {
              ctx.fillStyle = hpI < rt.hp ? col : 'rgba(148, 163, 184, 0.22)';
              ctx.fillRect(startX + hpI * (pipW + gap), yPip, pipW, 4);
            }
          }

          ctx.restore();
        }

        // Expanding Impact Rings
        for (let i = live.rings.length - 1; i >= 0; i--) {
          const rg = live.rings[i];
          const age = now - rg.bornAt;
          if (age > 340) {
            live.rings.splice(i, 1);
            continue;
          }
          const t = age / 340;
          ctx.save();
          ctx.beginPath();
          ctx.arc(rg.x, rg.y, 10 + t * rg.maxR, 0, Math.PI * 2);
          ctx.strokeStyle = rg.color;
          ctx.globalAlpha = 1 - t;
          ctx.lineWidth = 2.5 * (1 - t * 0.5);
          ctx.stroke();
          ctx.restore();
        }

        // Particles
        for (let i = live.particles.length - 1; i >= 0; i--) {
          const pt = live.particles[i];
          const age = now - pt.bornAt;
          if (age > pt.lifeMs) {
            live.particles.splice(i, 1);
            continue;
          }
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vx *= 0.94;
          pt.vy *= 0.94;
          const alpha = 1 - age / pt.lifeMs;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.r * (0.4 + alpha * 0.6), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.restore();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socketId]);

  // PC Mouse Aim & Click Fire Handlers on Canvas
  const updateMouseWorldFromEvent = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const wx = ((e.clientX - rect.left) / rect.width) * TANK_CONFIG.WIDTH;
    const wy = ((e.clientY - rect.top) / rect.height) * TANK_CONFIG.HEIGHT;
    inputRef.current.mouseWorld = { x: wx, y: wy };
    return { x: wx, y: wy };
  };

  const handleCanvasPointerMove = (e) => {
    if (!isTouchPointer(e) || inputRef.current.mouseDown) updateMouseWorldFromEvent(e);
  };

  const handleCanvasPointerDown = (e) => {
    if (e.button !== 0 || tank.phase !== 'fighting') return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // Keep aiming when the cursor slips off the arena
    } catch {
      // ignore synthetic events without pointer capture
    }
    const pt = updateMouseWorldFromEvent(e);
    const myRender = liveRef.current.renderTanks[socketId];
    if (pt && myRender) {
      inputRef.current.localAim = Math.atan2(pt.y - myRender.y, pt.x - myRender.x);
      inputRef.current.hasLocalAim = true;
    }
    inputRef.current.mouseDown = true;
    inputRef.current.lastHoldFireAt = performance.now();
    triggerLocalFire(inputRef.current.localAim);
  };

  const handleCanvasPointerUp = (e) => {
    inputRef.current.mouseDown = false;
    // A lifted finger points nowhere: without this the turret would jump back to the tapped spot
    if (isTouchPointer(e)) inputRef.current.mouseWorld = null;
  };

  // Zero-Re-Render Virtual Joystick Handlers (direct DOM transform — 0 React renders on touchmove!)
  const setMoveKnobDom = (dx, dy, active) => {
    if (moveKnobRef.current) {
      moveKnobRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    }
    if (moveBaseRef.current) {
      moveBaseRef.current.classList.toggle(styles.joyActive, active);
    }
  };

  const setAimKnobDom = (dx, dy, active) => {
    if (aimKnobRef.current) {
      aimKnobRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    }
    if (aimBaseRef.current) {
      aimBaseRef.current.classList.toggle(styles.joyActiveAim, active);
    }
  };

  const onMoveJoyDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const maxR = Math.max(22, rect.width * 0.37);
    const ox = rect.left + rect.width / 2;
    const oy = rect.top + rect.height / 2;
    const shaped = shapeJoystickVector(e.clientX - ox, e.clientY - oy, maxR);
    inputRef.current.joyMove = {
      active: true,
      pointerId: e.pointerId,
      x: shaped.x,
      y: shaped.y,
      ox,
      oy,
      maxR,
    };
    setMoveKnobDom(shaped.knobX, shaped.knobY, true);
    if (phaseRef.current === 'fighting') flushMoveInputNow();
  };

  const onMoveJoyMove = (e) => {
    const jm = inputRef.current.joyMove;
    // A thumb still on the stick after a banner made it let go: take it up again
    if (!jm.active && e.pointerType === 'touch') onMoveJoyDown(e);
    if (!jm.active || jm.pointerId !== e.pointerId) return;
    const maxR = jm.maxR || 34;
    const shaped = shapeJoystickVector(e.clientX - jm.ox, e.clientY - jm.oy, maxR);
    jm.x = shaped.x;
    jm.y = shaped.y;
    setMoveKnobDom(shaped.knobX, shaped.knobY, true);
  };

  const onMoveJoyUp = (e) => {
    const jm = inputRef.current.joyMove;
    if (jm.pointerId !== e.pointerId) return;
    inputRef.current.joyMove = { active: false, pointerId: null, x: 0, y: 0, ox: 0, oy: 0, maxR: 34 };
    setMoveKnobDom(0, 0, false);
    if (phaseRef.current === 'fighting') flushMoveInputNow(true);
  };

  const onAimJoyDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const maxR = Math.max(22, rect.width * 0.37);
    const ox = rect.left + rect.width / 2;
    const oy = rect.top + rect.height / 2;
    const dx = e.clientX - ox;
    const dy = e.clientY - oy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const nx = dist > 3 ? (dx / dist) * (clamped / maxR) : 0;
    const ny = dist > 3 ? (dy / dist) * (clamped / maxR) : 0;
    inputRef.current.joyAim = { active: true, pointerId: e.pointerId, x: nx, y: ny, ox, oy, maxR };
    inputRef.current.mouseWorld = null;
    if (dist > 6) {
      inputRef.current.localAim = Math.atan2(ny, nx);
      inputRef.current.hasLocalAim = true;
    }
    setAimKnobDom(nx * maxR, ny * maxR, true);
  };

  const onAimJoyMove = (e) => {
    const ja = inputRef.current.joyAim;
    if (!ja.active && e.pointerType === 'touch') onAimJoyDown(e);
    if (!ja.active || ja.pointerId !== e.pointerId) return;
    const maxR = ja.maxR || 34;
    const dx = e.clientX - ja.ox;
    const dy = e.clientY - ja.oy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const nx = dist > 3 ? (dx / dist) * (clamped / maxR) : 0;
    const ny = dist > 3 ? (dy / dist) * (clamped / maxR) : 0;
    ja.x = nx;
    ja.y = ny;
    if (dist > 6) {
      inputRef.current.localAim = Math.atan2(ny, nx);
      inputRef.current.hasLocalAim = true;
    }
    setAimKnobDom(nx * maxR, ny * maxR, true);
  };

  const onAimJoyUp = (e) => {
    const ja = inputRef.current.joyAim;
    if (ja.pointerId !== e.pointerId) return;
    inputRef.current.joyAim = { active: false, pointerId: null, x: 0, y: 0, ox: 0, oy: 0, maxR: 34 };
    setAimKnobDom(0, 0, false);
  };

  // Dedicated L & R top-corner SHOT triggers (multi-touch hold-to-fire)
  const onFireTriggerDown = (side, e) => {
    e.preventDefault();
    if (!canShoot) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without pointer capture
    }
    inputRef.current.fireHeldPointers.add(e.pointerId);
    inputRef.current.lastHoldFireAt = performance.now();
    setFirePressed((prev) => ({ ...prev, [side]: true }));
    triggerLocalFire(inputRef.current.localAim);
  };

  const onFireTriggerUp = (side, e) => {
    inputRef.current.fireHeldPointers.delete(e.pointerId);
    setFirePressed((prev) => ({ ...prev, [side]: false }));
  };

  const myHudTank = hudTanks[socketId];
  const isMeDead = Boolean(myHudTank && !myHudTank.alive) || Boolean(tank.eliminated?.[socketId]);
  const isTeamMode = Boolean(tank.teamMap);
  const canShoot = Boolean(socketId) && !isMeDead && tank.phase === 'fighting';

  // The SHOT button switches off under the finger when the tank blows up, so its release may never arrive
  useEffect(() => {
    if (canShoot) return;
    inputRef.current.mouseDown = false;
    inputRef.current.fireHeldPointers.clear();
    setFirePressed({ left: false, right: false });
  }, [canShoot]);

  const stageInlineStyle = landscapeBox ? { gap: `${landscapeBox.gap}px` } : undefined;
  const wingInlineStyle = landscapeBox ? { width: `${landscapeBox.wingW}px` } : undefined;
  const arenaInlineStyle = landscapeBox
    ? { width: `${landscapeBox.width}px`, height: `${landscapeBox.height}px` }
    : undefined;

  return (
    <GameShell
      title="Xe Tăng Nảy Đạn"
      roomId={roomId}
      playersList={activePlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!tank.eliminated?.[socketId] && tank.phase !== 'game_over'}
      compactLandscape
      wideStage
    >
      <div ref={wrapRef} className={styles.wrap}>
        {/* Top Match HUD Bar */}
        <div className={styles.hudBar}>
          <div className={styles.roundInfo}>
            <span className={`${styles.roundBadge} tabular-nums`}>
              Round {tank.round}
              <span className={styles.roundGoal}> • Đích {tank.targetScore}đ</span>
            </span>
            <span
              className={`${styles.zoneBadge} ${zoneSecLeft === 0 ? styles.zoneActive : ''} tabular-nums`}
            >
              {zoneSecLeft > 0 ? `Vòng bo: ${zoneSecLeft}s` : 'Vòng bo đang thu!'}
            </span>
            {isHybrid && (
              <button
                type="button"
                className={`${styles.touchToggleBtn} ${touchUiVisible ? styles.touchToggleOn : ''}`}
                onClick={() => {
                  manualTouchToggleRef.current = true;
                  releaseGamepad();
                  setTouchUiVisible((v) => !v);
                }}
                aria-pressed={touchUiVisible}
              >
                {touchUiVisible ? 'Ẩn tay cầm' : 'Tay cầm'}
              </button>
            )}
          </div>

          {/* Live Round Scoreboard (Team 2v2 Banner + Per-Player Alive/Buff Chips) */}
          {isTeamMode && (
            <div className={styles.teamScoreRow}>
              <div className={styles.teamPill} style={{ '--t-col': TEAM_COLORS.A }}>
                <span className={styles.teamLabel}>{TEAM_LABELS.A}</span>
                <strong className="tabular-nums">{tank.scores?.A ?? 0}</strong>
              </div>
              <span className={styles.teamVs}>VS</span>
              <div className={styles.teamPill} style={{ '--t-col': TEAM_COLORS.B }}>
                <strong className="tabular-nums">{tank.scores?.B ?? 0}</strong>
                <span className={styles.teamLabel}>{TEAM_LABELS.B}</span>
              </div>
            </div>
          )}

          <div className={`${styles.playerHudGrid} ${activePlayers.length > 2 ? styles.hudMany : ''}`}>
            {activePlayers.map((p, idx) => {
              const ht = hudTanks[p.id];
              const av = sanitizeAvatar(p.avatar);
              const teamId = tank.teamMap?.[p.id];
              const col = teamId
                ? TEAM_COLORS[teamId]
                : PLAYER_COLORS[(p.slotIndex ?? idx) % PLAYER_COLORS.length];
              const dead = Boolean((ht && !ht.alive) || tank.eliminated?.[p.id]);
              const weaponMeta = ht?.weapon && ht.weapon !== 'normal' ? ITEM_META[ht.weapon] : null;
              return (
                <div
                  key={p.id}
                  className={`${styles.hudPlayerChip} ${dead ? styles.hudDead : ''} ${
                    p.id === socketId ? styles.hudSelf : ''
                  }`}
                  style={{ '--p-col': col }}
                >
                  <span className={styles.hudEmoji} style={{ background: av.color }}>
                    {av.emoji}
                  </span>
                  <div className={styles.hudMeta}>
                    <span className={styles.hudName}>{p.name}</span>
                    <div className={styles.hudSub}>
                      {teamId && (
                        <span className={styles.hudTeam} style={{ color: col }}>
                          {teamId === 'A' ? 'Xanh' : 'Đỏ'}
                        </span>
                      )}
                      {ht && ht.maxHp > 1 && !dead && (
                        <span className="tabular-nums" aria-label={`Còn ${ht.hp} trên ${ht.maxHp} máu`}>
                          {'♥\uFE0E'} {ht.hp}/{ht.maxHp}
                        </span>
                      )}
                      {dead && <span className={styles.deadTag}>Nổ</span>}
                      {weaponMeta && !dead && (
                        <span className={styles.buffTag} style={{ color: weaponMeta.color }}>
                          {weaponMeta.short} <span className={styles.buffLabel}>{weaponMeta.label}</span>
                        </span>
                      )}
                      {ht?.shield && !dead && (
                        <span className={styles.buffTag} style={{ color: ITEM_META.shield.color }}>
                          🛡
                        </span>
                      )}
                      {ht?.speed && !dead && (
                        <span className={styles.buffTag} style={{ color: ITEM_META.speed.color }}>
                          {ITEM_META.speed.short}
                        </span>
                      )}
                    </div>
                  </div>
                  {!isTeamMode && (
                    <strong className={`${styles.hudScore} tabular-nums`} style={{ color: col }}>
                      {tank.scores?.[p.id] ?? 0}
                    </strong>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Dual-Wing Stage: [Left Wing] [13:9 Arena Canvas] [Right Wing] */}
        <div
          ref={stageRef}
          className={`${styles.arenaStage} ${touchUiVisible ? styles.arenaStageTouch : ''} ${
            landscapeBox ? styles.arenaStageLandscape : ''
          }`}
          style={stageInlineStyle}
        >
          {touchUiVisible && (
            <div ref={holdStill} data-wing className={`${styles.controlWing} ${styles.wingLeft}`} style={wingInlineStyle}>
              <button
                type="button"
                className={`${styles.triggerBtn} ${firePressed.left ? styles.triggerPressed : ''}`}
                disabled={!canShoot}
                onPointerDown={(e) => onFireTriggerDown('left', e)}
                onPointerUp={(e) => onFireTriggerUp('left', e)}
                onLostPointerCapture={(e) => onFireTriggerUp('left', e)}
                onPointerCancel={(e) => onFireTriggerUp('left', e)}
                aria-label="Nút bắn bên trái"
              >
                <span className={styles.triggerText}>SHOT</span>
              </button>

              <div className={styles.joyCol}>
                <div
                  ref={moveBaseRef}
                  className={styles.joyBase}
                  onPointerDown={onMoveJoyDown}
                  onPointerMove={onMoveJoyMove}
                  onPointerUp={onMoveJoyUp}
                  onPointerCancel={onMoveJoyUp}
                  onLostPointerCapture={onMoveJoyUp}
                  role="application"
                  aria-label="Cần di chuyển xe tăng"
                >
                  <div ref={moveKnobRef} className={styles.joyKnob} />
                </div>
                <span className={styles.joyLabel}>Di chuyển</span>
              </div>
            </div>
          )}

          {/* Canvas Arena */}
          <div ref={arenaRef} className={styles.arenaFrame} style={arenaInlineStyle}>
            <canvas
              data-glow
              ref={canvasRef}
              className={styles.canvas}
              onPointerMove={handleCanvasPointerMove}
              onPointerDown={handleCanvasPointerDown}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onLostPointerCapture={handleCanvasPointerUp}
              role="img"
              aria-label="Đấu trường Xe Tăng Nảy Đạn"
            />

            {/* Eliminated spectator status pill */}
            {isMeDead && tank.phase === 'fighting' && (
              <div className={styles.spectatePill}>
                Xe bạn đã nổ — đang xem trận
              </div>
            )}

            {/* Round End Banner */}
            {tank.phase === 'round_end' && tank.roundEndInfo && (
              <div className={styles.roundBanner} role="status">
                <div className={styles.roundBannerTitle}>
                  {tank.roundEndInfo.reason === 'round_draw'
                    ? `Hòa Round ${tank.roundEndInfo.round}!`
                    : `${tank.roundEndInfo.winnerName || 'Chiến thắng'} +1 điểm!`}
                </div>
                <div className={styles.roundBannerSub}>Chuẩn bị sang Round tiếp theo...</div>
              </div>
            )}
          </div>

          {touchUiVisible && (
            <div ref={holdStill} className={`${styles.controlWing} ${styles.wingRight}`} style={wingInlineStyle}>
              <button
                type="button"
                className={`${styles.triggerBtn} ${firePressed.right ? styles.triggerPressed : ''}`}
                disabled={!canShoot}
                onPointerDown={(e) => onFireTriggerDown('right', e)}
                onPointerUp={(e) => onFireTriggerUp('right', e)}
                onLostPointerCapture={(e) => onFireTriggerUp('right', e)}
                onPointerCancel={(e) => onFireTriggerUp('right', e)}
                aria-label="Nút bắn bên phải"
              >
                <span className={styles.triggerText}>SHOT</span>
              </button>

              <div className={styles.joyCol}>
                <div
                  ref={aimBaseRef}
                  className={`${styles.joyBase} ${styles.joyAim}`}
                  onPointerDown={onAimJoyDown}
                  onPointerMove={onAimJoyMove}
                  onPointerUp={onAimJoyUp}
                  onPointerCancel={onAimJoyUp}
                  onLostPointerCapture={onAimJoyUp}
                  role="application"
                  aria-label="Cần xoay nòng ngắm liên tục"
                >
                  <div ref={aimKnobRef} className={`${styles.joyKnob} ${styles.joyKnobAim}`} />
                </div>
                <span className={styles.joyLabel}>Xoay tâm</span>
              </div>
            </div>
          )}
        </div>

        {/* PC Key Hint */}
        {!touchUiVisible && socketId && (
          <div className={styles.controlsHint}>
            <span>
              <strong>WASD / Mũi tên</strong>: Di chuyển
            </span>
            <span>
              <strong>Chuột</strong>: Ngắm
            </span>
            <span>
              <strong>Click trái / Space</strong>: Bắn (giữ để bắn liên tục)
            </span>
          </div>
        )}
      </div>
    </GameShell>
  );
}
