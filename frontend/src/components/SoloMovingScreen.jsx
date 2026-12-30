import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { EVENTS, sanitizeAvatar } from '../constants';
import { GOALS_PER_HOUSE } from '../../shared/movingGoals.js';
import { HOUSES } from '../../shared/movingHouses.js';
import cover from '../assets/covers/moving_house.webp';
import { createInitialState, gameReducer } from '../state/gameReducer';
import { LOCAL_ID, LocalMovingGame } from '../utils/localMoving';
import { bossVerdict } from '../utils/movingBoss';
import { goalsOf, isHouseOpen, loadMoving, saveMoving } from '../utils/movingStore';
import { sfx } from '../utils/sfx';
import { isUiFocused } from '../utils/uiFocus';
import { BossSays, SecretGoals } from './MovingBits';
import MovingScreen, { Stars } from './MovingScreen';
import SoloBar from './SoloBar';
import styles from './SoloMovingScreen.module.css';

const WON_CARD_MS = 2300; // Time to see the truck drive off
const LOST_CARD_MS = 900;
const ENTER_DELAY_MS = 600; // Somebody still hammering the button must not start the next house

/** Chuyển Nhà without a room: one house at a time, for stars. */
export default function SoloMovingScreen({ myName, myAvatar, onExit }) {
  const [state, dispatch] = useReducer(gameReducer, null, createInitialState);
  const [playing, setPlaying] = useState(null); // Index of the house
  const [result, setResult] = useState(null);
  const [stars, setStars] = useState(() => loadMoving().stars);
  const [goals, setGoals] = useState(() => loadMoving().goals);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const avatar = useMemo(() => sanitizeAvatar(myAvatar), [myAvatar]);
  const cardTimer = useRef(0);
  const cardAt = useRef(0);
  const starsRef = useRef(stars);
  starsRef.current = stars;
  const goalsRef = useRef(goals);
  goalsRef.current = goals;
  const gameRef = useRef(null);
  if (!gameRef.current) {
    gameRef.current = new LocalMovingGame({
      name: myName || 'Bạn',
      avatar,
      isPaused: () => document.hidden || isUiFocused() || pausedRef.current,
    });
  }
  const game = gameRef.current;

  useEffect(() => {
    const onStage = (payload) => {
      clearTimeout(cardTimer.current);
      dispatch({ type: 'MOVING_STAGE', payload });
    };
    const onOver = (payload) => {
      const { won, house, stars: got, lastGoals = [], broken } = payload.stats;
      dispatch({ type: 'MOVING_OVER_MARK', payload });
      if (won) sfx.playWin();
      else sfx.playLose();
      const mine = got[0] || 0;
      const old = starsRef.current;
      const found = goalsRef.current.map((had, i) => had || Boolean(lastGoals[i - house * GOALS_PER_HOUSE]));
      const fresh = found.some((on, i) => on !== goalsRef.current[i]);
      if (mine > old[house] || fresh) {
        const next = old.map((n, i) => (i === house ? Math.max(n, mine) : n));
        saveMoving({ stars: next, goals: found });
        setStars(next);
        setGoals(found);
      }
      const says = bossVerdict({ clear: won, stars: mine, broken, goals: fresh ? lastGoals : null });
      cardTimer.current = setTimeout(
        () => {
          cardAt.current = performance.now();
          setResult({ won, house, stars: mine, best: mine > old[house] && old[house] > 0, broken, goals: lastGoals, says });
        },
        won ? WON_CARD_MS : LOST_CARD_MS
      );
    };
    game.on(EVENTS.MOVING_STAGE_STARTED, onStage);
    game.on(EVENTS.MOVING_GAME_OVER, onOver);
    return () => {
      clearTimeout(cardTimer.current);
      game.off(EVENTS.MOVING_STAGE_STARTED, onStage);
      game.off(EVENTS.MOVING_GAME_OVER, onOver);
      game.stop();
    };
  }, [game]);

  const start = useCallback(
    (house) => {
      clearTimeout(cardTimer.current);
      setPaused(false);
      setResult(null);
      setPlaying(house);
      game.start({ start: house, houses: 1, tries: 1 });
    },
    [game]
  );

  const toMenu = useCallback(() => {
    clearTimeout(cardTimer.current); // Left right after the end: no result may pop up over the menu
    game.stop();
    setPaused(false);
    setResult(null);
    setPlaying(null);
  }, [game]);

  const next = result?.won && result.house + 1 < HOUSES.length ? result.house + 1 : null;
  const goOn = useCallback(() => start(next ?? playing), [next, playing, start]);

  useEffect(() => {
    if (!result) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Enter' || e.repeat || isUiFocused() || document.activeElement?.tagName === 'BUTTON') return;
      if (performance.now() - cardAt.current > ENTER_DELAY_MS) goOn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goOn, result]);

  const mayPause = playing !== null && !result && state.moving.phase !== 'game_over';
  useEffect(() => {
    if (!mayPause) return undefined;
    const onKey = (e) => {
      if (e.repeat || isUiFocused() || !(e.code === 'KeyP' || e.key === 'Escape')) return;
      setPaused((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mayPause]);

  if (playing === null) {
    const total = stars.reduce((a, b) => a + b, 0);
    const secrets = goals.filter(Boolean).length;
    return (
      <div className={styles.screen}>
        <SoloBar onExit={onExit} />
        <main className={styles.menu}>
          <div className={styles.hero}>
            <img src={cover} alt="" className={styles.cover} />
            <div>
              <h1 className={styles.title}>Chuyển Nhà Náo Loạn</h1>
              <p className={styles.lead}>Dọn hết đồ lên xe ba gác trước khi hết giờ. Một mình thì đồ nặng khiêng hơi chậm, rủ bạn vào phòng là nhanh hơn.</p>
              <p className={`${styles.total} tabular-nums`}>
                ★ {total}/{HOUSES.length * 3} • Nhiệm vụ mật {secrets}/{goals.length}
              </p>
            </div>
          </div>
          <div className={styles.houses}>
            {HOUSES.map((house, i) => {
              const open = isHouseOpen(stars, i);
              return (
                <button
                  key={house.id}
                  type="button"
                  className={styles.house}
                  disabled={!open}
                  aria-label={open ? `Căn ${i + 1}: ${house.name}, ${stars[i]} trên 3 sao` : `Căn ${i + 1}, chưa mở`}
                  title={open ? house.tip : 'Dọn xong căn trước để mở'}
                  onClick={() => start(i)}
                >
                  <b className="tabular-nums">{open ? i + 1 : '🔒'}</b>
                  <span className={styles.houseName}>{house.name}</span>
                  <Stars n={stars[i]} className={styles.houseStars} />
                  {stars[i] > 0 && (
                    <span className={`${styles.houseGoals} tabular-nums`}>
                      Mật {goalsOf(goals, i).filter(Boolean).length}/{GOALS_PER_HOUSE}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className={styles.note}>3 sao: dọn xong, còn dư 1/4 thời gian và không làm vỡ món nào. Mỗi căn giấu 2 nhiệm vụ mật, dọn xong mới lộ.</p>
        </main>
      </div>
    );
  }

  return (
    <MovingScreen
      moving={state.moving}
      socketId={LOCAL_ID}
      link={game}
      solo
      onPause={() => setPaused(true)}
      onSendInput={(mx, my, seq) => game.send(EVENTS.MOVING_INPUT, { mx, my, seq })}
      onAct={(act) => game.send(EVENTS.MOVING_ACT, act)}
      onLeave={toMenu}
    >
      {paused && !result && (
        <div className={styles.result} role="status">
          <strong>Tạm dừng</strong>
          {stars[playing] > 0 ? <SecretGoals house={playing} done={goalsOf(goals, playing)} /> : <span>Nhiệm vụ mật: dọn xong căn này mới lộ.</span>}
          <div className={styles.resultButtons}>
            <button type="button" className={styles.primary} onClick={() => setPaused(false)}>
              Chơi tiếp
            </button>
            <button type="button" className={styles.quiet} onClick={() => start(playing)}>
              Dọn lại
            </button>
            <button type="button" className={styles.quiet} onClick={toMenu}>
              Chọn nhà khác
            </button>
          </div>
        </div>
      )}
      {result && (
        <div className={styles.result} role="status" data-type={result.won ? 'win' : 'lose'}>
          <strong>{result.won ? 'Dọn xong rồi!' : 'Hết giờ mất rồi!'}</strong>
          {result.won && <Stars n={result.stars} className={styles.resultStars} />}
          <span>
            {!result.won
              ? 'Đem đồ gần cửa ra trước, đồ nhẹ thì ném cho lẹ.'
              : result.best
                ? 'Kỷ lục mới của bạn!'
                : result.stars === 3
                  ? 'Nhanh mà không vỡ món nào, quá đỉnh!'
                  : result.broken
                    ? `Lỡ làm vỡ ${result.broken} món.`
                    : 'Nhanh hơn chút nữa là thêm sao!'}
          </span>
          {result.won && <SecretGoals house={result.house} done={goalsOf(goals, result.house)} />}
          <BossSays text={result.says} />
          <div className={styles.resultButtons}>
            <button type="button" className={styles.primary} onClick={goOn}>
              {next !== null ? 'Căn tiếp theo' : 'Dọn lại'}
            </button>
            {next !== null && (
              <button type="button" className={styles.quiet} onClick={() => start(playing)}>
                Dọn lại
              </button>
            )}
            <button type="button" className={styles.quiet} onClick={toMenu}>
              Chọn nhà khác
            </button>
          </div>
        </div>
      )}
    </MovingScreen>
  );
}
