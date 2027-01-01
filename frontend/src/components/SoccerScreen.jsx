import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EVENTS, SOCCER_CONFIG, TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import {
  KEY_JUMP,
  KEY_KICK,
  KEY_LEFT,
  KEY_RIGHT,
  KEY_SKILL,
  SOCCER_SKILLS,
} from '../../shared/soccerRules.js';
import { TEAMS } from '../../shared/teams.js';
import { WORLD_H, WORLD_W } from '../canvas/soccerArt';
import { SoccerScene } from '../canvas/soccerScene';
import { useStillTouch } from '../hooks/useStillTouch';
import { socket } from '../socket';
import { SoccerPredictor } from '../utils/soccerPredictor';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import styles from './SoccerScreen.module.css';
import { holdStill } from '../utils/lostTouch';

const MIN_ARENA_H = 150;
const PAGE_GAP = 17; // Free space kept below the last element

const KEYS = {
  KeyA: KEY_LEFT,
  ArrowLeft: KEY_LEFT,
  KeyD: KEY_RIGHT,
  ArrowRight: KEY_RIGHT,
  KeyW: KEY_JUMP,
  ArrowUp: KEY_JUMP,
  Space: KEY_JUMP,
  KeyJ: KEY_KICK,
  KeyX: KEY_KICK,
  KeyS: KEY_KICK,
  ArrowDown: KEY_KICK,
  Enter: KEY_KICK,
  KeyK: KEY_SKILL,
  KeyC: KEY_SKILL,
  KeyE: KEY_SKILL,
};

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

export default function SoccerScreen({
  roomId,
  soccer,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSendInput,
  onChat,
  onForfeit,
  onLeave,
}) {
  const wrapRef = useRef(null);
  const stageRef = useRef(null);
  const arenaRef = useRef(null);
  const canvasRef = useRef(null);
  const clockRef = useRef(null);
  const skillRef = useRef(null);
  const tagRefs = useRef(new Map());

  const sceneRef = useRef(null);
  const predictorRef = useRef(null);
  if (!predictorRef.current) predictorRef.current = new SoccerPredictor(socketId);
  const inputRef = useRef({ codes: new Set(), touches: new Map(), sent: 0 }); // touches: pointerId -> key bit

  // Latest props for the render loop and listeners, which mount only once
  const latest = useRef({});
  latest.current = { soccer, onSendInput };
  useStillTouch(wrapRef);
  useStillTouch(stageRef);

  const [touchUi, setTouchUi] = useState(() => Boolean(socketId) && detectTouch());
  const [isHybrid] = useState(() => Boolean(socketId) && detectHybrid());
  const [cue, setCue] = useState(null); // 'ready' | 'go' | 'golden' | null
  const [feed, setFeed] = useState([]);

  const activePlayers = useMemo(
    () => (playersList.length > 0 ? playersList : Object.values(players || {})),
    [playersList, players]
  );
  const mine = soccer.roster.find((r) => r.id === socketId);
  const mySkill = mine ? SOCCER_SKILLS[mine.skill] : null;
  const iQuit = Boolean(soccer.quit?.[socketId]);

  const syncInput = useCallback(() => {
    const inp = inputRef.current;
    const { soccer: s } = latest.current;
    if (s.phase !== 'fighting' || s.quit?.[socketId]) return;
    let k = 0;
    for (const code of inp.codes) k |= KEYS[code];
    for (const bit of inp.touches.values()) k |= bit;
    if (k === inp.sent) return;
    inp.sent = k;
    predictorRef.current.setKeys(k);
    latest.current.onSendInput(k);
  }, [socketId]);

  // ── Sounds and effects, for predicted and confirmed events alike ──
  const show = useCallback(
    (evt) => {
      const view = predictorRef.current.getView();
      if (view) sceneRef.current?.play(evt, view);
      if (evt.type === 'kick') sfx.playBallKick(evt.power);
      else if (evt.type === 'header' && evt.power > 4) sfx.playBallHead();
      else if (evt.type === 'bounce' && evt.power > 4) sfx.playBallBounce(evt.power);
      else if (evt.type === 'post') sfx.playBallPost();
      else if (evt.type === 'skill') sfx.playSoccerSkill(evt.skill);
      else if (evt.type === 'fire') sfx.playSoccerSkill('fire');
      else if (evt.type === 'duel') sfx.playBallKick(18);
      else if (evt.type === 'wall') sfx.playStoneDrop();
      else if (evt.type === 'go') sfx.playWhistle();
      else if (evt.type === 'goal') {
        sfx.playCrowd();
        sfx.playWhistle();
        navigator.vibrate?.(90);
      } else if (evt.type === 'blast') {
        sfx.playSoccerBlast();
        if (evt.id === socketId) navigator.vibrate?.(150);
      }
    },
    [socketId]
  );

  // ── Canvas + render loop ───────────────────────────────────────
  useEffect(() => {
    const arena = arenaRef.current;
    const wrap = wrapRef.current;
    const stage = stageRef.current;
    const scene = new SoccerScene(canvasRef.current, {
      lowPower: detectTouch(),
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
    });
    sceneRef.current = scene;
    let arenaH = 0;
    // The pitch gets whatever height the score bar and controls leave free, so nothing scrolls
    const fitPage = () => {
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      // On a phone held sideways the stage already fills the screen and the buttons float beside the pitch
      const fills = getComputedStyle(stage).flexGrow === '1';
      const bar = fills && stage.querySelector('[data-below-pitch]');
      const others = wrap.offsetHeight - (fills ? stage : arena).offsetHeight + (bar ? bar.offsetHeight + 5 : 0);
      const free = window.innerHeight - top - others - pageGap(wrap, PAGE_GAP);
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
    let nextFitAt = 0;
    let clockText = '';
    let skillKey = '';
    let shownPhase = null;
    let cueTimer = 0;
    const flashCue = (name, ms) => {
      clearTimeout(cueTimer);
      setCue(name);
      if (ms) cueTimer = setTimeout(() => setCue(null), ms);
    };
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (now > nextFitAt) {
        nextFitAt = now + 250; // Things above the pitch can change too, like the connection banner
        fitPage();
      }
      const predictor = predictorRef.current;
      syncInput();
      if (latest.current.soccer.phase === 'fighting') for (const evt of predictor.step(dt)) show(evt);
      const view = predictor.getView();
      scene.update(dt, view, socketId);
      if (!view) return;

      if (view.phase !== shownPhase) {
        if (view.phase === 'ready') flashCue(view.golden ? 'golden' : 'ready');
        else if (view.phase === 'play' && shownPhase === 'ready') flashCue('go', 750);
        else flashCue(null);
        shownPhase = view.phase;
      }

      const placed = [];
      for (const [id, el] of [...tagRefs.current].sort((a, b) => (b[0] === socketId) - (a[0] === socketId))) {
        const pos = scene.getTagPosition(id);
        el.style.opacity = pos ? 1 : 0;
        if (!pos) continue;
        // Keep names readable next to the edges
        const half = el.offsetWidth / 2 + 3;
        const x = Math.max(half, Math.min(arena.clientWidth - half, pos.x));
        const h = el.offsetHeight + 1;
        let y = Math.max(h + 1, pos.y);
        // Players standing close together: stack the names instead of covering each other
        for (let i = 0; i < placed.length; i++) {
          const t = placed[i];
          if (Math.abs(t.x - x) < t.half + half - 4 && Math.abs(t.y - y) < h) {
            y = t.y - h;
            i = -1;
          }
        }
        placed.push({ x, y, half });
        el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      }

      const secs = Math.ceil(view.clock);
      const text = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      if (clockRef.current && text !== clockText) {
        clockText = text;
        clockRef.current.textContent = text;
        clockRef.current.dataset.urgent = String(view.golden || secs <= 10);
        if (secs <= 5 && secs > 0 && view.phase === 'play') sfx.playTick();
      }
      const energy = Math.floor(view.players[socketId]?.energy ?? 0);
      const key = `${energy}`;
      if (skillRef.current && (key !== skillKey || !skillRef.current.style.getPropertyValue('--energy'))) {
        skillKey = key;
        skillRef.current.style.setProperty('--energy', `${energy}%`);
        skillRef.current.dataset.full = String(energy >= 100);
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
  }, [show, socketId, syncInput]);

  // ── New match (or reconnect): start again from the server's snapshot ──
  useEffect(() => {
    predictorRef.current.reset(soccer.roster, soccer.packed);
    sceneRef.current?.resetMatch({ roster: soccer.roster, theme: soccer.theme });
    inputRef.current.sent = 0; // The server forgets held keys as well
    setFeed([]);
    // syncToken changes exactly when a new authoritative snapshot arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soccer.syncToken]);

  useEffect(() => {
    if (soccer.phase === 'game_over' && soccer.winnerTeam) sceneRef.current?.celebrate(soccer.winnerTeam);
  }, [soccer.phase, soccer.winnerTeam]);

  // ── Realtime messages (bypass React state entirely) ────────────
  useEffect(() => {
    let feedId = 0;
    const timers = new Set();
    const onState = ({ s, e }) => {
      for (const evt of predictorRef.current.onServerState(s, e, socket.getRttMs())) {
        show(evt);
        if (evt.type !== 'skill' || evt.id === socketId) continue;
        const who = latest.current.soccer.roster.find((r) => r.id === evt.id);
        const id = ++feedId;
        setFeed((f) => [...f.slice(-1), { id, text: `${who?.name}: ${SOCCER_SKILLS[evt.skill].icon} ${SOCCER_SKILLS[evt.skill].name}` }]);
        const timer = setTimeout(() => {
          timers.delete(timer);
          setFeed((f) => f.filter((x) => x.id !== id));
        }, 2000);
        timers.add(timer);
      }
    };
    socket.on(EVENTS.SOCCER_STATE, onState);
    return () => {
      socket.off(EVENTS.SOCCER_STATE, onState);
      for (const t of timers) clearTimeout(t);
    };
  }, [show, socketId]);

  // ── Keyboard ───────────────────────────────────────────────────
  useEffect(() => {
    const inp = inputRef.current;
    const onKeyDown = (e) => {
      if (!KEYS[e.code] || isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      // Space and Enter belong to the game, not to the header button that was used last
      if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
      inp.codes.add(e.code);
      syncInput();
    };
    const onKeyUp = (e) => {
      if (inp.codes.delete(e.code)) syncInput();
    };
    const releaseAll = () => {
      inp.codes.clear();
      inp.touches.clear();
      syncInput(); // Frames stop in a background tab, so tell the server right away
    };
    // Clicking into the chat or the header while holding a key must not leave the player running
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
  }, [socketId, syncInput]);

  // ── Touch buttons: every finger holds one key; the run pad follows a sliding thumb ──
  const hold = (bitOf) => {
    const press = (e) => {
      inputRef.current.touches.set(e.pointerId, bitOf(e));
      syncInput();
    };
    const release = (e) => {
      if (inputRef.current.touches.delete(e.pointerId)) syncInput();
    };
    return {
      onPointerDown: (e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press(e);
      },
      onPointerMove: (e) => {
        if (inputRef.current.touches.has(e.pointerId)) press(e);
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
      onContextMenu: (e) => e.preventDefault(),
    };
  };
  const runSide = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientX < rect.left + rect.width / 2 ? KEY_LEFT : KEY_RIGHT;
  };

  const goal = soccer.lastGoal;
  const nameOf = (id) => soccer.roster.find((r) => r.id === id)?.name || '';
  const isGoalPause = cue === null && goal && soccer.phase === 'fighting';

  const skillFace = mySkill && (
    <>
      <span className={styles.skillIcon} aria-hidden="true">
        {mySkill.icon}
      </span>
      <span className={styles.skillName}>{mySkill.name}</span>
    </>
  );

  return (
    <GameShell
      title="Bóng Đá Đầu To"
      roomId={roomId}
      playersList={activePlayers}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!iQuit && soccer.phase !== 'game_over'}
      compactLandscape
      wideStage
    >
      <div
        ref={wrapRef}
        className={`${styles.wrap} ${touchUi ? styles.wrapTouch : ''}`}
        style={{ '--ratio': WORLD_W / WORLD_H }}
      >
        <div className={styles.hud}>
          {TEAMS.map((team) => (
            <div
              key={team}
              className={`${styles.side} ${team === 'B' ? styles.sideB : ''} ${mine?.team === team ? styles.sideMine : ''}`}
              style={{ '--team': TEAM_COLORS[team] }}
              aria-label={TEAM_LABELS[team]}
            >
              <span className={styles.crew}>
                {soccer.roster
                  .filter((r) => r.team === team)
                  .map((r) => (
                    <span key={r.id} className={`${styles.mate} ${soccer.quit?.[r.id] ? styles.mateOut : ''}`}>
                      <span aria-hidden="true">{sanitizeAvatar({ id: r.avatar }).emoji}</span>
                      <span className={styles.mateName}>{r.id === socketId ? 'Bạn' : r.name}</span>
                      {soccer.goals[r.id] > 0 && (
                        <span className={`${styles.mateGoals} tabular-nums`}>⚽{soccer.goals[r.id]}</span>
                      )}
                    </span>
                  ))}
              </span>
              <strong key={soccer.scores[team]} className={`${styles.score} tabular-nums`}>
                {soccer.scores[team]}
              </strong>
            </div>
          ))}
          <div className={styles.middle}>
            <span ref={clockRef} className={`${styles.clock} tabular-nums`} />
            <span className={styles.target}>Đích {soccer.targetScore} bàn</span>
          </div>
          {isHybrid && (
            <button
              type="button"
              className={styles.touchToggle}
              onClick={() => {
                inputRef.current.touches.clear();
                syncInput();
                setTouchUi((v) => !v);
              }}
              aria-pressed={touchUi}
            >
              {touchUi ? 'Ẩn tay cầm' : 'Tay cầm'}
            </button>
          )}
        </div>

        <div ref={stageRef} className={styles.stage}>
          <div ref={arenaRef} className={styles.arena}>
            <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label="Sân bóng" data-glow />

            <div className={styles.tagLayer} aria-hidden="true">
              {soccer.roster.map((r) => (
                <div
                  key={r.id}
                  ref={(el) => {
                    if (el) tagRefs.current.set(r.id, el);
                    else tagRefs.current.delete(r.id);
                  }}
                  className={styles.tag}
                  style={{ '--team': TEAM_COLORS[r.team] }}
                >
                  {r.id === socketId ? 'Bạn' : r.name}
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

            {cue && soccer.phase === 'fighting' && (
              <div key={cue} className={`${styles.cue} ${styles[`cue_${cue}`]}`}>
                {cue === 'go' ? 'ĐÁ!' : cue === 'golden' ? 'Hiệp phụ — gôn to hơn!' : 'Sẵn sàng...'}
              </div>
            )}

            {isGoalPause && (
              <GoalBanner key={goal.id} goal={goal} nameOf={nameOf} />
            )}

            {iQuit && soccer.phase === 'fighting' && (
              <div className={styles.outPill}>Bạn đã đầu hàng — máy đá thay bạn</div>
            )}
          </div>

          {touchUi && <p className={styles.rotate}>Xoay ngang điện thoại để sân to hơn</p>}

          {touchUi ? (
            <div ref={holdStill} className={styles.controls}>
              <div className={styles.pad} role="application" aria-label="Chạy trái phải" {...hold(runSide)}>
                <span aria-hidden="true">◀</span>
                <span aria-hidden="true">▶</span>
              </div>
              <div className={styles.actions}>
                <button ref={skillRef} type="button" className={styles.skillBtn} style={{ '--skill': mySkill?.color }} aria-label={`Skill ${mySkill?.name}`} {...hold(() => KEY_SKILL)}>
                  {skillFace}
                </button>
                <button type="button" className={`${styles.act} ${styles.jump}`} {...hold(() => KEY_JUMP)}>
                  NHẢY
                </button>
                <button type="button" className={`${styles.act} ${styles.kick}`} {...hold(() => KEY_KICK)}>
                  SÚT
                </button>
              </div>
            </div>
          ) : socketId && (
            <div className={styles.bottom} data-below-pitch>
              <button ref={skillRef} type="button" className={styles.skillBar} style={{ '--skill': mySkill?.color }} title={mySkill?.hint} {...hold(() => KEY_SKILL)}>
                {skillFace}
                <kbd>K</kbd>
              </button>
              <div className={styles.hint}>
                <span>
                  <strong>A D / ← →</strong>: Chạy
                </span>
                <span>
                  <strong>W / ↑ / Space</strong>: Nhảy
                </span>
                <span>
                  <strong>J / X / ↓</strong>: Sút
                </span>
                <span>
                  <strong>K / C</strong>: Skill
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </GameShell>
  );
}

function GoalBanner({ goal, nameOf }) {
  return (
    <div
      className={styles.goal}
      style={{ '--team': TEAM_COLORS[goal.team], '--pause': `${SOCCER_CONFIG.GOAL_PAUSE_S}s` }}
      role="status"
    >
      <strong>VÀO!!!</strong>
      <span>
        {!goal.by
          ? TEAM_LABELS[goal.team]
          : goal.own
            ? `${nameOf(goal.by)} đá phản lưới nhà`
            : `${nameOf(goal.by)} ghi bàn${goal.assist ? ` • ${nameOf(goal.assist)} kiến tạo` : ''}`}
      </span>
    </div>
  );
}
