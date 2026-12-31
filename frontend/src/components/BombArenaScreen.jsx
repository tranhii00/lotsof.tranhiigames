import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOMB_CONFIG, EVENTS, PLAYER_COLORS, sanitizeAvatar } from '../constants';
import { DOWN, LEFT, RIGHT, UP } from '../../shared/bombRules.js';
import { ITEM_INFO, WORLD_H, WORLD_W, drawItemTile } from '../canvas/bombArt';
import { BombScene } from '../canvas/bombScene';
import { useStillTouch } from '../hooks/useStillTouch';
import { socket } from '../socket';
import { BombPredictor } from '../utils/bombPredictor';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import styles from './BombArenaScreen.module.css';
import { holdStill } from '../utils/lostTouch';

const JOY_DEADZONE = 0.28;
const JOY_SECOND_AXIS = 0.42; // Tilt needed on the weaker axis before it counts as a second key
const SOUND_GAP_MS = 45;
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
const BOMB_KEYS = new Set(['Space', 'Enter', 'KeyJ']);
const isHorizontal = (d) => d === LEFT || d === RIGHT;

function detectTouch() {
  return (
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024)
  );
}

// Touch laptops, and tablets that may have a keyboard attached, can use either input: let the player choose
function detectHybrid() {
  return (
    navigator.maxTouchPoints > 0 &&
    (Boolean(window.matchMedia?.('(any-pointer: fine)')?.matches) ||
      Math.min(window.screen.width, window.screen.height) >= 600)
  );
}

function ItemIcon({ kind }) {
  const paint = useCallback(
    (canvas) => {
      if (!canvas) return;
      const g = canvas.getContext('2d');
      g.setTransform(canvas.width / 46, 0, 0, canvas.width / 46, canvas.width / 2, canvas.width / 2);
      g.clearRect(-23, -23, 46, 46);
      drawItemTile(g, kind);
    },
    [kind]
  );
  return <canvas ref={paint} width={66} height={66} className={styles.itemIcon} aria-hidden="true" />;
}

const statsOf = (p) =>
  p ? { bomb: p.bombs, fire: p.range, speed: p.speed, kick: p.kick, shield: p.shield } : null;

export default function BombArenaScreen({
  roomId,
  bomb,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSendInput,
  onPlaceBomb,
  onChat,
  onForfeit,
  onLeave,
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
  if (!predictorRef.current) predictorRef.current = new BombPredictor(socketId);
  const inputRef = useRef({
    keys: [], // Held movement keys, newest last
    joy: null, // { pointerId, d, d2 }
    seq: 0,
    sentD: 0,
    sentD2: 0,
  });

  // Latest props for the render loop and listeners, which mount only once
  const latest = useRef({});
  latest.current = { bomb, players, onSendInput, onPlaceBomb };
  useStillTouch(wrapRef);
  useStillTouch(stageRef);

  const [touchUi, setTouchUi] = useState(() => Boolean(socketId) && detectTouch());
  const [isHybrid] = useState(() => Boolean(socketId) && detectHybrid());
  const [aliveMap, setAliveMap] = useState({});
  const [stats, setStats] = useState(null);
  const [feed, setFeed] = useState([]);
  const [cue, setCue] = useState(null); // 'ready' | 'go' | 'sudden' | null

  const activePlayers = useMemo(
    () => (playersList.length > 0 ? playersList : Object.values(players || {})),
    [playersList, players]
  );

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
    const { phase, fightAt } = latest.current.bomb;
    return phase === 'fighting' && fightAt > 0 && socket.getServerNow() >= fightAt;
  }, []);

  const syncInput = useCallback(() => {
    if (latest.current.bomb.phase !== 'fighting') return;
    const inp = inputRef.current;
    const { d, d2 } = readMove();
    if (d === inp.sentD && d2 === inp.sentD2) return;
    inp.seq += 1;
    inp.sentD = d;
    inp.sentD2 = d2;
    latest.current.onSendInput(d, d2, inp.seq);
  }, [readMove]);

  const tryBomb = useCallback(() => {
    if (!isLive()) return;
    const cell = predictorRef.current.placeBomb(performance.now());
    if (!cell) return;
    inputRef.current.seq += 1;
    latest.current.onPlaceBomb(cell.c, cell.r, inputRef.current.seq);
    sfx.playBombPlace();
  }, [isLive]);

  // ── Canvas + render loop ───────────────────────────────────────
  useEffect(() => {
    const arena = arenaRef.current;
    const scene = new BombScene(canvasRef.current, {
      lowPower: detectTouch(),
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
    });
    sceneRef.current = scene;
    const wrap = wrapRef.current;
    let arenaH = 0;
    // The arena gets whatever height the score bar, items and controls leave free, so nothing scrolls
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
    let fitting = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(fitting);
      fitting = requestAnimationFrame(fit);
    });
    observer.observe(arena);
    observer.observe(wrap);
    window.addEventListener('resize', fit);

    let raf = 0;
    let prev = performance.now();
    let clockText = '';
    let nextFitAt = 0;
    let warned = null; // suddenAt value the alarm already rang for
    let cueTimer = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (now > nextFitAt) {
        nextFitAt = now + 250; // Things above the arena can change too, like the connection banner
        fitPage();
      }
      const predictor = predictorRef.current;
      const { phase, suddenAt } = latest.current.bomb;
      const live = isLive();
      const serverNow = socket.getServerNow();

      syncInput();
      if (live) {
        const { d, d2 } = readMove();
        predictor.step(now, dt, d, d2);
      }
      const view = predictor.getView(now);
      if (phase !== 'fighting') view.bombs = [];
      // The server stops the stones as soon as one player is left
      const decided = Object.values(view.players).filter((p) => p.alive).length <= 1;
      scene.update(dt, { ...view, myId: socketId, live, suddenAt: decided ? 0 : suddenAt, serverNow });

      for (const [id, el] of tagRefs.current) {
        const pos = scene.getTagPosition(id);
        el.style.opacity = pos ? 1 : 0;
        if (!pos) continue;
        // Keep names readable next to the edges
        const half = el.offsetWidth / 2 + 3;
        const x = Math.max(half, Math.min(arena.clientWidth - half, pos.x));
        const minY = el.offsetHeight + 3;
        // No room above the head on a small screen: the name goes below the feet instead of over the face
        const y = minY - pos.y > 6 ? pos.feetY + el.offsetHeight : Math.max(minY, pos.y);
        el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      }

      if (live && suddenAt && serverNow >= suddenAt - 1500 && warned !== suddenAt) {
        // After F5 late in the round the stones are already falling: no need to announce them
        if (serverNow < suddenAt + 1500) {
          setCue('sudden');
          sfx.playBombAlarm();
          cueTimer = setTimeout(() => setCue((c) => (c === 'sudden' ? null : c)), 2600);
        }
        warned = suddenAt;
      }
      const secs = Math.max(0, Math.ceil((suddenAt - serverNow) / 1000));
      const text = !live
        ? ''
        : secs > 0
          ? `Đá rơi sau ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
          : 'Đá đang rơi!';
      if (clockRef.current && text !== clockText) {
        clockText = text;
        clockRef.current.textContent = text;
        clockRef.current.dataset.urgent = String(live && secs <= 10);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(fitting);
      clearTimeout(cueTimer);
      observer.disconnect();
      window.removeEventListener('resize', fit);
      sceneRef.current = null;
    };
  }, [isLive, readMove, socketId, syncInput]);

  // ── New round (or reconnect): rebuild the arena from the server's snapshot ──
  useEffect(() => {
    const { initialPlayers, initialBombs, grid, items, layout, fightAt } = bomb;
    const ids = Object.keys(initialPlayers);
    predictorRef.current.reset({ players: initialPlayers, bombs: initialBombs, grid });
    setAliveMap(Object.fromEntries(ids.map((id) => [id, initialPlayers[id].alive])));
    setStats(statsOf(initialPlayers[socketId]));
    setFeed([]);

    const inp = inputRef.current;
    const mine = initialPlayers[socketId];
    // The server resets steering every round; after F5 it may also be ahead of our sequence counter
    inp.seq = Math.max(inp.seq, mine?.seq ?? 0);
    inp.sentD = mine?.d ?? 0;
    inp.sentD2 = mine?.d2 ?? 0;

    const msToFight = fightAt - socket.getServerNow();
    sceneRef.current?.resetRound({
      layout,
      grid,
      items,
      players: ids.map((id) => ({
        id,
        avatarId: sanitizeAvatar(latest.current.players?.[id]?.avatar).id,
        color: initialPlayers[id].color,
      })),
      intro: msToFight > 900,
    });

    if (!fightAt || msToFight <= 0) {
      setCue(null);
      return undefined;
    }
    setCue('ready');
    const go = setTimeout(() => {
      setCue('go');
      sfx.playCountdownBeep(true);
    }, msToFight);
    const clear = setTimeout(() => setCue((c) => (c === 'go' ? null : c)), msToFight + 750);
    return () => {
      clearTimeout(go);
      clearTimeout(clear);
    };
    // syncToken changes exactly when a new authoritative round snapshot arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bomb.syncToken, socketId]);

  useEffect(() => {
    if (bomb.phase === 'fighting') return;
    const survivor = Object.keys(aliveMap).find((id) => aliveMap[id]);
    if (survivor) sceneRef.current?.celebrate(survivor);
  }, [bomb.phase, aliveMap]);

  // ── Realtime messages (bypass React state entirely) ────────────
  useEffect(() => {
    let feedId = 0;
    let lastBoomAt = 0;
    let knownBombs = new Set();
    const timers = new Set();
    const nameOf = (id) => latest.current.players?.[id]?.name || 'Người chơi';

    const say = (text) => {
      const id = ++feedId;
      setFeed((f) => [...f.slice(-2), { id, text }]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setFeed((f) => f.filter((x) => x.id !== id));
      }, 2800);
      timers.add(timer);
    };

    const onState = (state) => {
      predictorRef.current.onServerState(state, performance.now(), socket.getRttMs());
      if (state.grid && sceneRef.current?.setMap(state.grid, state.items) > 0) sfx.playStoneDrop();

      const ids = new Set(state.bombs.map((b) => b.id));
      // My own bombs already made their sound when I pressed the button
      if (state.bombs.some((b) => b.owner !== socketId && !knownBombs.has(b.id))) sfx.playBombPlace();
      knownBombs = ids;

      setAliveMap((prev) => {
        const list = Object.keys(state.players);
        const same = list.every((id) => prev[id] === state.players[id].alive);
        return same ? prev : Object.fromEntries(list.map((id) => [id, state.players[id].alive]));
      });
      setStats((prev) => {
        const next = statsOf(state.players[socketId]);
        return prev && next && Object.keys(next).every((k) => prev[k] === next[k]) ? prev : next;
      });
    };

    const onEvent = (evt) => {
      const scene = sceneRef.current;
      if (evt.type === 'explode') {
        scene?.explode(evt);
        const now = performance.now();
        if (now - lastBoomAt > SOUND_GAP_MS) sfx.playBombExplode(Math.max(...evt.arms));
        lastBoomAt = now;
      } else if (evt.type === 'pickup') {
        scene?.pickup(evt.playerId, evt.kind, evt.c, evt.r, ITEM_INFO[evt.kind].color);
        if (evt.playerId === socketId) sfx.playBombPickup();
      } else if (evt.type === 'kick') {
        sfx.playBombKick();
      } else if (evt.type === 'shield') {
        const p = predictorRef.current.players[evt.playerId];
        if (p) scene?.shieldBreak(p.x, p.y);
        sfx.playBombShield();
        say(`${nameOf(evt.playerId)} vỡ khiên!`);
      } else if (evt.type === 'death') {
        scene?.die(evt);
        sfx.playBombDeath();
        if (evt.playerId === socketId) navigator.vibrate?.(180);
        if (evt.cause === 'stone') say(`${nameOf(evt.playerId)} bị đá đè!`);
        else if (evt.cause === 'quit') say(`${nameOf(evt.playerId)} đã rời trận.`);
        else if (evt.by === evt.playerId) say(`${nameOf(evt.playerId)} tự nổ chính mình!`);
        else say(`${nameOf(evt.by)} hạ gục ${nameOf(evt.playerId)}!`);
      }
    };

    socket.on(EVENTS.BOMB_STATE, onState);
    socket.on(EVENTS.BOMB_EVENT, onEvent);
    return () => {
      socket.off(EVENTS.BOMB_STATE, onState);
      socket.off(EVENTS.BOMB_EVENT, onEvent);
      for (const t of timers) clearTimeout(t);
    };
  }, [socketId]);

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
      } else if (BOMB_KEYS.has(e.code)) {
        e.preventDefault();
        // Space must drop a bomb, not re-click the header button that was used last
        if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
        if (!e.repeat) tryBomb();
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
  }, [socketId, syncInput, tryBomb]);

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

  const colorOf = (p, idx = 0) => PLAYER_COLORS[(p?.slotIndex ?? idx) % PLAYER_COLORS.length];
  const iAmOut = aliveMap[socketId] === false || Boolean(bomb.eliminated?.[socketId]);
  const roundEnd = bomb.phase === 'round_end' ? bomb.roundEndInfo : null;
  const isMaxed = (kind) =>
    (kind === 'bomb' && stats.bomb >= BOMB_CONFIG.MAX_BOMBS) ||
    (kind === 'fire' && stats.fire >= BOMB_CONFIG.MAX_RANGE) ||
    (kind === 'speed' && stats.speed >= BOMB_CONFIG.MAX_SPEED_LEVEL);

  return (
    <GameShell
      title="Đặt Bom"
      roomId={roomId}
      playersList={activePlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!bomb.eliminated?.[socketId] && bomb.phase !== 'game_over'}
      compactLandscape
    >
      <div
        ref={wrapRef}
        className={`${styles.wrap} ${touchUi ? styles.wrapTouch : ''}`}
        data-side-hud
        style={{ '--ratio': WORLD_W / WORLD_H, '--p-self': colorOf(mePlayer) }}
      >
        <div className={styles.hud}>
          <div className={styles.hudInfo}>
            <span className={`${styles.roundBadge} tabular-nums`}>
              Round {bomb.round} • Đích {bomb.targetScore}đ
            </span>
            <span ref={clockRef} className={`${styles.clock} tabular-nums`} />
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
          <div className={`${styles.scoreRow} ${activePlayers.length > 2 ? styles.scoreRowMany : ''}`}>
            {activePlayers.map((p, idx) => {
              const av = sanitizeAvatar(p.avatar);
              const out = aliveMap[p.id] === false || bomb.eliminated?.[p.id];
              return (
                <div
                  key={p.id}
                  className={`${styles.chip} ${out ? styles.chipOut : ''} ${
                    p.id === socketId ? styles.chipSelf : ''
                  }`}
                  style={{ '--p-col': colorOf(p, idx) }}
                >
                  <span className={styles.chipEmoji} style={{ background: av.color }} aria-hidden="true">
                    {av.emoji}
                  </span>
                  <span className={styles.chipName}>{p.name}</span>
                  <strong className={`${styles.chipScore} tabular-nums`}>{bomb.scores?.[p.id] ?? 0}</strong>
                </div>
              );
            })}
          </div>
        </div>

        <div ref={stageRef} className={styles.stage}>
          <div ref={arenaRef} className={styles.arena}>
            <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label="Sân đặt bom" data-glow />

            <div className={styles.tagLayer} aria-hidden="true">
              {Object.keys(bomb.initialPlayers).map((id) => (
                <div
                  key={id}
                  ref={(el) => {
                    if (el) tagRefs.current.set(id, el);
                    else tagRefs.current.delete(id);
                  }}
                  className={styles.tag}
                  style={{ '--p-col': bomb.initialPlayers[id].color }}
                >
                  {players?.[id]?.name || ''}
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

            {cue && !roundEnd && (
              <div key={cue} className={`${styles.cue} ${styles[`cue_${cue}`]}`}>
                {cue === 'ready' ? 'Sẵn sàng...' : cue === 'go' ? 'ĐẶT BOM!' : 'Đá sắp rơi! Chạy vào giữa!'}
              </div>
            )}

            {roundEnd && (
              <div className={styles.roundEnd} role="status">
                <strong>{roundEnd.winnerId ? `${roundEnd.winnerName} +1 điểm!` : 'Hòa — không ai sống sót!'}</strong>
                <span>Đang chuẩn bị sân mới...</span>
              </div>
            )}

            {iAmOut && bomb.phase === 'fighting' && (
              <div className={styles.outPill}>Bạn đã bị loại — đang xem trận</div>
            )}
          </div>

          {stats && (
            <div className={`${styles.stats} ${iAmOut ? styles.statsOut : ''}`} aria-label="Đồ của bạn">
              {Object.entries(ITEM_INFO).map(([kind, info]) => {
                const v = stats[kind];
                const owned = kind === 'speed' ? v > 0 : Boolean(v);
                const text = typeof v === 'boolean' ? (v ? 'Có' : '–') : isMaxed(kind) ? 'MAX' : v;
                return (
                  <div
                    key={`${kind}-${v}`}
                    className={`${styles.stat} ${owned ? '' : styles.statEmpty}`}
                    title={info.label}
                  >
                    <ItemIcon kind={kind} />
                    <span className={styles.statLabel}>{info.label}</span>
                    <strong className="tabular-nums">{text}</strong>
                  </div>
                );
              })}
            </div>
          )}

          {touchUi && (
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
                className={styles.bombBtn}
                onPointerDown={(e) => {
                  e.preventDefault();
                  tryBomb();
                }}
                aria-label="Đặt bom"
              >
                BOM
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
              <strong>Space / Enter</strong>: Đặt bom
            </span>
          </div>
        )}
      </div>
    </GameShell>
  );
}
