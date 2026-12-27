import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BLESSINGS, FOES, MAPS, PERCHES, STANCES } from '../../shared/archerData.js';
import { HEIGHTS, LEVELS, STAR_HINTS, customScript, scriptOf, starsFor } from '../utils/archerLevels';
import { LocalSource } from '../utils/archerSource';
import { loadArcher, saveArcher } from '../utils/archerStore';
import { sfx } from '../utils/sfx';
import ArcherBlessings from './ArcherBlessings';
import ArcherPicks from './ArcherPicks';
import ArcherStage from './ArcherStage';
import AudioControl from './AudioControl';
import styles from './SoloArcherScreen.module.css';

const ME = 'me';
const ROBE = '#22b8cf';
const seed = () => Math.floor(Math.random() * 2 ** 32);
const number = (n) => n.toLocaleString('vi-VN');

/** "Rối Gỗ Bắn Cung" for one player: journey, endless waves, free match. Runs entirely on this device. */
export default function SoloArcherScreen({ avatar, onExit }) {
  const [data, setData] = useState(loadArcher);
  const [tab, setTab] = useState('journey'); // 'journey' | 'endless' | 'custom'
  const [match, setMatch] = useState(null); // { mode, level, source, key }
  const [level, setLevel] = useState(() => {
    const next = loadArcher().stars.findIndex((s) => s === 0);
    return next < 0 ? 0 : next;
  });

  const change = useCallback((patch) => {
    setData((old) => {
      const next = { ...old, ...(typeof patch === 'function' ? patch(old) : patch) };
      saveArcher(next);
      return next;
    });
  }, []);

  const start = useCallback(
    (mode, n = 0) => {
      const roster = [{ id: ME, team: 'P', name: 'Bạn', avatar, stance: data.loadout.stance, special: data.loadout.special }];
      const base = { seed: seed(), roster, scores: {} };
      const options = {
        journey: { ...base, mode: 'stage', map: LEVELS[n].map, script: scriptOf(n), gifts: n > 0 },
        endless: { ...base, mode: 'waves', map: Math.floor(Math.random() * MAPS.length) },
        custom: { ...base, mode: 'stage', map: data.custom.map, script: customScript(data.custom) },
      }[mode];
      if (mode === 'journey') setLevel(n);
      setMatch({ mode, level: n, source: new LocalSource(options, ME), key: seed() });
    },
    [avatar, data.custom, data.loadout]
  );

  const finish = useCallback(
    (result) => {
      if (match.mode === 'journey') {
        change((old) => ({ stars: old.stars.map((s, i) => (i === match.level ? Math.max(s, result.stars) : s)) }));
      } else if (match.mode === 'endless') {
        change((old) => ({ best: { wave: Math.max(old.best.wave, result.wave), points: Math.max(old.best.points, result.points) } }));
      }
    },
    [change, match]
  );

  if (match) {
    return (
      <Match
        key={match.key}
        match={match}
        best={data.best}
        onFinish={finish}
        onHome={() => setMatch(null)}
        onAgain={() => start(match.mode, match.level)}
        onNext={match.mode === 'journey' && match.level + 1 < LEVELS.length ? () => start('journey', match.level + 1) : null}
      />
    );
  }

  const open = data.stars.findIndex((s) => s === 0); // Everything up to the first stage without a star
  const lastOpen = open < 0 ? LEVELS.length - 1 : open;
  const total = data.stars.reduce((a, b) => a + b, 0);
  const setCustom = (patch) => change((old) => ({ custom: { ...old.custom, ...patch } }));

  return (
    <div className={styles.home}>
      <header className={styles.header}>
        <button type="button" className={styles.quiet} onClick={onExit}>
          ← Trang chủ
        </button>
        <AudioControl compact />
      </header>
      <h1 className={styles.title}>Rối Gỗ Bắn Cung</h1>

      <section className={styles.panel}>
        <ArcherPicks avatar={avatar} color={ROBE} {...data.loadout} onPick={(pick) => change((old) => ({ loadout: { ...old.loadout, ...pick } }))} />
      </section>

      <div className={styles.tabs} role="tablist" aria-label="Kiểu chơi">
        {[['journey', 'Hành trình'], ['endless', 'Vô tận'], ['custom', 'Tùy chỉnh']].map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${styles.tab} ${tab === id ? styles.tabOn : ''}`} onClick={() => setTab(id)}>
            {name}
          </button>
        ))}
      </div>

      {tab === 'journey' && (
        <section className={styles.panel}>
          <div className={styles.levelHead}>
            <div>
              <h2>
                Ải {level + 1}: {LEVELS[level].name}
              </h2>
              <p>{LEVELS[level].tip}</p>
            </div>
            <button type="button" className={styles.primary} onClick={() => start('journey', level)}>
              Vào ải
            </button>
          </div>
          {MAPS.map((map, m) => (
            <div key={map.id} className={styles.chapter}>
              <h3>
                <span aria-hidden="true">{map.icon}</span> {map.name}
              </h3>
              <div className={styles.levels}>
                {LEVELS.map((l, i) => {
                  if (l.map !== m) return null;
                  const locked = i > lastOpen;
                  return (
                    <button key={i} type="button" disabled={locked} aria-label={`Ải ${i + 1}, ${data.stars[i]} sao${locked ? ', chưa mở' : ''}`} aria-pressed={level === i} className={`${styles.level} ${level === i ? styles.levelOn : ''}`} onClick={() => setLevel(i)} onDoubleClick={() => start('journey', i)}>
                      <b>{locked ? '🔒' : i + 1}</b>
                      <Stars n={data.stars[i]} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <p className={styles.note}>
            {total}/{LEVELS.length * 3} sao
          </p>
        </section>
      )}

      {tab === 'endless' && (
        <section className={`${styles.panel} ${styles.center}`}>
          <h2>Trụ được bao nhiêu đợt?</h2>
          <p>Qua mỗi đợt được chọn 1 món mang theo. Cứ 5 đợt gặp một con trùm.</p>
          {data.best.wave > 0 && (
            <p className={styles.record}>
              Kỷ lục: đợt {data.best.wave}, {number(data.best.points)} điểm
            </p>
          )}
          <button type="button" className={styles.primary} onClick={() => start('endless')}>
            Bắt đầu
          </button>
        </section>
      )}

      {tab === 'custom' && (
        <section className={styles.panel}>
          <div className={styles.fields}>
            <Choice label="Cảnh" value={data.custom.map} onChange={(map) => setCustom({ map })} options={MAPS.map((m, i) => [i, `${m.icon} ${m.name}`])} />
            <Choice label="Chỗ bạn đứng" value={data.custom.perch} onChange={(perch) => setCustom({ perch })} options={perchOptions} />
            <Choice label="Bạn đứng cao cỡ nào" value={data.custom.height} onChange={(height) => setCustom({ height })} options={HEIGHTS.map((h) => [h.id, h.name])} />
            <Choice label="Đối thủ" value={data.custom.foe} onChange={(foe) => setCustom({ foe })} options={Object.entries(FOES).map(([id, f]) => [id, f.name])} />
            <Choice label="Mấy đối thủ" value={data.custom.count} onChange={(count) => setCustom({ count })} options={[1, 2, 3].map((n) => [n, `${n}`])} />
            <Choice label="Thế đứng của đối thủ" value={data.custom.foeStance} onChange={(foeStance) => setCustom({ foeStance })} options={STANCES.map((s, i) => [i, `${s.icon} ${s.name}`])} />
            <Choice label="Chỗ đối thủ đứng" value={data.custom.foePerch} onChange={(foePerch) => setCustom({ foePerch })} options={perchOptions} />
            <Choice label="Đối thủ đứng cao cỡ nào" value={data.custom.foeHeight} onChange={(foeHeight) => setCustom({ foeHeight })} options={HEIGHTS.map((h) => [h.id, h.name])} />
            <Choice label="Gió" value={data.custom.wind} onChange={(wind) => setCustom({ wind })} options={[[0, 'Lặng'], [2, 'Thổi qua phải →'], [-2, '← Thổi qua trái']]} />
          </div>
          <p className={styles.note}>Bè Tre và Lưng Rùa luôn nằm trên mặt nước, Mây Trôi luôn ở cao.</p>
          <div className={`${styles.center} ${styles.sticky}`}>
            <button type="button" className={styles.primary} onClick={() => start('custom')}>
              Đấu thôi
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

const perchOptions = Object.entries(PERCHES).map(([id, p]) => [id, `${p.icon} ${p.name}`]);

function Choice({ label, value, options, onChange }) {
  return (
    <div className={styles.field} role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map(([id, name]) => (
          <button key={id} type="button" role="radio" aria-checked={value === id} className={`${styles.pill} ${value === id ? styles.pillOn : ''}`} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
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

function Match({ match, best, onFinish, onHome, onAgain, onNext }) {
  const { source, mode, level } = match;
  const [setup, setSetup] = useState(source.setup);
  const [cue, setCue] = useState('ready');
  const [paused, setPaused] = useState(false);
  const [offer, setOffer] = useState(null);
  const [result, setResult] = useState(null);
  const [blessings, setBlessings] = useState({});
  const [points, setPoints] = useState(0);
  const done = useRef(false);
  const colors = useMemo(() => ({ [ME]: ROBE }), []);

  useEffect(() => {
    source.paused = paused;
  }, [paused, source]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'KeyP' || e.repeat || result) return;
      setPaused((v) => !v);
    };
    const hide = () => document.hidden && !done.current && setPaused(true);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [result]);

  const onEvent = (e) => {
    if (e.k === 'go') setCue('go');
    else if (e.k === 'death') {
      const { puppets } = source.state;
      const last = !['P', 'E'].every((t) => puppets.some((p) => p.team === t && p.state !== 'dead'));
      if (last) source.slowMotion(0.55);
      setPoints(source.state.points);
    } else if (e.k === 'offers') {
      const mine = e.offers[ME];
      setOffer(mine || null);
      if (mine?.picked) {
        setBlessings({ ...source.state.puppets[0].blessings });
        sfx.playMagic();
      }
    } else if (e.k === 'waveEnd') {
      setPoints(e.points);
      if (e.won) sfx.playWin();
    } else if (e.k === 'over' && !done.current) {
      done.current = true;
      const me = source.state.puppets.find((p) => p.id === ME);
      const won = e.winner === 'P';
      const out = { won, stars: mode === 'journey' ? starsFor(won, me) : 0, wave: source.state.wave - (won ? 0 : 1), points: source.state.points, record: false, heads: me.heads, shots: me.shots, baths: me.baths };
      out.record = mode === 'endless' && out.points > best.points;
      setResult(out);
      onFinish(out);
      if (won || out.record) sfx.playWin();
      else sfx.playLose();
    }
  };

  const onSetup = (next) => {
    setSetup(next);
    setOffer(null);
    setCue('ready');
  };

  useEffect(() => {
    if (cue !== 'go') return undefined;
    const timer = setTimeout(() => setCue(null), 800);
    return () => clearTimeout(timer);
  }, [cue]);

  const title = mode === 'journey' ? `Ải ${level + 1}: ${LEVELS[level].name}` : mode === 'endless' ? `Đợt ${setup.wave}` : 'Đấu tùy chỉnh';
  const owned = Object.entries(blessings);

  return (
    <div className={styles.match}>
      <header className={styles.matchHead}>
        <button type="button" className={styles.quiet} onClick={onHome} aria-label="Về danh sách">
          ←
        </button>
        <strong className={styles.matchTitle}>{title}</strong>
        {setup.waves > 1 && <span className={styles.chip}>Đợt {setup.wave}/{setup.waves}</span>}
        {mode === 'endless' && <span className={`${styles.chip} tabular-nums`}>{number(points)} điểm</span>}
        {setup.wind !== 0 && (
          <span className={styles.chip}>
            Gió {setup.wind > 0 ? '→' : '←'} {Math.abs(setup.wind)}
          </span>
        )}
        <span className={styles.owned}>
          {owned.map(([id, n]) => (
            <span key={id} title={`${BLESSINGS[id].name}: ${BLESSINGS[id].hint}`}>
              {BLESSINGS[id].icon}
              {n > 1 && <small>{n}</small>}
            </span>
          ))}
        </span>
        <button type="button" className={styles.quiet} onClick={() => setPaused((v) => !v)} aria-label={paused ? 'Chơi tiếp' : 'Tạm dừng'} disabled={Boolean(result)}>
          {paused ? '▶' : '❚❚'}
        </button>
        <AudioControl compact />
      </header>

      <ArcherStage source={source} meId={ME} colors={colors} playing={!paused && !result && !offer} bottomGap={10} onEvent={onEvent} onSetup={onSetup}>
        {cue && !result && !paused && (
          <div key={`${cue}${setup.rev}`} className={`${styles.cue} ${cue === 'go' ? styles.cueGo : ''}`}>
            {cue === 'go' ? 'BẮN!' : mode === 'journey' && setup.wave === 1 ? LEVELS[level].tip : mode === 'endless' ? `Đợt ${setup.wave}` : 'Sẵn sàng...'}
          </div>
        )}
        {offer && !result && <ArcherBlessings offer={offer} wave={setup.wave} onPick={(id) => source.bless(id)} />}
        {paused && !result && (
          <div className={styles.overlay} data-ui role="group" aria-label="Tạm dừng">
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
          <div className={styles.overlay} data-ui role="status">
            {mode === 'journey' && result.won && <Stars n={result.stars} />}
            <p className={styles.overlayTitle}>{mode === 'endless' ? (result.record ? 'Kỷ lục mới!' : 'Hết trận') : result.won ? 'Thắng rồi!' : 'Thua mất rồi'}</p>
            <p className={styles.overlayText}>
              {mode === 'endless'
                ? `Qua ${result.wave} đợt, ${number(result.points)} điểm`
                : mode === 'journey' && result.won && result.stars < 3
                  ? `Sao kế tiếp: ${STAR_HINTS[result.stars].toLowerCase()}`
                  : `${result.shots} phát tên, ${result.heads} lần trúng đầu`}
            </p>
            <div className={styles.buttons}>
              {result.won && onNext ? (
                <button type="button" className={styles.primary} onClick={onNext}>
                  Ải tiếp theo
                </button>
              ) : null}
              <button type="button" className={result.won && onNext ? styles.quiet : styles.primary} onClick={onAgain}>
                Chơi lại
              </button>
              <button type="button" className={styles.quiet} onClick={onHome}>
                Đổi thế, đổi ải
              </button>
            </div>
          </div>
        )}
      </ArcherStage>
    </div>
  );
}
