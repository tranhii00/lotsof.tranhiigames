import {
  COLS, FAN_REACH, ITEMS, MOP, ROWS, SPLASH, WAVE, aimOf, airAt, covers, doorAt, doorsShut, gunLoads, gushAt, heatOf, isCalm, mopEnds, sinceSplash, sizeOf, slippersAt, splashAt, waveAt,
} from '../../shared/alleyRules.js';
import { potNow } from '../../shared/alleyRun.js';
import { DOWN, LEFT, RIGHT } from '../../shared/bombRules.js';
import { drawItem, drawJet, drawMopArms, drawPot, drawSlipper, drawVan, paintAlley } from './alleyArt';
import { drawCritter } from './critters';
import marketUrl from '../assets/alley/cho-dem.webp';
import siteUrl from '../assets/alley/cong-truong.webp';
import roofsUrl from '../assets/alley/mai-ton.webp';

/** { [level id]: picture of what is far away } */
export const FAR = { 'mai-ton': roofsUrl, 'cho-dem': marketUrl, 'cong-truong': siteUrl };

export const ALLEY_RATIO = COLS / ROWS;
const BODY = 1.3 / 66; // The animals are about 66 units tall in their own drawing
const MAX_BITS = 160;

/** Paints a match of "Hẻm Lắm Bẫy". It only looks at the match and never changes it. */
export class AlleyScene {
  /** onSmash: a pot has hit the ground */
  constructor(canvas, { lowPower = false, reducedMotion = false, onSmash = null } = {}) {
    this.onSmash = onSmash;
    this.pots = {}; // { [piece id]: state in the last picture }
    this.shouts = []; // What ghosts say
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.lowPower = lowPower;
    this.reducedMotion = reducedMotion;
    this.clock = 0;
    this.shake = 0;
    this.bits = []; // Dust, crumbs, shards
    this.looks = {}; // { [runner id]: { walk, squash, x, y } }, only for the picture
    this.springs = {}; // { [piece id]: how far it is pressed down }
    this.vanAway = 0;
  }

  resize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.unit = this.canvas.width / COLS;
    this.back = null;
  }

  _backdrop(level) {
    if (this.back && this.backLevel === level) return this.back;
    if (this.farLevel !== level) {
      this.farLevel = level;
      this.far = null;
      const picture = new Image();
      picture.onload = () => {
        if (this.farLevel !== level) return;
        this.far = picture;
        this.back = null; // Painted again, now with the picture
      };
      picture.src = FAR[level.id];
    }
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.scale(this.unit, this.unit);
    paintAlley(g, level, this.far);
    this.back = c;
    this.backLevel = level;
    return c;
  }

  _puff(n, x, y, { color = 'rgba(255,255,255,0.7)', speed = 3, up = 1, size = 0.14, life = 0.45, weight = 0 } = {}) {
    const count = this.lowPower || this.reducedMotion ? Math.ceil(n / 2) : n;
    for (let i = 0; i < count && this.bits.length < MAX_BITS; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - up, life, max: life, size: size * (0.6 + Math.random() * 0.7), color, weight });
    }
  }

  /** Something happened in the match. Jumping and landing of the others is seen in _runner: nobody reports it. */
  play(e, match) {
    if (e.k === 'phase' && e.phase === 'ready') {
      this.looks = {};
      this.vanAway = 0;
    } else if (e.k === 'phase' && e.phase === 'pick') this.vanAway = 0;
    else if (e.k === 'jump') {
      this._puff(4, e.x, e.y, { speed: 2, up: 0.2 });
    } else if (e.k === 'wall') {
      this._puff(5, e.x, e.y - 0.4, { speed: 2.4, up: 0.2 });
    } else if (e.k === 'land') {
      this._puff(5, e.x, e.y, { speed: 2.4, up: 0.3 });
    } else if (e.k === 'spring' || e.k === 'bounce') {
      const piece = match.pieces.find((p) => p.item === 'mattress' && covers(p, Math.floor(e.x), Math.round(e.y)));
      if (piece) this.springs[piece.id] = 1;
      this._puff(7, e.x, e.y, { color: 'rgba(255, 180, 205, 0.9)', speed: 4 });
    } else if (e.k === 'splash') this._puff(2, e.x, e.y - 0.5, { color: 'rgba(170, 235, 250, 0.9)', speed: 4, up: 1.5, weight: 12 });
    else if (e.k === 'hole') this._puff(9, e.x, e.y - 0.5, { color: 'rgba(120, 240, 225, 0.85)', speed: 5 });
    else if (e.k === 'boo') this.shouts.push({ id: e.id, life: 0.9 });
    else if (e.k === 'push') this._puff(3, e.x, e.y - 0.5, { color: 'rgba(170, 225, 255, 0.8)', speed: 3 });
    else if (e.k === 'dead') {
      this.shake = this.reducedMotion ? 0 : 0.22;
      if (e.item !== 'fall') this._puff(16, e.x, e.y - 0.5, { color: '#ffd76a', speed: 7, life: 0.6, weight: 14 });
    } else if (e.k === 'home') {
      this._puff(20, e.x, e.y - 0.8, { color: '#ffe08a', speed: 5, up: 2.5, life: 0.8, weight: 8 });
    } else if (['place', 'remove', 'cleared', 'gift'].includes(e.k)) {
      const { w, h } = sizeOf(e.piece.item, e.piece.rot);
      this._puff(12, e.piece.x + w / 2, e.piece.y + h / 2, { speed: 4 });
    }
  }

  /**
   * colors: { [player id]: color }. seats: who plays on this device. ghost: { item, x, y, rot, ok, color } while something is being placed.
   * blend: 0..1 between the last two steps.
   */
  draw(match, dt, { colors, seats = [], ghost = null, blend = 1 }) {
    const { g, unit } = this;
    if (!unit) return;
    this.clock += dt;
    this.shake = Math.max(0, this.shake - dt);
    const moving = match.phase === 'run' || match.phase === 'score' || match.phase === 'ready' || match.phase === 'over';
    const t = moving ? match.time : this.clock; // While building, things show what they are going to do
    const still = this.reducedMotion;
    const shut = doorsShut(match.world, t);

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this._backdrop(match.level), 0, 0);
    const jolt = this.shake * unit * 0.5;
    g.setTransform(unit, 0, 0, unit, (Math.random() - 0.5) * jolt, (Math.random() - 0.5) * jolt);
    g.lineJoin = 'round';
    g.lineCap = 'round';

    if (match.phase === 'place') this._ground(match);

    const { goal } = match.level;
    if (match.phase === 'run' && match.time >= match.runSeconds) this.vanAway += dt * 7;
    drawVan(g, goal.x + this.vanAway, goal.y, still ? 0.3 : this.clock);

    // Wind first, behind everything
    for (const p of match.pieces) if (p.item === 'fan') this._wind(match, p, shut);

    for (const wave of match.world.waves) this._wave(wave, wave.reach[shut ? 1 : 0], waveAt(t), t);
    if (match.phase === 'place' || match.phase === 'ready') this._pairs(match);
    match.pieces.forEach((p, i) => this._piece(match, p, i, t, moving, colors));
    this._water(match, t);
    if (ghost) this._ghost(ghost, match);

    for (const gun of match.world.slippers) {
      for (const [x, y] of slippersAt(gun, t)) drawSlipper(g, x, y, Math.atan2(gun.dy, gun.dx) + (still ? 0 : Math.sin(this.clock * 14) * 0.25));
    }
    for (const r of match.runners) {
      const p = match.player(r.id);
      if (p && !(p.out && r.state === 'dead')) this._runner(match, r, p, colors, seats, dt, blend);
    }
    if (moving) match.world.pots.forEach((pot, k) => this._pot(match, pot, k, t * 60, colors));

    this.shouts = this.shouts.filter((s) => (s.life -= dt) > 0);
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    for (const b of this.bits) {
      b.vy += b.weight * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      g.globalAlpha = Math.min(1, (b.life / b.max) * 1.4);
      g.fillStyle = b.color;
      g.beginPath();
      g.arc(b.x, b.y, b.size, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  /** The grid, and where nothing may stand. */
  _ground(match) {
    const { g } = this;
    g.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    g.lineWidth = 0.03;
    g.beginPath();
    for (let x = 1; x < COLS; x++) {
      g.moveTo(x, 1);
      g.lineTo(x, ROWS);
    }
    for (let y = 1; y < ROWS; y++) {
      g.moveTo(0, y);
      g.lineTo(COLS, y);
    }
    g.stroke();
    for (const [x, y, w, h] of match.level.calm) {
      g.fillStyle = 'rgba(255, 215, 106, 0.13)';
      g.fillRect(x, y, w, h);
      g.setLineDash([0.25, 0.2]);
      g.strokeStyle = 'rgba(255, 215, 106, 0.6)';
      g.lineWidth = 0.05;
      g.strokeRect(x + 0.03, y + 0.03, w - 0.06, h - 0.06);
      g.setLineDash([]);
    }
  }

  _wind(match, p, shut) {
    const { g } = this;
    const { world } = match;
    const [dx, dy] = aimOf(p);
    let n = 0;
    while (n < FAN_REACH) {
      const x = p.x + dx * (n + 1);
      const y = p.y + dy * (n + 1);
      if (!airAt(world.cells, x, y, dy, shut) || isCalm(match.level, x, y)) break;
      n++;
    }
    if (!n) return;
    g.lineWidth = 0.06;
    for (let i = 0; i < 6; i++) {
      const k = this.reducedMotion ? (i + 0.5) / 6 : (this.clock * 1.5 + i * 0.37) % 1;
      const far = 0.6 + k * n;
      const off = ((i * 0.29) % 0.8) - 0.4;
      const x = p.x + 0.5 + dx * far - dy * off;
      const y = p.y + 0.5 + dy * far + dx * off;
      g.strokeStyle = `rgba(200, 235, 255, ${0.55 * Math.sin(k * Math.PI)})`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + dx * 0.55, y + dy * 0.55);
      g.stroke();
    }
  }

  /** Where the loudspeaker is going to blow, and the blast itself. */
  _wave(wave, reach, state, t) {
    if (state === 'idle') return;
    const { g } = this;
    g.save();
    g.translate(wave.x, wave.y);
    g.rotate(Math.atan2(wave.dy, wave.dx));
    g.lineWidth = state === 'blow' ? 0.14 : 0.06;
    g.strokeStyle = state === 'blow' ? 'rgba(150, 225, 255, 0.95)' : 'rgba(150, 225, 255, 0.45)';
    for (let k = 1; k <= reach; k++) {
      const shift = state === 'blow' && !this.reducedMotion ? (t * 9) % 1 : 0.4;
      g.beginPath();
      g.arc(k + shift - 0.9, 0, 0.8, -0.75, 0.75);
      g.stroke();
    }
    g.restore();
  }

  /** Which manhole leads where. */
  _pairs(match) {
    match.world.mates.forEach((mate, i) => {
      if (mate >= i) this._thread(match.pieces[i], match.pieces[mate]);
    });
  }

  _thread(a, b) {
    const { g } = this;
    g.setLineDash([0.12, 0.28]);
    g.lineDashOffset = this.reducedMotion ? 0 : -this.clock * 0.9;
    g.strokeStyle = 'rgba(160, 240, 230, 0.6)';
    g.lineWidth = 0.09;
    g.beginPath();
    g.moveTo(a.x + 0.5, a.y + 0.5);
    g.lineTo(b.x + 0.5, b.y + 0.5);
    g.stroke();
    g.setLineDash([]);
    g.lineDashOffset = 0;
  }

  /** Whose trap this is: coins come from it. */
  _dot(x, y, color) {
    if (!color) return;
    const { g } = this;
    g.beginPath();
    g.arc(x, y, 0.13, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 0.05;
    g.stroke();
  }

  /** Water from the buckets, and steam where it meets a hot grill. */
  _water(match, t) {
    const { g } = this;
    const { buckets } = match.world;
    if (!buckets.length) return;
    const since = sinceSplash(t);
    const { steams, shut } = gushAt(match.world, t);
    if (splashAt(t) === 'flow') for (const bucket of buckets) drawJet(g, { ...bucket, reach: bucket.reach[shut ? 1 : 0] }, since / SPLASH.flow);
    if (since > SPLASH.steam) return;
    const k = since / SPLASH.steam;
    for (const s of steams) {
      for (let i = 0; i < 7; i++) {
        const up = ((i * 0.37 + (this.reducedMotion ? 0 : t * 1.3)) % 1) * SPLASH.up;
        g.fillStyle = `rgba(240, 248, 255, ${0.5 * (1 - k) * (1 - up / SPLASH.up)})`;
        g.beginPath();
        g.arc(s.x0 + 0.25 + ((i * 0.61) % 1) * 1.5, s.y - up, 0.24 + up * 0.13, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  _piece(match, p, i, t, moving, colors) {
    const { g } = this;
    if (p.item === 'pot' && moving) return; // Hangs, shakes or falls: _pot
    g.save();
    g.translate(p.x, p.y);
    const squash = this.springs[p.id] || 0;
    if (squash) this.springs[p.id] = squash > 0.03 ? squash * 0.86 : 0;
    const mop = p.item === 'mop' ? match.world.mops.find((m) => match.pieces[m.i] === p) : null;
    const ends = mop && mopEnds(mop, t);
    drawItem(g, p.item, {
      rot: p.rot, t: this.reducedMotion ? 0 : this.clock, heat: p.item === 'grill' ? heatOf(match.world, i, t) : undefined, squash, ends, door: doorAt(t), wave: waveAt(t), loads: gunLoads(t), splash: splashAt(t), second: Boolean(p.pair && p.pair !== p.id),
    });
    if (ITEMS[p.item].kind === 'trap' && !ends) this._dot(0.14, 0.86, colors[p.by]);
    g.restore();
    if (ends) {
      drawMopArms(g, mop.x, mop.y, ends);
      g.save();
      g.translate(p.x, p.y);
      drawItem(g, 'mop', { ends });
      g.setLineDash([0.2, 0.22]);
      g.strokeStyle = 'rgba(255, 150, 140, 0.4)';
      g.lineWidth = 0.05;
      g.beginPath();
      g.arc(0.5, 0.5, MOP.reach + MOP.size, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      this._dot(0.14, 0.86, colors[p.by]);
      g.restore();
    }
  }

  _pot(match, pot, k, tick, colors) {
    const { g } = this;
    const now = potNow(match.run, k, tick);
    const { id, by } = match.pieces[pot.i];
    if (now.state === 'gone' && this.pots[id] === 'fall' && pot.floor < ROWS) {
      this._puff(12, pot.x, pot.floor - 0.2, { color: '#c8643c', speed: 5, up: 3, life: 0.6, weight: 20 });
      this.onSmash?.();
    }
    this.pots[id] = now.state;
    if (now.state === 'shake') {
      // Where it is going to land
      g.fillStyle = 'rgba(255, 90, 76, 0.4)';
      g.beginPath();
      g.ellipse(pot.x, Math.min(pot.floor, ROWS - 0.18), 0.5, 0.13, 0, 0, Math.PI * 2);
      g.fill();
    }
    if (now.state === 'gone') {
      if (now.t < 1.9) return;
      g.globalAlpha = Math.min(1, (now.t - 1.9) / 0.7); // A new one is being hung up
    }
    const y0 = pot.y - 0.9;
    if (now.state !== 'fall') {
      g.strokeStyle = '#cbb58f';
      g.lineWidth = 0.05;
      g.beginPath();
      g.moveTo(pot.x - 0.32, y0 + 0.36);
      g.lineTo(pot.x, y0);
      g.lineTo(pot.x + 0.32, y0 + 0.36);
      g.stroke();
    }
    drawPot(g, pot.x, now.y, now.state === 'shake' ? Math.sin(now.t * 60) * 0.16 : 0);
    this._dot(pot.x - 0.36, now.y - 0.04, colors[by]);
    g.globalAlpha = 1;
  }

  _ghost(ghost, match) {
    const { g } = this;
    if (ghost.item === 'hammer') {
      const target = match.pieces.find((p) => covers(p, ghost.x, ghost.y));
      if (target) {
        const { w, h } = sizeOf(target.item, target.rot);
        g.strokeStyle = '#ff6b5e';
        g.lineWidth = 0.12;
        g.strokeRect(target.x - 0.06, target.y - 0.06, w + 0.12, h + 0.12);
      }
      g.save();
      g.translate(ghost.x, ghost.y);
      drawItem(g, 'hammer');
      g.restore();
      return;
    }
    const { w, h } = sizeOf(ghost.item, ghost.rot);
    const half = match.half[ghost.id];
    const first = ghost.item === 'hole' && half ? match.pieces.find((p) => p === half || p.id === half) : null;
    if (first) this._thread(first, ghost);
    this._reach(ghost, match);
    g.save();
    g.translate(ghost.x, ghost.y);
    g.globalAlpha = 0.85;
    drawItem(g, ghost.item, { rot: ghost.rot, t: this.clock, second: Boolean(half) });
    g.globalAlpha = 1;
    g.fillStyle = ghost.ok ? 'rgba(74, 222, 128, 0.24)' : 'rgba(255, 82, 82, 0.4)';
    g.strokeStyle = ghost.ok ? '#6ef0a0' : '#ff6b5e';
    g.lineWidth = 0.09;
    g.fillRect(0, 0, w, h);
    g.strokeRect(0, 0, w, h);
    if (ghost.item === 'mop') {
      // How far it reaches
      g.setLineDash([0.22, 0.18]);
      g.beginPath();
      g.arc(0.5, 0.5, MOP.reach + MOP.size, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    g.restore();
  }

  /** The tiles a thing blows, shoots or splashes at, while it is being placed. */
  _reach(ghost, match) {
    const most = { fan: FAN_REACH, speaker: WAVE.reach, bucket: SPLASH.reach, slipper: COLS, hole: 1 }[ghost.item];
    if (!most) return;
    const { g } = this;
    const [dx, dy] = aimOf(ghost);
    g.fillStyle = 'rgba(255, 225, 120, 0.85)';
    for (let n = 1; n <= most; n++) {
      const x = ghost.x + dx * n;
      const y = ghost.y + dy * n;
      if (!airAt(match.world.cells, x, y, dy, false) || isCalm(match.level, x, y)) break;
      g.globalAlpha = 0.9 - (n / (most + 1)) * 0.6;
      const c = [x + 0.5, y + 0.5];
      g.beginPath();
      g.moveTo(c[0] + dx * 0.22, c[1] + dy * 0.22);
      g.lineTo(c[0] - dx * 0.12 - dy * 0.2, c[1] - dy * 0.12 - dx * 0.2);
      g.lineTo(c[0] - dx * 0.12 + dy * 0.2, c[1] - dy * 0.12 + dx * 0.2);
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1;
  }

  /** Somebody who is out: pale, floating, with a tail instead of legs. */
  _spirit(r, p, colors, x, y) {
    const { g } = this;
    const bob = this.reducedMotion ? 0 : Math.sin(this.clock * 4 + p.id.length) * 0.08;
    g.save();
    g.globalAlpha = 0.55;
    g.translate(x, y + bob);
    g.fillStyle = '#dff3ff';
    g.beginPath();
    g.moveTo(-0.34, -0.35);
    for (let i = 0; i <= 6; i++) g.lineTo(-0.34 + i * 0.113 - r.vx * 0.012 * (i % 2), i % 2 ? 0.12 : -0.05);
    g.lineTo(0.34, -0.35);
    g.closePath();
    g.fill();
    g.translate(0, -0.12);
    g.scale(BODY, BODY);
    drawCritter(g, p.avatar, colors[p.id], { face: r.face < 0 ? LEFT : RIGHT, walk: 0, moving: false, cheer: r.held });
    g.restore();
    const shout = this.shouts.find((s) => s.id === r.id);
    if (!shout) return;
    g.save();
    g.translate(x + 0.5, y - 1.5 - (0.9 - shout.life) * 0.6);
    g.globalAlpha = Math.min(1, shout.life * 3);
    g.font = "900 0.75px 'Be Vietnam Pro', sans-serif";
    g.textAlign = 'center';
    g.lineWidth = 0.16;
    g.strokeStyle = '#1b1533';
    g.strokeText('Hù!', 0, 0);
    g.fillStyle = '#ffffff';
    g.fillText('Hù!', 0, 0);
    g.restore();
  }

  _runner(match, r, p, colors, seats, dt, blend) {
    const { g } = this;
    const look = (this.looks[r.id] ||= { walk: 0, squash: 0, blink: Math.random() * 4 });
    look.squash *= Math.pow(0.0009, dt);
    look.blink -= dt;
    if (look.blink < -0.12) look.blink = 2 + Math.random() * 3;
    let x = r.px === undefined ? r.x : r.px + (r.x - r.px) * blend;
    let y = r.py === undefined ? r.y : r.py + (r.y - r.py) * blend;
    x += r.ox || 0; // What is left of a correction from the server
    y += r.oy || 0;
    let spin = 0;
    const dead = r.state === 'dead';
    if (r.ghost) {
      this._spirit(r, p, colors, x, y);
      return;
    }
    if (!dead) look.out = 0;
    // Pressed flat on landing, stretched on taking off
    if (match.phase === 'run' && look.air !== undefined && look.air !== !r.ground) look.squash = r.ground ? 0.24 : r.vy < -20 ? -0.34 : r.vy < -5 ? -0.24 : 0;
    look.air = !r.ground;
    if (dead) {
      // Tumbles out of the picture
      look.out = (look.out || 0) + dt;
      if (r.y > ROWS) return;
      x = r.x - r.face * look.out * 2.2;
      y = r.y - 9 * look.out + 17 * look.out * look.out;
      spin = -r.face * look.out * 9;
    }
    const running = r.state === 'run' && r.ground && Math.abs(r.vx) > 0.6;
    if (running) look.walk += Math.abs(r.vx) * dt * 2.7;
    const air = r.state === 'run' && !r.ground;
    const home = r.state === 'home';
    const lane = home ? (r.place - 2.4) * 0.42 : 0; // Side by side at the van

    g.save();
    g.translate(x + lane, y);
    if (spin) {
      g.translate(0, -0.5);
      g.rotate(spin);
      g.translate(0, 0.5);
    }
    const stretch = air ? Math.max(-0.12, Math.min(0.12, -Math.abs(r.vy) * 0.008)) : 0;
    const s = look.squash + stretch;
    g.scale(BODY * (1 + s * 0.7), BODY * (1 - s));
    drawCritter(g, p.avatar, colors[p.id], {
      face: home || match.phase === 'ready' ? DOWN : r.face < 0 ? LEFT : RIGHT,
      walk: air ? (r.vy < 0 ? 1.1 : -0.9) : look.walk,
      moving: running || air,
      blink: look.blink < 0,
      scared: dead || (air && r.vy > 14),
      cheer: home || r.zip >= 0 || (air && r.vy > 6),
    });
    g.restore();

    if (r.state === 'run') {
      // Whose animal this is
      g.fillStyle = colors[p.id];
      g.strokeStyle = '#1b1533';
      g.lineWidth = 0.06;
      const ty = y - 1.5 + Math.sin(this.clock * 5) * 0.04;
      g.beginPath();
      g.moveTo(x - 0.19, ty - 0.2);
      g.lineTo(x + 0.19, ty - 0.2);
      g.lineTo(x, ty + 0.06);
      g.closePath();
      g.stroke();
      g.fill();
      if (seats.includes(p.id)) {
        g.beginPath();
        g.arc(x, ty - 0.4, 0.1, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
}
