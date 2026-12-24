import { useState, useEffect, useRef } from 'react';
import { bgm, BGM_TRACKS } from '../utils/bgm';
import { sfx } from '../utils/sfx';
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
  const [bgmVolume, setBgmVolume] = useState(() => {
    const saved = Number(localStorage.getItem('bgmVolume') ?? '30');
    return Number.isFinite(saved) ? saved : 30;
  });
  const [sfxVolume, setSfxVolume] = useState(() => {
    const saved = Number(localStorage.getItem('sfxVolume') ?? '50');
    return Number.isFinite(saved) ? saved : 50;
  });

  const playingRef = useRef(playing);
  playingRef.current = playing;
  const wrapRef = useRef(null);

  useEffect(() => {
    bgm.loadTrack(0);
    bgm.setVolume(bgmVolume / 100);
    sfx.setVolume(sfxVolume / 100);

    const unlock = () => {
      if (playingRef.current && bgm.audio.paused) {
        bgm.play();
      }
    };

    if (playingRef.current) bgm.play();
    const events = ['click', 'touchstart', 'keydown'];
    events.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, unlock));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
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

  const track = BGM_TRACKS[0];

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <div className={styles.pill}>
        <button
          type="button"
          className={`${styles.playToggle} ${playing ? styles.isPlaying : ''}`}
          onClick={togglePlay}
          aria-label={playing ? 'Tạm dừng nhạc nền' : 'Phát nhạc nền'}
          title={playing ? 'Tạm dừng nhạc nền' : 'Phát nhạc nền'}
        >
          <span className={styles.pillLabel}>
            {compact ? (playing ? 'Nhạc' : 'Tắt') : playing ? 'Nhạc: Bật' : 'Nhạc: Tắt'}
          </span>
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
          {compact ? 'Loa' : 'Âm lượng'}
        </button>
      </div>

      {open && (
        <div className={styles.popover} role="dialog" aria-label="Cài đặt âm thanh">
          <div className={styles.trackHeader}>
            <span className={styles.trackTitle}>{track.title}</span>
            <span className={styles.trackArtist}>{track.artist}</span>
          </div>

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
