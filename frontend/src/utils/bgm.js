import { loadVolume } from './volume';

// Both pieces are composed by scripts/make-music.mjs. The files hold half a second more on each side of the loop,
// because an mp3 never starts or ends exactly where it was cut.
const LOOP = { url: '/nhac-nen.mp3', from: 0.5, seconds: 96 };
const FILM = { url: '/nhac-intro.mp3' };
const DUCKED = 0.3; // How much of the music stays while somebody talks
/** Seconds into the opening film: the title lands and the loop takes over (ARENA + LANDED in introScene.js). */
export const FILM_LANDS = 6.47;

/** False until the first touch: browsers keep a page silent before it, and complain when it tries. */
const mayPlay = () => typeof window !== 'undefined' && navigator.userActivation?.hasBeenActive !== false;

/** Did the person leave the music on? otherwise: the answer where the browser remembers nothing. */
function isWanted(otherwise) {
  try {
    return localStorage.getItem('bgmMuted') !== '1';
  } catch {
    return otherwise;
  }
}

/** The music of the page: one loop for all the games, and its own opening for the film. */
export class Music {
  constructor() {
    this.volume = loadVolume('bgmVolume', 30) / 100;
    this.ducked = false;
    this.on = false; // The person wants music
    this.off = false; // The person has turned it off since the page was opened
    this.mode = 'loop'; // 'loop' | 'film'
    this.landsAt = null; // When the film's title lands, on the clock of ctx; null while its music has not begun
    this.ctx = null;
    this.out = null;
    this.playing = {}; // { loop, film }: what sounds or is about to
    this.files = {};
    this.guest = null;
    this.turn = 0; // Counts up whenever what should be playing changes, so a slow download cannot barge in
  }

  /** A game brings its own music ({ play, pause, setVolume }); null when it closes. */
  visit(guest) {
    clearTimeout(this.leaving);
    // Between two screens of the same game the guest leaves for a moment: not worth a bar of the usual loop
    if (guest) this._seat(guest);
    else this.leaving = setTimeout(() => this._seat(null), 0);
  }

  _seat(guest) {
    if (guest === this.guest) return;
    if (this.guest) this.guest.pause();
    else this.ctx?.suspend().catch(() => {});
    this.guest = guest;
    guest?.setVolume(this._loudness());
    if (isWanted(!this.off)) this.play();
  }

  _loudness() {
    return this.volume * (this.ducked ? DUCKED : 1);
  }

  _applyVolume(seconds) {
    this.guest?.setVolume(this._loudness());
    if (this.out) this.out.gain.setTargetAtTime(this._loudness(), this.ctx.currentTime, seconds);
  }

  /** Steps back while somebody talks (see ducking.js). The volume the person chose stays as it is. */
  duck(on) {
    if (this.ducked === on) return;
    this.ducked = on;
    this._applyVolume(on ? 0.07 : 0.3);
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    this._applyVolume(0.03);
    try {
      localStorage.setItem('bgmVolume', Math.round(this.volume * 100).toString());
    } catch {
      // ignore
    }
  }

  /** Safe to call on every touch: carries on where it was. */
  play() {
    this.on = true;
    this.off = false;
    if (this.guest) {
      this.guest.play();
      return;
    }
    if (!mayPlay()) {
      this._bytes(this.mode === 'loop' ? LOOP : FILM).catch(() => {}); // Ready by the time of the first touch
      return;
    }
    if (!this._wake()) return;
    if (this.mode === 'film') {
      if (this.landsAt === null) this._joinFilm((performance.now() - this.filmBegan) / 1000);
    } else if (!this.playing.loop) this._startLoop(this.ctx.currentTime);
  }

  pause() {
    this.on = false;
    this.off = true;
    this.guest?.pause();
    this.ctx?.suspend().catch(() => {});
  }

  /** Nobody may have touched the page yet: then the film is silent, and its music comes in with the first touch. */
  startFilm() {
    this._stop();
    this.mode = 'film';
    this.landsAt = null;
    this.filmBegan = performance.now();
    if (!this.on) return;
    if (!mayPlay()) this._bytes(FILM).catch(() => {});
    else if (this._wake()) this._joinFilm(0);
  }

  /** passed: how many seconds of the film are over. */
  _joinFilm(passed) {
    const begin = this.ctx.currentTime - passed;
    this.landsAt = begin + FILM_LANDS;
    const turn = this.turn;
    this._sound(FILM)
      .then((buffer) => {
        const late = this.ctx.currentTime - begin;
        if (turn === this.turn && late < FILM_LANDS) this.playing.film = this._source(buffer, 0, late);
      })
      .catch(() => {});
    this._startLoop(this.landsAt);
  }

  /** Seen to the end or skipped: either way the loop goes on from here. */
  endFilm() {
    const { mode } = this;
    this.mode = 'loop';
    if (mode !== 'film' || !this.on) return;
    if (this.landsAt === null) {
      this.play();
      return;
    }
    if (this.ctx.currentTime < this.landsAt) {
      this._stop(0.3);
      this._startLoop(this.ctx.currentTime + 0.12);
    }
  }

  _wake() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      try {
        this.ctx = new AudioCtx({ sampleRate: 24000 }); // Half the memory, no loss for this music
      } catch {
        this.ctx = new AudioCtx();
      }
      this.out = this.ctx.createGain();
      this.out.gain.value = this._loudness();
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return true;
  }

  _bytes(track) {
    const file = (this.files[track.url] ||= {});
    file.bytes ||= fetch(track.url)
      .then((res) => {
        if (!res.ok) throw new Error(`${track.url}: ${res.status}`);
        return res.arrayBuffer();
      })
      .catch((e) => {
        file.bytes = null; // No network now: the next touch tries again
        throw e;
      });
    return file.bytes;
  }

  _sound(track) {
    const file = (this.files[track.url] ||= {});
    file.sound ||= this._bytes(track)
      .then((bytes) => this.ctx.decodeAudioData(bytes))
      .catch((e) => {
        file.sound = null;
        file.bytes = null;
        throw e;
      });
    return file.sound;
  }

  _source(buffer, when, offset, loop) {
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    if (loop) Object.assign(source, { loop: true, loopStart: loop.from, loopEnd: loop.from + loop.seconds });
    source.connect(gain);
    gain.connect(this.out);
    source.start(when, offset);
    return { source, gain };
  }

  /** at: when its first beat belongs. Arriving late it comes in at the right bar. */
  _startLoop(at) {
    const turn = this.turn;
    this.playing.loop = {}; // On its way
    this._sound(LOOP)
      .then((buffer) => {
        if (turn !== this.turn) return;
        const when = Math.max(this.ctx.currentTime, at);
        this.playing.loop = this._source(buffer, when, LOOP.from + ((when - at) % LOOP.seconds), LOOP);
      })
      .catch(() => {
        if (turn === this.turn) this.playing.loop = null;
      });
  }

  _stop(fade = 0.05) {
    this.turn += 1;
    for (const p of Object.values(this.playing)) {
      if (!p?.source) continue;
      p.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
      p.source.stop(this.ctx.currentTime + fade + 0.1);
    }
    this.playing = {};
  }
}

export const bgm = new Music();
