import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, PLAYER_COLORS, SUMO_CONFIG, TEAM_COLORS, TEAM_ICONS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { isSupported } from '../../shared/sumoPhysics.js';
import { useStillTouch } from '../hooks/useStillTouch';
import { socket } from '../socket';
import { SumoScene } from '../three/sumoScene';
import { tellApart } from '../utils/names';
import { sfx } from '../utils/sfx';
import { SumoPredictor } from '../utils/sumoPredictor';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import styles from './SumoArenaScreen.module.css';

const ANALOG_SEND_MS = 50; // Joystick updates at most 20/s to stay light on the free plan
const BUMP_FX_GAP_MS = 220;
const SERVER_BUMP_IGNORE_MS = 500;
const JOY_DEADZONE = 0.14;
const FALL_FEED = 3; // Lines at once
const STREAK_TEXT = { 2: 'Hạ đôi!', 3: 'Hạ ba!' };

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
const DASH_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight']);

function detectTouch() {
  return (
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024)
  );
}

// Laptops with a touch screen can use either input, so let the player choose
function detectHybrid() {
  return navigator.maxTouchPoints > 0 && Boolean(window.matchMedia?.('(any-pointer: fine)')?.matches);
}

/** The header of a big match: everybody would not fit, so it shows the best three and me. */
function CrowdBar({ rows, socketId, left, open, onToggle }) {
  const top = rows.filter((r, i) => i < 3 || r.p.id === socketId);
  const labels = tellApart(rows.map((r) => r.p));
  return (
    <div className={styles.crowdBar}>
      <span className={`${styles.left} tabular-nums`}>
        Còn {left}/{rows.length}
      </span>
      {top.map(({ p, place, score, out }, i) => (
        <span key={p.id} className={`${styles.mini} ${i === 0 ? styles.miniTop : ''} ${out ? styles.chipOut : ''} ${p.id === socketId ? styles.miniSelf : ''} tabular-nums`} title={p.name}>
          <b>{place}</b>
          <span aria-hidden="true">{sanitizeAvatar(p.avatar).emoji}</span>
          <span className={styles.miniName}>{p.id === socketId ? 'Bạn' : labels[p.id] || p.name}</span>
          <strong>{score}</strong>
        </span>
      ))}
      <button type="button" className={styles.boardBtn} aria-expanded={open} onClick={onToggle}>
        {open ? 'Đóng' : 'Bảng điểm'}
      </button>
    </div>
  );
}

export default function SumoArenaScreen({
  roomId,
  sumo,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSendInput,
  onDash,
  onChat,
  onForfeit,
  onLeave,
}) {
  const wrapRef = useRef(null);
  const stageRef = useRef(null);
  const viewportRef = useRef(null);
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const dashBtnRef = useRef(null);
  const dashBarRef = useRef(null);
  const tagRefs = useRef(new Map());

  const sceneRef = useRef(null);
  const predictorRef = useRef(null);
  if (!predictorRef.current) predictorRef.current = new SumoPredictor(socketId);
  const tilesRef = useRef('');
  const inputRef = useRef({
    keys: [], // Held movement keys, last pressed wins per axis
    joy: null, // { pointerId, x, y }
    seq: 0,
    sentMx: 0,
    sentMy: 0,
    sentAt: 0,
    faceX: 0,
    faceY: 1,
  });
  const bumpFxAtRef = useRef(new Map());

  // Latest props for the render loop and listeners, which mount only once
  const latest = useRef({});
  latest.current = { sumo, players, onSendInput, onDash };
  useStillTouch(wrapRef);
  useStillTouch(stageRef);

  const [webglFailed, setWebglFailed] = useState(false);
  const [touchUi, setTouchUi] = useState(() => Boolean(socketId) && detectTouch());
  const [isHybrid] = useState(() => Boolean(socketId) && detectHybrid());
  const [aliveMap, setAliveMap] = useState({});
  const [feed, setFeed] = useState([]);
  const [startCue, setStartCue] = useState(null); // 'ready' | 'go' | null
  const [showBoard, setShowBoard] = useState(false);

  const activePlayers = useMemo(
    () => (playersList.length > 0 ? playersList : Object.values(players || {})),
    [playersList, players]
  );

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
    const { phase, fightAt } = latest.current.sumo;
    return phase === 'fighting' && fightAt > 0 && socket.getServerNow() >= fightAt;
  }, []);

  // Called from key events (instant response) and every frame (joystick, throttled)
  const syncInput = useCallback(() => {
    if (latest.current.sumo.phase !== 'fighting') return;
    const inp = inputRef.current;
    const { mx, my } = readMove();
    const rx = Math.round(mx * 100) / 100;
    const ry = Math.round(my * 100) / 100;
    if (rx === inp.sentMx && ry === inp.sentMy) return;
    const now = performance.now();
    if (inp.joy && now - inp.sentAt < ANALOG_SEND_MS) return;
    inp.seq += 1;
    inp.sentMx = rx;
    inp.sentMy = ry;
    inp.sentAt = now;
    latest.current.onSendInput(rx, ry, inp.seq);
  }, [readMove]);

  const tryDash = useCallback(() => {
    const predictor = predictorRef.current;
    if (!isLive() || !predictor.canDash()) return;
    const inp = inputRef.current;
    const { mx, my } = readMove();
    const moving = Math.hypot(mx, my) > 0.1;
    const dx = Math.round((moving ? mx : inp.faceX) * 1000) / 1000;
    const dy = Math.round((moving ? my : inp.faceY) * 1000) / 1000;
    const seq = inp.seq + 1;
    if (!predictor.dash(performance.now(), dx, dy, seq)) return;
    inp.seq = seq;
    latest.current.onDash(dx, dy, seq);
    sceneRef.current?.dashPuff(socketId);
    sfx.playSumoDash();
  }, [isLive, readMove, socketId]);

  const showBump = useCallback(
    (bump, gapMs) => {
      if (bump.power < SUMO_CONFIG.BUMP_EVENT_MIN) return;
      const key = [bump.a, bump.b].sort().join('|');
      const now = performance.now();
      if (now - (bumpFxAtRef.current.get(key) ?? -1e9) < gapMs) return;
      bumpFxAtRef.current.set(key, now);
      sceneRef.current?.bump(bump.x, bump.y, bump.power, {
        ids: [bump.a, bump.b],
        strong: bump.a === socketId || bump.b === socketId,
      });
      sfx.playSumoBump(bump.power);
    },
    [socketId]
  );

  // ── 3D scene + render loop ─────────────────────────────────────
  useEffect(() => {
    const viewport = viewportRef.current;
    let scene;
    try {
      scene = new SumoScene(viewport, {
        lowPower: detectTouch(),
        reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
      });
    } catch (err) {
      console.error('[Sumo] WebGL unavailable:', err);
      setWebglFailed(true);
      return undefined;
    }
    sceneRef.current = scene;

    const fit = () => scene.resize(viewport.clientWidth, viewport.clientHeight);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(viewport);

    let raf = 0;
    let prev = performance.now();
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      const predictor = predictorRef.current;
      const inp = inputRef.current;
      const { mx, my } = readMove();
      if (Math.hypot(mx, my) > 0.1) {
        inp.faceX = mx;
        inp.faceY = my;
      }

      syncInput();
      if (isLive()) {
        for (const bump of predictor.step(now, dt, mx, my)) showBump(bump, BUMP_FX_GAP_MS);
      }

      const states = {};
      for (const [id, p] of Object.entries(predictor.sim)) {
        const pos = predictor.getPosition(id);
        states[id] = { ...p, ...pos, grounded: isSupported(pos.x, pos.y, tilesRef.current) };
      }
      scene.update(dt, states);

      for (const [id, el] of tagRefs.current) {
        const pos = scene.getTagPosition(id);
        el.style.opacity = pos ? 1 : 0;
        if (pos) el.style.transform = `translate(-50%, -100%) translate(${pos.x}px, ${pos.y}px)`;
      }
      const charge = 1 - (predictor.sim[socketId]?.cdT ?? 0) / SUMO_CONFIG.DASH_COOLDOWN_S;
      if (dashBarRef.current) dashBarRef.current.style.transform = `scaleX(${charge})`;
      if (dashBtnRef.current) dashBtnRef.current.style.setProperty('--charge', `${charge * 360}deg`);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      sceneRef.current = null;
      scene.dispose();
    };
  }, [isLive, readMove, showBump, socketId, syncInput]);

  // ── New round (or reconnect): rebuild the arena from the server's snapshot ──
  useEffect(() => {
    const { initialPlayers, initialTiles, fightAt } = sumo;
    const ids = Object.keys(initialPlayers);
    predictorRef.current.reset(initialPlayers);
    tilesRef.current = initialTiles;
    bumpFxAtRef.current.clear();
    setAliveMap(Object.fromEntries(ids.map((id) => [id, initialPlayers[id].alive])));
    setFeed([]);

    const inp = inputRef.current;
    const mine = initialPlayers[socketId];
    // The server resets steering every round; after F5 it may also be ahead of our sequence counter
    inp.seq = Math.max(inp.seq, mine?.seq ?? 0);
    inp.sentMx = mine?.mx ?? 0;
    inp.sentMy = mine?.my ?? 0;
    if (mine) {
      const len = Math.hypot(mine.x, mine.y) || 1;
      inp.faceX = -mine.x / len;
      inp.faceY = -mine.y / len;
    }

    const msToFight = fightAt - socket.getServerNow();
    sceneRef.current?.resetRound(
      ids.map((id) => ({
        id,
        avatarId: sanitizeAvatar(latest.current.players?.[id]?.avatar).id,
        me: id === socketId && (ids.length > 4 || Boolean(sumo.teamMap)),
        ...initialPlayers[id],
      })),
      initialTiles,
      { intro: msToFight > 600 }
    );

    if (!fightAt || msToFight <= 0) {
      setStartCue(null);
      return undefined;
    }
    setStartCue('ready');
    const go = setTimeout(() => {
      setStartCue('go');
      sfx.playCountdownBeep(true);
    }, msToFight);
    const clear = setTimeout(() => setStartCue(null), msToFight + 750);
    return () => {
      clearTimeout(go);
      clearTimeout(clear);
    };
    // syncToken changes exactly when a new authoritative round snapshot arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sumo.syncToken, socketId]);

  useEffect(() => {
    if (sumo.phase === 'fighting') return;
    const survivors = Object.keys(aliveMap).filter((id) => aliveMap[id]);
    if (survivors.length > 0) sceneRef.current?.celebrate(survivors);
  }, [sumo.phase, aliveMap]);

  // ── Realtime messages (bypass React state entirely) ────────────
  useEffect(() => {
    let feedId = 0;
    let lastCrackAt = 0;
    const timers = new Set();

    const onState = (payload) => {
      const now = performance.now();
      predictorRef.current.onServerState(payload, now, socket.getRttMs());
      tilesRef.current = payload.tiles;
      const cracked = sceneRef.current?.setTiles(payload.tiles) || 0;
      if (cracked > 0 && now - lastCrackAt > 380) {
        lastCrackAt = now;
        sfx.playIceCrack();
      }
      setAliveMap((prev) => {
        const ids = Object.keys(payload.players);
        const same = ids.every((id) => prev[id] === payload.players[id].alive);
        return same ? prev : Object.fromEntries(ids.map((id) => [id, payload.players[id].alive]));
      });
    };

    const onEvent = (evt) => {
      if (evt.type === 'bump') {
        showBump(evt, SERVER_BUMP_IGNORE_MS); // Usually already shown by local prediction
      } else if (evt.type === 'dash') {
        if (evt.playerId === socketId) return;
        sceneRef.current?.dashPuff(evt.playerId);
        sfx.playSumoDash();
      } else if (evt.type === 'fall') {
        sfx.playSumoFall();
        const nameOf = (id) => latest.current.players?.[id]?.name || 'Người chơi';
        const extra = evt.revenge ? ' Trả thù xong!' : evt.streak && latest.current.sumo.style !== 'classic' ? ` ${STREAK_TEXT[evt.streak] || `Hạ liền ${evt.streak} người!`}` : '';
        const text = evt.by
          ? `${nameOf(evt.by)} húc văng ${nameOf(evt.playerId)}!${extra}`
          : `${nameOf(evt.playerId)} rớt đài!`;
        const id = ++feedId;
        setFeed((f) => [...f.slice(1 - FALL_FEED), { id, text }]);
        const timer = setTimeout(() => {
          timers.delete(timer);
          setFeed((f) => f.filter((x) => x.id !== id));
        }, 2600);
        timers.add(timer);
      }
    };

    socket.on(EVENTS.SUMO_STATE, onState);
    socket.on(EVENTS.SUMO_EVENT, onEvent);
    return () => {
      socket.off(EVENTS.SUMO_STATE, onState);
      socket.off(EVENTS.SUMO_EVENT, onEvent);
      for (const t of timers) clearTimeout(t);
    };
  }, [showBump, socketId]);

  // ── Keyboard ───────────────────────────────────────────────────
  useEffect(() => {
    const inp = inputRef.current;
    const release = (code) => {
      inp.keys = inp.keys.filter((k) => k !== code);
    };
    const onKeyDown = (e) => {
      if (isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (MOVE_KEYS[e.code]) {
        e.preventDefault();
        // Key repeats re-press a key that was dropped while clicking outside the arena
        if (inp.keys.includes(e.code)) return;
        inp.keys.push(e.code);
        syncInput();
      } else if (DASH_KEYS.has(e.code)) {
        e.preventDefault();
        // Space must dash, not re-click the header button that was used last
        if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
        if (!e.repeat) tryDash();
      }
    };
    const onKeyUp = (e) => {
      release(e.code);
      syncInput();
    };
    const releaseAll = () => {
      inp.keys = [];
      inp.joy = null;
      if (joyKnobRef.current) joyKnobRef.current.style.transform = '';
      syncInput(); // Frames stop in a background tab, so tell the server right away
    };
    // Clicking into the chat or the header while holding a key must not leave the player sliding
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
  }, [socketId, syncInput, tryDash]);

  // ── Virtual joystick (direct DOM updates, no re-render per move) ──
  const moveJoy = (e) => {
    const rect = joyBaseRef.current.getBoundingClientRect();
    const maxR = rect.width * 0.36;
    const dx = (e.clientX - rect.left - rect.width / 2) / maxR;
    const dy = (e.clientY - rect.top - rect.height / 2) / maxR;
    const len = Math.hypot(dx, dy);
    const k = len > 1 ? 1 / len : 1;
    const live = len > JOY_DEADZONE;
    inputRef.current.joy = { pointerId: e.pointerId, x: live ? dx * k : 0, y: live ? dy * k : 0 };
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
  };

  const colorOf = (p, idx = 0) => PLAYER_COLORS[(p?.slotIndex ?? idx) % PLAYER_COLORS.length];
  const iAmOut = aliveMap[socketId] === false || Boolean(sumo.eliminated?.[socketId]);
  const roundEnd = sumo.phase === 'round_end' ? sumo.roundEndInfo : null;
  const { teamMap } = sumo;
  const crowd = sumo.style === 'crowd' || (!teamMap && activePlayers.length > 4); // Too many for one chip each
  const labels = useMemo(() => tellApart(activePlayers), [activePlayers]);
  const isOut = (id) => aliveMap[id] === false || Boolean(sumo.eliminated?.[id]);
  const scoreOf = (id) => sumo.scores?.[id] ?? 0;
  const rows = activePlayers
    .map((p) => ({ p, score: scoreOf(p.id), out: isOut(p.id), kos: sumo.kos?.[p.id] || 0, place: 1 + activePlayers.filter((o) => scoreOf(o.id) > scoreOf(p.id)).length }))
    .sort((a, b) => a.place - b.place);
  const teams = teamMap
    ? [...new Set(Object.values(teamMap))].sort().map((team) => {
        const mates = activePlayers.filter((p) => teamMap[p.id] === team);
        return { team, mates, left: mates.filter((p) => !isOut(p.id)).length };
      })
    : null;
  const gains = roundEnd?.gains
    ? Object.entries(roundEnd.gains)
        .map(([id, g]) => ({ id, name: players?.[id]?.name || 'Người chơi', ...g }))
        .sort((a, b) => a.place - b.place || b.points - a.points)
        .filter((g, i) => i < 3 || g.id === socketId)
    : null;

  return (
    <GameShell
      title="Sumo Rớt Đài"
      roomId={roomId}
      playersList={activePlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!sumo.eliminated?.[socketId]}
      compactLandscape
    >
      <div ref={wrapRef} className={styles.wrap} data-bleed>
        <div className={styles.hud}>
          <span className={`${styles.roundBadge} tabular-nums`}>
            Round {sumo.round}
            {sumo.targetScore ? ` • Đích ${sumo.targetScore}đ` : `/${Math.max(SUMO_CONFIG.CROWD_ROUNDS, sumo.round)}`}
          </span>
          {isHybrid && (
            <button
              type="button"
              className={styles.touchToggle}
              onClick={() => {
                inputRef.current.joy = null;
                setTouchUi((v) => !v);
              }}
              aria-pressed={touchUi}
            >
              {touchUi ? 'Ẩn tay cầm' : 'Tay cầm'}
            </button>
          )}
          {crowd && <CrowdBar rows={rows} socketId={socketId} left={rows.filter((r) => !r.out).length} open={showBoard} onToggle={() => setShowBoard((v) => !v)} />}
          {teams && (
            <div className={styles.teamRow}>
              {teams.map(({ team, mates, left }) => (
                <span
                  key={team}
                  className={`${styles.team} ${left === 0 ? styles.chipOut : ''} ${teamMap[socketId] === team ? styles.chipSelf : ''} tabular-nums`}
                  style={{ '--p-col': TEAM_COLORS[team] }}
                  title={mates.map((p) => p.name).join(', ')}
                >
                  <span aria-hidden="true">{TEAM_ICONS[team]}</span>
                  <span className={styles.teamName}>{TEAM_LABELS[team]}</span>
                  <small>
                    còn {left}/{mates.length}
                  </small>
                  <strong className={styles.chipScore}>{scoreOf(team)}</strong>
                </span>
              ))}
            </div>
          )}
          {!crowd && !teams && <div className={styles.scoreRow}>
            {activePlayers.map((p, idx) => {
              const av = sanitizeAvatar(p.avatar);
              const out = aliveMap[p.id] === false || sumo.eliminated?.[p.id];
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
                  <strong className={`${styles.chipScore} tabular-nums`}>{sumo.scores?.[p.id] ?? 0}</strong>
                </div>
              );
            })}
          </div>}
        </div>

        <div ref={stageRef} className={styles.stage}>
          <div className={styles.arena} aria-label="Đấu trường băng 3D">
            <div ref={viewportRef} className={styles.viewport} />

            {webglFailed && (
              <div className={styles.fatal} role="alert">
                Trình duyệt này không bật được đồ họa 3D (WebGL). Hãy thử Chrome, Edge hoặc Safari bản mới.
              </div>
            )}

            <div className={`${styles.tagLayer} ${Object.keys(sumo.initialPlayers).length > 4 ? styles.manyTags : ''}`} aria-hidden="true">
              {Object.keys(sumo.initialPlayers).map((id) => (
                <div
                  key={id}
                  ref={(el) => {
                    if (el) tagRefs.current.set(id, el);
                    else tagRefs.current.delete(id);
                  }}
                  className={`${styles.tag} ${id === socketId ? styles.tagSelf : ''}`}
                  style={{ '--p-col': sumo.initialPlayers[id].color }}
                >
                  <span>
                    {teamMap ? `${TEAM_ICONS[teamMap[id]]} ` : ''}
                    {id === socketId && Object.keys(sumo.initialPlayers).length > 4 ? '▼ Bạn' : (Object.keys(sumo.initialPlayers).length > 4 && labels[id]) || players?.[id]?.name || ''}
                  </span>
                  {id === socketId && (
                    <div className={styles.dashTrack}>
                      <div ref={dashBarRef} className={styles.dashFill} />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className={styles.feed} role="status">
              {(gains ? [] : feed).map((f) => (
                <div key={f.id} className={styles.feedItem}>
                  {f.text}
                </div>
              ))}
            </div>

            {startCue && (
              <div key={startCue} className={`${styles.cue} ${startCue === 'go' ? styles.cueGo : ''}`}>
                {startCue === 'go' ? 'HÚC!' : 'Sẵn sàng...'}
              </div>
            )}

            {roundEnd && (
              <div className={`${styles.roundEnd} ${gains ? styles.roundGains : ''}`} role="status">
                {gains ? (
                  <ol className={styles.gains}>
                    {gains.map((g) => (
                      <li key={g.id} className={g.id === socketId ? styles.gainSelf : ''}>
                        <b>{g.place}.</b> <span className={styles.gainName}>{g.id === socketId ? 'Bạn' : g.name}</span>
                        {g.kos > 0 && <small>húc văng {g.kos}</small>}
                        <strong className="tabular-nums">+{g.points}</strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <strong>{roundEnd.winnerName ? `${roundEnd.winnerName} +1 điểm!` : 'Hòa — không ai trụ lại!'}</strong>
                )}
                <span>Đài mới đang đóng băng...</span>
              </div>
            )}

            {crowd && showBoard && (
              <ol className={styles.board} aria-label="Bảng điểm">
                {rows.map(({ p, place, score, out, kos }) => (
                  <li key={p.id} className={`${out ? styles.boardOut : ''} ${p.id === socketId ? styles.gainSelf : ''}`}>
                    <b className="tabular-nums">{place}.</b>
                    <span aria-hidden="true">{sanitizeAvatar(p.avatar).emoji}</span>
                    <span className={styles.gainName}>{p.name}</span>
                    {kos > 0 && <small>húc văng {kos}</small>}
                    <strong className="tabular-nums">{score}đ</strong>
                  </li>
                ))}
              </ol>
            )}

            {iAmOut && sumo.phase === 'fighting' && (
              <div className={styles.outPill}>Bạn đã rớt đài — đang xem trận</div>
            )}
          </div>

          {touchUi && (
            <div className={styles.controls}>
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
                ref={dashBtnRef}
                type="button"
                className={styles.dashBtn}
                onPointerDown={(e) => {
                  e.preventDefault();
                  tryDash();
                }}
                aria-label="Húc"
              >
                <span>HÚC</span>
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
              <strong>Space / Shift</strong>: Húc theo hướng đang chạy
            </span>
          </div>
        )}
      </div>
    </GameShell>
  );
}
