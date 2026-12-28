import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SHAPES, ranking } from '../../shared/tunnelRules.js';
import { AVATARS, PLAYER_COLORS } from '../constants';
import { sfx } from '../utils/sfx';
import { LocalRace } from '../utils/tunnelSource';
import { TRACKS, loadLantern, saveLantern, timeText } from '../utils/tunnelStore';
import AudioControl from './AudioControl';
import TunnelShoes from './TunnelShoes';
import TunnelStage from './TunnelStage';
import SoloBar from './SoloBar';
import styles from './SoloArcherScreen.module.css';

const ME = 'me';
const BOT_NAMES = ['Tí Nị', 'Cuội', 'Hằng'];
const seed = () => 1 + Math.floor(Math.random() * 1e9);
const metres = (n) => `${n.toLocaleString('vi-VN')} m`;

/** "Đèn Kéo Quân" for one player: races against the computer and an endless run. Runs entirely on this device. */
export default function SoloTunnelScreen({ avatar, onExit }) {
  const [data, setData] = useState(loadLantern);
  const [tab, setTab] = useState('race'); // 'race' | 'endless'
  const [match, setMatch] = useState(null); // { mode, track, key }
  const [track, setTrack] = useState(() => {
    const next = loadLantern().stars.findIndex((s) => s === 0);
    return next < 0 ? 0 : next;
  });

  const kept = useRef(data);
  const change = useCallback((patch) => {
    const old = kept.current;
    kept.current = { ...old, ...(typeof patch === 'function' ? patch(old) : patch) };
    saveLantern(kept.current);
    setData(kept.current);
  }, []);

  const start = (mode, n = track) => {
    if (mode === 'race') setTrack(n);
    setMatch({ mode, track: n, key: seed() });
  };

  if (match) {
    const { mode, track: n } = match;
    return (
      <Match
        key={match.key}
        match={match}
        shape={mode === 'race' ? TRACKS[n].shape : data.shape}
        shoe={data.shoe}
        avatar={avatar}
        best={mode === 'race' ? data.times[n] : data.far[data.shape]}
        onFinish={(r) =>
          change((old) =>
            mode === 'race'
              ? { stars: old.stars.map((s, i) => (i === n ? Math.max(s, r.stars) : s)), times: old.times.map((t, i) => (i === n && r.time && (!t || r.time < t) ? r.time : t)) }
              : { far: old.far.map((f, i) => (i === old.shape ? Math.max(f, r.far) : f)) }
          )
        }
        onHome={() => setMatch(null)}
        onAgain={() => start(mode, n)}
        onNext={mode === 'race' && n + 1 < TRACKS.length ? () => start('race', n + 1) : null}
      />
    );
  }

  const open = data.stars.findIndex((s) => s === 0);
  const lastOpen = open < 0 ? TRACKS.length - 1 : open;

  return (
    <div className={styles.home}>
      <SoloBar onExit={onExit} />
      <h1 className={styles.title}>Đèn Kéo Quân</h1>

      <section className={styles.panel}>
        <TunnelShoes shoe={data.shoe} onPick={change} />
      </section>

      <div className={styles.tabs} style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }} role="tablist" aria-label="Kiểu chơi">
        {[['race', 'Đua với máy'], ['endless', 'Chạy vô tận']].map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${styles.tab} ${tab === id ? styles.tabOn : ''}`} onClick={() => setTab(id)}>
            {name}
          </button>
        ))}
      </div>

      {tab === 'race' && (
        <section className={styles.panel}>
          <div className={styles.levelHead}>
            <div>
              <h2>
                Đường {track + 1}: {TRACKS[track].name}
              </h2>
              <p>
                {SHAPES[TRACKS[track].shape].name}. Về nhất được 3 sao, về nhì 2 sao, về ba 1 sao.
                {data.times[track] > 0 && ` Nhanh nhất: ${timeText(data.times[track])}.`}
              </p>
            </div>
            <button type="button" className={styles.primary} onClick={() => start('race')}>
              Vào đua
            </button>
          </div>
          <div className={styles.levels} style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
            {TRACKS.map((t, i) => {
              const locked = i > lastOpen;
              return (
                <button key={t.name} type="button" disabled={locked} aria-label={`Đường ${i + 1}, ${data.stars[i]} sao${locked ? ', chưa mở' : ''}`} aria-pressed={track === i} className={`${styles.level} ${track === i ? styles.levelOn : ''}`} onClick={() => setTrack(i)} onDoubleClick={() => start('race', i)}>
                  <b>{locked ? '🔒' : i + 1}</b>
                  <Stars n={data.stars[i]} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'endless' && (
        <section className={`${styles.panel} ${styles.center}`}>
          <h2>Chạy được bao xa?</h2>
          <p>Càng chạy càng nhanh. Rơi ra khỏi đèn là hết.</p>
          <div className={styles.field} role="radiogroup" aria-label="Loại đèn">
            <div style={{ justifyContent: 'center' }}>
              {SHAPES.map((s, i) => (
                <button key={s.id} type="button" role="radio" aria-checked={data.shape === i} className={`${styles.pill} ${data.shape === i ? styles.pillOn : ''}`} onClick={() => change({ shape: i })}>
                  {s.name}
                </button>
              ))}
            </div>
          </div>
          {data.far[data.shape] > 0 && <p className={styles.record}>Kỷ lục: {metres(data.far[data.shape])}</p>}
          <button type="button" className={styles.primary} onClick={() => start('endless')}>
            Bắt đầu
          </button>
        </section>
      )}
    </div>
  );
}

const Stars = ({ n }) => (
  <span className={styles.stars} aria-hidden="true">
    {[1, 2, 3].map((k) => (
      <i key={k} data-on={n >= k}>
        ★
      </i>
    ))}
  </span>
);

function Match({ match, shape, shoe, avatar, best, onFinish, onHome, onAgain, onNext }) {
  const { mode, track } = match;
  const race = mode === 'race';
  const people = useMemo(() => {
    const others = AVATARS.filter((a) => a.id !== avatar).slice(match.key % 5, (match.key % 5) + 3);
    const bots = race ? others.map((a, i) => ({ id: `bot${i}`, name: BOT_NAMES[i], avatar: a.id, shoe: (match.key + i) % 4, color: PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length] })) : [];
    return [{ id: ME, name: 'Bạn', avatar, shoe, color: PLAYER_COLORS[0] }, ...bots];
  }, [avatar, match.key, race, shoe]);
  const [source] = useState(() => {
    const src = new LocalRace(ME);
    const t = TRACKS[track];
    const options = race ? { seed: 500 + track, shape, sections: t.sections, hard: t.hard, slope: 0.02 } : { seed: match.key, shape, hard: 0.1, slope: 0.04, last: true };
    src.start(options, people.map((p) => ({ id: p.id, shoe: p.shoe, pace: p.id === ME ? 1 : t.pace })), Object.fromEntries(people.map((p, i) => [p.id, { slip: Math.min(0.95, t.slip + i * 0.05), every: 7 }])));
    return src;
  });
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState(null);
  const done = useRef(false);

  useEffect(() => {
    source.paused = paused;
    if (!result) return undefined;
    // The race runs on for a moment behind the result, then everything rests
    const timer = setTimeout(() => (source.paused = true), 1200);
    return () => clearTimeout(timer);
  }, [paused, result, source]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !done.current) setPaused((v) => !v);
    };
    const hide = () => document.hidden && !done.current && setPaused(true);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  const onEvent = (e) => {
    if (e.id !== ME || done.current || (e.k !== 'done' && e.k !== 'out')) return;
    done.current = true;
    const me = source.runner();
    const place = ranking(source.race).indexOf(me) + 1;
    const far = Math.floor(me.s);
    const out = race ? { place, stars: Math.max(0, 4 - place), time: me.finish, record: Boolean(best) && me.finish < best } : { far, record: far > best };
    setResult(out);
    onFinish(out);
    if (race ? place < 4 : out.record) sfx.playWin();
    else sfx.playLose();
  };

  const passed = race && result?.stars > 0;
  return (
    <div className={styles.match}>
      <header className={styles.matchHead}>
        <button type="button" className={styles.quiet} onClick={onHome} aria-label="Về danh sách">
          ←
        </button>
        <strong className={styles.matchTitle} style={{ flex: 1, marginRight: 8 }}>
          {race ? `Đường ${track + 1}: ${TRACKS[track].name}` : `Chạy vô tận, ${SHAPES[shape].name.toLowerCase()}`}
        </strong>
        <button type="button" className={styles.quiet} onClick={() => setPaused((v) => !v)} aria-label={paused ? 'Chơi tiếp' : 'Tạm dừng'} disabled={Boolean(result)}>
          {paused ? '▶' : '❚❚'}
        </button>
        <AudioControl compact />
      </header>
      <TunnelStage source={source} meId={ME} people={people} look={race ? TRACKS[track].look : shape + 1} playing={!paused && !result} best={race ? null : best} bottomGap={10} onEvent={onEvent}>
        {paused && !result && (
          <div className={styles.overlay} role="group" aria-label="Tạm dừng">
            <p className={styles.overlayTitle}>Tạm dừng</p>
            <div className={styles.buttons}>
              <button type="button" className={styles.primary} onClick={() => setPaused(false)}>
                Chơi tiếp
              </button>
              <button type="button" className={styles.quiet} onClick={onAgain}>
                Chơi lại
              </button>
              <button type="button" className={styles.quiet} onClick={onHome}>
                Thoát
              </button>
            </div>
          </div>
        )}
        {result && (
          <div className={styles.overlay} role="status">
            {race && <Stars n={result.stars} />}
            <p className={styles.overlayTitle}>{race ? (result.place === 1 ? 'Về nhất!' : `Về thứ ${result.place}`) : result.record ? 'Kỷ lục mới!' : 'Rơi mất rồi'}</p>
            <p className={styles.overlayText}>{race ? `${timeText(result.time)}${result.record ? ', nhanh nhất từ trước tới giờ' : ''}` : `Bạn chạy được ${metres(result.far)}${result.record ? '' : `, kỷ lục ${metres(best)}`}`}</p>
            <div className={styles.buttons}>
              {passed && onNext && (
                <button type="button" className={styles.primary} onClick={onNext}>
                  Đường tiếp theo
                </button>
              )}
              <button type="button" className={passed && onNext ? styles.quiet : styles.primary} onClick={onAgain}>
                Chơi lại
              </button>
              <button type="button" className={styles.quiet} onClick={onHome}>
                {race ? 'Đổi hài, đổi đường' : 'Đổi hài, đổi đèn'}
              </button>
            </div>
          </div>
        )}
      </TunnelStage>
    </div>
  );
}
