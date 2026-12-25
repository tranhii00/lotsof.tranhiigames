import { BOMB_CONFIG } from '../../shared/protocol.js';
import { CRATE, DIRS, PILLAR, STONE, buildStonePlan, cellAt, cellIndex } from '../../shared/bombRules.js';
import {
  BLOCK_H,
  MARGIN_TOP,
  MARGIN_X,
  T,
  THEMES,
  WORLD_H,
  WORLD_W,
  buildBackground,
  buildPuff,
  buildSprites,
  centerX,
  centerY,
} from './bombArt';
import { FACING_CAMERA, drawCritter } from './critters';

const { COLS, ROWS } = BOMB_CONFIG;
const TAU = Math.PI * 2;
const FLAME_S = 0.5; // Slightly longer than the deadly part, so what still looks hot is already safe
const CORPSE_S = 1.7;
const STONE_FALL_MS = 260;
const FEET_Y = 17; // Feet sit below the cell center
const MAX_PARTICLES = 420;
const CONFETTI = ['#22d3ee', '#fb7185', '#fbbf24', '#4ade80', '#c084fc'];

const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Draws the whole arena on one canvas. Knows nothing about React or the network. */
export class BombScene {
  constructor(canvas, { reducedMotion = false, lowPower = false } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    if (!this.g) throw new Error('Canvas 2D is not available');
    this.reducedMotion = reducedMotion;
    this.maxDpr = lowPower ? 1.75 : 2;
    this.theme = THEMES[0];
    this.grid = '';
    this.items = [];
    this.looks = {};
    this.time = 0;
    this.scale = 1;
    this.cssScale = 1;
    this.tags = {};
    this.puffs = {}; // color -> soft blob sprite
    this._clearEffects();
    this.ambient = Array.from({ length: lowPower ? 16 : 30 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      s: rand(0.6, 1.4),
      p: Math.random() * TAU,
    }));
  }

  _clearEffects() {
    this.blasts = [];
    this.particles = [];
    this.scorches = [];
    this.corpses = [];
    this.flying = []; // Loot on its way from a fallen player to its new cell
    this.itemPop = new Map(); // cell -> time it appeared
    this.shake = 0;
    this.flash = 0;
    this.winnerId = null;
    this.anim = {}; // Per player walking state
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
    this.background = buildBackground(this.theme, this.scale);
    this.sprites = buildSprites(this.theme, this.scale);
  }

  /** players: [{ id, avatarId, color }] */
  resetRound({ layout, grid, items, players, intro }) {
    this._clearEffects();
    this.theme = THEMES[layout % THEMES.length];
    this.grid = grid;
    this.items = items;
    this.stonePlan = grid ? buildStonePlan(grid) : [];
    this.looks = Object.fromEntries(players.map((p) => [p.id, p]));
    this.introAt = intro ? this.time : -10;
    this._buildArt();
  }

  /** Returns how many stones just landed. */
  setMap(grid, items) {
    let landed = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === STONE && this.grid[i] !== STONE) {
        landed++;
        this._stoneDust(i % COLS, Math.floor(i / COLS));
      }
    }
    const known = new Set(this.items.map(([c, r]) => cellIndex(c, r)));
    for (const [c, r] of items) {
      const idx = cellIndex(c, r);
      if (!known.has(idx) && !this.itemPop.has(idx)) this.itemPop.set(idx, this.time);
    }
    const now = new Set(items.map(([c, r]) => cellIndex(c, r)));
    for (const idx of this.itemPop.keys()) if (!now.has(idx)) this.itemPop.delete(idx);
    this.grid = grid;
    this.items = items;
    if (landed > 0) this._addShake(4);
    return landed;
  }

  // ── Effects ────────────────────────────────────────────────────

  _addShake(amount) {
    if (!this.reducedMotion) this.shake = Math.min(16, Math.max(this.shake, amount));
  }

  _spawn(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ vx: 0, vy: 0, g: 0, drag: 0, rot: 0, vr: 0, age: 0, ...p });
  }

  _stoneDust(c, r) {
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * TAU;
      this._spawn({
        kind: 'smoke',
        x: centerX(c) + Math.cos(a) * 24,
        y: centerY(r) + 20 + Math.sin(a) * 8,
        vx: Math.cos(a) * 60,
        vy: Math.sin(a) * 20 - 14,
        drag: 3,
        life: rand(0.35, 0.6),
        size: rand(6, 11),
        color: '#b8b0c8',
      });
    }
  }

  explode({ c, r, arms, broken }) {
    this.blasts.push({ c, r, arms, age: 0, seed: Math.random() * 100 });
    this._addShake(5 + Math.max(...arms) * 0.9);
    this.flash = Math.max(this.flash, 0.16);
    this.scorches.push({ c, r, arms, age: 0 });
    if (this.scorches.length > 14) this.scorches.shift();

    const cells = [[c, r]];
    arms.forEach((n, i) => {
      for (let k = 1; k <= n; k++) cells.push([c + DIRS[i + 1].x * k, r + DIRS[i + 1].y * k]);
    });
    for (const [cc, rr] of cells) {
      for (let i = 0; i < 3; i++) {
        this._spawn({
          kind: 'ember',
          x: centerX(cc) + rand(-18, 18),
          y: centerY(rr) + rand(-14, 14),
          vx: rand(-70, 70),
          vy: rand(-190, -40),
          g: 260,
          life: rand(0.35, 0.8),
          size: rand(2, 4.5),
          color: Math.random() < 0.5 ? '#ffd35c' : '#ff8a3c',
        });
      }
      this._spawn({
        kind: 'smoke',
        x: centerX(cc) + rand(-8, 8),
        y: centerY(rr),
        vy: rand(-50, -22),
        drag: 1,
        age: -0.22,
        life: rand(0.5, 0.85),
        size: rand(10, 16),
        color: '#5b5566',
      });
    }
    for (const [cc, rr] of broken) this._breakCrate(cc, rr);
  }

  _breakCrate(c, r) {
    const [face, dark, light] = this.theme.crate;
    for (let i = 0; i < 11; i++) {
      this._spawn({
        kind: 'plank',
        x: centerX(c) + rand(-20, 20),
        y: centerY(r) + rand(-20, 10),
        vx: rand(-170, 170),
        vy: rand(-280, -70),
        g: 720,
        rot: Math.random() * TAU,
        vr: rand(-14, 14),
        life: rand(0.45, 0.75),
        size: rand(7, 15),
        color: [face, dark, light][i % 3],
      });
    }
  }

  pickup(playerId, kind, c, r, color) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      this._spawn({
        kind: 'star',
        x: centerX(c),
        y: centerY(r) - 6,
        vx: Math.cos(a) * 120,
        vy: Math.sin(a) * 120 - 30,
        drag: 3.5,
        life: 0.5,
        size: 5,
        color,
      });
    }
    const a = this.anim[playerId];
    if (a) a.glow = 1;
  }

  shieldBreak(x, y) {
    this._addShake(4);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      this._spawn({
        kind: 'plank',
        x: centerX(x) + Math.cos(a) * 26,
        y: centerY(y) - 10 + Math.sin(a) * 26,
        vx: Math.cos(a) * 170,
        vy: Math.sin(a) * 170,
        drag: 3,
        rot: a,
        vr: rand(-8, 8),
        life: 0.55,
        size: rand(5, 10),
        color: i % 2 ? '#e9d5ff' : '#c084fc',
      });
    }
  }

  die({ playerId, x, y, cause, drops = [] }) {
    const look = this.looks[playerId];
    if (!look) return;
    this.corpses.push({ look, x, y, cause, age: 0, popped: false });
    this._addShake(9);
    for (const [c, r, kind] of drops) {
      this.flying.push({ kind, fromX: centerX(x), fromY: centerY(y), c, r, age: 0 });
    }
  }

  celebrate(winnerId) {
    if (this.winnerId === winnerId) return;
    this.winnerId = winnerId;
    if (!this.looks[winnerId]) return;
    for (let i = 0; i < 90; i++) {
      this._spawn({
        kind: 'confetti',
        x: rand(0, WORLD_W),
        y: rand(-260, -10),
        vx: rand(-30, 30),
        vy: rand(110, 210),
        rot: Math.random() * TAU,
        vr: rand(-7, 7),
        life: rand(2.6, 4.4),
        size: rand(6, 11),
        color: CONFETTI[i % CONFETTI.length],
      });
    }
  }

  /** Where to put a player's name tag, in CSS pixels, or null when hidden. */
  getTagPosition(id) {
    return this.tags[id] || null;
  }

  // ── Frame ──────────────────────────────────────────────────────

  /** view: { players, bombs, myId, live, suddenAt, serverNow } */
  update(dt, view) {
    this.time += dt;
    this.shake *= Math.exp(-9 * dt);
    this.flash = Math.max(0, this.flash - dt);
    for (const list of [this.blasts, this.scorches, this.corpses, this.flying]) for (const e of list) e.age += dt;
    this.blasts = this.blasts.filter((b) => b.age < FLAME_S);
    this.scorches = this.scorches.filter((s) => s.age < 7);
    this.corpses = this.corpses.filter((c) => c.age < CORPSE_S);
    this.flying = this.flying.filter((f) => f.age < 0.55);
    this._stepParticles(dt);

    const { g, scale } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const ox = this.shake > 0.3 ? rand(-1, 1) * this.shake * scale : 0;
    const oy = this.shake > 0.3 ? rand(-1, 1) * this.shake * scale : 0;
    g.drawImage(this.background, 0, 0);
    if (ox || oy) g.drawImage(this.background, ox, oy);
    g.setTransform(scale, 0, 0, scale, ox, oy);

    this.tags = {};
    this._drawScorches();
    this._drawStoneWarnings(view);

    const byRow = Array.from({ length: ROWS }, () => []);
    const put = (y, draw) => byRow[Math.max(0, Math.min(ROWS - 1, Math.round(y)))].push({ y, draw });
    for (const bomb of view.bombs) put(bomb.y - 0.05, () => this._drawBomb(bomb));
    for (const corpse of this.corpses) put(corpse.y, () => this._drawCorpse(corpse));
    for (const [id, p] of Object.entries(view.players)) {
      if (p.alive && this.looks[id]) put(p.y, () => this._drawPlayer(id, p, view, dt));
    }
    const flyingTo = new Set(this.flying.map((f) => cellIndex(f.c, f.r)));

    for (let r = 0; r < ROWS; r++) {
      this._drawItems(r, flyingTo);
      this._drawBlocks(r);
      for (const blast of this.blasts) this._drawBlast(blast, r);
      byRow[r].sort((a, b) => a.y - b.y).forEach((e) => e.draw());
    }

    this._drawFlyingLoot();
    this._drawFallingStones(view);
    this._drawParticles();
    this._drawAmbient(dt);
    this._drawLight(view);
  }

  _stepParticles(dt) {
    for (const p of this.particles) {
      p.age += dt;
      if (p.age < 0) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  }

  _drawSprite({ canvas, w, h }, x, y) {
    this.g.drawImage(canvas, x, y, w, h);
  }

  _drawBlocks(r) {
    const { pad, crate, pillars, stone } = this.sprites;
    // Crates pop up one diagonal after another at the start of a round
    const since = this.time - this.introAt;
    for (let c = 0; c < COLS; c++) {
      const cell = cellAt(this.grid, c, r);
      if (!this.grid || (cell !== CRATE && cell !== PILLAR && cell !== STONE)) continue;
      const img = cell === CRATE ? crate : cell === STONE ? stone : pillars[(c * 3 + r) % pillars.length];
      const x = MARGIN_X + c * T - pad;
      const y = MARGIN_TOP + r * T - BLOCK_H - pad;
      const grow = cell === CRATE ? clamp01((since - 0.25 - (c + r) * 0.035) / 0.28) : 1;
      if (grow >= 1) {
        this._drawSprite(img, x, y);
      } else if (grow > 0) {
        const k = 1 + 2.7 * (grow - 1) ** 3 + 1.7 * (grow - 1) ** 2; // Overshoot
        this.g.save();
        this.g.translate(centerX(c), MARGIN_TOP + (r + 1) * T);
        this.g.scale(k, k);
        this._drawSprite(img, -T / 2 - pad, -T - BLOCK_H - pad);
        this.g.restore();
      }
    }
  }

  _drawItems(row, flyingTo) {
    const { g } = this;
    for (const [c, r, kind] of this.items) {
      const idx = cellIndex(c, r);
      if (r !== row || flyingTo.has(idx)) continue;
      const pop = clamp01((this.time - (this.itemPop.get(idx) ?? -9)) / 0.25);
      const bob = Math.sin(this.time * 3.6 + c + r) * 2.6;
      const x = centerX(c);
      const y = centerY(r) + 2;
      g.fillStyle = this.theme.shade;
      g.beginPath();
      g.ellipse(x, y + 20, 19 - bob * 0.6, 5.5, 0, 0, TAU);
      g.fill();
      g.save();
      g.translate(x, y - 5 + bob);
      g.scale(0.4 + 0.6 * pop, 0.4 + 0.6 * pop);
      this._drawSprite(this.sprites.items[kind], -30, -30);
      // A glint sweeps over the tile now and then
      const sweep = (this.time * 0.7 + (c * 5 + r * 3) * 0.13) % 2.2;
      if (sweep < 0.5) {
        g.beginPath();
        g.rect(-21, -22, 42, 40);
        g.clip();
        g.fillStyle = 'rgba(255, 255, 255, 0.5)';
        g.rotate(0.5);
        g.fillRect(-50 + sweep * 200, -40, 9, 80);
      }
      g.restore();
    }
  }

  _drawFlyingLoot() {
    const { g } = this;
    for (const f of this.flying) {
      const k = clamp01(f.age / 0.55);
      const x = f.fromX + (centerX(f.c) - f.fromX) * k;
      const y = f.fromY + (centerY(f.r) - f.fromY) * k - Math.sin(k * Math.PI) * 90;
      g.save();
      g.translate(x, y);
      g.rotate(k * TAU);
      this._drawSprite(this.sprites.items[f.kind], -30, -30);
      g.restore();
    }
  }

  _drawScorches() {
    const { g } = this;
    for (const { c, r, arms, age } of this.scorches) {
      const strength = clamp01((7 - age) / 3);
      g.globalAlpha = 0.5 * strength;
      this._drawPuff('#1e141e', centerX(c), centerY(r), 36, 31);
      g.globalAlpha = 0.24 * strength;
      arms.forEach((n, i) => {
        for (let k = 1; k <= n; k++) {
          this._drawPuff('#1e141e', centerX(c + DIRS[i + 1].x * k), centerY(r + DIRS[i + 1].y * k), 32, 28);
        }
      });
    }
    g.globalAlpha = 1;
  }

  _drawPuff(color, x, y, rx, ry = rx) {
    const { canvas } = (this.puffs[color] ??= buildPuff(color));
    this.g.drawImage(canvas, x - rx, y - ry, rx * 2, ry * 2);
  }

  // ── Bombs and fire ─────────────────────────────────────────────

  _drawBomb({ x, y, left, owner }) {
    const { g } = this;
    const burned = 1 - clamp01(left / BOMB_CONFIG.FUSE_MS);
    // The pulse speeds up towards the end, which is easier to read than a number
    const beat = Math.sin(burned * burned * 46 + burned * 14);
    const k = 1 + beat * (0.05 + burned * 0.07);
    const px = centerX(x);
    const py = centerY(y) + 5;

    g.fillStyle = this.theme.shade;
    g.beginPath();
    g.ellipse(px, py + 17, 20 * k, 6.5, 0, 0, TAU);
    g.fill();

    g.save();
    g.translate(px, py);
    g.scale(k, 1 + (k - 1) * 0.6);
    const body = g.createRadialGradient(-7, -10, 2, 0, 0, 22);
    body.addColorStop(0, '#6c7596');
    body.addColorStop(0.35, '#2c3150');
    body.addColorStop(1, '#12142a');
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, 0, 20, 0, TAU);
    g.fill();
    // Band in the owner's color
    g.strokeStyle = this.looks[owner]?.color || '#94a3b8';
    g.lineWidth = 4.5;
    g.beginPath();
    g.ellipse(0, 2, 18.5, 8, 0, 0.12, Math.PI - 0.12);
    g.stroke();
    const hot = burned > 0.72 ? (0.5 + 0.5 * beat) * 0.75 : 0;
    if (hot > 0) {
      g.fillStyle = `rgba(255, 86, 56, ${hot})`;
      g.beginPath();
      g.arc(0, 0, 20, 0, TAU);
      g.fill();
    }
    g.fillStyle = 'rgba(255, 255, 255, 0.8)';
    g.beginPath();
    g.ellipse(-8, -10, 5, 3, -0.7, 0, TAU);
    g.fill();
    // Cap, fuse and spark
    g.fillStyle = '#4b5273';
    g.fillRect(-5, -24, 10, 7);
    const fuse = 15 * (1 - burned * 0.75);
    g.strokeStyle = '#d6b98a';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, -24);
    g.quadraticCurveTo(2, -26 - fuse * 0.7, 3 + fuse * 0.6, -24 - fuse * 0.75);
    g.stroke();
    const sx = 3 + fuse * 0.6;
    const sy = -24 - fuse * 0.75;
    g.fillStyle = '#fff3b0';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + this.time * 9;
      const rr = i % 2 ? 2.6 : rand(6, 9);
      g.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.fillStyle = '#ff9838';
    g.beginPath();
    g.arc(sx, sy, 2.6, 0, TAU);
    g.fill();
    g.restore();

    if (Math.random() < 0.18) {
      this._spawn({
        kind: 'ember',
        x: px + sx,
        y: py + sy,
        vx: rand(-40, 40),
        vy: rand(-70, -10),
        g: 160,
        life: 0.35,
        size: 2,
        color: '#ffd35c',
      });
    }
  }

  /** Only the part of the cross that lies in this row, so blocks and players overlap it correctly. */
  _drawBlast({ c, r, arms, age, seed }, row) {
    const inRow = row === r;
    if (!inRow && (row < r - arms[0] || row > r + arms[2])) return;
    const grow = clamp01(age / 0.07);
    const fade = clamp01((FLAME_S - age) / 0.24);
    const half = 25 * (0.55 + 0.45 * grow) * fade ** 0.7;
    if (half < 1) return;

    const segments = [];
    const addArm = (i, from, to) => {
      const end = arms[i] * T + T * 0.44;
      if (arms[i] > 0) segments.push([DIRS[i + 1], Math.max(0, from), Math.min(end, to), end * grow]);
    };
    if (inRow) {
      addArm(1, 0, Infinity);
      addArm(3, 0, Infinity);
      addArm(0, 0, T / 2);
      addArm(2, 0, T / 2);
    } else {
      const k = Math.abs(row - r);
      addArm(row < r ? 0 : 2, (k - 0.5) * T, (k + 0.5) * T);
    }

    const { g } = this;
    const x0 = centerX(c);
    const y0 = centerY(r);
    for (const [color, k] of [['#ff5a24', 1], ['#ffab2e', 0.7], ['#fff4c4', 0.38]]) {
      g.fillStyle = color;
      g.beginPath();
      for (const [dir, from, to, tip] of segments) {
        const end = Math.min(to, tip);
        if (end <= from) continue;
        const n = Math.max(2, Math.ceil((end - from) / 11));
        const widthAt = (s) => {
          const wave = 1 + 0.14 * Math.sin(s * 0.17 - this.time * 34 + seed) + 0.07 * Math.sin(s * 0.41 + this.time * 21);
          const toTip = tip - s;
          return half * k * wave * (toTip < 24 ? Math.sqrt(Math.max(0, toTip / 24)) : 1);
        };
        for (const side of [1, -1]) {
          for (let i = 0; i <= n; i++) {
            const s = from + ((end - from) * (side === 1 ? i : n - i)) / n;
            const w = widthAt(s) * side;
            const x = x0 + dir.x * s - dir.y * w;
            const y = y0 + dir.y * s + dir.x * w;
            if (side === 1 && i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
        }
        g.closePath();
      }
      if (inRow) {
        const rad = half * k * 1.22;
        g.moveTo(x0 + rad, y0);
        g.arc(x0, y0, rad, 0, TAU);
      }
      g.fill();
    }
  }

  // ── Characters ─────────────────────────────────────────────────

  _drawPlayer(id, p, view, dt) {
    const { g } = this;
    const look = this.looks[id];
    const a = (this.anim[id] ??= { walk: 0, squash: 0, glow: 0, blinkAt: rand(1, 4), x: p.x, y: p.y });
    const moved = Math.hypot(p.x - a.x, p.y - a.y);
    a.x = p.x;
    a.y = p.y;
    if (p.moving) a.walk += Math.min(0.6, moved * 8.5 || dt * 12);
    a.glow = Math.max(0, a.glow - dt * 2.2);
    if (this.time > a.blinkAt + 0.13) a.blinkAt = this.time + rand(1.6, 4.5);

    const idx = Object.keys(this.looks).indexOf(id);
    const fall = clamp01((this.time - this.introAt - 0.7 - idx * 0.14) / 0.42);
    if (fall <= 0) return;
    const drop = (1 - fall * fall) * 260;
    const land = this.time - this.introAt - 0.7 - idx * 0.14 - 0.42;
    const squash = land > 0 && land < 0.3 ? Math.sin((land / 0.3) * Math.PI) * 0.22 : 0;
    const won = this.winnerId === id;
    const hop = won ? Math.abs(Math.sin(this.time * 7)) * 22 : 0;
    const x = centerX(p.x);
    const y = centerY(p.y) + FEET_Y;

    // Colored ring + shadow
    g.fillStyle = this.theme.shade;
    g.beginPath();
    g.ellipse(x, y - 1, 19 - hop * 0.2, 7 - hop * 0.08, 0, 0, TAU);
    g.fill();
    g.strokeStyle = look.color;
    g.globalAlpha = id === view.myId ? 0.95 : 0.55;
    g.lineWidth = id === view.myId ? 3.4 : 2.4;
    g.beginPath();
    g.ellipse(x, y - 1, 22, 8.5, 0, 0, TAU);
    g.stroke();
    g.globalAlpha = 1;

    const inDanger = view.bombs.some(
      (b) => b.left < 900 && Math.abs(b.x - p.x) + Math.abs(b.y - p.y) < 2.2
    );
    g.save();
    if (p.safeMs > 0) g.globalAlpha = 0.45 + 0.4 * Math.sin(this.time * 26);
    g.translate(x, y - drop - hop);
    const breathe = p.moving ? 0 : Math.sin(this.time * 3 + idx) * 0.018;
    g.scale(1 + squash - breathe, 1 - squash + breathe);
    drawCritter(g, look.avatarId, look.color, {
      face: won ? FACING_CAMERA : p.face,
      walk: a.walk,
      moving: p.moving && !won,
      blink: this.time > a.blinkAt,
      scared: inDanger && !won,
      cheer: won,
    });
    if (won) this._drawCrown();
    g.restore();

    if (p.shield) {
      const pulse = 1 + Math.sin(this.time * 5) * 0.03;
      const grad = g.createRadialGradient(x, y - 27, 14, x, y - 27, 35);
      grad.addColorStop(0, 'rgba(192, 132, 252, 0)');
      grad.addColorStop(0.8, 'rgba(192, 132, 252, 0.26)');
      grad.addColorStop(1, 'rgba(233, 213, 255, 0.75)');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, y - 27, 33 * pulse, 36 * pulse, 0, 0, TAU);
      g.fill();
    }
    if (a.glow > 0) {
      g.globalAlpha = a.glow * 0.6;
      this._drawSprite(this.sprites.softGlow, x - 64, y - 90);
      g.globalAlpha = 1;
    }
    // "This is you" arrow while everyone gets ready
    if (id === view.myId && !view.live && fall >= 1 && !won) {
      const ay = y - 92 + Math.sin(this.time * 7) * 5;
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
    if (fall >= 1) {
      const k = this.cssScale;
      this.tags[id] = { x: x * k, y: (y - 73 - hop) * k, feetY: (y + 9) * k };
    }
  }

  _drawCrown() {
    const { g } = this;
    g.fillStyle = '#fcd34d';
    g.strokeStyle = '#92400e';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-13, -55);
    g.lineTo(-15, -72);
    g.lineTo(-7, -64);
    g.lineTo(0, -76);
    g.lineTo(7, -64);
    g.lineTo(15, -72);
    g.lineTo(13, -55);
    g.closePath();
    g.fill();
    g.stroke();
  }

  _drawCorpse(corpse) {
    const { g } = this;
    const { look, age, cause } = corpse;
    const x = centerX(corpse.x);
    const y = centerY(corpse.y) + FEET_Y;
    if (age < 0.55) {
      g.save();
      g.translate(x + Math.sin(age * 90) * 2.5, y);
      if (cause === 'stone') g.scale(1.35, 0.35);
      drawCritter(g, look.avatarId, look.color, {
        face: FACING_CAMERA,
        walk: 0,
        moving: false,
        charred: cause === 'bomb',
        scared: true,
      });
      g.restore();
      return;
    }
    if (!corpse.popped) {
      corpse.popped = true;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        this._spawn({
          kind: 'smoke',
          x: x + Math.cos(a) * 10,
          y: y - 24 + Math.sin(a) * 10,
          vx: Math.cos(a) * rand(50, 120),
          vy: Math.sin(a) * rand(50, 120),
          drag: 3.4,
          life: rand(0.4, 0.75),
          size: rand(8, 14),
          color: i % 3 ? '#f1f0f7' : look.color,
        });
      }
    }
    // Little ghost floating away
    const k = (age - 0.55) / (CORPSE_S - 0.55);
    g.save();
    g.globalAlpha = 0.9 * (1 - k);
    g.translate(x + Math.sin(age * 6) * 8, y - 26 - k * 78);
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(0, 0, 14, Math.PI, 0);
    g.lineTo(14, 15);
    for (let i = 0; i < 4; i++) g.quadraticCurveTo(10.5 - i * 7, i % 2 ? 11 : 21, 7 - i * 7, 15);
    g.closePath();
    g.fill();
    g.fillStyle = '#2a2140';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(s * 5, 0, 2.4, 3.6, 0, 0, TAU);
      g.fill();
    }
    g.strokeStyle = look.color;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(0, -20, 10, 3.6, 0, 0, TAU);
    g.stroke();
    g.restore();
  }

  // ── Sudden death ───────────────────────────────────────────────

  /** Calls draw(c, r, msUntilLanding) for every stone that is about to land. */
  _forIncomingStones({ suddenAt, serverNow, live }, draw) {
    if (!suddenAt || !live) return;
    const since = serverNow - suddenAt;
    if (since < 0) return;
    const first = Math.max(0, Math.floor((since - BOMB_CONFIG.STONE_WARN_MS) / BOMB_CONFIG.STONE_STEP_MS));
    for (let i = first; i < this.stonePlan.length && i * BOMB_CONFIG.STONE_STEP_MS <= since; i++) {
      const left = i * BOMB_CONFIG.STONE_STEP_MS + BOMB_CONFIG.STONE_WARN_MS - since;
      for (const [c, r] of this.stonePlan[i]) if (cellAt(this.grid, c, r) !== STONE) draw(c, r, left);
    }
  }

  _drawStoneWarnings(view) {
    const { g } = this;
    this._forIncomingStones(view, (c, r, left) => {
      const k = 1 - clamp01(left / BOMB_CONFIG.STONE_WARN_MS);
      const blink = 0.35 + 0.25 * Math.sin(this.time * 18);
      g.fillStyle = `rgba(239, 68, 68, ${blink})`;
      g.fillRect(MARGIN_X + c * T + 3, MARGIN_TOP + r * T + 3, T - 6, T - 6);
      g.fillStyle = 'rgba(20, 10, 30, 0.42)';
      g.beginPath();
      g.ellipse(centerX(c), centerY(r), 10 + 18 * k, 8 + 15 * k, 0, 0, TAU);
      g.fill();
    });
  }

  _drawFallingStones(view) {
    const { pad, stone } = this.sprites;
    this._forIncomingStones(view, (c, r, left) => {
      if (left > STONE_FALL_MS) return;
      const k = clamp01(left / STONE_FALL_MS);
      this._drawSprite(stone, MARGIN_X + c * T - pad, MARGIN_TOP + r * T - BLOCK_H - pad - k * 380);
    });
  }

  // ── Particles, weather and light ───────────────────────────────

  _drawParticles() {
    const { g } = this;
    for (const p of this.particles) {
      if (p.age < 0) continue;
      const k = p.age / p.life;
      g.globalAlpha = p.kind === 'smoke' ? 0.5 * (1 - k) : Math.min(1, (1 - k) * 2);
      g.fillStyle = p.color;
      if (p.kind === 'smoke') {
        this._drawPuff(p.color, p.x, p.y, p.size * 1.5 * (0.7 + k));
      } else if (p.kind === 'ember') {
        g.beginPath();
        g.arc(p.x, p.y, p.size * (1 - k * 0.6), 0, TAU);
        g.fill();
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
        if (p.kind === 'confetti') g.scale(1, Math.cos(p.age * 9));
        g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }

  _drawAmbient(dt) {
    if (this.reducedMotion) return;
    const { g } = this;
    const kind = this.theme.ambient;
    for (const a of this.ambient) {
      a.p += dt;
      if (kind === 'firefly') {
        a.x += Math.sin(a.p * 0.9) * 14 * dt;
        a.y += Math.cos(a.p * 0.7) * 14 * dt;
        g.globalAlpha = clamp01(0.5 + 0.5 * Math.sin(a.p * 2.1)) * 0.7;
        const size = 26 * a.s;
        this._drawSprite({ ...this.sprites.softGlow, w: size, h: size }, a.x - size / 2, a.y - size / 2);
        continue;
      }
      a.x += (kind === 'snow' ? Math.sin(a.p) * 14 : 22 + Math.sin(a.p) * 20) * dt;
      a.y += (kind === 'snow' ? 38 : 26) * a.s * dt;
      if (a.y > WORLD_H + 8) a.y = -8;
      if (a.x > WORLD_W + 8) a.x = -8;
      g.globalAlpha = 0.75;
      g.fillStyle = kind === 'snow' ? '#fff' : '#ffc4dc';
      g.beginPath();
      if (kind === 'snow') g.arc(a.x, a.y, 2.4 * a.s, 0, TAU);
      else g.ellipse(a.x, a.y, 4.4 * a.s, 2.3 * a.s, a.p, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  _drawLight(view) {
    const { g, theme } = this;
    if (theme.night > 0) {
      g.fillStyle = `rgba(16, 12, 52, ${theme.night})`;
      g.fillRect(-20, -20, WORLD_W + 40, WORLD_H + 40);
    }
    g.globalCompositeOperation = 'lighter';
    for (const b of this.blasts) {
      const size = 210 + Math.max(...b.arms) * 60;
      g.globalAlpha = (theme.night > 0 ? 0.62 : 0.3) * clamp01((FLAME_S - b.age) / FLAME_S);
      this._drawSprite({ ...this.sprites.glow, w: size, h: size }, centerX(b.c) - size / 2, centerY(b.r) - size / 2);
    }
    if (theme.night > 0) {
      for (const b of view.bombs) {
        g.globalAlpha = 0.4;
        this._drawSprite({ ...this.sprites.glow, w: 90, h: 90 }, centerX(b.x) - 40, centerY(b.y) - 72);
      }
      const me = view.players[view.myId];
      if (me?.alive) {
        g.globalAlpha = 0.22;
        this._drawSprite({ ...this.sprites.softGlow, w: 280, h: 280 }, centerX(me.x) - 140, centerY(me.y) - 150);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    if (this.flash > 0 && !this.reducedMotion) {
      g.fillStyle = `rgba(255, 244, 214, ${this.flash * 0.55})`;
      g.fillRect(-20, -20, WORLD_W + 40, WORLD_H + 40);
    }
  }
}
