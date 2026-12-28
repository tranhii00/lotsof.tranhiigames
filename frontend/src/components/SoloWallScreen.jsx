import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { actWall, createWallMatch, fenceId, fenceProblem, gridOf, stepsLeft, wallShowMs, wayOf } from '../../shared/wallRules.js';
import { AVATARS, DEFAULT_SETTINGS, PLAYER_COLORS, sanitizeAvatar } from '../constants';
import { useWallBrain } from '../hooks/useWallBrain';
import { bgm } from '../utils/bgm';
import { isUiFocused } from '../utils/uiFocus';
import { playWall, wallMusic } from '../utils/wallAudio';
import { MAZE_LIST } from '../utils/wallMazes';
import { FOES, isMazeOpen, isOpen, loadMatch, loadWalls, saveMatch, saveWalls, starsFor } from '../utils/wallStore';
import { buildWallResult } from '../utils/wallText';
import Critter from './Critter';
import GameShell from './GameShell';
import SoloBar from './SoloBar';
import WallTable from './WallTable';
import styles from './SoloWallScreen.module.css';

const ME = 'me';
const HANDS = [ME];
const BOTH = ['p1', 'p2'];
const MIN_THINK_MS = 480; // An answer at once feels like a slap
const CARD_MS = 2600; // Time to see the last step before the result covers it
const KEEP = 24; // Packets; more than a page can fall behind
const HELPER = 6;
const BASE = { ...DEFAULT_SETTINGS.wall_chess, turnMs: 0 };
const STRENGTH = [{ label: 'Dễ', value: 1 }, { label: 'Vừa', value: 3 }, { label: 'Khó', value: 5 }, { label: 'Rất khó', value: 7 }];

const cell = (r, c) => r * 7 + c;
/** Four small steps on a small board; the frog stands still. done(event) tells when a step is learned. */
const LESSONS = [
  { title: 'Đi từng ô', text: 'Chạm vào ô sáng phía trước để tiến 1 ô.', good: 'Đúng rồi! Mỗi lượt đi 1 ô, ngang hoặc dọc.', pawns: [cell(6, 3), cell(0, 3)], fences: [], left: 0, done: (e) => e.t === 'move' && e.to < e.from - 1 },
  { title: 'Cắm rào', text: 'Ếch sắp tới đích ở phía bạn. Chạm khe gạch hoặc nút Cắm rào để chặn đường nó.', good: 'Ếch phải đi vòng! Rào dài 2 ô, cắm rồi thì nằm đó luôn. Chỉ không được bịt kín hết đường.', pawns: [cell(4, 0), cell(4, 3)], fences: [fenceId(5, 5, true, 7)], left: 3, done: (e) => e.t === 'fence' && e.more.foe > 0 },
  { title: 'Nhảy qua đầu', text: 'Ếch đứng chắn ngay trước mặt. Chạm ô phía sau lưng nó để nhảy qua.', good: 'Nhảy được 2 ô luôn! Nếu sau lưng nó có rào thì bạn được nhảy xéo sang bên.', pawns: [cell(4, 3), cell(3, 3)], fences: [], left: 0, done: (e) => e.t === 'move' && e.jump },
  { title: 'Về đích', text: 'Tới bờ bên kia trước là thắng. Đi nốt bước cuối nào!', good: 'Vậy là biết chơi rồi đó. Vào đấu thật thôi!', pawns: [cell(1, 2), cell(3, 5)], fences: [fenceId(2, 4, false, 7)], left: 0, done: (e) => e.t === 'move' && e.to < 7 },
];

const Stars = ({ n }) => (
  <span className={styles.stars} aria-label={`${n} trên 3 sao`}>
    {[0, 1, 2].map((i) => <i key={i} data-on={i < n || undefined}>★</i>)}
  </span>
);

function Pills({ label, options, value, onChange }) {
  return (
    <div className={styles.pills} role="group" aria-label={label}>
      <span>{label}</span>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

const personOf = (id, name, avatar, slotIndex) => ({ id, name, avatar: sanitizeAvatar({ id: avatar }), slotIndex });

/** Cờ Chặn Tường on this device: eight opponents, free matches, lessons and mazes. */
export default function SoloWallScreen({ myName, myAvatar, onExit }) {
  const [score, setScore] = useState(loadWalls);
  const [saved, setSaved] = useState(loadMatch);
  const [game, setGame] = useState(null); // { kind: 'bot' | 'free' | 'two' | 'learn' | 'maze', level, people, key }
  const [walls, setWalls] = useState({ packets: [], syncToken: 0 });
  const [result, setResult] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [advice, setAdvice] = useState(null);
  const [asking, setAsking] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [note, setNote] = useState(null); // { title, text }: a lesson or maze is done
  const [ran, setRan] = useState(null); // Steps the animal of a solved maze has run
  const [free, setFree] = useState({ bots: 3, level: 3, mode: 'race', size: 9, hammer: false });
  const run = useRef({ match: null, past: [], helped: false, timers: new Set(), key: 0, games: 0 });
  const runRef = useRef(null);
  const brain = useWallBrain();
  const avatar = useMemo(() => sanitizeAvatar(myAvatar), [myAvatar]);
  const gameRef = useRef(null);
  gameRef.current = game;

  useEffect(() => {
    bgm.visit(wallMusic);
    const { timers } = run.current;
    return () => {
      timers.forEach(clearTimeout);
      bgm.visit(null);
    };
  }, []);

  const firstScore = useRef(score);
  useEffect(() => {
    if (score !== firstScore.current) saveWalls(score);
  }, [score]);

  const later = useCallback((ms, fn) => {
    const r = run.current;
    const { key } = r;
    const id = setTimeout(() => {
      r.timers.delete(id);
      if (r.key === key) fn();
    }, ms);
    r.timers.add(id);
  }, []);

  /** Shows what happened, or without events the whole board anew. */
  const send = useCallback((events) => {
    const view = structuredClone(run.current.match);
    setWalls((w) =>
      events
        ? { ...w, packets: [...w.packets, { view, events, deadline: 0, seq: w.packets.at(-1).seq + 1 }].slice(-KEEP) }
        : { packets: [{ view, events: [], deadline: 0, seq: 0 }], syncToken: w.syncToken + 1 }
    );
  }, []);

  const store = useCallback(() => {
    const { match, helped } = run.current;
    const g = gameRef.current;
    if (!g || !['bot', 'free', 'two'].includes(g.kind)) return;
    saveMatch(match.phase === 'over' || match.n === 0 ? null : { kind: g.kind, level: g.level, people: g.people, helped, match });
  }, []);

  const stop = useCallback(() => {
    const r = run.current;
    r.key += 1;
    r.timers.forEach(clearTimeout);
    r.timers.clear();
    brain.cancel();
    setResult(null);
    setReviewing(false);
    setAdvice(null);
    setAsking(false);
    setNote(null);
    setRan(null);
  }, [brain]);

  // ── The others ────────────────────────────────────────────────
  const thinkRef = useRef(null);
  const after = useCallback((events) => {
    const r = run.current;
    const g = gameRef.current;
    const { match } = r;
    send(events);
    store();
    setAdvice(null);
    const shown = wallShowMs(events);
    if (match.phase === 'over') {
      setSaved(null);
      const won = match.winners.includes(ME);
      const steps = stepsLeft(match);
      let stars = 0;
      if (g.kind === 'bot' && won) {
        stars = starsFor({ helped: r.helped, foeSteps: steps[match.order.find((id) => id !== ME)] ?? 9 });
        setScore((s) => ({ ...s, stars: s.stars.map((n, i) => (i === g.level ? Math.max(n, stars) : n)) }));
      }
      later(shown + CARD_MS, () => {
        const text = g.kind === 'two'
          ? { title: match.winners.length ? `${g.people[match.winners[0]].name} thắng!` : 'Hòa!', msg: 'Đổi bên làm ván nữa cho công bằng nha.', type: 'win' }
          : buildWallResult({ stats: { ...match, steps, mode: match.settings.mode }, winnerName: match.winners.map((id) => g.people[id].name).join(' & '), myId: ME });
        setResult({ ...text, stars });
        if (stars) playWall('star');
      });
    } else if (match.turn !== ME && g.kind !== 'two') thinkRef.current(shown);
  }, [later, send, store]);

  const think = useCallback(async (delay) => {
    const r = run.current;
    const { key, match } = r;
    const { n } = match;
    const begin = performance.now();
    const move = await brain.ask(structuredClone(match), gameRef.current.level);
    if (r.key !== key || r.match !== match || match.n !== n || !move) return;
    later(Math.max(0, delay + MIN_THINK_MS - (performance.now() - begin)), () => after(actWall(match, match.turn, move).events));
  }, [after, brain, later]);
  thinkRef.current = think;

  // ── Starting ──────────────────────────────────────────────────
  const open = useCallback((next, match, helped = false) => {
    stop();
    Object.assign(run.current, { match, past: [], helped });
    setCanUndo(false);
    setGame({ ...next, key: run.current.key });
  }, [stop]);

  // The table needs the names of the new game, so the first packet follows the new state
  useEffect(() => {
    if (!game) return;
    send(null);
    const { match } = run.current;
    if (['bot', 'free'].includes(game.kind) && match.turn !== ME) thinkRef.current(1300);
  }, [game, send]);

  const me = useMemo(() => personOf(ME, myName || 'Bạn', avatar.id, 0), [avatar.id, myName]);

  const fight = useCallback((level) => {
    const foe = FOES[level];
    run.current.games += 1;
    open({ kind: 'bot', level, people: { [ME]: me, foe: personOf('foe', foe.name, foe.avatar, 1) } }, createWallMatch([ME, 'foe'], BASE, { starter: run.current.games - 1 }));
  }, [me, open]);

  const playFree = useCallback((set) => {
    const settings = { ...BASE, mode: set.mode, size: set.size, hammer: set.hammer };
    run.current.games += 1;
    const starter = run.current.games - 1;
    if (set.bots === 0) {
      const second = AVATARS.find((a) => a.id !== avatar.id);
      open({ kind: 'two', level: 0, set, people: { p1: personOf('p1', 'Người Xanh', avatar.id, 0), p2: personOf('p2', 'Người Đỏ', second.id, 1) } }, createWallMatch(BOTH, settings, { starter }));
      return;
    }
    const team = [...FOES].filter((f) => f.avatar !== avatar.id).sort(() => Math.random() - 0.5).slice(0, set.bots);
    const people = { [ME]: me };
    team.forEach((f, i) => (people[`b${i}`] = personOf(`b${i}`, f.name, f.avatar, i + 1)));
    open({ kind: 'free', level: set.level, set, people }, createWallMatch(Object.keys(people), settings, { starter }));
  }, [avatar.id, me, open]);

  const learn = useCallback((step) => {
    const lesson = LESSONS[step];
    const match = createWallMatch([ME, 'foe'], { ...BASE, size: 7 });
    Object.assign(match, { pawns: { [ME]: lesson.pawns[0], foe: lesson.pawns[1] }, left: { [ME]: lesson.left, foe: 0 }, fences: lesson.fences.map((id) => ({ id, by: 'foe' })) });
    open({ kind: 'learn', level: step, people: { [ME]: me, foe: personOf('foe', 'Ếch Ộp', 'frog', 1) } }, match);
  }, [me, open]);

  const solve = useCallback((level) => {
    const z = MAZE_LIST[level];
    const match = createWallMatch([ME], { ...BASE, size: z.size });
    Object.assign(match, { pawns: { [ME]: z.pawn }, left: { [ME]: z.k }, fences: z.fences.map((id) => ({ id, by: '' })) });
    const runner = FOES[level % FOES.length];
    open({ kind: 'maze', level, people: { [ME]: personOf(ME, runner.name, runner.avatar, 2) } }, match);
  }, [open]);

  const toMenu = useCallback(() => {
    stop();
    setGame(null);
    setSaved(loadMatch());
  }, [stop]);

  const again = useCallback(() => {
    const g = gameRef.current;
    if (g.kind === 'bot') fight(g.level);
    else playFree(g.set || free);
  }, [fight, free, playFree]);

  // ── What the person does ──────────────────────────────────────
  const onAction = useCallback((action) => {
    const r = run.current;
    const g = gameRef.current;
    const before = structuredClone(r.match);
    const { ok, events } = actWall(r.match, r.match.turn, action);
    if (!ok) return;
    r.past.push(before);
    brain.cancel(); // A hint may still be on its way
    setAsking(false);

    if (g.kind === 'learn') {
      const lesson = LESSONS[g.level];
      if (lesson.done(events[0])) {
        send(events);
        later(wallShowMs(events) + 500, () => {
          setNote({ title: lesson.title, text: lesson.good });
          playWall('star');
          if (g.level === LESSONS.length - 1) setScore((s) => ({ ...s, learned: true }));
        });
      } else {
        // Shown for a moment, then taken back
        send(events);
        later(wallShowMs(events) + 600, () => {
          r.match = before;
          send(null);
        });
      }
      return;
    }

    if (g.kind === 'maze') {
      send([]);
      setCanUndo(true);
      const z = MAZE_LIST[g.level];
      const now = stepsLeft(r.match)[ME];
      if (now >= z.goal) {
        const way = wayOf(r.match, gridOf(r.match.fences, z.size), ME);
        later(900, async () => {
          const { key } = r;
          setRan(0);
          await runRef.current?.(ME, way, setRan);
          if (r.key !== key) return;
          setScore((s) => ({ ...s, mazes: s.mazes.map((d, i) => d || i === g.level) }));
          playWall('win');
          setNote({ title: 'Giải được rồi!', text: `${g.people[ME].name} phải chạy tới ${way.length - 1} bước mới ra khỏi mê cung.` });
        });
      } else if (r.match.left[ME] === 0) playWall('no', { delay: 500 });
      return;
    }
    setCanUndo(true);
    after(events);
  }, [after, brain, later, send]);

  const undo = useCallback(() => {
    const r = run.current;
    const g = gameRef.current;
    let before = r.past.pop();
    // Against the computer: back to before my own last move
    while (before && g.kind !== 'two' && before.turn !== ME) before = r.past.pop();
    if (!before) return;
    stop();
    r.match = before;
    r.helped = true;
    setCanUndo(r.past.length > 0);
    send(g.kind === 'maze' ? [] : null);
    store();
  }, [send, stop, store]);

  const askAdvice = useCallback(async () => {
    const r = run.current;
    const g = gameRef.current;
    r.helped = true;
    if (g.kind === 'maze') {
      // Only if the fences placed so far leave room for the answer
      const missing = MAZE_LIST[g.level].answer.filter((id) => !r.match.fences.some((f) => f.id === id));
      const next = missing.find((id) => fenceProblem(r.match, ME, id) === null);
      setAdvice(next !== undefined && missing.length <= r.match.left[ME] ? { id: next } : { text: 'Rào đang cắm chưa đúng chỗ, gỡ bớt rồi xin gợi ý lại nha' });
      return;
    }
    const { key, match } = r;
    const { n } = match;
    setAsking(true);
    const move = await brain.ask(structuredClone(match), HELPER);
    if (r.key !== key || r.match !== match || match.n !== n) return;
    setAsking(false);
    if (move) setAdvice(move.t === 'move' ? { to: move.to } : move.t === 'smash' ? { smash: move.id } : { id: move.id });
  }, [brain]);

  // Enter goes on, but not while the last move is still being hammered in
  const goOn = note
    ? game?.kind === 'learn'
      ? () => (game.level + 1 < LESSONS.length ? learn(game.level + 1) : fight(0))
      : () => (game.level + 1 < MAZE_LIST.length ? solve(game.level + 1) : toMenu())
    : result && !reviewing
      ? again
      : null;
  const goOnRef = useRef(null);
  goOnRef.current = goOn;
  const isWaiting = Boolean(goOn);
  useEffect(() => {
    if (!isWaiting) return undefined;
    const since = performance.now();
    const onKey = (e) => {
      if (e.key === 'Enter' && !e.repeat && !isUiFocused() && document.activeElement?.tagName !== 'BUTTON' && performance.now() - since > 600) goOnRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isWaiting]);

  // ── Menu ──────────────────────────────────────────────────────
  if (!game) {
    const total = score.stars.reduce((a, b) => a + b, 0);
    const solved = score.mazes.filter(Boolean).length;
    return (
      <div className={styles.screen}>
        <SoloBar onExit={onExit} />
        <main className={styles.menu}>
          <div className={styles.hero}>
            <Critter kind={avatar.id} color={PLAYER_COLORS[0]} size={64} cheer />
            <div>
              <h1>Cờ Chặn Tường</h1>
              <p>Tới bờ bên kia trước là thắng. Mỗi lượt đi 1 bước hoặc cắm 1 hàng rào.</p>
            </div>
          </div>

          {saved && (
            <button type="button" className={styles.resume} onClick={() => open({ kind: saved.kind, level: saved.level, people: saved.people }, saved.match, saved.helped)}>
              <strong>Chơi tiếp ván dở</strong>
              <span>{saved.kind === 'two' ? 'Hai người một máy' : saved.kind === 'bot' ? `Đấu với ${FOES[saved.level].name}` : `Đấu với ${saved.match.order.length - 1} máy`}, đã đi {saved.match.log.length} nước</span>
            </button>
          )}
          {!score.learned && (
            <button type="button" className={styles.learn} onClick={() => learn(0)}>
              <strong>Mới chơi? Học trong 1 phút</strong>
              <span>{LESSONS.length} bước ngắn, vừa làm vừa hiểu</span>
            </button>
          )}

          <section className={styles.card}>
            <h2>Đấu tay đôi <span className="tabular-nums">{total}/{FOES.length * 3} ★</span></h2>
            <div className={styles.foes}>
              {FOES.map((foe, level) => {
                const may = isOpen(score.stars, level);
                return (
                  <button key={foe.avatar} type="button" disabled={!may} onClick={() => fight(level)}>
                    <Critter kind={foe.avatar} color={PLAYER_COLORS[1]} size={42} head />
                    <span className={styles.foeText}>
                      <strong>{foe.name}</strong>
                      <span>{may ? foe.about : `Thắng ${FOES[level - 1].name} để mở`}</span>
                    </span>
                    {may ? <Stars n={score.stars[level]} /> : <span aria-label="Chưa mở">🔒</span>}
                  </button>
                );
              })}
            </div>
            <p>Thắng được 1 sao. Không xin gợi ý hay đi lại: thêm 1. Lúc thắng đối thủ còn cách đích từ 3 bước: thêm 1.</p>
          </section>

          <section className={styles.card}>
            <h2>Tự bày ván</h2>
            <Pills label="Chơi với" value={free.bots} onChange={(bots) => setFree({ ...free, bots })} options={[{ label: '1 máy', value: 1 }, { label: '2 máy', value: 2 }, { label: '3 máy', value: 3 }, { label: 'Bạn ngồi cạnh', value: 0 }]} />
            {free.bots > 0 && <Pills label="Độ khó" value={free.level} onChange={(level) => setFree({ ...free, level })} options={STRENGTH} />}
            <Pills label="Đích" value={free.mode} onChange={(mode) => setFree({ ...free, mode })} options={[{ label: 'Bờ bên kia', value: 'race' }, { label: '👑 Vương miện ở giữa', value: 'crown' }]} />
            <Pills label="Bàn" value={free.size} onChange={(size) => setFree({ ...free, size })} options={[{ label: '9×9', value: 9 }, { label: '7×7 nhanh', value: 7 }]} />
            <Pills label="Búa" value={free.hammer} onChange={(hammer) => setFree({ ...free, hammer })} options={[{ label: '🔨 Có', value: true }, { label: 'Không', value: false }]} />
            <button type="button" className={styles.primary} onClick={() => playFree(free)}>Vào ván</button>
          </section>

          <section className={styles.card}>
            <h2>Xây mê cung <span className="tabular-nums">{solved}/{MAZE_LIST.length}</span></h2>
            <p>Có vài hàng rào trong tay, cắm sao cho con thú phải chạy vòng thật xa mới tới đích.</p>
            <div className={styles.mazes}>
              {MAZE_LIST.map((z, i) => {
                const may = isMazeOpen(score.mazes, i);
                return (
                  <button key={i} type="button" disabled={!may} data-done={score.mazes[i] || undefined} onClick={() => solve(i)} aria-label={`Mê cung ${i + 1}, ${z.k} rào${score.mazes[i] ? ', đã giải' : may ? '' : ', chưa mở'}`}>
                    {may ? i + 1 : '🔒'}
                  </button>
                );
              })}
            </div>
          </section>

          {score.learned && <button type="button" className={styles.quiet} onClick={() => learn(0)}>Học lại từ đầu</button>}
        </main>
      </div>
    );
  }

  // ── The game ──────────────────────────────────────────────────
  const { kind, level, people } = game;
  const view = walls.packets.at(-1)?.view;
  const lesson = kind === 'learn' ? LESSONS[level] : null;
  const maze = kind === 'maze' ? MAZE_LIST[level] : null;
  const mySteps = maze && view ? stepsLeft(view)[ME] : 0;
  const isStuck = maze && view?.left[ME] === 0 && mySteps < maze.goal;
  let tip = '';
  if (lesson) tip = note ? '' : lesson.text;
  if (maze) {
    if (ran !== null) tip = `${people[ME].name} đang chạy: ${ran} bước`;
    else if (isStuck) tip = `Mới bắt đi ${mySteps}/${maze.goal} bước. Gỡ bớt rào rồi thử chỗ khác nha.`;
    else tip = `Cắm ${view?.left[ME] ?? maze.k} rào để ${people[ME].name} phải đi ít nhất ${maze.goal} bước (giờ là ${mySteps})`;
  }
  const titles = { bot: `Đấu ${FOES[level]?.name}`, free: 'Tự bày ván', two: 'Hai người một máy', learn: `Bài ${level + 1}/${LESSONS.length}`, maze: `Mê cung ${level + 1}` };
  const isMine = view?.phase === 'play' && view.turn === ME;
  const tools = lesson ? null : reviewing ? (
    <button type="button" className={styles.tool} onClick={() => setReviewing(false)}>Xong, về kết quả</button>
  ) : (
    <>
      <button type="button" className={styles.tool} onClick={undo} disabled={!canUndo || Boolean(result) || Boolean(note) || ran !== null || view?.phase === 'over'} title={maze ? 'Gỡ hàng rào vừa cắm' : 'Đi lại nước vừa rồi'}>
        <i aria-hidden="true">↶</i><span>{maze ? 'Gỡ rào' : 'Đi lại'}</span>
      </button>
      {kind !== 'two' && (
        <button type="button" className={styles.tool} onClick={askAdvice} disabled={asking || !isMine || ran !== null || (maze && !view?.left[ME])} title="Xin một nước đi hay">
          <i aria-hidden="true">✦</i><span>{asking ? 'Đang nghĩ' : 'Gợi ý'}</span>
        </button>
      )}
    </>
  );

  return (
    <GameShell title={titles[kind]} solo leaveSaved leaveFree={Boolean(lesson || maze) || !view || view.phase === 'over' || view.log.length === 0} onLeave={toMenu} canForfeit={false} compactLandscape>
      <WallTable
        walls={walls}
        me={kind === 'two' ? '' : ME}
        hands={kind === 'two' ? BOTH : HANDS}
        players={people}
        tools={tools}
        tip={tip}
        maze={kind === 'maze'}
        reviewing={reviewing}
        paused={Boolean(note) || ran !== null}
        advice={advice}
        runRef={runRef}
        onAction={onAction}
      >
        {note && (
          <div className={styles.result} data-type="win" role="status">
            <strong>{note.title}</strong>
            <span>{note.text}</span>
            <div className={styles.buttons}>
              <button type="button" className={styles.primary} onClick={goOn}>{lesson ? (level + 1 < LESSONS.length ? 'Bài tiếp theo' : 'Đấu với Ếch Ộp') : level + 1 < MAZE_LIST.length ? 'Mê cung tiếp theo' : 'Về menu'}</button>
              <button type="button" className={styles.quiet} onClick={toMenu}>Về menu</button>
            </div>
          </div>
        )}
        {result && !reviewing && (
          <div className={styles.result} data-type={result.type} role="status">
            <strong>{result.title}</strong>
            {result.stars > 0 && <Stars n={result.stars} />}
            <span>{result.msg}</span>
            {result.detail && <span className="tabular-nums">{result.detail}</span>}
            <div className={styles.buttons}>
              {result.type === 'win' && kind === 'bot' && level + 1 < FOES.length ? (
                <>
                  <button type="button" className={styles.primary} onClick={() => fight(level + 1)}>Gặp {FOES[level + 1].name}</button>
                  <button type="button" className={styles.quiet} onClick={again}>Chơi lại</button>
                </>
              ) : (
                <button type="button" className={styles.primary} onClick={again}>Chơi lại</button>
              )}
              <button type="button" className={styles.quiet} onClick={() => setReviewing(true)}>Xem lại ván</button>
              <button type="button" className={styles.quiet} onClick={toMenu}>Về menu</button>
            </div>
          </div>
        )}
      </WallTable>
    </GameShell>
  );
}
