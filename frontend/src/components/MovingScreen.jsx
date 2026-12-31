import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, sanitizeAvatar } from '../constants';
import { goalTexts } from '../../shared/movingGoals.js';
import { HOUSES } from '../../shared/movingHouses.js';
import { MOVING, aimThrow, heaveAim, heaveArc, heaveReady, isFragile, pickTarget, throwArc } from '../../shared/movingWorld.js';
import { useStillTouch } from '../hooks/useStillTouch';
import { socket } from '../socket';
import { MovingScene } from '../three/movingScene';
import { bossBrief, bossVerdict, createBoss } from '../utils/movingBoss';
import { MovingPredictor } from '../utils/movingPredictor';
import { sfx } from '../utils/sfx';
import { detectHybrid, detectTouch } from '../utils/touch';
import { isUiFocused, pressesButton } from '../utils/uiFocus';
import GameShell from './GameShell';
import { BossSays, SecretGoals } from './MovingBits';
import styles from './MovingScreen.module.css';
import { holdStill } from '../utils/lostTouch';

const ANALOG_SEND_MS = 50;
const JOY_DEADZONE = 0.16;
const MIN_ARENA_H = 170;
const PAGE_GAP = 17; // Free space kept below the last element
const PAGE_GAP_NARROW = 13; // The page has less padding there, see .workspace in GameShell
const DRAG_AIM = 16; // Pixels the thumb must slide before the throw button aims by itself
const DRAG_FULL = 78;
const MINE_MS = 700; // For so long the server's echo of my own action stays silent
const LAST_MS = 20_000;
const BOSS_AFTER_MS = 1300; // His remark comes after the message about what happened
const BOSS_MS = 5000;

const MOVE_KEYS = {
  KeyA: ['x', -1],
  ArrowLeft: ['x', -1],
  KeyD: ['x', 1],
  ArrowRight: ['x', 1],
  KeyW: ['y', -1],
  ArrowUp: ['y', -1],
  KeyS: ['y', 1],
  ArrowDown: ['y', 1],
};
const TAKE_KEYS = new Set(['Space', 'Enter', 'KeyJ', 'KeyE']);
const THROW_KEYS = new Set(['KeyK', 'KeyQ', 'ShiftLeft', 'ShiftRight']);

const clockText = (ms) => {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
};
export const Stars = ({ n, className = '' }) => (
  <span className={className} role="img" aria-label={`${n} trên 3 sao`}>
    {[0, 1, 2].map((i) => (
      <span key={i} className={i < n ? styles.starOn : styles.starOff}>
        ★
      </span>
    ))}
  </span>
);

const liveOf = (packet) => ({ loaded: packet?.n || 0, scores: packet?.s || {} });

/** link: where the match comes from. The room's socket, or a game that runs on this device when playing alone. */
export default function MovingScreen({
  roomId,
  moving,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSendInput,
  onAct,
  onChat,
  onForfeit,
  onLeave,
  link = socket,
  solo = false,
  onPause = null, // solo: stop the clock
  children = null,
}) {
  const wrapRef = useRef(null);
  const stageRef = useRef(null);
  const arenaRef = useRef(null);
  const viewportRef = useRef(null);
  const clockRef = useRef(null);
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const takeRef = useRef(null);
  const throwRef = useRef(null);
  const targetRef = useRef(null);
  const truckRef = useRef(null);
  const hudRef = useRef(null);
  const feedRef = useRef(null);
  const tagRefs = useRef(new Map());

  const sceneRef = useRef(null);
  const predictorRef = useRef(null);
  if (!predictorRef.current) predictorRef.current = new MovingPredictor(socketId);
  const inputRef = useRef({
    keys: [], // Held movement keys, last pressed wins per axis
    joy: null, // { pointerId, x, y }
    aim: null, // The throw being aimed: { by: 'key' | 'button' | 'mouse', since, pointerId, x0, y0, dx, dy, far, px, py }
    heave: null, // The button held with something heavy in my hands: { by, pointerId }
    slapAt: 0,
    seq: 0,
    sentMx: 0,
    sentMy: 0,
    sentAt: 0,
  });
  const mineRef = useRef(new Map()); // kind of my last actions -> when, their sound has been played

  // Latest props for the render loop and listeners, which mount only once
  const latest = useRef({});
  latest.current = { moving, onSendInput, onAct };
  useStillTouch(wrapRef);
  useStillTouch(stageRef);
  const endAtRef = useRef(0); // Later once somebody has left
  const bossRef = useRef(null); // (kind) => he may say something about it

  const [webglFailed, setWebglFailed] = useState(false);
  const [touchUi, setTouchUi] = useState(() => Boolean(socketId) && detectTouch());
  const [isHybrid] = useState(() => Boolean(socketId) && detectHybrid());
  const [live, setLive] = useState(() => liveOf(moving.world));
  const [feed, setFeed] = useState([]);
  const [cue, setCue] = useState(null); // 'ready' | 'go' | 'last' | null

  // iPhones only know full screen for films, so the button is not there
  const [canFill] = useState(() => Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen));
  const [filled, setFilled] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const onChange = () => setFilled(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFill = () => {
    const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    done?.catch?.(() => {}); // The browser may say no
  };

  const { roster, phase } = moving;
  const house = HOUSES[moving.house] || HOUSES[0];
  const nameOf = useCallback((id) => (id === socketId ? 'Bạn' : latest.current.moving.roster.find((r) => r.id === id)?.name || 'Người chơi'), [socketId]);
  const shellPlayers = useMemo(() => (playersList.length > 0 ? playersList : null), [playersList]);

  const readMove = useCallback(() => {
    const { keys, joy } = inputRef.current;
    if (joy) return { mx: joy.x, my: joy.y };
    let mx = 0;
    let my = 0;
    for (const code of keys) {
      const [axis, dir] = MOVE_KEYS[code];
      if (axis === 'x') mx = dir;
      else my = dir;
    }
    return mx && my ? { mx: mx * Math.SQRT1_2, my: my * Math.SQRT1_2 } : { mx, my };
  }, []);

  const isLive = useCallback(() => {
    const { phase: now, fightAt } = latest.current.moving;
    return now === 'fighting' && fightAt > 0 && link.getServerNow() >= fightAt;
  }, [link]);

  // Called from key events (instant response) and every frame (joystick, throttled)
  const syncInput = useCallback(() => {
    if (latest.current.moving.phase !== 'fighting') return;
    const inp = inputRef.current;
    const { mx, my } = readMove();
    const rx = Math.round(mx * 100) / 100;
    const ry = Math.round(my * 100) / 100;
    if (rx === inp.sentMx && ry === inp.sentMy) return;
    const now = performance.now();
    if (inp.joy && now - inp.sentAt < ANALOG_SEND_MS) return;
    Object.assign(inp, { seq: inp.seq + 1, sentMx: rx, sentMy: ry, sentAt: now });
    latest.current.onSendInput(rx, ry, inp.seq);
  }, [readMove]);

  const act = useCallback(
    (what) => {
      const predictor = predictorRef.current;
      if (!isLive() || link.paused || !predictor.me) return false;
      // The server has to see me where I am now
      syncInput();
      const held = predictor.me.hold;
      const now = performance.now();
      const done = predictor.act(now, what);
      // Not quite there as far as this page knows, but the server may see it differently
      if (!done && what.a !== 'take' && what.a !== 'drop') return false;
      latest.current.onAct(what);
      if (!done) return false;
      mineRef.current.set(what.a, now);
      if (what.a === 'slap') {
        sceneRef.current?.slap(socketId);
        sfx.playSlap();
        return true;
      }
      if (what.a === 'heave') return true;
      const n = what.a === 'take' ? predictor.me.hold : held;
      const { heavy } = predictor.world.things[n];
      if (what.a === 'take') sfx.playTake(heavy);
      else if (what.a === 'drop') sfx.playPutDown(heavy);
      else sfx.playWhoosh(0.8);
      return true;
    },
    [isLive, link, socketId, syncInput]
  );

  const toggleHold = useCallback(() => {
    const { me } = predictorRef.current;
    if (!me) return;
    inputRef.current.aim = null;
    inputRef.current.heave = null;
    act({ a: me.hold >= 0 ? 'drop' : 'take' });
  }, [act]);

  const canThrow = useCallback(() => {
    const { me, world } = predictorRef.current;
    return Boolean(me && me.hold >= 0 && !world.things[me.hold].heavy && me.stun <= 0) && isLive();
  }, [isLive]);

  /** Direction and strength of the throw being aimed, or null while the thumb is back in the middle. */
  const readAim = useCallback(() => {
    const { aim } = inputRef.current;
    const { me } = predictorRef.current;
    if (!aim || !me) return null;
    const range = MOVING.THROW_FAR - MOVING.THROW_NEAR;
    if (aim.by === 'mouse') {
      const spot = sceneRef.current?.groundAt(aim.px, aim.py);
      if (!spot) return null;
      const dx = spot.x - me.x;
      const dy = spot.y - me.y;
      const far = Math.hypot(dx, dy) || 1;
      return { dx: dx / far, dy: dy / far, p: Math.max(0, Math.min(1, (far - MOVING.THROW_NEAR) / range)) };
    }
    if (aim.far > DRAG_AIM) return { dx: aim.dx / aim.far, dy: aim.dy / aim.far, p: Math.min(1, (aim.far - DRAG_AIM) / (DRAG_FULL - DRAG_AIM)) };
    if (aim.dragged) return null;
    return { dx: Math.cos(me.face), dy: Math.sin(me.face), p: Math.min(1, (performance.now() - aim.since) / MOVING.CHARGE_MS) };
  }, []);

  const startAim = useCallback(
    (aim) => {
      if (inputRef.current.aim || !canThrow() || link.paused) return false;
      inputRef.current.aim = { since: performance.now(), dx: 0, dy: 0, far: 0, dragged: false, ...aim };
      return true;
    },
    [canThrow, link]
  );

  /** The other button: slap with empty hands, heave with something heavy, else aim a throw. Returns whether it is held for something. */
  const pressThrow = useCallback(
    (how) => {
      const inp = inputRef.current;
      const { me, world } = predictorRef.current;
      if (!me || !isLive() || link.paused || inp.aim || inp.heave) return false;
      if (me.hold < 0) {
        const now = performance.now();
        if (now - inp.slapAt < MOVING.SLAP_S * 1000 + 40) return false;
        const spot = how.by === 'mouse' ? sceneRef.current?.groundAt(how.px, how.py) : null;
        const far = spot ? Math.hypot(spot.x - me.x, spot.y - me.y) || 1 : 1;
        const [dx, dy] = spot ? [(spot.x - me.x) / far, (spot.y - me.y) / far] : [Math.cos(me.face), Math.sin(me.face)];
        if (act({ a: 'slap', dx, dy })) inp.slapAt = now;
        return false;
      }
      if (!world.things[me.hold].heavy) return startAim(how);
      if (!act({ a: 'heave', on: true })) return false;
      inp.heave = { by: how.by, pointerId: how.pointerId };
      return true;
    },
    [act, isLive, link, startAim]
  );

  /** by: only if that is what holds it. */
  const endHeave = useCallback((by = null) => {
    const inp = inputRef.current;
    if (!inp.heave || (by && inp.heave.by !== by)) return;
    inp.heave = null;
    // Always told, also while dizzy: else the server would go on waiting for the others
    predictorRef.current.act(performance.now(), { a: 'heave', on: false });
    latest.current.onAct({ a: 'heave', on: false });
  }, []);

  const endAim = useCallback(
    (by) => {
      endHeave(by);
      if (inputRef.current.aim?.by !== by) return;
      const aim = readAim();
      inputRef.current.aim = null;
      if (aim && canThrow()) act({ a: 'throw', dx: aim.dx, dy: aim.dy, p: aim.p });
    },
    [act, canThrow, endHeave, readAim]
  );

  // ── 3D scene + render loop. Before the effects that fill it, or nothing shows after F5 ──
  useLayoutEffect(() => {
    const arena = arenaRef.current;
    const viewport = viewportRef.current;
    const wrap = wrapRef.current;
    let scene;
    try {
      scene = new MovingScene(viewport, {
        lowPower: detectTouch(),
        reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
      });
    } catch (err) {
      console.error('[Moving] WebGL unavailable:', err);
      setWebglFailed(true);
      return undefined;
    }
    sceneRef.current = scene;

    let arenaH = 0;
    // The arena gets whatever height the score bar and controls leave free, so nothing scrolls
    const fitPage = () => {
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      const free = window.innerHeight - top - (wrap.offsetHeight - arena.offsetHeight) - (window.innerWidth <= 1020 ? PAGE_GAP_NARROW : PAGE_GAP);
      const next = Math.max(MIN_ARENA_H, Math.floor(free));
      if (Math.abs(next - arenaH) < 2) return; // Rounding must not make it flip back and forth
      arenaH = next;
      wrap.style.setProperty('--arena-h', `${next}px`);
    };
    let drawnSize = '';
    const fit = () => {
      fitPage();
      const size = `${viewport.clientWidth}x${viewport.clientHeight}@${window.devicePixelRatio}`;
      if (size === drawnSize) return;
      drawnSize = size;
      scene.resize(viewport.clientWidth, viewport.clientHeight);
    };
    fit();
    let fitFrame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(fit);
    });
    observer.observe(arena);
    observer.observe(wrap);
    window.addEventListener('resize', fit);

    let raf = 0;
    let prev = performance.now();
    let shownClock = '';
    let shownTarget = '';
    let shownHands = '';
    let nextFitAt = 0;
    let warned = 0;
    let cueTimer = 0;

    const putTag = (el, pos) => {
      el.style.opacity = pos ? 1 : 0;
      if (!pos) return;
      const half = el.offsetWidth / 2 + 3;
      const x = Math.max(half, Math.min(scene.width - half, pos.x));
      const y = Math.max(el.offsetHeight + 3, Math.min(scene.height - 3, pos.y));
      el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (now > nextFitAt) {
        nextFitAt = now + 250; // Things above the arena can change too, like the connection banner
        fitPage();
      }
      const predictor = predictorRef.current;
      const { world } = predictor;
      if (!world || !scene.house) return;
      const running = isLive();
      const serverNow = link.getServerNow();
      const { mx, my } = readMove();

      syncInput();
      if (running && !link.paused) predictor.step(now, dt, mx, my);
      if (inputRef.current.aim && !canThrow()) inputRef.current.aim = null; // Knocked out of my hands

      const { me } = predictor;
      const load = me && me.hold >= 0 && world.things[me.hold].heavy ? world.things[me.hold] : null;
      if (!load) inputRef.current.heave = null; // It is in the air already
      const target = running && me ? pickTarget(world, socketId) : null;
      const wish = readAim();
      let aim = null;
      if (wish) {
        const spot = aimThrow(world, socketId, wish.dx, wish.dy, wish.p);
        const { truck } = world.plan;
        const good = Boolean(spot.mate) || (spot.x > truck.x0 && spot.x < truck.x1 && spot.y > truck.y0 && spot.y < truck.y1);
        aim = { ...throwArc(world, socketId, spot), x: spot.x, y: spot.y, good };
      }
      if (load && heaveReady(world, load)) {
        const spot = heaveAim(world, load);
        aim = { ...heaveArc(world, load, spot), ...spot };
      }
      const view = predictor.view();
      scene.update(dt, view, { target: target?.n ?? -1, aim });

      // Lowest place first for my own name, the others stack on top
      const placed = [];
      const tags = [...tagRefs.current].map(([id, el]) => ({ id, el, pos: scene.headOf(id) }));
      tags.sort((a, b) => (b.id === socketId) - (a.id === socketId) || (b.pos?.y ?? 0) - (a.pos?.y ?? 0));
      for (const { el, pos } of tags) {
        const seen = pos && pos.x > 0 && pos.x < scene.width && pos.y > 0 && pos.y < scene.height + 20;
        if (!seen) {
          putTag(el, null);
          continue;
        }
        const half = el.offsetWidth / 2 + 2;
        const h = el.offsetHeight;
        let { y } = pos;
        for (const o of placed) if (Math.abs(o.x - pos.x) < o.half + half && Math.abs(o.y - y) < h) y = o.y - h - 1;
        placed.push({ x: pos.x, y, half, h });
        putTag(el, { x: pos.x, y });
      }

      if (targetRef.current) {
        const it = target && world.things[target.n];
        const thing = it && world.plan.house.things[target.n];
        const alone = Object.keys(world.players).length === 1;
        const more = !it ? '' : it.heavy ? (it.state === 0 ? (alone ? ' • nặng' : ' • cần 2 người') : ' • phụ một tay') : isFragile(world, it) ? ' • dễ vỡ' : '';
        let text = it ? `${thing.name}${more}` : '';
        if (load && running) {
          // Two people have to hold the button at the same time: tell each what is missing
          const crew = Object.values(world.players).filter((p) => p.hold === load.n);
          const mates = crew.filter((p) => p !== me);
          if (me.heave && !alone && !mates.length) text = 'Nặng quá, cần 2 người mới quăng được';
          else if (me.heave && mates.some((p) => !p.heave)) text = 'Chờ bạn mình giữ QUĂNG…';
          else if (!me.heave && mates.some((p) => p.heave)) text = 'Giữ QUĂNG để quăng cùng!';
        }
        if (text !== shownTarget) {
          shownTarget = text;
          targetRef.current.textContent = text;
        }
        // The name of the thing stands above any name of a person it would cover
        const over = it ? scene.overThing(target.n) : text ? scene.overThing(load.n) : null;
        if (over) {
          const half = targetRef.current.offsetWidth / 2 + 2;
          const h = targetRef.current.offsetHeight;
          const near = placed.filter((o) => Math.abs(o.x - over.x) < o.half + half).sort((a, b) => b.y - a.y);
          for (const o of near) if (over.y > o.y - o.h && over.y - h < o.y) over.y = o.y - o.h - 1;
          // No room left above them at the top of the picture: below them then
          if (over.y < h + 3 && near.length) over.y = near[0].y + h + 1;
        }
        putTag(targetRef.current, over);
      }
      if (truckRef.current) {
        // Out of the picture on a phone: an arrow at the edge shows the way to the truck
        const at = scene.truckOnScreen();
        const out = scene.follows && (at.x < 0 || at.x > scene.width || at.y < 0 || at.y > scene.height);
        truckRef.current.style.opacity = out ? 1 : 0;
        if (out) {
          // 36: the circle and the tip of the arrow that sticks out of it
          const x = Math.max(36, Math.min(scene.width - 36, at.x));
          // Below whatever lies over the top edge there: the score bar of a phone held sideways, the boss talking
          const box = arena.getBoundingClientRect();
          let top = 0;
          for (const el of [hudRef.current, feedRef.current]) {
            const r = el?.getBoundingClientRect();
            if (r?.height && r.left - box.left < x + 36 && r.right - box.left > x - 36) top = Math.max(top, r.bottom - box.top);
          }
          const y = Math.min(scene.height - 36, Math.max(top + 36, at.y));
          truckRef.current.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
          truckRef.current.style.setProperty('--turn', `${Math.atan2(at.y - scene.height / 2, at.x - scene.width / 2)}rad`);
        }
      }

      const held = me && me.hold >= 0 ? world.things[me.hold] : null;
      const hands = held ? (held.heavy ? 'heavy' : 'light') : target ? 'reach' : 'free';
      if (hands !== shownHands && takeRef.current && throwRef.current) {
        shownHands = hands;
        takeRef.current.dataset.on = String(hands !== 'free');
        takeRef.current.firstChild.textContent = held ? 'THẢ' : 'BÊ';
        takeRef.current.setAttribute('aria-label', held ? 'Thả đồ xuống' : 'Bê đồ lên');
        throwRef.current.dataset.on = 'true';
        throwRef.current.firstChild.textContent = hands === 'light' ? 'NÉM' : hands === 'heavy' ? 'QUĂNG' : 'TÁT';
        throwRef.current.setAttribute('aria-label', hands === 'light' ? 'Ném: giữ để ném xa, kéo để ngắm' : hands === 'heavy' ? 'Quăng: cùng giữ với người khiêng chung' : 'Tát: đập cửa kính, đuổi thú');
      } else if (!takeRef.current) shownHands = '';

      const left = endAtRef.current - serverNow;
      if (running && left < LAST_MS && left > LAST_MS - 1500 && warned !== latest.current.moving.fightAt) {
        warned = latest.current.moving.fightAt;
        setCue('last');
        clearTimeout(cueTimer);
        cueTimer = setTimeout(() => setCue((c) => (c === 'last' ? null : c)), 1900);
        sfx.playBombAlarm();
        bossRef.current?.('hurry');
      }
      const text = running && endAtRef.current ? clockText(left) : '';
      if (clockRef.current && text !== shownClock) {
        shownClock = text;
        clockRef.current.textContent = text;
        clockRef.current.dataset.urgent = String(running && left <= LAST_MS);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(fitFrame);
      clearTimeout(cueTimer);
      observer.disconnect();
      window.removeEventListener('resize', fit);
      sceneRef.current = null;
      scene.dispose();
    };
  }, [canThrow, isLive, link, readAim, readMove, socketId, syncInput]);

  // ── New house (or reconnect): rebuild it from the server's snapshot ──
  useEffect(() => {
    const { world, fightAt, house: index } = moving;
    setFeed([]);
    if (!world) {
      setCue(null); // Joined between two houses: the next one is on its way
      return undefined;
    }
    predictorRef.current.reset(index, world);
    endAtRef.current = world.endAt;
    mineRef.current.clear();
    setLive(liveOf(world));

    const inp = inputRef.current;
    inp.aim = null;
    inp.heave = null;
    // A thumb still on the stick from the last house must not walk off in the new one: it has to press again
    if (inp.joy) {
      const { pointerId } = inp.joy;
      inp.joy = null;
      if (joyBaseRef.current?.hasPointerCapture(pointerId)) joyBaseRef.current.releasePointerCapture(pointerId);
      if (joyKnobRef.current) joyKnobRef.current.style.transform = '';
    }
    // The server resets steering in every house; after F5 it may also be ahead of our sequence counter
    const [, , , , mx = 0, my = 0, , , , , seq = 0] = world.p[socketId] || [];
    Object.assign(inp, { seq: Math.max(inp.seq, seq), sentMx: mx, sentMy: my });

    sceneRef.current?.openHouse(
      index,
      moving.roster.filter((r) => world.p[r.id]).map((r) => ({ id: r.id, avatar: r.avatar, color: r.color, me: r.id === socketId }))
    );
    if (fightAt - link.getServerNow() <= 0) {
      setCue(null);
      return undefined;
    }
    setCue('ready');
    // By the clock of the match, which stands still during a pause
    let clear = 0;
    const go = setInterval(() => {
      if (link.getServerNow() < fightAt) return;
      clearInterval(go);
      setCue('go');
      sfx.playCountdownBeep(true);
      bossRef.current?.('brief');
      clear = setTimeout(() => setCue((c) => (c === 'go' ? null : c)), 750);
    }, 40);
    return () => {
      clearInterval(go);
      clearTimeout(clear);
    };
    // syncToken changes exactly when a new authoritative house arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving.syncToken, link, socketId]);

  useEffect(() => {
    if (phase === 'fighting') return;
    const now = latest.current.moving;
    const good = phase === 'stage_end' ? now.stageEnd?.clear : now.won;
    inputRef.current.aim = null;
    inputRef.current.heave = null;
    if (phase === 'stage_end') sfx.playStageEnd(Boolean(good));
    if (good) sceneRef.current?.depart();
  }, [phase]);

  // ── Realtime messages (bypass React state entirely) ────────────
  useEffect(() => {
    let feedId = 0;
    const timers = new Set();
    const later = (fn, ms) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };
    const say = (text, bad = false, { look = '', ms = 2600 } = {}) => {
      const id = ++feedId;
      setFeed((f) => [...f.slice(-2), { id, text, bad, look }]);
      later(() => setFeed((f) => f.filter((x) => x.id !== id)), ms);
    };
    const boss = createBoss();
    const bossOn = (kind) => {
      const { house: index, fightAt } = latest.current.moving;
      if (kind === 'brief') boss.reset();
      const line = boss.remark(kind, performance.now()) || (kind === 'brief' ? bossBrief(HOUSES[index].id) : '');
      if (!line) return;
      later(() => {
        const now = latest.current.moving;
        if (now.fightAt === fightAt && now.phase === 'fighting') say(line, false, { look: 'boss', ms: BOSS_MS });
      }, BOSS_AFTER_MS);
    };
    bossRef.current = bossOn;

    const onEvent = (evt, broken) => {
      const { world } = predictorRef.current;
      const here = HOUSES[latest.current.moving.house];
      const thing = here.things[evt.n];
      const mine = evt.id === socketId;
      const heard = mine && performance.now() - (mineRef.current.get(evt.k) ?? -1e9) < MINE_MS;
      if (evt.k === 'slap' && heard) return; // My arm has moved already
      sceneRef.current?.show(evt);
      if (evt.k === 'take') {
        if (!heard) sfx.playTake(thing.heavy);
      } else if (evt.k === 'drop') {
        if (!heard) sfx.playPutDown(thing.heavy);
      } else if (evt.k === 'throw') {
        if (!heard) sfx.playWhoosh(0.8);
      } else if (evt.k === 'catch') {
        sfx.playCatch();
        if (evt.from && evt.from !== evt.id) say(`${nameOf(evt.id)} chụp được ${thing.name.toLowerCase()}!`);
      } else if (evt.k === 'land' && thing.heavy) {
        sfx.playThud();
      } else if (evt.k === 'land' || evt.k === 'wall') {
        sfx.playPutDown(false);
      } else if (evt.k === 'slap') {
        sfx.playSlap();
      } else if (evt.k === 'slapped') {
        sfx.playSlap(true);
        say(`${nameOf(evt.id)} tát ${evt.to === socketId ? 'bạn' : nameOf(evt.to)} một cái!`);
        if (evt.to === socketId) navigator.userActivation?.hasBeenActive && navigator.vibrate?.(60);
      } else if (evt.k === 'shoo') {
        sfx.playSlap(true);
        say(`${nameOf(evt.id)} ${{ cat: 'đuổi được mèo', rooster: 'đuổi được gà', dog: 'đuổi được chó', guard: 'làm bác bảo vệ giật mình' }[here.hazards[evt.h].look]}!`);
      } else if (evt.k === 'glass') {
        sfx.playSmash();
        say('Cửa kính vỡ rồi, có đường tắt!');
        if (mine) navigator.userActivation?.hasBeenActive && navigator.vibrate?.(80);
      } else if (evt.k === 'heave') {
        sfx.playWhoosh(1.4);
        say(`Dô ta! ${thing.name} bay rồi!`);
      } else if (evt.k === 'flat') {
        sfx.playSumoBump(12);
        say(`${nameOf(evt.id)} bị ${thing.name.toLowerCase()} đè trúng!`, true);
      } else if (evt.k === 'cloth') {
        sfx.playSkip();
        say('Vướng dây phơi rồi!', true);
      } else if (evt.k === 'break') {
        sfx.playSmash();
        say(broken > 1 ? `Vỡ luôn ${thing.name.toLowerCase()} rồi!` : `Vỡ ${thing.name.toLowerCase()} rồi, hụt 1 sao!`, true);
        if (mine) navigator.userActivation?.hasBeenActive && navigator.vibrate?.(120);
      } else if (evt.k === 'load') {
        sfx.playLoaded(evt.left);
        if (evt.left === 3) say('Còn 3 món nữa thôi!');
      } else if (evt.k === 'door') {
        sfx.playDoor(evt.shut);
        if (evt.shut) say('Gió khép cửa, đẩy vào để mở!');
      } else if (evt.k === 'warn') {
        const hz = here.hazards[evt.h];
        sfx.playCritter(hz.look);
        if (hz.look !== 'dog') say({ cat: 'Mèo sắp chạy qua!', rooster: 'Gà trống nổi giận!', bike: 'Tránh xe giao đá!', hose: 'Vòi nước sắp phun!', wave: 'Sóng sắp tới!' }[hz.look], true);
        else say('Chó thức dậy rồi!', true);
      } else if (evt.k === 'hit') {
        sfx.playSumoBump(8);
        const hz = here.hazards[evt.h];
        say(hz.look === 'guard' ? `${nameOf(evt.id)} bị bác bảo vệ hỏi giấy tờ!` : `${nameOf(evt.id)} bị ${{ cat: 'mèo', rooster: 'gà', bike: 'xe đá', dog: 'chó' }[hz.look]} tông trúng!`, true);
        if (mine && world) navigator.userActivation?.hasBeenActive && navigator.vibrate?.(160);
      } else if (evt.k === 'goal') {
        sfx.playCatch();
        if (world.loaded < here.things.length) say(`Nhiệm vụ mật: ${goalTexts(latest.current.moving.house)[evt.g]}!`, false, { look: 'goal', ms: 4000 }); // Else the card at the end tells
      }
      if (evt.k === 'break') bossOn(thing.id === 'tuong-sep' ? 'statue' : 'broken');
      else if (evt.k === 'load') evt.left === Math.floor(here.things.length / 2) && bossOn('half');
      else if (['glass', 'flat', 'slapped', 'hit', 'shoo', 'heave'].includes(evt.k)) bossOn(evt.k);
    };

    const onState = (state) => {
      const predictor = predictorRef.current;
      if (!predictor.world) return;
      predictor.onServerState(state, performance.now(), link.getRttMs());
      for (const evt of state.e || []) onEvent(evt, state.b);
      endAtRef.current = state.endAt;
      setLive((prev) => {
        const ids = Object.keys(state.s);
        const same = prev.loaded === state.n && ids.length === Object.keys(prev.scores).length && ids.every((id) => prev.scores[id] === state.s[id]);
        return same ? prev : liveOf(state);
      });
    };

    link.on(EVENTS.MOVING_STATE, onState);
    return () => {
      link.off(EVENTS.MOVING_STATE, onState);
      bossRef.current = null;
      for (const t of timers) clearTimeout(t);
    };
  }, [link, nameOf, socketId]);

  // ── Keyboard ───────────────────────────────────────────────────
  useEffect(() => {
    const inp = inputRef.current;
    const onKeyDown = (e) => {
      if (isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (MOVE_KEYS[e.code]) {
        e.preventDefault();
        // Key repeats re-press a key that was dropped while clicking outside the arena
        if (inp.keys.includes(e.code)) return;
        inp.keys.push(e.code);
        syncInput();
        return;
      }
      if (!TAKE_KEYS.has(e.code) && !THROW_KEYS.has(e.code)) return;
      // On a result card and for whoever walks through the buttons with Tab, Enter and Space belong to the buttons
      if (latest.current.moving.phase === 'game_over' || pressesButton(e)) return;
      e.preventDefault();
      if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
      if (e.repeat) return;
      if (TAKE_KEYS.has(e.code)) toggleHold();
      else pressThrow({ by: 'key' });
    };
    const onKeyUp = (e) => {
      inp.keys = inp.keys.filter((k) => k !== e.code);
      syncInput();
      if (THROW_KEYS.has(e.code)) endAim('key');
    };
    const releaseAll = () => {
      inp.keys = [];
      inp.aim = null;
      endHeave();
      syncInput(); // Frames stop in a background tab, so tell the server right away
    };
    // Clicking into the chat or the header while holding a key must not leave the player walking
    const onPointerDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) releaseAll();
    };
    const onFocusIn = () => {
      if (isUiFocused()) releaseAll();
    };
    const onFirstTouch = () => socketId && setTouchUi(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('touchstart', onFirstTouch, { once: true, passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, [endAim, endHeave, pressThrow, socketId, syncInput, toggleHold]);

  // ── Virtual joystick (direct DOM updates, no re-render per move) ──
  const moveJoy = (e) => {
    const rect = joyBaseRef.current.getBoundingClientRect();
    const maxR = rect.width * 0.36;
    const dx = (e.clientX - rect.left - rect.width / 2) / maxR;
    const dy = (e.clientY - rect.top - rect.height / 2) / maxR;
    const len = Math.hypot(dx, dy);
    const k = len > 1 ? 1 / len : 1;
    const on = len > JOY_DEADZONE;
    inputRef.current.joy = { pointerId: e.pointerId, x: on ? dx * k : 0, y: on ? dy * k : 0 };
    joyKnobRef.current.style.transform = `translate(${dx * k * maxR}px, ${dy * k * maxR}px)`;
  };
  const onJoyDown = (e) => {
    if (inputRef.current.joy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    moveJoy(e);
  };
  const onJoyMove = (e) => {
    if (inputRef.current.joy?.pointerId === e.pointerId) moveJoy(e);
  };
  const onJoyUp = (e) => {
    if (inputRef.current.joy?.pointerId !== e.pointerId) return;
    inputRef.current.joy = null;
    joyKnobRef.current.style.transform = '';
    syncInput();
  };

  // ── Throwing: hold the button (slide to aim), or point with the mouse ──
  const onThrowDown = (e) => {
    e.preventDefault();
    if (pressThrow({ by: 'button', pointerId: e.pointerId, x0: e.clientX, y0: e.clientY })) e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onThrowMove = (e) => {
    const { aim } = inputRef.current;
    if (aim?.by !== 'button' || aim.pointerId !== e.pointerId) return;
    aim.dx = e.clientX - aim.x0;
    aim.dy = e.clientY - aim.y0;
    aim.far = Math.hypot(aim.dx, aim.dy);
    if (aim.far > DRAG_AIM * 1.8) aim.dragged = true; // From now on the middle means "never mind"
  };
  const onThrowUp = (e) => {
    if ((inputRef.current.aim || inputRef.current.heave)?.pointerId === e.pointerId) endAim('button');
  };
  const dropAim = (e) => {
    if (inputRef.current.aim?.pointerId === e.pointerId) inputRef.current.aim = null;
    if (inputRef.current.heave?.pointerId === e.pointerId) endHeave();
  };
  const mousePoint = (e) => {
    const rect = viewportRef.current.getBoundingClientRect();
    return { px: e.clientX - rect.left, py: e.clientY - rect.top };
  };
  const onMouseDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (pressThrow({ by: 'mouse', pointerId: e.pointerId, ...mousePoint(e) })) e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMouseMove = (e) => {
    const { aim } = inputRef.current;
    if (aim?.by === 'mouse' && aim.pointerId === e.pointerId) Object.assign(aim, mousePoint(e));
  };
  const onMouseUp = (e) => {
    if ((inputRef.current.aim || inputRef.current.heave)?.pointerId === e.pointerId) endAim('mouse');
  };

  const fighting = phase === 'fighting';
  const iQuit = Boolean(moving.quit[socketId]);
  const iPlay = roster.some((r) => r.id === socketId) && !iQuit;
  const hasControls = touchUi && iPlay && phase !== 'game_over'; // The result card has buttons of its own
  useEffect(() => {
    if (hasControls) return;
    inputRef.current.joy = null; // Gone from under the thumb, so no "up" will follow
    if (inputRef.current.aim?.by === 'button') inputRef.current.aim = null;
    endHeave('button');
    syncInput();
  }, [endHeave, hasControls, syncInput]);

  const scoreOf = (id) => (moving.scores[id] || 0) + (fighting ? live.scores[id] || 0 : 0);
  const end = phase === 'stage_end' ? moving.stageEnd : null;
  const verdict = useMemo(() => (moving.stageEnd ? bossVerdict(moving.stageEnd) : ''), [moving.stageEnd]);
  const nextHouse = end?.clear ? HOUSES[moving.house + 1] : house;

  return (
    <GameShell
      title="Chuyển Nhà"
      roomId={roomId}
      playersList={shellPlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!solo && !iQuit && phase !== 'game_over'}
      forfeitText={roster.length > 1 ? 'Bạn sẽ rút khỏi ván này, những người còn lại vẫn dọn tiếp. Bạn vẫn ở trong phòng chờ ván sau.' : null}
      solo={solo}
      wideStage
      foldingChat
      compactLandscape
    >
      <div ref={wrapRef} className={styles.wrap} data-bleed>
        <div ref={hudRef} className={styles.hud}>
          <div className={styles.hudInfo}>
            {moving.stages > 1 && (
              <span className={`${styles.badge} tabular-nums`}>
                Nhà {Math.min(moving.stage + 1, moving.stages)}/{moving.stages}
              </span>
            )}
            {moving.maxTries > 1 && (
              <span className={styles.tries} role="img" aria-label={`Còn ${moving.tries} lượt`} title="Số lần được hết giờ">
                {Array.from({ length: moving.maxTries }, (_, i) => (
                  <span key={i} className={i < moving.tries ? '' : styles.tryLost}>
                    ❤
                  </span>
                ))}
              </span>
            )}
            <span className={`${styles.count} tabular-nums`} title="Đồ đã lên xe">
              📦 {end ? end.loaded : live.loaded}/{house.things.length}
            </span>
            <span ref={clockRef} className={`${styles.clock} tabular-nums`} data-testid="moving-clock" />
            {onPause && phase !== 'game_over' && (
              <button type="button" className={styles.touchToggle} onClick={onPause} title="Tạm dừng (phím P)">
                Tạm dừng
              </button>
            )}
            {canFill && (
              <button type="button" className={`${styles.touchToggle} ${styles.fillBtn}`} onClick={toggleFill} aria-pressed={filled} aria-label="Toàn màn hình" title={filled ? 'Thoát toàn màn hình' : 'Toàn màn hình'}>
                <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d={filled ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'} />
                </svg>
              </button>
            )}
            {isHybrid && (
              <button
                type="button"
                className={styles.touchToggle}
                onClick={() => {
                  inputRef.current.joy = null;
                  syncInput();
                  setTouchUi((v) => !v);
                }}
                aria-pressed={touchUi}
              >
                {touchUi ? 'Ẩn tay cầm' : 'Tay cầm'}
              </button>
            )}
          </div>

          {roster.length > 1 && (
            <div className={`${styles.scoreRow} ${roster.length > 2 ? styles.scoreRowMany : ''}`}>
              {roster.map((r) => {
                const av = sanitizeAvatar({ id: r.avatar });
                return (
                  <div
                    key={r.id}
                    className={`${styles.chip} ${moving.quit[r.id] ? styles.chipOut : ''} ${r.id === socketId ? styles.chipSelf : ''}`}
                    style={{ '--p-col': r.color }}
                    title={`${r.name}: ${scoreOf(r.id)} món`}
                  >
                    <span className={styles.chipEmoji} style={{ background: av.color }} aria-hidden="true">
                      {av.emoji}
                    </span>
                    <span className={styles.chipName}>{r.name}</span>
                    <strong className={`${styles.chipScore} tabular-nums`}>{scoreOf(r.id)}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div ref={stageRef} className={styles.stage}>
          <div ref={arenaRef} className={styles.arena}>
            <div
              ref={viewportRef}
              className={styles.viewport}
              role="img"
              aria-label={`Căn nhà: ${house.name}`}
              onPointerDown={onMouseDown}
              onPointerMove={onMouseMove}
              onPointerUp={onMouseUp}
              onPointerCancel={dropAim}
              onLostPointerCapture={dropAim}
              onContextMenu={(e) => e.preventDefault()}
            />

            {webglFailed && (
              <div className={styles.fatal} role="alert">
                Trình duyệt này không bật được đồ họa 3D (WebGL). Hãy thử Chrome, Edge hoặc Safari bản mới.
              </div>
            )}

            <div className={styles.tagLayer} aria-hidden="true">
              {roster.length > 1 &&
                roster.map((r) => (
                  <div
                    key={r.id}
                    ref={(el) => {
                      if (el) tagRefs.current.set(r.id, el);
                      else tagRefs.current.delete(r.id);
                    }}
                    className={styles.tag}
                    style={{ '--p-col': r.color }}
                  >
                    {r.id === socketId ? 'Bạn' : r.name}
                  </div>
                ))}
              <div ref={targetRef} className={styles.targetTag} />
              <div ref={truckRef} className={styles.truckTag}>
                <span className={styles.truckArrow}>➤</span>
                <span>🚚</span>
              </div>
            </div>

            <div ref={feedRef} className={styles.feed} role="status">
              {feed.map((f) => (
                <div key={f.id} className={`${styles.feedItem} ${f.bad ? styles.feedBad : ''} ${f.look === 'boss' ? styles.feedBoss : f.look === 'goal' ? styles.feedGoal : ''}`}>
                  {f.look === 'boss' ? <BossSays text={f.text} /> : f.text}
                </div>
              ))}
            </div>

            {cue === 'ready' && !end && phase !== 'game_over' && (
              <div className={styles.intro}>
                <strong>{house.name}</strong>
                <span>{house.tip}</span>
              </div>
            )}
            {(cue === 'go' || cue === 'last') && !end && phase !== 'game_over' && (
              <div key={cue} className={`${styles.cue} ${styles[`cue_${cue}`]}`}>
                {cue === 'go' ? 'KHIÊNG THÔI!' : 'Còn 20 giây!'}
              </div>
            )}

            {end && (
              <div className={`${styles.stageEnd} ${end.clear ? '' : styles.stageEndBad}`} role="status">
                <strong>{end.clear ? 'Dọn xong rồi!' : 'Hết giờ mất rồi!'}</strong>
                {end.clear && <Stars n={end.stars} className={styles.stars} />}
                <span>
                  {end.clear
                    ? `Dư ${end.secondsLeft} giây, ${end.broken ? `vỡ ${end.broken} món` : 'không vỡ món nào'}`
                    : `Mới được ${end.loaded}/${end.total} món. Còn ${moving.tries} lượt, dọn lại căn này nha!`}
                </span>
                {end.goals && <SecretGoals house={moving.house} done={end.goals} />}
                <BossSays text={verdict} />
                {end.clear && nextHouse && <span>Căn tiếp theo: {nextHouse.name}</span>}
              </div>
            )}

            {!touchUi && iPlay && fighting && (
              <div key={moving.syncToken} className={styles.hint}>
                <span>
                  <strong>WASD / Mũi tên</strong>: Đi
                </span>
                <span>
                  <strong>Space / Enter</strong>: Bê, thả
                </span>
                <span>
                  <strong>K, Q hoặc chuột</strong>: Tay không thì tát, cầm đồ thì giữ để ném
                </span>
              </div>
            )}
            {fighting && iQuit && <div className={styles.outPill}>Bạn đã nghỉ khiêng, đang xem</div>}
            {children}
          </div>

          {hasControls && (
            <div ref={holdStill} className={styles.controls}>
              <div
                ref={joyBaseRef}
                className={styles.joyBase}
                onPointerDown={onJoyDown}
                onPointerMove={onJoyMove}
                onPointerUp={onJoyUp}
                onPointerCancel={onJoyUp}
                onLostPointerCapture={onJoyUp}
                role="application"
                aria-label="Cần di chuyển"
              >
                <div ref={joyKnobRef} className={styles.joyKnob} />
              </div>
              <div className={styles.buttons}>
                <button
                  ref={throwRef}
                  type="button"
                  className={styles.throwBtn}
                  onPointerDown={onThrowDown}
                  onPointerMove={onThrowMove}
                  onPointerUp={onThrowUp}
                  onPointerCancel={dropAim}
                  onLostPointerCapture={dropAim}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-label="Tát: đập cửa kính, đuổi thú"
                >
                  <span>TÁT</span>
                </button>
                <button
                  ref={takeRef}
                  type="button"
                  className={styles.takeBtn}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    toggleHold();
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-label="Bê đồ lên"
                >
                  <span>BÊ</span>
                </button>
              </div>
            </div>
          )}
        </div>

      </div>
    </GameShell>
  );
}
