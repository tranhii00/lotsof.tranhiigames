// Music of Hẻm Lắm Bẫy. It stands in for the usual one while the game is open (see bgm.visit).
import calmUrl from '../assets/alley/hem-khuya.mp3';
import raceUrl from '../assets/alley/chay-hem.mp3';
import { loadVolume } from './volume';

const LOOP = { from: 0.5, seconds: 64 }; // Same numbers as in scripts/make-alley-music.mjs
// How loud the two layers are, while strolling and while running. Measured: together they peak at -1 dBFS and no higher
const STROLL = [1, 0.7];
const BAND = [0, 0.58];

/** False until the first touch: browsers keep a page silent before it. */
const mayPlay = () => navigator.userActivation?.hasBeenActive !== false;

/** Two layers that run in step: strolling while people build, and the band on top while they run. */
class AlleyMusic {
  constructor() {
    this.volume = loadVolume('bgmVolume', 30) / 100;
    this.tension = 0;
  }

  play() {
    if (!mayPlay()) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx({ sampleRate: 32000 }); // As the files are; saves a third of the memory
      } catch {
        this.ctx = new AudioCtx();
      }
      this.out = this.ctx.createGain();
      this.out.gain.value = this.volume;
      this.out.connect(this.ctx.destination);
    }
    this.ctx.resume().catch(() => {});
    if (this.halted) {
      this.halted = false;
      this._mix(0.12);
    }
    this._load();
  }

  pause() {
    // Its clock stands still from here on: a band that is only fading out would come back at full strength next time
    this.halted = true;
    if (this.band) {
      const now = this.ctx.currentTime;
      for (const [{ gain }, level] of [[this.calm, STROLL[0]], [this.band, BAND[0]]]) {
        gain.cancelScheduledValues(0);
        gain.setValueAtTime(level, now);
      }
    }
    this.ctx?.suspend().catch(() => {});
  }

  _mix(seconds) {
    if (!this.band) return;
    const now = this.ctx.currentTime;
    this.calm.gain.setTargetAtTime(STROLL[this.tension], now, seconds);
    this.band.gain.setTargetAtTime(BAND[this.tension], now, seconds);
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  /** 0 = strolling, 1 = running. */
  setTension(level) {
    if (level === this.tension) return;
    this.tension = level;
    if (!this.halted) this._mix(level ? 0.12 : 0.7);
  }

  _load() {
    if (this.loading) return;
    const sound = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return this.ctx.decodeAudioData(await res.arrayBuffer());
    };
    this.loading = Promise.all([sound(calmUrl), sound(raceUrl)])
      .then(([calm, race]) => {
        const at = this.ctx.currentTime + 0.06;
        const start = (buffer, level) => {
          const source = this.ctx.createBufferSource();
          const gain = this.ctx.createGain();
          Object.assign(source, { buffer, loop: true, loopStart: LOOP.from, loopEnd: LOOP.from + LOOP.seconds });
          gain.gain.value = level;
          source.connect(gain);
          gain.connect(this.out);
          source.start(at, LOOP.from);
          return gain;
        };
        const now = this.halted ? 0 : this.tension;
        this.calm = start(calm, STROLL[now]);
        this.band = start(race, BAND[now]);
      })
      .catch(() => {
        this.loading = null; // No network now: the next touch tries again
      });
  }
}

export const alleyMusic = new AlleyMusic();
