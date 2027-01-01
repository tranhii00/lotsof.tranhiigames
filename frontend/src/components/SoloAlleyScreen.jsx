import { useLayoutEffect, useMemo, useState } from 'react';
import { AVATARS, PLAYER_COLORS } from '../constants';
import { GOAL_COINS } from '../../shared/alleyMatch.js';
import { LEVELS } from '../../shared/alleyRules.js';
import { ALLEY_PACE } from '../../shared/protocol.js';
import { FAR } from '../canvas/alleyScene';
import { alleyMusic } from '../utils/alleyAudio';
import { LocalAlley } from '../utils/alleySource';
import { bgm } from '../utils/bgm';
import { detectTouch } from '../utils/touch';
import AlleyStage from './AlleyStage';
import AudioControl from './AudioControl';
import SoloBar from './SoloBar';
import stage from './AlleyStage.module.css';
import styles from './SoloAlleyScreen.module.css';

const BOT_NAMES = ['Tèo', 'Mận', 'Bống'];
const seed = () => Math.floor(Math.random() * 2 ** 31);

/** "Hẻm Lắm Bẫy" on one device: against the computer, or two people at one keyboard. */
export default function SoloAlleyScreen({ myName, myAvatar, onExit }) {
  const [choice, setChoice] = useState({ people: 1, bots: 2, sharp: false, level: 0, goal: GOAL_COINS, hurry: false });
  const [game, setGame] = useState(null); // { key, source, seats }

  useLayoutEffect(() => {
    bgm.visit(alleyMusic);
    return () => bgm.visit(null);
  }, []);

  const start = () => {
    const mine = myAvatar?.id || 'fox';
    const others = AVATARS.map((a) => a.id).filter((id) => id !== mine);
    const cast = [{ id: 'p1', name: myName || 'Bạn', avatar: mine, bot: false }];
    if (choice.people === 2) cast.push({ id: 'p2', name: 'Bạn 2', avatar: others.shift(), bot: false });
    const seats = cast.map((p) => p.id);
    for (let i = 0; i < choice.bots; i++) cast.push({ id: `b${i}`, name: BOT_NAMES[i], avatar: others.shift(), bot: true });
    const level = choice.level < 0 ? Math.floor(Math.random() * LEVELS.length) : choice.level;
    setGame({ key: seed(), seats, source: new LocalAlley({ seed: seed(), players: cast, sharp: choice.sharp, level, goal: choice.goal, limits: choice.hurry ? ALLEY_PACE.normal : null }) });
  };

  if (game) return <Match key={game.key} source={game.source} seats={game.seats} onAgain={start} onHome={() => setGame(null)} />;

  const set = (patch) =>
    setChoice((old) => {
      const next = { ...old, ...patch };
      const least = next.people === 1 ? 1 : 0;
      return { ...next, bots: Math.max(least, Math.min(4 - next.people, next.bots)) };
    });

  return (
    <div className={styles.home}>
      <SoloBar onExit={onExit} />
      <h1 className={styles.title}>Hẻm Lắm Bẫy</h1>
      <p className={styles.lead}>Đặt bẫy rồi đua nhau qua hẻm</p>
      <section className={styles.panel}>
        <ol className={styles.steps}>
          <li>Mỗi vòng chọn một món rồi đặt vào hẻm (chỉ có 2 người thì mỗi người 2 món).</li>
          <li>Cả nhóm chạy tới xe bánh mì. Tới trước được nhiều xu hơn.</li>
          <li>Người khác dính bẫy của bạn thì bạn được 2 xu, mỗi vòng tối đa 4 xu. Đủ {choice.goal} xu là thắng.</li>
        </ol>
        <div className={styles.field} role="radiogroup" aria-label="Màn">
          <span>Màn</span>
          <div className={styles.levels}>
            {[...LEVELS.map((l, i) => [i, l.name, FAR[l.id]]), [-1, 'Ngẫu nhiên', null]].map(([id, name, picture]) => (
              <button key={id} type="button" role="radio" aria-checked={choice.level === id} className={styles.level} style={picture ? { backgroundImage: `url(${picture})` } : undefined} onClick={() => set({ level: id })}>
                <span>{name}</span>
              </button>
            ))}
          </div>
        </div>
        <div className={styles.choices}>
          <Choice label="Ai chơi" value={choice.people} onChange={(people) => set({ people })} options={[[1, 'Một mình'], [2, '2 người, chung bàn phím']]} />
          <Choice label="Số máy chơi cùng" value={choice.bots} onChange={(bots) => set({ bots })} options={[0, 1, 2, 3].map((n) => [n, `${n}`, n > 4 - choice.people || (choice.people === 1 && n === 0)])} />
          <Choice label="Máy chơi" value={choice.sharp} onChange={(sharp) => set({ sharp })} options={[[false, 'Hiền'], [true, 'Lanh']]} />
          <Choice label="Đích" value={choice.goal} onChange={(goal) => set({ goal })} options={[12, 20, 30].map((n) => [n, `${n} xu`])} />
          <Choice label="Giờ chọn và đặt đồ" value={choice.hurry} onChange={(hurry) => set({ hurry })} options={[[false, 'Thong thả'], [true, `${ALLEY_PACE.normal.pick} giây chọn, ${ALLEY_PACE.normal.place} giây đặt`]]} />
        </div>
        <div className={styles.sticky}>
          <button type="button" className={stage.primary} onClick={start}>
            Vào hẻm
          </button>
        </div>
        <p className={styles.note}>
          {detectTouch() && choice.people === 1 ? 'Giữ ◀ ▶ để chạy, giữ NHẢY lâu thì nhảy cao. Cầm ngang điện thoại thì sân to hơn.' : choice.people === 2 ? 'Người 1: A D chạy, W nhảy. Người 2: phím mũi tên.' : 'A D hoặc ← → để chạy, W, ↑ hoặc Space để nhảy. Giữ lâu thì nhảy cao.'} Áp vào tường rồi bấm nhảy để bật ngược lại.
        </p>
      </section>
    </div>
  );
}

function Choice({ label, value, options, onChange }) {
  return (
    <div className={styles.field} role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map(([id, name, off = false]) => (
          <button key={String(id)} type="button" role="radio" disabled={off} aria-checked={value === id} className={`${styles.pill} ${value === id ? styles.pillOn : ''}`} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function Match({ source, seats, onAgain, onHome }) {
  const [paused, setPaused] = useState(false);
  const people = useMemo(() => source.players.map((p, i) => ({ id: p.id, name: p.name, avatar: p.avatar, color: PLAYER_COLORS[i] })), [source]);
  return (
    <AlleyStage
      source={source}
      seats={seats}
      people={people}
      paused={paused}
      onPause={setPaused}
      before={
        <button type="button" className={stage.quiet} onClick={onHome} aria-label="Thoát trận">
          ←
        </button>
      }
      after={
        <>
          <button type="button" className={stage.quiet} onClick={() => setPaused((v) => !v)} aria-label={paused ? 'Chơi tiếp' : 'Tạm dừng'}>
            {paused ? '▶' : '❚❚'}
          </button>
          <AudioControl compact />
        </>
      }
    >
      <div className={stage.buttons}>
        {paused && source.phase !== 'over' && (
          <button type="button" className={stage.primary} onClick={() => setPaused(false)}>
            Chơi tiếp
          </button>
        )}
        <button type="button" className={paused && source.phase !== 'over' ? stage.quiet : stage.primary} onClick={onAgain}>
          Chơi lại
        </button>
        <button type="button" className={stage.quiet} onClick={onHome}>
          Đổi kiểu chơi
        </button>
      </div>
    </AlleyStage>
  );
}
