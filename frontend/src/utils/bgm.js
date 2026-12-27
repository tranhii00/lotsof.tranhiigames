import { loadVolume } from './volume';

export const BGM_TRACKS = [
  {
    title: 'Where We Started',
    artist: 'Lost Sky ft. Jex',
    url: '/bgm.mp3',
  },
];

/** Did the person leave the music on? */
function localWants() {
  try {
    return localStorage.getItem('bgmMuted') !== '1';
  } catch {
    return true;
  }
}

class BGMController {
  constructor() {
    this.audio = new Audio();
    this.audio.loop = true;
    this.audio.volume = loadVolume('bgmVolume', 30) / 100;
    this.trackIndex = 0;
    this.guest = null;
  }

  /** A game brings its own music ({ title, artist, play, pause, setVolume }); null when it closes. */
  visit(guest) {
    clearTimeout(this.leaving);
    // Between two screens of the same game the guest leaves for a moment; that must not start the usual track (9 MB)
    if (!guest) this.leaving = setTimeout(() => this._seat(null), 0);
    else this._seat(guest);
  }

  _seat(guest) {
    if (guest === this.guest) return;
    const wanted = localWants();
    (this.guest || this.audio).pause();
    this.guest = guest;
    guest?.setVolume(this.audio.volume);
    if (wanted) this.play();
  }

  setVolume(vol) {
    this.audio.volume = Math.max(0, Math.min(1, vol));
    this.guest?.setVolume(this.audio.volume);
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
    if (this.guest) return this.guest.play();
    if (!this.audio.src) this.loadTrack(this.trackIndex);
    return this.audio.play().catch(() => {});
  }

  pause() {
    this.guest?.pause();
    this.audio.pause();
  }

  isPlaying() {
    return !this.audio.paused;
  }
}

export const bgm = new BGMController();
