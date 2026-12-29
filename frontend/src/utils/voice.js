// Voice chat of a room. Sound goes straight from device to device; the server only introduces them to each other.
// Two devices meet only while one of them talks and the other one listens. While I talk to my team only, my sound is
// cut here, before it leaves: a device of the other side never receives any of it.
import { useSyncExternalStore } from 'react';
import { CROWD } from '../../shared/protocol.js';
import { meet, reaches } from '../../shared/voiceRules.js';

const ICE_SERVERS = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
const CONNECT_MS = 12_000; // Longer than this without a connection: try once more
const LOST_MS = 5_000; // A short gap heals by itself
const MAX_TRIES = 3;
const LINGER_MS = 4_000; // A silent connection waits this long: whoever switches between team and everybody soon needs it again
const FIRST_ASK_MS = 800; // No call from the other device yet: ask for it...
const ASK_MS = 3_500; // ...and again
const OPEN_ALL_MS = 3_000; // After a team match, before the whole room hears what I say to my team
const LOOK_MS = 140; // How often to look who is talking
const LOUD = 0.018;
const STILL_TALKING_MS = 450;

const HOLD_KEY = 'voiceHold';

function wantsHold() {
  try {
    return localStorage.getItem(HOLD_KEY) === '1';
  } catch {
    return false;
  }
}

/** iPhones ignore the volume of a single sound; there a person can only be muted. */
function canSetVolume() {
  if (typeof Audio === 'undefined') return false;
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
}

function micProblem(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'Trình duyệt đang chặn mic. Bấm biểu tượng ổ khóa cạnh địa chỉ trang để cho phép.';
  if (error?.name === 'NotFoundError') return 'Không tìm thấy mic trên máy này.';
  if (error?.name === 'NotReadableError') return 'Mic đang được ứng dụng khác dùng.';
  return 'Không mở được mic trên máy này.';
}

export class VoiceChat {
  constructor() {
    this.supported = typeof RTCPeerConnection !== 'undefined' && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
    this.send = () => {};
    this.me = '';
    this.online = false;
    this.states = {}; // What the server says about everybody
    this.sides = null; // { [id]: 'A' | 'B' } while there are teams
    this.mic = false;
    this.ear = false;
    this.micTeam = false; // Only my team hears me, as long as there are teams
    this.earTeam = false; // I only hear my team
    this.hold = wantsHold(); // Heard only while the key is down
    this.held = false;
    this.people = {}; // id -> { muted, volume 0..100 }: how loud I want each person
    this.canVolume = canSetVolume();
    this.busy = false; // Waiting for the permission
    this.problem = '';
    this.track = null;
    this.peers = new Map(); // id -> { pc, s, tries, status, el, early, timer, idle, ask, born, sender, sending }
    this.loudAt = new Map(); // id -> when somebody was last heard
    this.listeners = new Set();
    this.view = this._view();
  }

  // ── What the page shows ──
  _view() {
    const now = performance.now();
    const talking = [...this.loudAt].filter(([, at]) => now - at < STILL_TALKING_MS).map(([id]) => id).sort();
    return {
      supported: this.supported,
      mic: this.mic,
      ear: this.ear,
      micTeam: this.micTeam,
      earTeam: this.earTeam,
      sides: this.sides,
      hold: this.hold,
      held: this.held,
      people: this.people,
      canVolume: this.canVolume,
      heard: talking.some((id) => id !== this.me && this._isAudible(id)), // Somebody's voice comes out of my speaker
      busy: this.busy,
      problem: this.problem,
      hand: this._waits(),
      opening: Boolean(this.opening),
      states: this.states,
      talking: talking.join(),
      links: Object.fromEntries([...this.peers].map(([id, p]) => [id, p.status])),
    };
  }

  _tell() {
    this.view = this._view();
    for (const fn of this.listeners) fn();
  }

  subscribe = (fn) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  snapshot = () => this.view;

  // ── My switches ──
  async setMic(on) {
    if (this.busy || on === this.mic) return;
    this.problem = '';
    if (on) {
      this.busy = true;
      this._tell();
      const room = this.room;
      try {
        const stream = await navigator.mediaDevices.getUserMedia(MIC);
        if (!room || this.room !== room) {
          // I left the room while the browser was asking
          stream.getTracks().forEach((t) => t.stop());
          this.busy = false;
          this._tell();
          return;
        }
        this.track = stream.getAudioTracks()[0];
        this.track.onended = () => this.setMic(false); // Unplugged, or taken by a phone call
        this._applyHold();
        this.mic = true;
        this.ear = true; // Whoever talks wants to hear the answer
        this._listenToMe(stream);
      } catch (error) {
        this.problem = micProblem(error);
      }
      this.busy = false;
    } else this._stopMic();
    this._changed();
  }

  setEar(on) {
    this.ear = on;
    this.problem = '';
    this._changed();
  }

  /** to: 'off' | 'team' | 'all' */
  chooseMic(to) {
    if (this.busy) return;
    if (to !== 'off') this.micTeam = to === 'team';
    if (this.mic === (to !== 'off')) this._changed();
    else this.setMic(to !== 'off');
  }

  chooseEar(to) {
    if (to !== 'off') this.earTeam = to === 'team';
    this.setEar(to !== 'off');
  }

  _changed() {
    this._applySound(); // First of all my sound stops where it may no longer go
    this._announce();
    this._match();
    this._tell();
  }

  /** How loud one person is for me: { muted?, volume? }. */
  setPerson(id, change) {
    this.people = { ...this.people, [id]: { muted: false, volume: 100, ...this.people[id], ...change } };
    this._applySound();
    this._tell();
  }

  // ── Hold a key to talk ──
  setHold(on) {
    this.hold = on;
    try {
      localStorage.setItem(HOLD_KEY, on ? '1' : '0');
    } catch {
      // Not remembered, that is all
    }
    this._applyHold();
    this._tell();
  }

  press(down) {
    if (this.held === down) return;
    this.held = down;
    this._applyHold();
    this._tell();
  }

  _applyHold() {
    if (this.track) this.track.enabled = !this.hold || this.held;
  }

  // ── Who hears whom ──
  /** My microphone is open here, but in a big room it is not my turn yet: then nobody gets my sound. */
  _waits() {
    return this.mic && Boolean(this.states[this.me]?.hand);
  }

  /** The match of my team is over. What I was just saying to them must not suddenly reach everybody. */
  _useSides(next) {
    const wait = !next && this.sides && this.mic && this.micTeam && Object.keys(this.sides).length >= CROWD;
    if (wait) {
      this.opening ||= setTimeout(() => {
        this.opening = null;
        this.sides = null;
        this._applySound();
        this._match();
        this._tell();
      }, OPEN_ALL_MS);
      return;
    }
    clearTimeout(this.opening);
    this.opening = null;
    this.sides = next;
  }

  /** The server's list, but with my own switches as they are right now. */
  _all() {
    return { ...this.states, [this.me]: { mic: this.mic && !this._waits(), ear: this.ear, micTeam: this.micTeam, earTeam: this.earTeam } };
  }

  _isAudible(id) {
    return !this.people[id]?.muted && this.people[id]?.volume !== 0 && reaches(this._all(), this.sides, id, this.me);
  }

  /** Gives this person my sound, or silence when they may not hear me. */
  _share(id, p) {
    const track = reaches(this._all(), this.sides, this.me, id) ? this.track : null;
    if (!p.sender || p.sending === track) return Promise.resolve();
    p.sending = track;
    return p.sender.replaceTrack(track).catch(() => {
      if (p.sending === track) p.sending = undefined; // The next change tries again
    });
  }

  _stopMic() {
    this.mic = false;
    if (this.track) {
      this.track.onended = null;
      this.track.stop(); // The browser's recording light goes out
    }
    this.track = null;
    this.meter?.ctx.close().catch(() => {});
    this.meter = null;
    this.loudAt.delete(this.me);
  }

  _applySound() {
    for (const [id, p] of this.peers) {
      this._share(id, p);
      this._setLoudness(id, p);
    }
  }

  _setLoudness(id, p) {
    if (!p.el) return;
    p.el.muted = !this._isAudible(id);
    p.el.volume = (this.people[id]?.volume ?? 100) / 100;
    if (!p.el.muted && p.el.paused) this._play(p.el);
  }

  /** Right after F5 a page may not make a sound yet: then the next touch or key starts it. */
  _play(el) {
    el.play().catch(() => {
      const again = () => {
        for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, again);
        if (el.srcObject) el.play().catch(() => {});
      };
      for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, again);
    });
  }

  _announce() {
    if (this.room && this.online) this.send('state', { mic: this.mic, ear: this.ear, micTeam: this.micTeam, earTeam: this.earTeam });
  }

  // ── The room ──
  /** Called whenever the room changes. room is '' outside; states and sides: see shared/voiceRules.js. */
  sync({ room, me, states, sides, online }) {
    if (room !== this.room) {
      this._closeAll();
      if (this.mic) this._stopMic();
      this.problem = '';
      this.room = room;
      this.micTeam = false;
      this.earTeam = false;
      this.people = {};
      this.sides = null;
    }
    const back = online && !this.online;
    this.me = me;
    this.online = online;
    this.states = states || {};
    this._useSides(sides || null);
    this._applySound();
    // The server forgets me when my connection breaks
    const known = this.states[me];
    if (room && online && (this.mic || this.ear) && (back || !known)) this._announce();
    this._match();
    this._tell();
  }

  _match() {
    for (const [id, p] of [...this.peers]) {
      if (this.room && this._wanted(id)) {
        if (!p.idle) continue;
        clearTimeout(p.idle);
        p.idle = null;
        // Half made: the server passed nothing on while the two did not need each other, so begin anew
        if (p.status === 'connecting') this._drop(id);
      } else if (!this.room || !(this.mic || this.ear) || !this.states[id]) this._drop(id);
      else p.idle ||= setTimeout(() => this._forget(id, p), LINGER_MS); // Already silent, see _share and _setLoudness
    }
    if (!this.room || !this.online || !this.states[this.me]) return;
    for (const id of Object.keys(this.states)) if (id !== this.me && !this.peers.has(id) && this._wanted(id)) this._open(id);
    this._watch();
  }

  _wanted(id) {
    return meet(this._all(), this.sides, this.me, id);
  }

  _forget(id, p) {
    if (this.peers.get(id) !== p) return;
    this._drop(id);
    this._tell();
  }

  // ── One other device ──
  /** The one with the smaller id calls, so the two never call each other at the same time. */
  _open(id, tries = 0) {
    if (this.me > id) {
      // I wait for the call, and ask for it when none comes
      const p = { pc: null, s: 0, tries, status: 'connecting', early: [], born: performance.now() };
      p.timer = setTimeout(() => this._again(id), CONNECT_MS);
      const ask = (ms) => {
        p.ask = setTimeout(() => {
          this.send('signal', { to: id, data: { k: 'again', s: 0 } }); // Ignored over there while a fresh call is on its way
          ask(ASK_MS);
        }, ms);
      };
      ask(FIRST_ASK_MS);
      this.peers.set(id, p);
      return;
    }
    const p = this._make(id, Date.now() % 1e9, tries);
    p.sender = p.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    this._try(p, async () => {
      await this._share(id, p);
      await p.pc.setLocalDescription(await p.pc.createOffer());
      this.send('signal', { to: id, data: { k: 'offer', s: p.s, sdp: p.pc.localDescription.sdp } });
    });
  }

  _make(id, s, tries) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const p = { pc, s, tries, status: 'connecting', early: [], born: performance.now(), sender: null, el: null };
    this.peers.set(id, p);
    p.timer = setTimeout(() => this._again(id), CONNECT_MS);
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate || this.peers.get(id) !== p) return;
      const { candidate: text, sdpMid, sdpMLineIndex } = candidate;
      this.send('signal', { to: id, data: { k: 'ice', s: p.s, c: { candidate: text, sdpMid, sdpMLineIndex } } });
    };
    pc.ontrack = ({ track }) => {
      p.el = new Audio();
      p.el.srcObject = new MediaStream([track]);
      this._setLoudness(id, p);
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== p) return;
      const state = pc.connectionState;
      clearTimeout(p.timer);
      if (state === 'connected') Object.assign(p, { status: 'on', tries: 0 });
      else if (state === 'failed') this._again(id);
      else p.timer = setTimeout(() => this._again(id), state === 'disconnected' ? LOST_MS : CONNECT_MS);
      this._tell();
    };
    return p;
  }

  /** The connection may be closed and replaced at any moment while the browser still works on it. */
  async _try(p, work) {
    try {
      await work();
    } catch {
      // The timer of this connection starts the next attempt
    }
    void p;
  }

  _again(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this._drop(id);
    if (!this._wanted(id)) {
      this._tell();
      return;
    }
    if (p.tries + 1 >= MAX_TRIES) {
      this.peers.set(id, { ...p, pc: null, el: null, sender: null, status: 'blocked', timer: null, idle: null, ask: null });
      this._tell();
      return;
    }
    this._open(id, p.tries + 1);
    if (this.me > id) this.send('signal', { to: id, data: { k: 'again', s: p.s } });
    this._tell();
  }

  /** After "could not connect": start over. */
  retry() {
    for (const [id, p] of [...this.peers]) {
      if (p.status !== 'blocked') continue;
      this._drop(id);
      this._open(id);
      if (this.me > id) this.send('signal', { to: id, data: { k: 'again', s: 0 } });
    }
    this._tell();
  }

  _drop(id) {
    const p = this.peers.get(id);
    if (!p) return;
    for (const timer of [p.timer, p.idle, p.ask]) clearTimeout(timer);
    this.peers.delete(id);
    this.loudAt.delete(id);
    if (p.el) {
      p.el.pause();
      p.el.srcObject = null;
    }
    p.pc?.close();
  }

  _closeAll() {
    for (const id of [...this.peers.keys()]) this._drop(id);
    this.loudAt.clear();
  }

  /** Something the other device sent me. */
  signal({ from, data }) {
    if (!this.supported || !this.room || !(this.mic || this.ear)) return;
    let p = this.peers.get(from);
    if (data.k === 'again') {
      if (this.me > from || (p?.pc && performance.now() - p.born < 3000)) return;
      this._drop(from);
      this._open(from, p?.status === 'blocked' ? 0 : p?.tries || 0);
      return;
    }
    if (data.k === 'offer') {
      const [early, tries] = [p?.s === data.s || !p?.pc ? p?.early || [] : [], p?.tries || 0];
      this._drop(from);
      p = this._make(from, data.s, tries);
      p.early = early.filter((e) => e.s === data.s);
      const mine = p;
      this._try(mine, async () => {
        await mine.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        const line = mine.pc.getTransceivers()[0];
        line.direction = 'sendrecv';
        mine.sender = line.sender;
        await this._share(from, mine);
        await mine.pc.setLocalDescription(await mine.pc.createAnswer());
        this.send('signal', { to: from, data: { k: 'answer', s: mine.s, sdp: mine.pc.localDescription.sdp } });
        await this._useEarly(mine);
      });
      return;
    }
    if (!p) return;
    if (data.k === 'ice') {
      if (p.pc?.remoteDescription && p.s === data.s) p.pc.addIceCandidate(data.c).catch(() => {});
      else p.early.push(data);
      return;
    }
    if (data.k === 'answer' && p.s === data.s && p.pc) {
      const mine = p;
      this._try(mine, async () => {
        await mine.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        await this._useEarly(mine);
      });
    }
  }

  async _useEarly(p) {
    for (const e of p.early.splice(0)) if (e.s === p.s) await p.pc.addIceCandidate(e.c).catch(() => {});
  }

  // ── Who is talking ──
  _listenToMe(stream) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const ear = ctx.createAnalyser();
      ear.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(ear);
      this.meter = { ctx, ear, data: new Float32Array(ear.fftSize) };
    } catch {
      this.meter = null; // Talking still works, only the light stays dark
    }
  }

  _level(id, p) {
    if (id === this.me) {
      if (!this.meter) return 0;
      this.meter.ear.getFloatTimeDomainData(this.meter.data);
      return Math.sqrt(this.meter.data.reduce((sum, v) => sum + v * v, 0) / this.meter.data.length);
    }
    const receiver = p.pc?.getReceivers?.()[0];
    return receiver?.getSynchronizationSources?.()[0]?.audioLevel || 0;
  }

  _watch() {
    if (this.watching || !(this.mic || this.peers.size)) return;
    this.watching = setInterval(() => {
      if (!this.mic && !this.peers.size) {
        clearInterval(this.watching);
        this.watching = null;
      }
      const now = performance.now();
      if (this.mic && this._level(this.me) > LOUD) this.loudAt.set(this.me, now);
      for (const [id, p] of this.peers) if (p.pc && this._level(id, p) > LOUD) this.loudAt.set(id, now);
      const seen = this._view();
      if (seen.talking !== this.view.talking || seen.heard !== this.view.heard) this._tell();
    }, LOOK_MS);
  }
}

export const voice = new VoiceChat();

/** Whose open microphone is meant for me: what I hear, or would hear with my speaker on. */
export function speakersFor({ states, sides, ear, earTeam }, me) {
  const all = { ...states, [me]: { ear: true, earTeam: ear && earTeam } };
  return Object.keys(states).filter((id) => id !== me && reaches(all, sides, id, me));
}

export const useVoice = () => useSyncExternalStore(voice.subscribe, voice.snapshot);
