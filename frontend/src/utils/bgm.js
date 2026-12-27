import { loadVolume } from './volume';

export const BGM_TRACKS = [
  {
    title: 'Where We Started',
    artist: 'Lost Sky ft. Jex',
    url: '/bgm.mp3',
  },
];

class BGMController {
  constructor() {
    this.audio = new Audio();
    this.audio.loop = true;
    this.audio.volume = loadVolume('bgmVolume', 30) / 100;
    this.trackIndex = 0;
  }

  setVolume(vol) {
    this.audio.volume = Math.max(0, Math.min(1, vol));
    try {
      localStorage.setItem('bgmVolume', Math.round(this.audio.volume * 100).toString());
    } catch {
      // ignore
    }
  }

  loadTrack(index) {
    if (index < 0 || index >= BGM_TRACKS.length) return;
    this.trackIndex = index;
    const wasPlaying = !this.audio.paused;
    this.audio.src = BGM_TRACKS[index].url;
    if (wasPlaying) this.audio.play().catch(() => {});
  }

  /** Fetches the music (9 MB) on the first call only, and carries on where it was after that. */
  play() {
    if (!this.audio.src) this.loadTrack(this.trackIndex);
    return this.audio.play().catch(() => {});
  }

  pause() {
    this.audio.pause();
  }

  isPlaying() {
    return !this.audio.paused;
  }
}

export const bgm = new BGMController();
