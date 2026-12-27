import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { OPPONENTS, quickMove } from '../../shared/jungleAI.js';
import { createMatch, eventMs, playMove } from '../../shared/jungleRules.js';
import { animalIcon } from '../canvas/jungleAnimals';
import { sanitizeAvatar } from '../constants';
import { bgm } from '../utils/bgm';
import { jungleMusic, playJungle, warmUpJungle } from '../utils/jungleAudio';
import { FOE, FOES, LESSONS, ME, isOpen, loadGame, loadScore, packetOf, playLesson, saveGame, saveScore, starsFor } from '../utils/jungleSolo';
import { buildJungleResult } from '../utils/jungleText';
import { isUiFocused } from '../utils/uiFocus';
import AudioControl from './AudioControl';
import GameShell from './GameShell';
import JungleRules from './JungleRules';
import JungleTable from './JungleTable';
import styles from './SoloJungleScreen.module.css';

const HAND = [[0], [1]];
const BOTH = [0, 1];
const MIN_THINK_MS = 420; // An answer at once feels like a slap
const HELPER = { depth: 9, ms: 900, slip: 0 };
const CARD_MS = { den: 2600, wiped: 2600, stuck: 2200, quiet: 1400 };
const KEEP = 24; // Packets; more than a page can fall behind

/** Asks the worker for a move; without workers a quick look has to do. */
function useBrain() {
  const brain = useRef({ id: 0, worker: null, waiting: null });
  useEffect(() => {
    const b = brain.current;
    return () => {
      b.worker?.terminate();
      b.worker = null;
      b.waiting = null;
    };
  }, []);
  return useMemo(() => {
    const b = brain.current;
    return {
      ask(match, level) {
        b.id += 1;
        const { id } = b;
        return new Promise((done) => {
          b.waiting = { id, done };
          const giveUp = () => {
            b.worker = null;
            if (b.waiting?.id === id) done(quickMove(match));
          };
          try {
            if (!b.worker) {
              b.worker = new Worker(new URL('../workers/jungleBrain.js', import.meta.url), { type: 'module' });
              b.worker.onmessage = ({ data }) => {
                if (b.waiting?.id === data.id) b.waiting.done(data.move);
              };
            }
            b.worker.onerror = giveUp;
            b.worker.postMessage({ id, match, level });
          } catch {
            giveUp();
          }
        });
      },
      cancel() {
        b.id += 1;
        b.waiting = null;
      },
    };
  }, []);
}

const Stars = ({ n, of = 3 }) => (
  <span className={styles.stars} aria-label={`${n} trên ${of} sao`}>
    {Array.from({ length: of }, (_, i) => <i key={i} data-on={i < n || undefined}>★</i>)}
  </span>
);

/** Cờ Thú without a room: eight opponents, two people on one device, lessons. */
export default function SoloJungleScreen({ myName, myAvatar, onExit }) {
  const [score, setScore] = useState(loadScore);
  const [saved, setSaved] = useState(loadGame);
  const [game, setGame] = useState(null); // { kind: 'bot' | 'two' | 'learn', level, mySide, key }
  const [jungle, setJungle] = useState({ packets: [], syncToken: 0 });
  const [result, setResult] = useState(null);
  const [hint, setHint] = useState(null);
  const [asking, setAsking] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [lessonDone, setLessonDone] = useState('');
  const [rules, setRules] = useState(false);
  const run = useRef({ match: null, past: [], helped: false, timers: new Set(), key: 0 });
  const brain = useBrain();
  const avatar = useMemo(() => sanitizeAvatar(myAvatar), [myAvatar]);

  useLayoutEffect(() => {
    // Before the volume button starts the usual track (9 MB)
    bgm.visit(jungleMusic);
    warmUpJungle();
    const { timers } = run.current;
    return () => {
      timers.forEach(clearTimeout);
      bgm.visit(null);
    };
  }, [game]);

  const later = useCallback((ms, fn) => {
    const r = run.current;
    const { key } = r;
    const id = setTimeout(() => {
      r.timers.delete(id);
      if (r.key === key) fn();
    }, ms);
    r.timers.add(id);
  }, []);

  const setup = useMemo(() => {
    if (!game) return null;
    const me = { id: ME, name: myName || 'Bạn', avatar };
    if (game.kind === 'two') return { sides: ['p1', 'p2'], blue: 0, people: { p1: { id: 'p1', name: 'Bên Xanh', rank: 7 }, p2: { id: 'p2', name: 'Bên Đỏ', rank: 6 } } };
    const foe = game.kind === 'learn' ? { rank: 8, name: 'Voi Thần' } : FOES[game.level];
    return { sides: game.mySide === 0 ? [ME, FOE] : [FOE, ME], blue: game.mySide, people: { [ME]: me, [FOE]: { id: FOE, name: foe.name, rank: foe.rank } } };
  }, [avatar, game, myName]);
  const setupRef = useRef(setup);
  setupRef.current = setup;

  /** Shows a move, or without event the whole board anew. */
  const send = useCallback((event) => {
    const packet = packetOf(run.current.match, setupRef.current, event ? [event] : []);
    setJungle((j) =>
      event
        ? { ...j, packets: [...j.packets, { ...packet, seq: j.packets.at(-1).seq + 1 }].slice(-KEEP) }
        : { packets: [{ ...packet, seq: 0 }], syncToken: j.syncToken + 1 }
    );
  }, []);

  const store = useCallback(() => {
    const { match, helped } = run.current;
    const g = gameRef.current;
    if (!g || g.kind === 'learn') return;
    saveGame(match.over || match.n === 0 ? null : { kind: g.kind, level: g.level, mySide: g.mySide, helped, match });
  }, []);
  const gameRef = useRef(game);
  gameRef.current = game;

  // ── After every move ──────────────────────────────────────────
  const botTurn = useCallback(async (delay) => {
    const r = run.current;
    const { key, match } = r;
    const { level } = gameRef.current;
    const begin = performance.now();
    const move = await brain.ask(structuredClone(match), OPPONENTS[level]);
    if (r.key !== key || r.match !== match || match.over || !move) return;
    later(Math.max(0, delay + MIN_THINK_MS - (performance.now() - begin)), () => {
      const { event } = playMove(match, move.from, move.to);
      afterMoveRef.current(event);
    });
  }, [brain, later]);

  const afterMove = useCallback((event) => {
    const r = run.current;
    const g = gameRef.current;
    const { over, turn } = r.match;
    send(event);
    store();
    setHint(null);
    const shown = eventMs(event);
    if (over) {
      setSaved(null);
      const { sides, people } = setupRef.current;
      const winnerId = over.winner === null ? null : sides[over.winner];
      if (g.kind === 'bot' && winnerId === ME) {
        const won = starsFor({ helped: r.helped, lost: r.match.taken[1 - g.mySide].length });
        setScore((s) => {
          const stars = s.stars.map((n, i) => (i === g.level ? Math.max(n, won) : n));
          return { ...s, stars };
        });
        r.won = won;
      } else r.won = 0;
      later(shown + CARD_MS[over.how], () =>
        setResult({
          ...(g.kind === 'two'
            ? { title: winnerId ? `${people[winnerId].name} thắng!` : 'Hòa!', msg: { den: 'Thú đã vào hang đối thủ.', wiped: 'Đối thủ hết thú.', stuck: 'Đối thủ hết nước đi.', quiet: 'Lâu không ai ăn ai, tính theo điểm thú đã ăn.' }[over.how], type: 'win' }
            : buildJungleResult({ winnerId, winnerName: people[FOE].name, reason: over.how, stats: { sides, taken: r.match.taken }, myId: ME })),
          stars: r.won,
          at: performance.now(),
        })
      );
    } else if (g.kind === 'bot' && turn !== g.mySide) botTurn(shown);
  }, [botTurn, later, send, store]);
  const afterMoveRef = useRef(afterMove);
  afterMoveRef.current = afterMove;

  useEffect(() => saveScore(score), [score]);

  // ── Starting ──────────────────────────────────────────────────
  const open = useCallback((next, match = createMatch(), helped = false) => {
    const r = run.current;
    r.key += 1;
    r.timers.forEach(clearTimeout);
    r.timers.clear();
    brain.cancel();
    Object.assign(r, { match, past: [], helped, won: 0 });
    setResult(null);
    setHint(null);
    setAsking(false);
    setCanUndo(false);
    setLessonDone('');
    setGame({ ...next, key: r.key });
  }, [brain]);

  // The table needs the names of the new game, so the first packet follows the new state
  useEffect(() => {
    if (!game) return;
    send(null);
    if (game.kind === 'bot' && run.current.match.turn !== game.mySide) botTurn(run.current.match.n === 0 ? 1500 : 500);
  }, [game, send, botTurn]);

  const learn = useCallback((step) => open({ kind: 'learn', level: step, mySide: 0 }, createMatch({ board: LESSONS[step].board.slice() })), [open]);

  const toMenu = useCallback(() => {
    const r = run.current;
    r.key += 1;
    r.timers.forEach(clearTimeout);
    r.timers.clear();
    brain.cancel();
    setGame(null);
    setResult(null);
    setSaved(loadGame());
  }, [brain]);

  const again = useCallback(() => {
    const g = gameRef.current;
    open({ kind: g.kind, level: g.level, mySide: g.kind === 'two' ? 0 : 1 - g.mySide }); // Take turns beginning
  }, [open]);

  // ── What the person does ──────────────────────────────────────
  const onMove = useCallback((from, to) => {
    const r = run.current;
    const g = gameRef.current;
    if (g.kind === 'learn') {
      const { ok, event } = playLesson(r.match, from, to);
      if (!ok) return;
      send(event);
      if (!LESSONS[g.level].goal(event)) return;
      later(eventMs(event) + 250, () => {
        setLessonDone(LESSONS[g.level].done);
        playJungle('win', { gain: 0.8 });
        if (g.level === LESSONS.length - 1) setScore((s) => ({ ...s, learned: true }));
      });
      return;
    }
    const before = structuredClone(r.match);
    const { ok, event } = playMove(r.match, from, to);
    if (!ok) return;
    r.past.push(before);
    setCanUndo(true);
    brain.cancel(); // A hint may still be on its way
    setAsking(false);
    afterMove(event);
  }, [afterMove, brain, later, send]);

  const undo = useCallback(() => {
    const r = run.current;
    const before = r.past.pop();
    if (!before) return;
    r.key += 1;
    r.timers.forEach(clearTimeout);
    r.timers.clear();
    brain.cancel();
    r.match = before;
    r.helped = true;
    setCanUndo(r.past.length > 0);
    setHint(null);
    setAsking(false);
    setResult(null);
    send(null);
    store();
  }, [brain, send, store]);

  const askHint = useCallback(async () => {
    const r = run.current;
    const { key, match } = r;
    const { n } = match;
    setAsking(true);
    r.helped = true;
    const move = await brain.ask(structuredClone(match), HELPER);
    if (r.key !== key || r.match !== match || match.n !== n) return;
    setAsking(false);
    if (move) setHint({ from: move.from, to: move.to });
  }, [brain]);

  // Enter goes on, but not while the last move is still being hammered in
  const goOn = result ? again : lessonDone ? () => (game.level + 1 < LESSONS.length ? learn(game.level + 1) : open({ kind: 'bot', level: 0, mySide: 0 })) : null;
  const goOnRef = useRef(goOn);
  goOnRef.current = goOn;
  useEffect(() => {
    if (!result && !lessonDone) return undefined;
    const since = performance.now();
    const onKey = (e) => {
      if (e.key === 'Enter' && !e.repeat && !isUiFocused() && document.activeElement?.tagName !== 'BUTTON' && performance.now() - since > 600) goOnRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lessonDone, result]);

  // ── Menu ──────────────────────────────────────────────────────
  if (!game) {
    const total = score.stars.reduce((a, b) => a + b, 0);
    return (
      <div className={styles.screen}>
        <header className={styles.header}>
          <button type="button" className={styles.quiet} onClick={onExit}>← Trang chủ</button>
          <AudioControl compact />
        </header>
        <main className={styles.menu}>
          <div className={styles.hero}>
            {[6, 8, 7].map((rank) => <img key={rank} src={animalIcon(rank, null, rank === 7 ? 'roar' : 'happy')} alt="" />)}
            <h1>Cờ Thú</h1>
          </div>

          {saved && (
            <button type="button" className={styles.resume} onClick={() => open({ kind: saved.kind, level: saved.level, mySide: saved.mySide }, saved.match, saved.helped)}>
              <strong>Chơi tiếp ván dở</strong>
              <span>{saved.kind === 'two' ? 'Hai người một máy' : `Đấu với ${FOES[saved.level].name}`}, đã đi {saved.match.n} nước</span>
            </button>
          )}

          {!score.learned && (
            <button type="button" className={styles.learn} onClick={() => learn(0)}>
              <strong>Mới chơi? Học luật trong 1 phút</strong>
              <span>{LESSONS.length} bài ngắn, vừa đi vừa hiểu</span>
            </button>
          )}

          <section className={styles.card}>
            <h2>Đấu với máy <span className="tabular-nums">{total}/{FOES.length * 3} ★</span></h2>
            <div className={styles.foes}>
              {FOES.map((foe, level) => {
                const free = isOpen(score.stars, level);
                return (
                  <button key={foe.rank} type="button" disabled={!free} onClick={() => open({ kind: 'bot', level, mySide: 0 })}>
                    <img src={animalIcon(foe.rank, 1)} alt="" />
                    <span className={styles.foeText}>
                      <strong>{foe.name}</strong>
                      <span>{free ? foe.about : `Thắng ${FOES[level - 1].name} để mở`}</span>
                    </span>
                    {free ? <Stars n={score.stars[level]} /> : <span aria-hidden="true">🔒</span>}
                  </button>
                );
              })}
            </div>
            <p>Thắng được 1 sao. Không xin gợi ý hay đi lại: thêm 1. Mất nhiều nhất 3 con: thêm 1.</p>
          </section>

          <div className={styles.row}>
            <button type="button" className={styles.wood} onClick={() => open({ kind: 'two', level: 0, mySide: 0 })}>Hai người một máy</button>
            <button type="button" className={styles.wood} onClick={() => setRules(true)}>Xem luật</button>
            {score.learned && <button type="button" className={styles.wood} onClick={() => learn(0)}>Học lại từ đầu</button>}
          </div>
          <p className={styles.note}>Chơi online với bạn bè: ra Trang chủ, tạo phòng rồi chọn Cờ Thú.</p>
        </main>
        {rules && <JungleRules onClose={() => setRules(false)} />}
      </div>
    );
  }

  // ── The game ──────────────────────────────────────────────────
  const { kind, level, mySide } = game;
  const lesson = kind === 'learn' ? LESSONS[level] : null;
  const turn = jungle.packets.at(-1)?.view.turn;
  const isOver = Boolean(jungle.packets.at(-1)?.view.over);
  const tools = lesson ? (
    <button type="button" onClick={() => learn(level)}>Làm lại</button>
  ) : (
    <>
      <button type="button" onClick={undo} disabled={!canUndo || isOver} title="Đi lại nước vừa rồi"><i aria-hidden="true">↶</i><span>Đi lại</span></button>
      {kind === 'bot' && (
        <button type="button" onClick={askHint} disabled={asking || isOver || turn !== mySide} title="Xin một nước đi hay"><i aria-hidden="true">✦</i><span>{asking ? 'Đang nghĩ' : 'Gợi ý'}</span></button>
      )}
    </>
  );

  return (
    <GameShell title={lesson ? `Bài ${level + 1}/${LESSONS.length}` : kind === 'two' ? 'Cờ Thú • 2 người' : `Cờ Thú • ${FOES[level].name}`} solo onLeave={toMenu} canForfeit={false} compactLandscape>
      <JungleTable
        jungle={jungle}
        me={kind === 'two' ? '' : ME}
        hands={kind === 'two' ? BOTH : HAND[mySide]}
        players={setup.people}
        hint={hint}
        tip={lesson ? (lessonDone ? '' : lesson.text) : ''}
        tools={tools}
        quiet={kind === 'learn'}
        onMove={onMove}
      >
        {lessonDone && (
          <div className={styles.result} data-type="win" role="status">
            <strong>{lesson.title}</strong>
            <span>{lessonDone}</span>
            <div className={styles.buttons}>
              <button type="button" className={styles.primary} onClick={goOn}>{level + 1 < LESSONS.length ? 'Bài tiếp theo' : 'Đấu với Chuột Nhắt'}</button>
              <button type="button" className={styles.quiet} onClick={toMenu}>Về menu</button>
            </div>
          </div>
        )}
        {result && (
          <div className={styles.result} data-type={result.type} role="status">
            {kind === 'bot' && <img src={animalIcon(FOES[level].rank, null, result.type === 'win' ? 'dizzy' : 'happy')} alt="" />}
            <strong>{result.title}</strong>
            {result.stars > 0 && <Stars n={result.stars} />}
            <span>{result.msg}</span>
            {result.detail && <span>{result.detail}</span>}
            <div className={styles.buttons}>
              {result.type === 'win' && kind === 'bot' && level + 1 < FOES.length ? (
                <>
                  <button type="button" className={styles.primary} onClick={() => open({ kind: 'bot', level: level + 1, mySide: 0 })}>Gặp {FOES[level + 1].name}</button>
                  <button type="button" className={styles.quiet} onClick={again}>Chơi lại</button>
                </>
              ) : (
                <button type="button" className={styles.primary} onClick={again}>Chơi lại</button>
              )}
              <button type="button" className={styles.quiet} onClick={toMenu}>Chọn đối thủ</button>
            </div>
          </div>
        )}
      </JungleTable>
    </GameShell>
  );
}
