import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENA, CUES, FILM_END, LANDED } from '../src/canvas/introScene';
import { FILM_LANDS, Music } from '../src/utils/bgm';
import { sfx } from '../src/utils/sfx';

const root = path.resolve(import.meta.dirname, '..');
const sleep = () => new Promise((r) => setTimeout(r, 0));

/** A sound card that writes down what it was asked to play. */
class FakeContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 10;
    this.started = [];
    FakeContext.last = this;
  }

  createGain() {
    return { gain: { value: 1, setTargetAtTime() {} }, connect() {} };
  }

  createBufferSource() {
    const s = { connect() {}, stop: () => { s.stopped = true; }, start: (when, offset) => { Object.assign(s, { when, offset }); this.started.push(s); } };
    return s;
  }

  async decodeAudioData(bytes) {
    return bytes.name;
  }

  async resume() {
    this.state = 'running';
  }

  async suspend() {
    this.state = 'suspended';
  }
}

let touched;
beforeEach(() => {
  touched = true;
  vi.stubGlobal('window', { AudioContext: FakeContext });
  vi.stubGlobal('navigator', { userActivation: { get hasBeenActive() { return touched; } } });
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, arrayBuffer: async () => ({ name: url }) })));
  FakeContext.last = null;
});
afterEach(() => vi.unstubAllGlobals());

const sounding = () => FakeContext.last.started.filter((s) => !s.stopped);

describe('Background music', () => {
  it('makes no sound before the first touch, and one loop after many of them', async () => {
    touched = false;
    const music = new Music();
    music.play();
    await sleep();
    expect(FakeContext.last).toBeNull();
    touched = true;
    for (let i = 0; i < 4; i++) music.play();
    await sleep();
    expect(sounding()).toHaveLength(1);
    expect(sounding()[0]).toMatchObject({ loop: true, loopStart: 0.5, loopEnd: 96.5 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when it is switched off, also through the film', async () => {
    const music = new Music();
    music.startFilm();
    music.endFilm();
    await sleep();
    expect(FakeContext.last).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('tries again after a failed download', async () => {
    fetch.mockRejectedValueOnce(new Error('offline'));
    const music = new Music();
    music.play();
    await sleep();
    await sleep();
    expect(FakeContext.last.started).toHaveLength(0);
    music.play();
    await sleep();
    expect(sounding()).toHaveLength(1);
  });
});

describe('Music a game brings along', () => {
  const makeGuest = () => ({ play: vi.fn(), pause: vi.fn(), setVolume: vi.fn() });

  it('takes over at once and gives the loop back when the game closes', async () => {
    const music = new Music();
    const guest = makeGuest();
    music.play();
    await sleep();
    music.visit(guest);
    expect(guest.play).toHaveBeenCalledTimes(1);
    expect(FakeContext.last.state).toBe('suspended');
    music.visit(null);
    await sleep();
    expect(guest.pause).toHaveBeenCalledTimes(1);
    expect(FakeContext.last.state).toBe('running');
  });

  it('plays on between two screens of the same game', async () => {
    const music = new Music();
    const guest = makeGuest();
    music.visit(guest);
    music.visit(null);
    music.visit(guest);
    await sleep();
    expect(guest.pause).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled(); // The loop was never needed
  });
});

describe('Music of the film', () => {
  it('plays, and hands over to the loop exactly when the title lands', async () => {
    expect(FILM_LANDS).toBeCloseTo(ARENA + LANDED, 5);
    const music = new Music();
    music.play();
    await sleep();
    music.startFilm();
    music.play();
    await sleep();
    const now = Object.fromEntries(sounding().map((s) => [s.buffer, s]));
    expect(Object.keys(now)).toHaveLength(2);
    expect(now['/nhac-intro.mp3']).toMatchObject({ when: 0, offset: 0 }); // 0: at once
    expect(now['/nhac-nen.mp3']).toMatchObject({ when: 10 + FILM_LANDS, offset: 0.5 });
    FakeContext.last.currentTime = 10 + FILM_END;
    music.endFilm();
    await sleep();
    expect(sounding()).toHaveLength(2);
  });

  it('skipped: the film stops and the loop begins at once', async () => {
    const music = new Music();
    music.play();
    music.startFilm();
    await sleep();
    FakeContext.last.currentTime = 12;
    music.endFilm();
    await sleep();
    expect(sounding()).toHaveLength(1);
    expect(sounding()[0]).toMatchObject({ buffer: '/nhac-nen.mp3', offset: 0.5 });
    expect(sounding()[0].when).toBeLessThan(12.5);
  });

  it('silent until somebody touches the page, then it joins in at the right place', async () => {
    touched = false;
    const music = new Music();
    music.play();
    music.startFilm();
    await sleep();
    expect(FakeContext.last).toBeNull(); // The browser would only complain
    touched = true;
    music.filmBegan -= 3000;
    music.play();
    music.play();
    await sleep();
    const now = Object.fromEntries(sounding().map((s) => [s.buffer, s]));
    expect(sounding()).toHaveLength(2);
    expect(now['/nhac-intro.mp3'].offset).toBeCloseTo(3, 0);
    expect(now['/nhac-nen.mp3'].when).toBeCloseTo(10 + FILM_LANDS - 3, 0);
  });

  it('the touch that skips a silent film starts the loop', async () => {
    touched = false;
    const music = new Music();
    music.play();
    music.startFilm();
    touched = true;
    music.endFilm();
    music.play();
    await sleep();
    expect(sounding().map((s) => s.buffer)).toEqual(['/nhac-nen.mp3']);
  });

  it('knows every sound it asks for', () => {
    const asked = [];
    const probe = new Proxy({}, { get: (_, name) => () => asked.push(name) });
    for (const [at, play] of CUES) {
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(FILM_END);
      play(probe);
    }
    expect(asked.length).toBeGreaterThan(25);
    for (const name of asked) expect(typeof sfx[name], name).toBe('function');
  });
});

describe('Sound files', () => {
  it('are deployed, small, and the old ones are nowhere left', () => {
    const deploy = readFileSync(path.join(root, 'scripts/deploy-all.cjs'), 'utf8');
    const files = readdirSync(path.join(root, 'public')).filter((f) => f.endsWith('.mp3'));
    expect(files.sort()).toEqual(['nhac-intro.mp3', 'nhac-nen.mp3']);
    for (const f of files) {
      expect(deploy).toContain(`'${f}'`);
      expect(statSync(path.join(root, 'public', f)).size).toBeLessThan(1_500_000);
    }
  });
});
