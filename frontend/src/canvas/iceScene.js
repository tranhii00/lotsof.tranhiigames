import { ICE_CONFIG } from '../../shared/protocol.js';
import { cellAt, cellIndex } from '../../shared/bombRules.js';
import { ICE, MOVING_FRUITS, ROCK } from '../../shared/iceRules.js';
import { WORLD_H, WORLD_W, buildPuff } from './bombArt';
import { FACING_CAMERA } from './critters';
import {
  BLOCK_H,
  ICE_THEMES,
  MARGIN_TOP,
  MARGIN_X,
  T,
  buildBoard,
  buildIceSprites,
  centerX,
  centerY,
  drawDown,
  drawMob,
  drawScoop,
  findIgloo,
} from './iceArt';

const { COLS, ROWS } = ICE_CONFIG;
const TAU = Math.PI * 2;
const FEET_Y = 17; // Feet sit below the cell center
const LINE_STEP_S = 0.024; // A row of ice grows or breaks one block after another
const GROW_S = 0.16;
const MAX_PARTICLES = 360;
const CONFETTI = ['#22d3ee', '#fb7185', '#fbbf24', '#4ade80', '#c084fc'];

const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Draws the whole board on one canvas. Knows nothing about React or the network. */
export class IceScene {
  constructor(canvas, { reducedMotion = false, lowPower = false } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    if (!this.g) throw new Error('Canvas 2D is not available');
    this.reducedMotion = reducedMotion;
    this.maxDpr = lowPower ? 1.75 : 2;
    this.theme = ICE_THEMES[0];
    this.hot = new Set();
    this.looks = {};
    this.time = 0;
    this.scale = 1;
    this.cssScale = 1;
    this.puffs = {};
    this.tags = {};
    this.flakes = Array.from({ length: lowPower ? 14 : 28 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      s: rand(0.6, 1.4),
      p: Math.random() * TAU,
    }));
    this._clear();
  }

  _clear() {
    this.grid = '';
    this.igloo = null;
    this.delays = new Map(); // cell -> seconds until its ice changes, set by the line it belongs to
    this.growAt = new Map(); // cell -> time its ice starts to grow
    this.breakAt = new Map(); // cell -> time its ice bursts (drawn until then)
    this.fruitAnim = new Map(); // fruit id -> { x, y, fromX, fromY, at, bornAt }
    this.particles = [];
    this.floaters = []; // "+1" and "-2"
    this.anim = {};
    this.cheering = new Set();
    this.shake = 0;
  }

  resize(cssW, cssH) {
    if (!cssW || !cssH) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.scale = this.canvas.width / WORLD_W;
    this.cssScale = cssW / WORLD_W;
    this._buildArt();
  }

  _buildArt() {
    this.background = buildBoard(this.theme, this.scale, this.hot);
    this.sprites = buildIceSprites(this.theme, this.scale);
  }

  /** people: [{ id, avatar, color, role }] */
  resetStage({ theme, hot, grid, people, intro, frozen }) {
    this._clear();
    this.theme = ICE_THEMES[theme % ICE_THEMES.length];
    this.hot = hot;
    this.grid = grid;
    this.igloo = findIgloo(grid);
    this.looks = Object.fromEntries(people.map((p) => [p.id, p]));
    this.frozen = frozen; // Touched people turn to ice (hunt) instead of melting
    this.introAt = intro ? this.time : -10;
    this._buildArt();
  }

  // ── What just happened ─────────────────────────────────────────

  /** Call before the grid changes, so the row grows or breaks from the maker outwards. */
  line({ cells }) {
    cells.forEach(([c, r], i) => this.delays.set(cellIndex(c, r), i * LINE_STEP_S));
  }

  fruit({ c, r }, text, color = '#fff3b0') {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      this._spawn({ kind: 'star', x: centerX(c), y: centerY(r) - 6, vx: Math.cos(a) * 110, vy: Math.sin(a) * 110 - 30, drag: 3.5, life: 0.45, size: 5, color });
    }
    if (text) this.float(c, r, text, color);
  }

  float(x, y, text, color) {
    this.floaters.push({ x: centerX(x), y: centerY(y) - 34, text, color, age: 0 });
  }

  burst(x, y, color) {
    if (!this.reducedMotion) this.shake = 7;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      this._spawn({ kind: 'puff', x: centerX(x), y: centerY(y) - 14, vx: Math.cos(a) * rand(50, 130), vy: Math.sin(a) * rand(40, 110), drag: 3.2, life: rand(0.35, 0.65), size: rand(7, 13), color: i % 3 ? '#e4f7ff' : color });
    }
  }

  cheer(ids) {
    if (ids.every((id) => this.cheering.has(id))) return;
    this.cheering = new Set(ids);
    if (ids.length === 0) return;
    for (let i = 0; i < 80; i++) {
      this._spawn({ kind: 'confetti', x: rand(0, WORLD_W), y: rand(-240, -10), vx: rand(-30, 30), vy: rand(120, 220), rot: Math.random() * TAU, vr: rand(-7, 7), life: rand(2.4, 4), size: rand(6, 11), color: CONFETTI[i % CONFETTI.length] });
    }
  }

  _spawn(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ vx: 0, vy: 0, g: 0, drag: 0, rot: 0, vr: 0, age: 0, ...p });
  }

  _setGrid(grid) {
    if (grid === this.grid) return;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === this.grid[i]) continue;
      const at = this.time + (this.delays.get(i) ?? 0);
      if (grid[i] === ICE) {
        this.breakAt.delete(i);
        this.growAt.set(i, at);
      } else if (this.grid[i] === ICE) {
        this.growAt.delete(i);
        this.breakAt.set(i, at);
      }
    }
    this.delays.clear();
    this.grid = grid;
  }

  _shatter(i) {
    const c = i % COLS;
    const r = Math.floor(i / COLS);
    const [face, , light] = this.theme.ice;
    for (let k = 0; k < 8; k++) {
      this._spawn({ kind: 'shard', x: centerX(c) + rand(-20, 20), y: centerY(r) + rand(-24, 8), vx: rand(-150, 150), vy: rand(-240, -50), g: 700, rot: Math.random() * TAU, vr: rand(-12, 12), life: rand(0.35, 0.6), size: rand(7, 15), color: k % 2 ? light : face });
    }
  }

  /** Where to put a player's name tag, in CSS pixels, or null when hidden. */
  getTagPosition(id) {
    return this.tags[id] || null;
  }

  // ── Frame ──────────────────────────────────────────────────────

  /** view: { players, mobs, grid, fruits, myId, live, serverNow, catchAt, hunt } */
  update(dt, view) {
    if (!this.background) return; // No size yet, so there is nothing to draw on
    this.time += dt;
    this.shake *= Math.exp(-9 * dt);
    if (view.grid) this._setGrid(view.grid);
    for (const [i, at] of this.breakAt) {
      if (this.time < at) continue;
      this.breakAt.delete(i);
      this._shatter(i);
    }
    this._stepParticles(dt);

    const { g, scale } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const ox = this.shake > 0.3 ? rand(-1, 1) * this.shake * scale : 0;
    const oy = this.shake > 0.3 ? rand(-1, 1) * this.shake * scale : 0;
    g.drawImage(this.background, 0, 0);
    if (ox || oy) g.drawImage(this.background, ox, oy);
    g.setTransform(scale, 0, 0, scale, ox, oy);
    this.tags = {};
    this._drawRollLanes(view);

    const byRow = Array.from({ length: ROWS }, () => []);
    const put = (y, draw) => byRow[Math.max(0, Math.min(ROWS - 1, Math.round(y)))].push({ y, draw });
    this._placeFruits(view.fruits, put);
    for (const m of view.mobs) put(m.y + (m.kind === 'bat' ? 0.45 : 0), () => this._drawMob(m));
    for (const [id, p] of Object.entries(view.players)) if (this.looks[id]) put(p.y, () => this._drawPlayer(id, p, view, dt));
    for (let r = 0; r < ROWS; r++) {
      this._drawBlocks(r);
      byRow[r].sort((a, b) => a.y - b.y).forEach((e) => e.draw());
    }
    this._drawParticles();
    this._drawFloaters(dt);
    this._drawSnow(dt);
  }

  _drawSprite({ canvas, w, h }, x, y) {
    this.g.drawImage(canvas, x, y, w, h);
  }

  _drawBlocks(r) {
    const { g, sprites } = this;
    if (this.igloo && this.igloo[1] === r - 1) {
      this._drawSprite(sprites.igloo, MARGIN_X + this.igloo[0] * T - 10, MARGIN_TOP + (r - 1) * T - 60);
    }
    for (let c = 0; c < COLS; c++) {
      const i = cellIndex(c, r);
      const cell = cellAt(this.grid, c, r);
      if (cell === ROCK && this.grid) {
        const { rocks, rockPad } = sprites;
        this._drawSprite(rocks[(c * 3 + r) % rocks.length], MARGIN_X + c * T - rockPad, MARGIN_TOP + r * T - BLOCK_H - rockPad);
        continue;
      }
      if (cell !== ICE && !this.breakAt.has(i)) continue;
      const born = this.growAt.get(i);
      const intro = clamp01((this.time - this.introAt - 0.2 - (c + r) * 0.03) / 0.25);
      const grow = Math.min(intro, born === undefined ? 1 : clamp01((this.time - born) / GROW_S));
      if (born !== undefined && grow >= 1) this.growAt.delete(i);
      if (grow <= 0) continue;
      const pad = sprites.pad;
      if (grow >= 1) {
        this._drawSprite(sprites.ice, MARGIN_X + c * T - pad, MARGIN_TOP + r * T - BLOCK_H - pad);
        // A glint wanders over the ice now and then
        const sweep = (this.time * 0.55 + (c * 5 + r * 3) * 0.11) % 4;
        if (sweep < 0.4) {
          g.globalAlpha = Math.sin((sweep / 0.4) * Math.PI) * 0.7;
          g.fillStyle = '#fff';
          g.beginPath();
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * TAU;
            const rr = k % 2 ? 2 : 8;
            g.lineTo(MARGIN_X + c * T + 44 + Math.cos(a) * rr, MARGIN_TOP + r * T - 3 + Math.sin(a) * rr);
          }
          g.fill();
          g.globalAlpha = 1;
        }
        continue;
      }
      const k = 1 + 2.7 * (grow - 1) ** 3 + 1.7 * (grow - 1) ** 2; // Overshoot
      g.save();
      g.translate(centerX(c), MARGIN_TOP + (r + 1) * T);
      g.scale(0.7 + 0.3 * k, k);
      this._drawSprite(sprites.ice, -T / 2 - pad, -T - BLOCK_H - pad);
      g.restore();
    }
  }

  _placeFruits(fruits, put) {
    const alive = new Set();
    for (const [id, kind, c, r] of fruits) {
      alive.add(id);
      let a = this.fruitAnim.get(id);
      if (!a) {
        a = { c, r, fromC: c, fromR: r, at: -9, bornAt: this.time + (this.fruitAnim.size % 12) * 0.03 };
        this.fruitAnim.set(id, a);
      }
      if (a.c !== c || a.r !== r) {
        if (kind === 'cherry') {
          this.burst2(a.c, a.r);
          Object.assign(a, { fromC: c, fromR: r, bornAt: this.time });
        } else Object.assign(a, { fromC: a.c, fromR: a.r, at: this.time });
        a.c = c;
        a.r = r;
      }
      put(r - 0.3, () => this._drawFruit(kind, a));
    }
    for (const id of this.fruitAnim.keys()) if (!alive.has(id)) this.fruitAnim.delete(id);
  }

  burst2(c, r) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      this._spawn({ kind: 'star', x: centerX(c), y: centerY(r), vx: Math.cos(a) * 80, vy: Math.sin(a) * 80, drag: 3, life: 0.4, size: 4, color: '#ffb3c4' });
    }
  }

  _drawFruit(kind, a) {
    const { g } = this;
    const pop = clamp01((this.time - a.bornAt) / 0.22);
    if (pop <= 0) return;
    const k = clamp01((this.time - a.at) / 0.24);
    const x = centerX(a.fromC + (a.c - a.fromC) * k);
    const ground = centerY(a.fromR + (a.r - a.fromR) * k) + 3;
    const inIce = cellAt(this.grid, a.c, a.r) === ICE && !this.growAt.has(cellIndex(a.c, a.r)) && this.time - this.introAt > 1.2;
    const alive = MOVING_FRUITS.includes(kind) && kind !== 'cherry';
    const bob = inIce ? 0 : alive ? Math.abs(Math.sin(this.time * 6 + a.c)) * 3 : Math.sin(this.time * 3 + a.c + a.r) * 1.8;
    const hop = Math.sin(k * Math.PI) * 15;
    g.fillStyle = this.theme.shade;
    g.beginPath();
    g.ellipse(x, ground + 15, 14, 4.6, 0, 0, TAU);
    g.fill();
    g.save();
    g.translate(x, ground - 3 - bob - hop);
    const size = (0.4 + 0.6 * pop) * 1.1;
    g.scale(size, size);
    this._drawSprite(this.sprites.fruits[kind], -24, -25);
    g.restore();
    if (inIce) {
      // The block was drawn before the fruit: lay a thin sheet of ice over it again
      g.globalAlpha = 0.42;
      g.fillStyle = this.theme.ice[0];
      g.fillRect(centerX(a.c) - 22, centerY(a.r) - 28, 44, 44);
      g.globalAlpha = 1;
    }
  }

  /** A curled-up hedgehog is about to come down this lane. */
  _drawRollLanes({ mobs }) {
    const { g } = this;
    const steps = [null, [0, -1], [1, 0], [0, 1], [-1, 0]];
    for (const m of mobs) {
      if (m.state !== 'wind' || !m.d) continue;
      const [dx, dy] = steps[m.d];
      g.fillStyle = `rgba(239, 68, 68, ${0.2 + 0.14 * Math.sin(this.time * 24)})`;
      let c = Math.round(m.x) + dx;
      let r = Math.round(m.y) + dy;
      while (cellAt(this.grid, c, r) === '.') {
        g.fillRect(MARGIN_X + c * T + 4, MARGIN_TOP + r * T + 4, T - 8, T - 8);
        c += dx;
        r += dy;
      }
    }
  }

  _drawMob(m) {
    const { g } = this;
    const a = (this.anim[`m${m.id}`] ??= { x: m.x, y: m.y, still: 0 });
    a.still = Math.hypot(m.x - a.x, m.y - a.y) > 0.001 ? 0 : a.still + 1;
    a.x = m.x;
    a.y = m.y;
    const x = centerX(m.x);
    const y = centerY(m.y) + FEET_Y;
    const flying = m.kind === 'bat' && m.state !== 'rest';
    g.fillStyle = this.theme.shade;
    g.beginPath();
    g.ellipse(x, y - 1, flying ? 14 : 19, flying ? 5 : 7, 0, 0, TAU);
    g.fill();
    g.save();
    g.translate(x, y);
    drawMob(g, m.kind, { d: m.d, moving: a.still < 6, t: this.time + m.id * 1.7, state: m.state });
    g.restore();
  }

  _drawPlayer(id, p, view, dt) {
    const { g } = this;
    const look = this.looks[id];
    const a = (this.anim[id] ??= { walk: 0, blinkAt: rand(1, 4), x: p.x, y: p.y });
    const moved = Math.hypot(p.x - a.x, p.y - a.y);
    a.x = p.x;
    a.y = p.y;
    if (p.moving) a.walk += Math.min(0.6, moved * 8.5 || dt * 12);
    if (this.time > a.blinkAt + 0.13) a.blinkAt = this.time + rand(1.6, 4.5);
    const idx = Object.keys(this.looks).indexOf(id);
    const fall = clamp01((this.time - this.introAt - 0.5 - idx * 0.12) / 0.4);
    if (fall <= 0) return;
    const isMe = id === view.myId;
    const cheer = this.cheering.has(id);
    const hop = cheer ? Math.abs(Math.sin(this.time * 7 + idx)) * 20 : 0;
    const drop = (1 - fall * fall) * 260;
    const x = centerX(p.x);
    const y = centerY(p.y) + FEET_Y;
    const k = this.cssScale;

    g.fillStyle = this.theme.shade;
    g.beginPath();
    g.ellipse(x, y - 1, 18 - hop * 0.2, 7 - hop * 0.08, 0, 0, TAU);
    g.fill();
    g.strokeStyle = look.color;
    g.globalAlpha = isMe ? 0.95 : 0.55;
    g.lineWidth = isMe ? 3.4 : 2.4;
    g.beginPath();
    g.ellipse(x, y - 1, 22, 8.5, 0, 0, TAU);
    g.stroke();
    g.globalAlpha = 1;

    if (p.down) {
      g.save();
      g.translate(x, y);
      drawDown(g, look.avatar, look.color, { frozen: this.frozen, t: this.time + idx });
      g.restore();
      if (p.thawMs > 0) this._drawThawRing(x, y - 84, p.thawMs, look.color);
      this.tags[id] = { x: x * k, y: (y - (p.thawMs > 0 ? 101 : this.frozen ? 68 : 44)) * k, feetY: (y + 9) * k };
      return;
    }

    const scared =
      !cheer &&
      p.role !== 'catch' &&
      (view.mobs.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < 1.9) ||
        Object.values(view.players).some((o) => o.role === 'catch' && Math.hypot(o.x - p.x, o.y - p.y) < 2.2));
    g.save();
    if (p.safeMs > 0) g.globalAlpha = 0.5 + 0.38 * Math.sin(this.time * 24);
    g.translate(x, y - drop - hop);
    const breathe = p.moving ? 0 : Math.sin(this.time * 3 + idx) * 0.018;
    g.scale(1 - breathe, 1 + breathe);
    drawScoop(g, look.avatar, look.color, {
      face: cheer ? FACING_CAMERA : p.face,
      walk: a.walk,
      moving: p.moving && !cheer,
      blink: this.time > a.blinkAt,
      scared,
      cheer,
      hunter: p.role === 'catch',
    });
    g.restore();

    if (isMe && !view.live && fall >= 1 && !cheer) {
      const ay = y - 90 + Math.sin(this.time * 7) * 5;
      g.fillStyle = look.color;
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(x - 13, ay - 14);
      g.lineTo(x + 13, ay - 14);
      g.lineTo(x, ay + 4);
      g.closePath();
      g.stroke();
      g.fill();
    }
    if (fall >= 1) this.tags[id] = { x: x * k, y: (y - 66 - hop) * k, feetY: (y + 9) * k };
  }

  /** How long until this person thaws alone. */
  _drawThawRing(x, y, ms, color) {
    const { g } = this;
    g.fillStyle = 'rgba(8, 11, 20, 0.72)';
    g.beginPath();
    g.arc(x, y, 14, 0, TAU);
    g.fill();
    g.font = "900 17px 'Be Vietnam Pro', sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(String(Math.ceil(ms / 1000)), x, y + 1);
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.stroke();
  }

  // ── Particles and weather ──────────────────────────────────────

  _stepParticles(dt) {
    for (const p of this.particles) {
      p.age += dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  }

  _drawParticles() {
    const { g } = this;
    for (const p of this.particles) {
      const k = p.age / p.life;
      g.globalAlpha = p.kind === 'puff' ? 0.6 * (1 - k) : Math.min(1, (1 - k) * 2);
      g.fillStyle = p.color;
      if (p.kind === 'puff') {
        const { canvas } = (this.puffs[p.color] ??= buildPuff(p.color));
        const size = p.size * 1.6 * (0.7 + k);
        g.drawImage(canvas, p.x - size, p.y - size, size * 2, size * 2);
      } else if (p.kind === 'star') {
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + p.age * 5;
          const rr = (i % 2 ? 0.4 : 1.25) * p.size * (1 - k * 0.5);
          g.lineTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
        }
        g.fill();
      } else {
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        if (p.kind === 'confetti') {
          g.scale(1, Math.cos(p.age * 9));
          g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        } else {
          g.beginPath();
          g.moveTo(-p.size / 2, p.size / 3);
          g.lineTo(0, -p.size / 2);
          g.lineTo(p.size / 2, p.size / 4);
          g.closePath();
          g.fill();
        }
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }

  _drawFloaters(dt) {
    const { g } = this;
    for (const f of this.floaters) f.age += dt;
    this.floaters = this.floaters.filter((f) => f.age < 0.9);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = "900 26px 'Be Vietnam Pro', sans-serif";
    g.lineWidth = 6;
    g.lineJoin = 'round';
    for (const f of this.floaters) {
      const y = f.y - 34 * (1 - (1 - f.age / 0.9) ** 2);
      g.globalAlpha = clamp01((0.9 - f.age) / 0.3);
      g.strokeStyle = 'rgba(20, 16, 44, 0.85)';
      g.strokeText(f.text, f.x, y);
      g.fillStyle = f.color;
      g.fillText(f.text, f.x, y);
    }
    g.globalAlpha = 1;
  }

  _drawSnow(dt) {
    if (this.reducedMotion) return;
    const { g } = this;
    g.fillStyle = '#fff';
    g.globalAlpha = 0.7;
    for (const f of this.flakes) {
      f.p += dt;
      f.x += Math.sin(f.p) * 14 * dt;
      f.y += 34 * f.s * dt;
      if (f.y > WORLD_H + 8) f.y = -8;
      g.beginPath();
      g.arc(f.x, f.y, 2.3 * f.s, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }
}
