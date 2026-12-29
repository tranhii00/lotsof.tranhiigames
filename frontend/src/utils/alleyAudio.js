// Music of Hẻm Lắm Bẫy. It stands in for the usual one while the game is open (see bgm.visit).
import calmUrl from '../assets/alley/hem-khuya.mp3';
import raceUrl from '../assets/alley/chay-hem.mp3';
import { loadVolume } from './volume';

const LOOP = { from: 0.5, seconds: 64 }; // Same numbers as in scripts/make-alley-music.mjs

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
    this._load();
  }

  pause() {
    this.ctx?.suspend().catch(() => {});
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  /** 0 = strolling, 1 = running. */
  setTension(level) {
    if (level === this.tension) return;
    this.tension = level;
    if (this.band) this.band.gain.setTargetAtTime(level * 0.85, this.ctx.currentTime, level ? 0.12 : 0.7);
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
        start(calm, 1);
        this.band = start(race, this.tension * 0.85);
      })
      .catch(() => {
        this.loading = null; // No network now: the next touch tries again
      });
  }
}

export const alleyMusic = new AlleyMusic();
