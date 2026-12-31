import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, ICE_CONFIG, TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { DOWN, LEFT, RIGHT, UP } from '../../shared/bombRules.js';
import { FRUIT_NAMES, MOB_NAMES, MOVING_FRUITS } from '../../shared/iceRules.js';
import { buildField } from '../../shared/iceLevels.js';
import { WORLD_H, WORLD_W } from '../canvas/bombArt';
import { drawFruit } from '../canvas/iceArt';
import { IceScene } from '../canvas/iceScene';
import { useStillTouch } from '../hooks/useStillTouch';
import { socket } from '../socket';
import { IcePredictor } from '../utils/icePredictor';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { detectHybrid, detectTouch } from '../utils/touch';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import styles from './IceCreamScreen.module.css';
import { holdStill } from '../utils/lostTouch';

const JOY_DEADZONE = 0.28;
const JOY_SECOND_AXIS = 0.42; // Tilt needed on the weaker axis before it counts as a second key
const MIN_ARENA_H = 170;
const PAGE_GAP = 17; // Free space kept below the last element

const MOVE_KEYS = {
  KeyW: UP,
  ArrowUp: UP,
  KeyD: RIGHT,
  ArrowRight: RIGHT,
  KeyS: DOWN,
  ArrowDown: DOWN,
  KeyA: LEFT,
  ArrowLeft: LEFT,
};
const ICE_KEYS = new Set(['Space', 'Enter', 'KeyJ']);
const isHorizontal = (d) => d === LEFT || d === RIGHT;
const clockText = (ms) => {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
};

export function FruitIcon({ kind, className }) {
  const paint = useCallback(
    (canvas) => {
      if (!canvas) return;
      const g = canvas.getContext('2d');
      g.setTransform(canvas.width / 40, 0, 0, canvas.width / 40, canvas.width / 2, canvas.width / 2);
      g.clearRect(-20, -20, 40, 40);
      drawFruit(g, kind);
    },
    [kind]
  );
  return <canvas ref={paint} width={60} height={60} className={className} aria-hidden="true" />;
}

const liveOf = (world) => ({
  scores: world?.scores || {},
  points: world?.points || 0,
  wave: world?.wave || 0,
  left: world?.fruits?.length || 0,
});

/** What the banner between two stages says. */
function stageEndText(ice, nameOf) {
  const { mode, stageEnd, hearts, scores, stage, stages, roster } = ice;
  if (mode === 'coop') {
    if (stageEnd.result === 'clear') return { good: true, title: 'Qua ải!', text: `Chuẩn bị ải ${stage + 2}/${stages}...` };
    const why = stageEnd.result === 'timeout' ? 'Hết giờ mất rồi!' : roster.length === 1 ? 'Bạn tan chảy mất rồi!' : 'Cả nhóm tan chảy hết rồi!';
    return { good: false, title: why, text: `Còn ${hearts} tim, chơi lại ải này nào...` };
  }
  if (mode === 'hunt') {
    const next = stageEnd.team === 'A' ? 'B' : 'A';
    const need = scores[stageEnd.team] - scores[next];
    const last = stage + 2 >= stages;
    return {
      good: true,
      title: `${TEAM_LABELS[stageEnd.team]} hái được ${stageEnd.points} điểm`,
      text: `Đổi vai! ${TEAM_LABELS[next]} đi hái${last && need > 0 ? `, cần hơn ${need} điểm để thắng` : ''}...`,
    };
  }
  const top = Math.max(...Object.values(scores));
  const best = Object.keys(scores).filter((id) => scores[id] === top);
  return {
    good: true,
    title: best.length === 1 ? `${nameOf(best[0])} đang dẫn đầu!` : 'Đang ngang điểm nhau!',
    text: `Chuẩn bị sân ${stage + 2}/${stages}...`,
  };
}

/** link: where the match comes from. The room's socket, or a game that runs on this device when playing alone. */
export default function IceCreamScreen({
  roomId,
  ice,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSendInput,
  onUseIce,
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
  const canvasRef = useRef(null);
  const clockRef = useRef(null);
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const tagRefs = useRef(new Map());

  const sceneRef = useRef(null);
  const predictorRef = useRef(null);
  if (!predictorRef.current) predictorRef.current = new IcePredictor(socketId);
  const inputRef = useRef({
    keys: [], // Held movement keys, newest last
    joy: null, // { pointerId, d, d2 }
    seq: 0,
    sentD: 0,
    sentD2: 0,
  });

  // Latest props for the render loop and listeners, which mount only once
  const latest = useRef({});
  latest.current = { ice, onSendInput, onUseIce };
  useStillTouch(wrapRef);
  useStillTouch(stageRef);
  const endAtRef = useRef(0); // Overtime moves it

  const [touchUi, setTouchUi] = useState(() => Boolean(socketId) && detectTouch());
  const [isHybrid] = useState(() => Boolean(socketId) && detectHybrid());
  const [live, setLive] = useState(() => liveOf(ice.world));
  const [iAmDown, setIAmDown] = useState(false);
  const [feed, setFeed] = useState([]);
  const [cue, setCue] = useState(null); // 'ready' | 'go' | 'rush' | 'overtime' | 'last' | null

  const { mode, roster, phase } = ice;
  const mine = roster.find((r) => r.id === socketId) || null;
  const myRole = !mine ? null : mode === 'hunt' && mine.team !== ice.collectTeam ? 'catch' : 'collect';
  const nameOf = useCallback(
    (id) => latest.current.ice.roster.find((r) => r.id === id)?.name || 'Người chơi',
    []
  );
  const shellPlayers = useMemo(() => (playersList.length > 0 ? playersList : null), [playersList]);

  /** Wanted direction plus the second one to use while the first is blocked. */
  const readMove = useCallback(() => {
    const { keys, joy } = inputRef.current;
    if (joy) return joy;
    const dirs = keys.map((k) => MOVE_KEYS[k]);
    const d = dirs.at(-1) ?? 0;
    const d2 = dirs.findLast((o) => isHorizontal(o) !== isHorizontal(d)) ?? 0;
    return { d, d2 };
  }, []);

  const isLive = useCallback(() => {
    const { phase: now, fightAt } = latest.current.ice;
    return now === 'fighting' && fightAt > 0 && link.getServerNow() >= fightAt;
  }, [link]);

  const syncInput = useCallback(() => {
    if (latest.current.ice.phase !== 'fighting') return;
    const inp = inputRef.current;
    const { d, d2 } = readMove();
    if (d === inp.sentD && d2 === inp.sentD2) return;
    inp.seq += 1;
    inp.sentD = d;
    inp.sentD2 = d2;
    latest.current.onSendInput(d, d2, inp.seq);
  }, [readMove]);

  const tryIce = useCallback(() => {
    if (!isLive() || link.paused) return;
    // Catchers wait for the head start, with their hammer too
    if (predictorRef.current.me?.role === 'catch' && link.getServerNow() < latest.current.ice.fightAt + ICE_CONFIG.HUNT_HEAD_START_MS) return;
    const inp = inputRef.current;
    const line = predictorRef.current.useIce(performance.now(), inp.seq + 1, readMove().d);
    if (!line) return;
    inp.seq += 1;
    sceneRef.current?.line(line);
    if (line.make) sfx.playIceMake(line.cells.length);
    else sfx.playIceBreak(line.cells.length);
    latest.current.onUseIce({ d: line.d, c: line.c, r: line.r, seq: inp.seq });
  }, [isLive, link, readMove]);

  // ── Canvas + render loop ───────────────────────────────────────
  useEffect(() => {
    const arena = arenaRef.current;
    const scene = new IceScene(canvasRef.current, {
      lowPower: detectTouch(),
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
    });
    sceneRef.current = scene;
    const wrap = wrapRef.current;
    let arenaH = 0;
    // The arena gets whatever height the score bar and controls leave free, so nothing scrolls
    const fitPage = () => {
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      const free = window.innerHeight - top - (wrap.offsetHeight - arena.offsetHeight) - pageGap(wrap, PAGE_GAP);
      const next = Math.max(MIN_ARENA_H, Math.floor(free));
      if (Math.abs(next - arenaH) < 2) return; // Rounding must not make it flip back and forth
      arenaH = next;
      wrap.style.setProperty('--arena-h', `${next}px`);
    };
    let drawnSize = '';
    const fit = () => {
      fitPage();
      const size = `${arena.clientWidth}x${arena.clientHeight}@${window.devicePixelRatio}`;
      if (size === drawnSize) return;
      drawnSize = size;
      scene.resize(arena.clientWidth, arena.clientHeight);
    };
    fit();
    // Resizing the arena inside the observer's own callback makes browsers report a loop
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
    let nextFitAt = 0;
    let warned = 0; // endAt or rush time the warning already ran for
    let cueTimer = 0;
    const flashCue = (name) => {
      setCue(name);
      cueTimer = setTimeout(() => setCue((c) => (c === name ? null : c)), 2200);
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
      const { fightAt, mode: kind } = latest.current.ice;
      const running = isLive();
      const serverNow = link.getServerNow();
      const catchAt = fightAt + ICE_CONFIG.HUNT_HEAD_START_MS;

      syncInput();
      if (running && !link.paused) {
        const { d, d2 } = readMove();
        const held = predictor.me?.role === 'catch' && serverNow < catchAt;
        const fruit = predictor.step(now, dt, d, d2, held);
        if (fruit) sfx.playFruit(MOVING_FRUITS.includes(fruit[1]));
      }
      scene.update(dt, { ...predictor.getView(now), myId: socketId, live: running });

      // Lowest place first for my own name, then whoever stands in front; the others stack on top
      const placed = [];
      const tags = [...tagRefs.current].map(([id, el]) => ({ id, el, pos: scene.getTagPosition(id) }));
      tags.sort((a, b) => (b.id === socketId) - (a.id === socketId) || (b.pos?.y ?? 0) - (a.pos?.y ?? 0));
      for (const { el, pos } of tags) {
        el.style.opacity = pos ? 1 : 0;
        if (!pos) continue;
        const half = el.offsetWidth / 2 + 3;
        const h = el.offsetHeight;
        const x = Math.max(half, Math.min(arena.clientWidth - half, pos.x));
        // No room above the head on a small screen: the name goes below the feet instead of over the face
        let y = h + 3 - pos.y > 6 ? pos.feetY + h : Math.max(h + 3, pos.y);
        for (const o of placed) if (Math.abs(o.x - x) < o.half + half && Math.abs(o.y - y) < h) y = o.y - h - 1;
        y = Math.max(h + 3, y);
        placed.push({ x, y, half });
        el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      }

      const left = endAtRef.current - serverNow;
      if (running && kind === 'coop') {
        const rushAt = fightAt + ICE_CONFIG.RUSH_MS;
        if (serverNow >= rushAt && serverNow < rushAt + 1500 && warned !== rushAt) {
          warned = rushAt;
          flashCue('rush');
          sfx.playBombAlarm();
        }
      } else if (running && left < 10_000 && left > 8_500 && warned !== endAtRef.current) {
        warned = endAtRef.current;
        flashCue('last');
        sfx.playBombAlarm();
      }
      const text = running && endAtRef.current ? clockText(left) : '';
      if (clockRef.current && text !== shownClock) {
        shownClock = text;
        clockRef.current.textContent = text;
        clockRef.current.dataset.urgent = String(running && left <= 10_000);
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
    };
  }, [isLive, link, readMove, socketId, syncInput]);

  // ── New stage (or reconnect): rebuild the board from the server's snapshot ──
  useEffect(() => {
    const { world, field, theme, fightAt } = ice;
    setFeed([]);
    if (!world) {
      setCue(null); // Joined between two stages: the next board is on its way
      return undefined;
    }
    const { hot } = buildField(field);
    predictorRef.current.reset(world, hot);
    endAtRef.current = world.endAt;
    setLive(liveOf(world));
    setIAmDown(Boolean(world.players[socketId]?.down));

    const inp = inputRef.current;
    const me = world.players[socketId];
    // The stick was still held when the last board went away and nobody told it to let go
    if (inp.joy && !joyBaseRef.current?.hasPointerCapture?.(inp.joy.pointerId)) {
      inp.joy = null;
      if (joyKnobRef.current) joyKnobRef.current.style.transform = '';
    }
    // The server resets steering every stage; after F5 it may also be ahead of our sequence counter
    inp.seq = Math.max(inp.seq, me?.seq ?? 0);
    inp.sentD = me?.d ?? 0;
    inp.sentD2 = me?.d2 ?? 0;

    const msToFight = fightAt - link.getServerNow();
    sceneRef.current?.resetStage({
      theme,
      hot,
      grid: world.grid,
      people: ice.roster.map((r) => ({ id: r.id, avatar: r.avatar, color: r.team ? TEAM_COLORS[r.team] : r.color })),
      intro: msToFight > 900,
      frozen: ice.mode === 'hunt',
    });
    if (msToFight <= 0) {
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
      clear = setTimeout(() => setCue((c) => (c === 'go' ? null : c)), 750);
    }, 40);
    return () => {
      clearInterval(go);
      clearTimeout(clear);
    };
    // syncToken changes exactly when a new authoritative stage arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ice.syncToken, link, socketId]);

  useEffect(() => {
    if (phase === 'fighting') return;
    const now = latest.current.ice;
    const good = now.mode !== 'coop' || (phase === 'stage_end' ? now.stageEnd?.result === 'clear' : now.hearts > 0);
    if (phase === 'stage_end') sfx.playStageEnd(good);
    if (now.mode === 'coop' && good) sceneRef.current?.cheer(now.roster.map((r) => r.id));
  }, [phase]);

  // ── Realtime messages (bypass React state entirely) ────────────
  useEffect(() => {
    let feedId = 0;
    const timers = new Set();
    const say = (text) => {
      const id = ++feedId;
      setFeed((f) => [...f.slice(-2), { id, text }]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setFeed((f) => f.filter((x) => x.id !== id));
      }, 2600);
      timers.add(timer);
    };

    const onEvent = (evt) => {
      const scene = sceneRef.current;
      const predictor = predictorRef.current;
      const byMe = evt.by === socketId;
      if (evt.type === 'ice') {
        if (byMe) return; // Shown the moment I pressed
        scene?.line(evt);
        if (evt.make) sfx.playIceMake(evt.cells.length);
        else sfx.playIceBreak(evt.cells.length);
      } else if (evt.type === 'fruit') {
        const color = latest.current.ice.roster.find((r) => r.id === evt.by)?.color;
        scene?.fruit(evt, `+${evt.pts}`, color);
        if (!byMe) sfx.playFruit(evt.pts > 1);
      } else if (evt.type === 'down') {
        const p = predictor.players[evt.id];
        const color = latest.current.ice.roster.find((r) => r.id === evt.id)?.color;
        if (p) {
          scene?.burst(p.x, p.y, color);
          if (evt.lost) scene?.float(p.x, p.y, `-${evt.lost}`, '#ff9aa8');
        }
        sfx.playIceDown(evt.cause === 'catch');
        if (evt.id === socketId) navigator.vibrate?.(160);
        if (evt.cause === 'catch') say(`${nameOf(evt.by)} bắt được ${nameOf(evt.id)}!`);
        else say(`${nameOf(evt.id)} đụng ${MOB_NAMES[evt.cause]}!`);
      } else if (evt.type === 'up') {
        sfx.playIceUp();
        if (evt.by) say(`${nameOf(evt.by)} cứu ${nameOf(evt.id)}!`);
      } else if (evt.type === 'wave') {
        const kind = latest.current.ice.waves[evt.wave - 1]?.[0];
        sfx.playIceWave();
        if (kind) say(`Đợt mới: ${FRUIT_NAMES[kind]}!`);
      } else if (evt.type === 'roll') {
        sfx.playSumoBump(4);
      } else if (evt.type === 'overtime') {
        sfx.playBombAlarm();
        setCue('overtime');
        timers.add(setTimeout(() => setCue((c) => (c === 'overtime' ? null : c)), 2400));
      }
    };

    const onState = (state) => {
      const predictor = predictorRef.current;
      for (const evt of state.e || []) onEvent(evt);
      predictor.onServerState(state, performance.now(), link.getRttMs());
      endAtRef.current = state.endAt;
      setIAmDown(Boolean(state.players[socketId]?.down));
      setLive((prev) => {
        const next = {
          scores: state.scores,
          points: state.points,
          wave: state.wave ?? prev.wave,
          left: state.fruits ? state.fruits.length : prev.left,
        };
        const same =
          prev.points === next.points &&
          prev.wave === next.wave &&
          prev.left === next.left &&
          Object.keys(next.scores).length === Object.keys(prev.scores).length &&
          Object.keys(next.scores).every((id) => prev.scores[id] === next.scores[id]);
        return same ? prev : next;
      });
    };

    link.on(EVENTS.ICE_STATE, onState);
    return () => {
      link.off(EVENTS.ICE_STATE, onState);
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
      } else if (ICE_KEYS.has(e.code)) {
        // On a result card, Enter and Space belong to its buttons
        if (latest.current.ice.phase === 'game_over') return;
        e.preventDefault();
        // Space must make ice, not re-click the header button that was used last
        if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
        if (!e.repeat) tryIce();
      }
    };
    const onKeyUp = (e) => {
      inp.keys = inp.keys.filter((k) => k !== e.code);
      syncInput();
    };
    const releaseAll = () => {
      inp.keys = [];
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
  }, [socketId, syncInput, tryIce]);

  // ── Virtual joystick (direct DOM updates, no re-render per move) ──
  const moveJoy = (e) => {
    const rect = joyBaseRef.current.getBoundingClientRect();
    const maxR = rect.width * 0.36;
    const dx = (e.clientX - rect.left - rect.width / 2) / maxR;
    const dy = (e.clientY - rect.top - rect.height / 2) / maxR;
    const len = Math.hypot(dx, dy);
    const k = len > 1 ? 1 / len : 1;
    let d = 0;
    let d2 = 0;
    if (len > JOY_DEADZONE) {
      const h = dx > 0 ? RIGHT : LEFT;
      const v = dy > 0 ? DOWN : UP;
      const mostlyH = Math.abs(dx) >= Math.abs(dy);
      d = mostlyH ? h : v;
      if (Math.min(Math.abs(dx), Math.abs(dy)) / len > JOY_SECOND_AXIS) d2 = mostlyH ? v : h;
    }
    inputRef.current.joy = { pointerId: e.pointerId, d, d2 };
    joyKnobRef.current.style.transform = `translate(${dx * k * maxR}px, ${dy * k * maxR}px)`;
    syncInput();
  };
  const onJoyDown = (e) => {
    if (inputRef.current.joy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    moveJoy(e);
  };
  const onJoyMove = (e) => {
    // No stick held, but a thumb on it: a banner or another button made it let go in between
    const { joy } = inputRef.current;
    if (joy ? joy.pointerId === e.pointerId : e.pointerType === 'touch') moveJoy(e);
  };
  const onJoyUp = (e) => {
    if (inputRef.current.joy?.pointerId !== e.pointerId) return;
    inputRef.current.joy = null;
    joyKnobRef.current.style.transform = '';
    syncInput();
  };

  // ── What the score bar shows ───────────────────────────────────
  const fighting = phase === 'fighting';
  const teamScore = (team) => (ice.scores[team] || 0) + (fighting && team === ice.collectTeam ? live.points : 0);
  const scoreOf = (id) => (fighting ? live.scores[id] : undefined) ?? ice.scores[id] ?? 0;
  const badge = { coop: 'Ải', hunt: 'Lượt', ffa: 'Sân' }[mode];
  const end = phase === 'stage_end' && ice.stageEnd ? stageEndText(ice, nameOf) : null;
  const iQuit = Boolean(ice.quit[socketId]);
  const iceLabel = myRole === 'catch' ? 'ĐẬP' : 'BĂNG';
  const hasControls = touchUi && !iQuit && phase !== 'game_over'; // The result card has buttons of its own
  useEffect(() => {
    if (hasControls) return;
    inputRef.current.joy = null; // Gone from under the thumb, so no "up" will follow
    syncInput();
  }, [hasControls, syncInput]);

  const readyText =
    mode === 'hunt'
      ? !mine
        ? `${TEAM_LABELS[ice.collectTeam]} đi hái`
        : myRole === 'catch'
          ? 'Lượt này bạn đi BẮT!'
          : 'Lượt này bạn đi HÁI!'
      : ice.name;
  const cueText = {
    ready: readyText,
    go: myRole === 'catch' ? 'BẮT THÔI!' : 'HÁI THÔI!',
    rush: 'Quái chạy nhanh hơn rồi!',
    last: 'Còn 10 giây!',
    overtime: 'Hòa điểm! Ai hái trước là thắng',
  }[cue];

  return (
    <GameShell
      title="Kem Băng"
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
      forfeitText={
        mode === 'coop' && roster.length > 1
          ? 'Bạn sẽ rút khỏi ván này, những người còn lại vẫn đi tiếp. Bạn vẫn ở trong phòng chờ ván sau.'
          : null
      }
      solo={solo}
      compactLandscape
    >
      <div
        ref={wrapRef}
        className={`${styles.wrap} ${touchUi ? styles.wrapTouch : ''}`}
        data-side-hud
        style={{ '--ratio': WORLD_W / WORLD_H }}
        data-mode={mode}
        data-solo-rink={solo || undefined} // The note about my room keeps off the rink, see RoomCall.module.css
      >
        <div className={styles.hud}>
          <div className={styles.hudInfo}>
            {ice.stages > 0 && (
              <span className={`${styles.badge} tabular-nums`}>
                {badge} {Math.min(ice.stage + 1, ice.stages)}/{ice.stages}
              </span>
            )}
            {mode === 'coop' && ice.maxHearts > 0 && (
              <span className={styles.hearts} aria-label={`Còn ${ice.hearts} tim`} role="img">
                {Array.from({ length: ice.maxHearts }, (_, i) => (
                  <span key={i} className={i < ice.hearts ? '' : styles.heartLost}>
                    ❤
                  </span>
                ))}
              </span>
            )}
            <span ref={clockRef} className={`${styles.clock} tabular-nums`} data-testid="ice-clock" />
            {onPause && phase !== 'game_over' && (
              <button type="button" className={styles.touchToggle} onClick={onPause} title="Tạm dừng (phím P)">
                Tạm dừng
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

          {mode === 'coop' && ice.waves.length > 0 && (
            <div className={styles.waves} aria-label="Các đợt trái cây">
              {ice.waves.map(([kind], i) => {
                const state = i + 1 < live.wave ? 'done' : i + 1 === live.wave ? 'now' : 'next';
                return (
                  <span key={i} className={`${styles.wave} ${styles[`wave_${state}`]}`} title={FRUIT_NAMES[kind]}>
                    <FruitIcon kind={kind} className={styles.waveIcon} />
                    {state === 'now' && <strong className="tabular-nums">{live.left}</strong>}
                  </span>
                );
              })}
            </div>
          )}

          <div className={`${styles.scoreRow} ${mode !== 'hunt' && roster.length > 2 ? styles.scoreRowMany : ''}`}>
            {mode === 'hunt'
              ? ['A', 'B'].map((team) => (
                  <div
                    key={team}
                    className={`${styles.chip} ${mine?.team === team ? styles.chipSelf : ''}`}
                    style={{ '--p-col': TEAM_COLORS[team] }}
                    data-team={team}
                  >
                    <span className={styles.role}>{team === ice.collectTeam ? 'Hái' : 'Bắt'}</span>
                    <span className={styles.chipName}>{TEAM_LABELS[team]}</span>
                    <strong className={`${styles.chipScore} tabular-nums`}>{teamScore(team)}</strong>
                  </div>
                ))
              : roster.map((r) => {
                  const av = sanitizeAvatar({ id: r.avatar });
                  return (
                    <div
                      key={r.id}
                      className={`${styles.chip} ${ice.quit[r.id] ? styles.chipOut : ''} ${r.id === socketId ? styles.chipSelf : ''}`}
                      style={{ '--p-col': r.color }}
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
        </div>

        <div ref={stageRef} className={styles.stage}>
          <div ref={arenaRef} className={styles.arena}>
            <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label="Sân kem băng" data-glow />

            <div className={styles.tagLayer} aria-hidden="true">
              {roster.map((r) => (
                <div
                  key={r.id}
                  ref={(el) => {
                    if (el) tagRefs.current.set(r.id, el);
                    else tagRefs.current.delete(r.id);
                  }}
                  className={styles.tag}
                  style={{ '--p-col': r.team ? TEAM_COLORS[r.team] : r.color }}
                >
                  {r.name}
                </div>
              ))}
            </div>

            <div className={styles.feed} role="status">
              {feed.map((f) => (
                <div key={f.id} className={styles.feedItem}>
                  {f.text}
                </div>
              ))}
            </div>

            {cue && cueText && !end && phase !== 'game_over' && (
              <div key={cue} className={`${styles.cue} ${styles[`cue_${cue}`] || ''}`}>
                {cueText}
              </div>
            )}

            {end && (
              <div className={`${styles.stageEnd} ${end.good ? '' : styles.stageEndBad}`} role="status">
                <strong>{end.title}</strong>
                <span>{end.text}</span>
              </div>
            )}

            {fighting && (iQuit || iAmDown) && (
              <div className={styles.outPill}>
                {iQuit
                  ? 'Bạn đã bỏ cuộc — đang xem'
                  : mode === 'ffa' || roster.length === 1
                    ? 'Đứng hình một chút...'
                    : mode === 'hunt' && !roster.some((r) => r.team === mine?.team && r.id !== socketId)
                      ? 'Bị đóng băng, sắp tan rồi...'
                      : 'Chờ đồng đội chạm vào để cứu!'}
              </div>
            )}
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
              <button
                type="button"
                className={`${styles.iceBtn} ${myRole === 'catch' ? styles.iceBtnCatch : ''}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  tryIce();
                }}
                aria-label={myRole === 'catch' ? 'Đập băng' : 'Tạo hoặc phá băng'}
              >
                {iceLabel}
              </button>
            </div>
          )}
        </div>

        {!touchUi && socketId && (
          <div className={styles.hint}>
            <span>
              <strong>WASD / Mũi tên</strong>: Di chuyển
            </span>
            <span>
              <strong>Space / Enter</strong>: {myRole === 'catch' ? 'Đập băng' : 'Tạo / phá băng'}
            </span>
          </div>
        )}
      </div>
    </GameShell>
  );
}
