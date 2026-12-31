import { useState, useEffect, useRef } from 'react';
import { bgm } from '../utils/bgm';
import { sfx } from '../utils/sfx';
import { loadVolume } from '../utils/volume';
import { MusicIcon, SpeakerIcon } from './Icons';
import styles from './AudioControl.module.css';

export default function AudioControl({ compact = false }) {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(() => {
    try {
      return localStorage.getItem('bgmMuted') !== '1';
    } catch {
      return true;
    }
  });
  const [bgmVolume, setBgmVolume] = useState(() => loadVolume('bgmVolume', 30));
  const [sfxVolume, setSfxVolume] = useState(() => loadVolume('sfxVolume', 50));

  const playingRef = useRef(playing);
  playingRef.current = playing;
  const wrapRef = useRef(null);

  useEffect(() => {
    bgm.setVolume(bgmVolume / 100);
    sfx.setVolume(sfxVolume / 100);

    const unlock = () => {
      sfx.unlock();
      if (playingRef.current) bgm.play(); // Browsers keep a page silent until the first touch
    };

    if (playingRef.current) bgm.play();
    const events = ['click', 'touchstart', 'touchend', 'keydown'];
    events.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, unlock));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return;
    // pointerdown, because a swipe on a touch screen never becomes a mouse event
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const togglePlay = (e) => {
    e.stopPropagation();
    const next = !playing;
    setPlaying(next);
    playingRef.current = next;
    try {
      localStorage.setItem('bgmMuted', next ? '0' : '1');
    } catch {
      // ignore
    }
    if (next) bgm.play();
    else bgm.pause();
  };

  const handleBgmVolume = (e) => {
    const v = Number(e.target.value);
    setBgmVolume(v);
    bgm.setVolume(v / 100);
  };

  const handleSfxVolume = (e) => {
    const v = Number(e.target.value);
    setSfxVolume(v);
    sfx.setVolume(v / 100);
  };

  return (
    <div className={`${styles.wrap} ${compact ? styles.compact : ''}`} ref={wrapRef}>
      <div className={styles.pill}>
        <button
          type="button"
          className={`${styles.playToggle} ${playing ? styles.isPlaying : ''}`}
          onClick={togglePlay}
          aria-label={playing ? 'Tắt nhạc nền' : 'Bật nhạc nền'}
          title={playing ? 'Tắt nhạc nền' : 'Bật nhạc nền'}
        >
          <MusicIcon off={!playing} />
        </button>

        <button
          type="button"
          className={`${styles.mixerBtn} ${open ? styles.mixerOpen : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          aria-label="Cài đặt âm lượng"
          aria-expanded={open}
          title="Chỉnh âm lượng nhạc nền & hiệu ứng"
        >
          <SpeakerIcon level={Math.max(bgmVolume, sfxVolume)} />
        </button>
      </div>

      {open && (
        <div className={styles.popover} role="dialog" aria-label="Cài đặt âm thanh">
          <button type="button" className={styles.musicRow} onClick={togglePlay} aria-pressed={playing}>
            <MusicIcon off={!playing} size={16} /> {playing ? 'Nhạc nền: đang bật' : 'Nhạc nền: đang tắt'}
          </button>
          <label className={styles.sliderRow}>
            <span className={styles.sliderLabel}>Nhạc nền</span>
            <input
              type="range"
              min="0"
              max="100"
              value={bgmVolume}
              onChange={handleBgmVolume}
              aria-label="Âm lượng nhạc nền"
              className={styles.slider}
            />
            <span className={`${styles.pct} tabular-nums`}>{bgmVolume}%</span>
          </label>

          <label className={styles.sliderRow}>
            <span className={styles.sliderLabel}>Hiệu ứng</span>
            <input
              type="range"
              min="0"
              max="100"
              value={sfxVolume}
              onChange={handleSfxVolume}
              aria-label="Âm lượng hiệu ứng"
              className={styles.slider}
            />
            <span className={`${styles.pct} tabular-nums`}>{sfxVolume}%</span>
          </label>
        </div>
      )}
    </div>
  );
}
