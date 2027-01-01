import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { sanitizeAvatar } from '../constants';
import { SUMO_MAPS, sumoMap } from '../../shared/sumoMaps.js';
import { FLOORS, FLOOR_LIVES } from '../../shared/sumoTower.js';
import { createInitialState, gameReducer } from '../state/gameReducer';
import { LOCAL_ID, LocalSumoGame } from '../utils/localSumo';
import { isFloorOpen, loadSumo, saveSumo } from '../utils/sumoStore';
import { sfx } from '../utils/sfx';
import { isUiFocused } from '../utils/uiFocus';
import SoloBar from './SoloBar';
import SumoArenaScreen from './SumoArenaScreen';
import card from './SoloIceScreen.module.css';
import styles from './SoloSumoScreen.module.css';

const CARD_DELAY_MS = 1500; // Time to see the last one fly before the result covers it
const ENTER_DELAY_MS = 600;
const LEVELS = [
  { label: 'Dễ', value: 0.2 },
  { label: 'Vừa', value: 0.5 },
  { label: 'Khó', value: 0.82 },
];

const starRow = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);

function Choice({ label, value, options, onChange }) {
  return (
    <div className={styles.choice} role="group" aria-label={label}>
      <span>{label}</span>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Sumo without a room: a tower of computer wrestlers, or a quick match on any arena. */
export default function SoloSumoScreen({ myName, myAvatar, onExit }) {
  const [state, dispatch] = useReducer(gameReducer, null, createInitialState);
  const [playing, setPlaying] = useState(null); // { floor } or { quick }
  const [tab, setTab] = useState('tower'); // 'tower' or 'quick'
  const [result, setResult] = useState(null);
  const [paused, setPaused] = useState(false);
  const [stars, setStars] = useState(() => loadSumo().stars);
  const [quick, setQuick] = useState({ mode: 'last', map: 'random', foes: 3, skill: 0.5, targetScore: 3 });
  const avatar = useMemo(() => sanitizeAvatar(myAvatar), [myAvatar]);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const cardTimer = useRef(0);
  const cardAt = useRef(0);
  const gameRef = useRef(null);
  if (!gameRef.current) {
    gameRef.current = new LocalSumoGame({
      name: myName || 'Bạn',
      avatar,
      isPaused: () => document.hidden || isUiFocused() || pausedRef.current,
      onRound: (payload) => dispatch({ type: 'SUMO_ROUND_STARTED', payload }),
      onRoundEnd: (payload) => {
        dispatch({ type: 'SUMO_ROUND_END', payload });
        if (payload.won) sfx.playWin();
        else sfx.playLose();
      },
      onOver: (payload) => {
        dispatch({ type: 'SUMO_OVER_MARK', payload: { scores: payload.scores } });
        if (payload.won) sfx.playWin();
        else sfx.playLose();
        if (payload.floor !== null && payload.won) setStars((now) => now.map((n, i) => (i === payload.floor ? Math.max(n, payload.stars) : n)));
        clearTimeout(cardTimer.current);
        cardTimer.current = setTimeout(() => {
          cardAt.current = performance.now();
          setResult(payload);
        }, CARD_DELAY_MS);
      },
    });
  }
  const game = gameRef.current;

  useEffect(() => {
    saveSumo({ stars });
  }, [stars]);

  useEffect(
    () => () => {
      clearTimeout(cardTimer.current);
      game.stop();
    },
    [game]
  );

  const start = useCallback(
    (what) => {
      clearTimeout(cardTimer.current);
      setPaused(false);
      setResult(null);
      setPlaying(what);
      if (what.floor !== undefined) game.startFloor(what.floor);
      else game.startQuick(what.quick);
    },
    [game]
  );

  const toMenu = useCallback(() => {
    clearTimeout(cardTimer.current);
    game.stop();
    setPaused(false);
    setResult(null);
    setPlaying(null);
  }, [game]);

  const next = result?.won && result.floor !== null && result.floor + 1 < FLOORS.length ? result.floor + 1 : null;
  const goOn = useCallback(() => start(next !== null ? { floor: next } : playing), [next, playing, start]);

  useEffect(() => {
    if (!result) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Enter' || e.repeat || isUiFocused() || document.activeElement?.tagName === 'BUTTON') return;
      if (performance.now() - cardAt.current > ENTER_DELAY_MS) goOn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goOn, result]);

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

  const me = useMemo(() => ({ [LOCAL_ID]: { id: LOCAL_ID, name: myName || 'Bạn', avatar, slotIndex: 0 } }), [avatar, myName]);

  if (!playing) {
    const upTo = FLOORS.findLastIndex((_, i) => isFloorOpen(stars, i) && !stars[i]);
    return (
      <div className={`${card.screen} ${styles.screen}`}>
        <SoloBar onExit={onExit} />
        <main className={card.menu}>
          <div>
            <h1 className={card.title}>Sumo Rớt Đài</h1>
            <p className={card.lead}>Chạm HÚC để lao tới, giữ lâu thì húc mạnh hơn. Bấm THỦ đúng lúc là đối thủ bị bật ngược.</p>
          </div>

          <div className={styles.tabs} role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'tower'} onClick={() => setTab('tower')}>Leo tháp</button>
            <button type="button" role="tab" aria-selected={tab === 'quick'} onClick={() => setTab('quick')}>Đấu nhanh</button>
          </div>

          {tab === 'tower' && <section className={card.card}>
            <h2>Leo tháp</h2>
            <p>Thắng 2 round để lên tầng. Thua {FLOOR_LIVES} round là phải leo lại tầng đó.</p>
            <ol className={styles.floors}>
              {FLOORS.map((floor, i) => {
                const open = isFloorOpen(stars, i);
                return (
                  <li key={floor.name}>
                    <button type="button" className={`${styles.floor} ${floor.boss ? styles.boss : ''} ${i === upTo ? styles.next : ''}`} disabled={!open} onClick={() => start({ floor: i })} title={open ? floor.tip : 'Qua tầng trước để mở'}>
                      <b className="tabular-nums">{i + 1}</b>
                      <span className={styles.floorName}>
                        {floor.name}
                        <small>
                          {sumoMap(floor.map).icon} {sumoMap(floor.map).name}
                        </small>
                      </span>
                      <span className={styles.stars} aria-label={open ? `${stars[i]} trên 3 sao` : 'Chưa mở'}>
                        {open ? starRow(stars[i]) : '🔒'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>}

          {tab === 'quick' && <section className={card.card}>
            <h2>Đấu nhanh với máy</h2>
            <Choice label="Luật" value={quick.mode} onChange={(mode) => setQuick((q) => ({ ...q, mode }))} options={[{ label: 'Trụ cuối', value: 'last' }, { label: 'Giữ vương miện', value: 'crown' }]} />
            <Choice label="Số máy" value={quick.foes} onChange={(foes) => setQuick((q) => ({ ...q, foes }))} options={[1, 3, 5, 7].map((n) => ({ label: String(n), value: n }))} />
            <Choice label="Độ khó" value={quick.skill} onChange={(skill) => setQuick((q) => ({ ...q, skill }))} options={LEVELS} />
            <Choice label="Đài" value={quick.map} onChange={(map) => setQuick((q) => ({ ...q, map }))} options={[{ label: '🎲 Đổi mỗi round', value: 'random' }, ...SUMO_MAPS.map((m) => ({ label: `${m.icon} ${m.name}`, value: m.id, title: m.hint }))]} />
            <button type="button" className={card.primary} onClick={() => start({ quick })}>
              Vào đấu
            </button>
          </section>}
        </main>
      </div>
    );
  }

  const floor = playing.floor !== undefined ? FLOORS[playing.floor] : null;
  return (
    <SumoArenaScreen
      sumo={state.sumo}
      players={me}
      playersList={Object.values(me)}
      mePlayer={me[LOCAL_ID]}
      socketId={LOCAL_ID}
      link={game}
      solo
      onPause={() => setPaused(true)}
      onSendInput={(mx, my, seq, ch) => game.input(mx, my, seq, ch)}
      onDash={(dx, dy, seq, k) => game.dash(dx, dy, seq, k)}
      onBrace={(seq) => game.brace(seq)}
      onThrow={(x, y) => game.snow(x, y)}
      onLeave={toMenu}
    >
      {paused && !result && (
        <div className={card.result} role="status">
          <strong>Tạm dừng</strong>
          {floor && (
            <span>
              Tầng {playing.floor + 1}: {floor.name}. {floor.tip}
            </span>
          )}
          <div className={card.resultButtons}>
            <button type="button" className={card.primary} onClick={() => setPaused(false)}>
              Chơi tiếp
            </button>
            <button type="button" className={card.quiet} onClick={toMenu}>
              Về menu Sumo
            </button>
          </div>
        </div>
      )}
      {result && (
        <div className={card.result} role="status" data-type={result.won ? 'win' : 'lose'}>
          <strong>{!result.won ? 'Rớt đài rồi!' : floor ? (playing.floor === FLOORS.length - 1 ? 'Chinh phục đỉnh tháp!' : `Qua tầng ${playing.floor + 1}!`) : 'Vô địch!'}</strong>
          {floor && result.won && <span className={styles.bigStars}>{starRow(result.stars)}</span>}
          <span>{result.won ? (floor ? 'Không thua round nào thì được 3 sao.' : 'Không máy nào hất nổi bạn.') : floor ? floor.tip : `${result.winnerName} đã làm chủ đài.`}</span>
          <div className={card.resultButtons}>
            <button type="button" className={card.primary} onClick={goOn}>
              {next !== null ? `Lên tầng ${next + 1}` : 'Chơi lại'}
            </button>
            {next !== null && result.stars < 3 && (
              <button type="button" className={card.quiet} onClick={() => start(playing)}>
                Chơi lại
              </button>
            )}
            <button type="button" className={card.quiet} onClick={toMenu}>
              Về menu Sumo
            </button>
          </div>
        </div>
      )}
    </SumoArenaScreen>
  );
}
