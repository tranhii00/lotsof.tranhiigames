import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { EVENTS, GAME_TYPES, PLAYER_COLORS, sanitizeAvatar } from '../constants';
import { LEVELS } from '../../shared/iceLevels.js';
import { drawScoop } from '../canvas/iceArt';
import { FACING_CAMERA } from '../canvas/critters';
import { buildResultModal, createInitialState, gameReducer } from '../state/gameReducer';
import { LOCAL_ID, LocalIceGame } from '../utils/localIce';
import { sfx } from '../utils/sfx';
import { isUiFocused } from '../utils/uiFocus';
import IceCreamScreen from './IceCreamScreen';
import SoloBar from './SoloBar';
import styles from './SoloIceScreen.module.css';

const KEY = 'kem_bang_level';
const CARD_DELAY_MS = 1300; // Time to see what happened before the result covers it
const ENTER_DELAY_MS = 600; // Somebody still hammering the ice key must not start the next game

/** Highest level reached so far, 1-based. */
function loadReached() {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isInteger(n) ? Math.max(1, Math.min(LEVELS.length, n)) : 1;
  } catch {
    return 1; // Storage can be blocked
  }
}

function saveReached(n) {
  try {
    localStorage.setItem(KEY, String(n));
  } catch {
    // ignore
  }
}

function resultText(result) {
  const { won, stage, stages } = result.stats;
  if (result.stats.mode !== 'coop') return buildResultModal({ ...result, gameType: GAME_TYPES.ICE_CREAM, myId: LOCAL_ID });
  return won
    ? { title: 'Phá đảo!', msg: `Bạn đã qua ải cuối cùng, ải ${stages}!`, type: 'win' }
    : { title: 'Kem tan mất rồi!', msg: `Bạn dừng ở ải ${stage}/${stages}.`, type: 'lose' };
}

/** Kem Băng without a room: levels alone, or collectors and catchers with the computer. */
export default function SoloIceScreen({ myName, myAvatar, onExit }) {
  const [state, dispatch] = useReducer(gameReducer, null, createInitialState);
  const [playing, setPlaying] = useState(null); // Settings of the running match
  const [result, setResult] = useState(null);
  const [reached, setReached] = useState(loadReached);
  const avatar = useMemo(() => sanitizeAvatar(myAvatar), [myAvatar]);
  const gameRef = useRef(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const cardTimer = useRef(0);
  if (!gameRef.current) {
    gameRef.current = new LocalIceGame({
      name: myName || 'Bạn',
      avatar,
      isPaused: () => document.hidden || isUiFocused() || pausedRef.current,
    });
  }
  const game = gameRef.current;
  const cardAt = useRef(0);

  useEffect(() => {
    const reach = (stage) => {
      setReached((now) => Math.max(now, Math.min(LEVELS.length, stage + 1)));
    };
    const onStage = (payload) => {
      clearTimeout(cardTimer.current);
      dispatch({ type: 'ICE_STAGE', payload });
      if (payload.mode === 'coop') reach(payload.stage);
    };
    const onStageEnd = (payload) => dispatch({ type: 'ICE_STAGE_END', payload });
    const onOver = (payload) => {
      dispatch({ type: 'ICE_OVER_MARK', payload });
      const mine = payload.winnerTeam ? payload.teamMap?.[LOCAL_ID] === payload.winnerTeam : payload.stats.won === true;
      if (mine) sfx.playWin();
      else if (payload.winnerTeam || payload.stats.won === false) sfx.playLose();
      cardTimer.current = setTimeout(() => {
        cardAt.current = performance.now();
        setResult(payload);
      }, CARD_DELAY_MS);
    };
    game.on(EVENTS.ICE_STAGE_STARTED, onStage);
    game.on(EVENTS.ICE_STAGE_END, onStageEnd);
    game.on(EVENTS.ICE_GAME_OVER, onOver);
    return () => {
      clearTimeout(cardTimer.current);
      game.off(EVENTS.ICE_STAGE_STARTED, onStage);
      game.off(EVENTS.ICE_STAGE_END, onStageEnd);
      game.off(EVENTS.ICE_GAME_OVER, onOver);
      game.stop();
    };
  }, [game]);

  useEffect(() => {
    saveReached(reached);
  }, [reached]);

  const start = useCallback(
    (settings) => {
      clearTimeout(cardTimer.current);
      setPaused(false);
      setResult(null);
      setPlaying(settings);
      game.start(settings);
    },
    [game]
  );

  const again = useCallback(() => {
    // After losing, go on from the level where it happened
    const lostAt = result?.stats.mode === 'coop' && !result.stats.won ? result.stats.stage - 1 : null;
    start(lostAt === null ? playing : { ...playing, from: lostAt });
  }, [playing, result, start]);

  const toMenu = useCallback(() => {
    clearTimeout(cardTimer.current); // Left right after losing: no result may pop up over the menu
    game.stop();
    setPaused(false);
    setResult(null);
    setPlaying(null);
  }, [game]);

  useEffect(() => {
    if (!result) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Enter' || e.repeat || isUiFocused() || document.activeElement?.tagName === 'BUTTON') return;
      if (performance.now() - cardAt.current > ENTER_DELAY_MS) again();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [again, result]);

  const mayPause = Boolean(playing) && !result;
  useEffect(() => {
    if (!mayPause) return undefined;
    const onKey = (e) => {
      if (e.repeat || isUiFocused() || !(e.code === 'KeyP' || e.key === 'Escape')) return;
      setPaused((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mayPause]);

  const paintMe = useCallback(
    (canvas) => {
      if (!canvas) return;
      const g = canvas.getContext('2d');
      g.setTransform(2, 0, 0, 2, canvas.width / 2, canvas.height - 12);
      g.clearRect(-60, -90, 120, 120);
      drawScoop(g, avatar.id, PLAYER_COLORS[0], { face: FACING_CAMERA, cheer: true });
    },
    [avatar.id]
  );

  if (!playing) {
    return (
      <div className={styles.screen}>
        <SoloBar onExit={onExit} />
        <main className={styles.menu}>
          <div className={styles.hero}>
            <canvas ref={paintMe} width={150} height={170} className={styles.me} aria-hidden="true" />
            <div>
              <h1 className={styles.title}>Kem Băng</h1>
              <p className={styles.lead}>Hái hết trái cây, dựng băng chặn quái. Bấm vào băng thì phá cả hàng.</p>
            </div>
          </div>

          <section className={styles.card}>
            <h2>Vượt ải</h2>
            <p>Bạn có 3 tim. Chọn ải để bắt đầu:</p>
            <div className={styles.levels}>
              {LEVELS.map((level, i) => (
                <button
                  key={level.field}
                  type="button"
                  className={styles.level}
                  disabled={i + 1 > reached}
                  aria-label={i + 1 > reached ? `Ải ${i + 1}, chưa mở` : `Ải ${i + 1}: ${level.name}`}
                  title={i + 1 > reached ? 'Qua ải trước để mở' : level.name}
                  onClick={() => start({ mode: 'coop', levels: LEVELS.length, hearts: 3, from: i })}
                >
                  {i + 1 > reached ? '🔒' : i + 1}
                </button>
              ))}
            </div>
          </section>

          <section className={styles.card}>
            <h2>Hái & Bắt với máy</h2>
            <p>2 đấu 2: bạn và một máy, đổi vai sau mỗi lượt 60 giây.</p>
            <button type="button" className={styles.primary} onClick={() => start({ mode: 'hunt', turns: 2, bots: 'on' })}>
              Chơi với máy
            </button>
          </section>
        </main>
      </div>
    );
  }

  const modal = result && resultText(result);
  return (
    <IceCreamScreen
      ice={state.ice}
      socketId={LOCAL_ID}
      link={game}
      solo
      onPause={() => setPaused(true)}
      onSendInput={(d, d2, seq) => game.send(EVENTS.ICE_INPUT, { d, d2, seq })}
      onUseIce={(use) => game.send(EVENTS.ICE_USE, use)}
      onLeave={toMenu}
    >
      {paused && !modal && (
        <div className={styles.result} role="status">
          <strong>Tạm dừng</strong>
          <div className={styles.resultButtons}>
            <button type="button" className={styles.primary} onClick={() => setPaused(false)}>
              Chơi tiếp
            </button>
            <button type="button" className={styles.quiet} onClick={toMenu}>
              Chọn kiểu khác
            </button>
          </div>
        </div>
      )}
      {modal && (
        <div className={styles.result} role="status" data-type={modal.type}>
          <strong>{modal.title}</strong>
          <span>{modal.msg}</span>
          {modal.detail && <span className="tabular-nums">{modal.detail}</span>}
          <div className={styles.resultButtons}>
            <button type="button" className={styles.primary} onClick={again}>
              {result.stats.won === false && result.stats.stage > 1 ? `Chơi tiếp từ ải ${result.stats.stage}` : 'Chơi lại'}
            </button>
            <button type="button" className={styles.quiet} onClick={toMenu}>
              Chọn kiểu khác
            </button>
          </div>
        </div>
      )}
    </IceCreamScreen>
  );
}
