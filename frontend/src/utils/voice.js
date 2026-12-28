// Voice chat of a room. Sound goes straight from device to device; the server only introduces them to each other.
// Two devices meet only while one of them talks and the other one listens.
import { useSyncExternalStore } from 'react';

const ICE_SERVERS = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
const CONNECT_MS = 12_000; // Longer than this without a connection: try once more
const LOST_MS = 5_000; // A short gap heals by itself
const MAX_TRIES = 3;
const LOOK_MS = 140; // How often to look who is talking
const LOUD = 0.018;
const STILL_TALKING_MS = 450;

/** Do these two need a connection? a, b: { mic, ear } or undefined. */
export const linked = (a, b) => Boolean(a && b && ((a.mic && b.ear) || (b.mic && a.ear)));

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
    this.mic = false;
    this.ear = false;
    this.busy = false; // Waiting for the permission
    this.problem = '';
    this.track = null;
    this.peers = new Map(); // id -> { pc, s, tries, status, el, early, timer, born }
    this.loudAt = new Map(); // id -> when somebody was last heard
    this.listeners = new Set();
    this.view = this._view();
  }

  // ── What the page shows ──
  _view() {
    const now = performance.now();
    return {
      supported: this.supported,
      mic: this.mic,
      ear: this.ear,
      busy: this.busy,
      problem: this.problem,
      states: this.states,
      talking: [...this.loudAt].filter(([, at]) => now - at < STILL_TALKING_MS).map(([id]) => id).sort().join(),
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
        this.mic = true;
        this.ear = true; // Whoever talks wants to hear the answer
        this._listenToMe(stream);
      } catch (error) {
        this.problem = micProblem(error);
      }
      this.busy = false;
    } else this._stopMic();
    this._applySound();
    this._announce();
    this._match();
    this._tell();
  }

  setEar(on) {
    this.ear = on;
    this.problem = '';
    this._applySound();
    this._announce();
    this._match();
    this._tell();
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
    for (const p of this.peers.values()) {
      p.sender?.replaceTrack(this.track).catch(() => {});
      if (!p.el) continue;
      p.el.muted = !this.ear;
      if (this.ear) this._play(p.el);
    }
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
    if (this.room && this.online) this.send('state', { mic: this.mic, ear: this.ear });
  }

  // ── The room ──
  /** Called whenever the room changes. room is '' outside; states: { [id]: { mic, ear } }. */
  sync({ room, me, states, online }) {
    if (room !== this.room) {
      this._closeAll();
      if (this.mic) this._stopMic();
      this.problem = '';
      this.room = room;
    }
    const back = online && !this.online;
    this.me = me;
    this.online = online;
    this.states = states || {};
    // The server forgets me when my connection breaks
    const known = this.states[me];
    if (room && online && (this.mic || this.ear) && (back || !known)) this._announce();
    this._match();
    this._tell();
  }

  _match() {
    const mine = { mic: this.mic, ear: this.ear };
    for (const id of [...this.peers.keys()]) if (!this.room || !linked(mine, this.states[id])) this._drop(id);
    if (!this.room || !this.online || !this.states[this.me]) return;
    for (const [id, state] of Object.entries(this.states)) {
      if (id !== this.me && !this.peers.has(id) && linked(mine, state)) this._open(id);
    }
    this._watch();
  }

  // ── One other device ──
  /** The one with the smaller id calls, so the two never call each other at the same time. */
  _open(id, tries = 0) {
    if (this.me > id) {
      // I wait for the call, and ask for it when none comes
      const p = { pc: null, s: 0, tries, status: 'connecting', early: [], born: performance.now() };
      p.timer = setTimeout(() => this._again(id), CONNECT_MS);
      this.peers.set(id, p);
      return;
    }
    const p = this._make(id, Date.now() % 1e9, tries);
    p.sender = p.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    this._try(p, async () => {
      await p.sender.replaceTrack(this.track);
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
      p.el.muted = !this.ear;
      this._play(p.el);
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
    if (p.tries + 1 >= MAX_TRIES) {
      this.peers.set(id, { ...p, pc: null, el: null, sender: null, status: 'blocked', timer: null });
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
    clearTimeout(p.timer);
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
        await line.sender.replaceTrack(this.track);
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
      if (this._view().talking !== this.view.talking) this._tell();
    }, LOOK_MS);
  }
}

export const voice = new VoiceChat();

export const useVoice = () => useSyncExternalStore(voice.subscribe, voice.snapshot);
