// Shows a game of Cờ Thú on a canvas: board, pieces, water, marks and everything that flies about.
// It knows nothing about whose turn it is; the page tells it what to show.
import { DENS, ELEPHANT, LION, RAT, SQUARES, TIGER, TRAP_OF, WATER, rankOf, sideOf } from '../../shared/jungleRules.js';
import { SIDE_COLORS, drawPiece } from './jungleAnimals.js';
import { CELL, EDGE, boardLayout, paintBoard, paintJungle } from './jungleBoard.js';

const TAU = Math.PI * 2;
const PIECE = 112; // Units a piece picture covers
export const STEP_MS = 300;
export const LEAP_MS = 620;
const GONE_MS = 520;
const MAX_BITS = 260;

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function softDot(rgb) {
  const c = canvasOf(64, 64);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb}, 1)`);
  grad.addColorStop(0.35, `rgba(${rgb}, 0.55)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Runs along a leap from one bank to the other. */
const leapHeight = (dist) => 62 + dist * 0.16;

export class JungleStage {
  constructor(canvas, { still = false } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.still = still;
    this.board = new Array(SQUARES).fill(0);
    this.ui = {};
    this.acts = [];
    this.bits = [];
    this.moods = new Map(); // square -> { mood, until }
    this.born = 0;
    this.shake = 0;
    this.party = null; // { side, at }: who won
    this.drag = null;
    this.pieces = new Map();
    this.dots = { smoke: softDot('246, 240, 222'), gold: softDot('255, 226, 130'), fire: softDot('214, 255, 130') };
    this.flies = Array.from({ length: 16 }, () => ({ x: Math.random(), y: Math.random(), a: rnd(0, TAU), v: rnd(0.4, 1), p: rnd(0, TAU) }));
    this.last = 0;
    this.drawn = 0;
    this.frame = this.frame.bind(this);
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** w, h, dpr of the canvas; board: { x, y, k } where the board goes, k = pixels per unit. */
  setSize({ w, h, dpr, lying, bottom, blue, x, y, k }) {
    const key = [w, h, dpr, lying, bottom, blue, x, y, k].join();
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    Object.assign(this, { w, h, dpr, x, y, k });
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.layout = boardLayout(lying, bottom);
    this.look = [blue === 0 ? 0 : 1, blue === 0 ? 1 : 0]; // Colours of side 0 and side 1
    this.pieces.clear();
    this.back = canvasOf(w * dpr, h * dpr);
    const g = this.back.getContext('2d');
    g.scale(dpr, dpr);
    paintJungle(g, w, h, clamp(k * CELL, 40, 90));
    g.translate(x, y);
    g.scale(k, k);
    paintBoard(g, this.layout, this.look.map((i) => SIDE_COLORS[i]));
    this.drawn = 0;
  }

  /** Which square a point of the canvas is on, or -1. */
  squareAt(px, py) {
    return this.layout ? this.layout.squareAt((px - this.x) / this.k, (py - this.y) / this.k) : -1;
  }

  /** Centre of a square in pixels of the canvas. */
  pointOf(sq) {
    const [cx, cy] = this.layout.centres[sq];
    return [this.x + cx * this.k, this.y + cy * this.k];
  }

  setBoard(board) {
    this.board = board;
    this.drawn = 0;
  }

  /** { selected, targets: [{ to, kind }], last, danger: [squares], cursor, hint: { from, to }, awake: side | null } */
  setUi(ui) {
    this.ui = ui;
    this.drawn = 0;
  }

  setDrag(drag) {
    this.drag = drag && { sq: drag.sq, x: (drag.px - this.x) / this.k, y: (drag.py - this.y) / this.k };
    this.drawn = 0;
  }

  /** The pieces drop onto the board one after the other. */
  enter() {
    this.party = null;
    this.acts = [];
    this.bits = [];
    if (!this.still) this.born = performance.now();
  }

  setMood(sq, mood, ms = 600) {
    this.moods.set(sq, { mood, until: performance.now() + ms });
  }

  /** Plays a move of jungleRules.js. dropped: dragged there by hand, so it does not walk again. */
  play(event, { speed = 1, dropped = false } = {}) {
    const { centres } = this.layout;
    const walk = (event.leap ? LEAP_MS : STEP_MS) * speed;
    this.acts.push({
      ...event,
      a: dropped && this.lastDrop ? this.lastDrop : centres[event.from],
      b: centres[event.to],
      at: performance.now(),
      walk: dropped ? Math.min(110, walk) : walk,
      gone: GONE_MS * speed,
      low: dropped,
    });
    this.lastDrop = null;
    if (WATER[event.from] && !WATER[event.to]) this._splash(centres[event.from], 8);
  }

  /** Remembers where the finger let go. */
  dropAt(px, py) {
    this.lastDrop = [(px - this.x) / this.k, (py - this.y) / this.k];
  }

  celebrate(side) {
    if (this.party) return;
    this.party = { side, at: performance.now() };
    if (this.still) return;
    const [x, y] = this.layout.centres[DENS[1 - side]];
    this._ring(x, y, 190, SIDE_COLORS[this.look[side]].light);
    for (let i = 0; i < 90; i++) {
      const a = rnd(0, TAU);
      const v = rnd(150, 620);
      this._bit({ kind: 'paper', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 260, fall: 620, drag: 1.4, life: rnd(1.4, 2.8), size: rnd(7, 13), color: ['#ffd23f', '#ff7d9c', '#7fd4ff', '#a6ec6a', '#ffffff'][i % 5] });
    }
  }

  // ── Bits and pieces ───────────────────────────────────────────
  _bit(bit) {
    if (this.bits.length >= MAX_BITS || this.still) return;
    this.bits.push({ age: 0, vx: 0, vy: 0, fall: 0, drag: 0, turn: rnd(0, TAU), spin: rnd(-7, 7), ...bit });
  }

  _ring(x, y, size, color, life = 0.5) {
    this._bit({ kind: 'ring', x, y, size, color, life, spin: 0 });
  }

  _dust(x, y, n, size = 26) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.2, 0.2);
      this._bit({ kind: 'smoke', x: x + Math.cos(a) * 24, y: y + 24 + Math.sin(a) * 12, vx: Math.cos(a) * rnd(40, 110), vy: Math.sin(a) * rnd(16, 40) - 16, drag: 3, life: rnd(0.35, 0.6), size: rnd(size * 0.7, size * 1.3) });
    }
  }

  _splash([x, y], n) {
    this._ring(x, y + 10, 70, '#d9fbff', 0.6);
    this._ring(x, y + 10, 44, '#ffffff', 0.45);
    for (let i = 0; i < n; i++) this._bit({ kind: 'drop', x: x + rnd(-22, 22), y: y + rnd(0, 14), vx: rnd(-120, 120), vy: rnd(-330, -130), fall: 900, life: rnd(0.4, 0.75), size: rnd(3.5, 7) });
  }

  _land(act) {
    const [x, y] = act.b;
    const rank = rankOf(act.piece);
    if (WATER[act.to]) this._splash(act.b, 12);
    else if (act.leap) {
      this._dust(x, y, 14, 34);
      this._ring(x, y + 14, 95, '#fff3c4', 0.42);
      this._leaves(x, y, 7);
      this.shake = Math.max(this.shake, 9);
    } else {
      this._dust(x, y, rank === ELEPHANT ? 9 : 5, rank === ELEPHANT ? 28 : 19);
      if (rank === ELEPHANT) this.shake = Math.max(this.shake, 4);
    }
    if (act.prey) {
      this.shake = Math.max(this.shake, 12);
      this._bit({ kind: 'claw', x, y: y - 6, life: 0.36, size: 58, spin: 0, turn: act.side ? 0.5 : -0.5 });
      this._ring(x, y, 105, '#ffffff', 0.34);
      for (let i = 0; i < 14; i++) {
        const a = rnd(0, TAU);
        this._bit({ kind: 'star', x, y, vx: Math.cos(a) * rnd(160, 380), vy: Math.sin(a) * rnd(160, 380) - 80, fall: 500, drag: 1.6, life: rnd(0.45, 0.85), size: rnd(8, 15), color: i % 3 ? '#ffd84a' : '#ffffff' });
      }
      this._dust(x, y, 10, 40);
    }
  }

  _leaves(x, y, n) {
    for (let i = 0; i < n; i++) this._bit({ kind: 'leaf', x: x + rnd(-40, 40), y: y + rnd(-10, 30), vx: rnd(-170, 170), vy: rnd(-300, -90), fall: 420, drag: 1.8, life: rnd(0.7, 1.2), size: rnd(9, 15), color: i % 2 ? '#8ed957' : '#4fa83f' });
  }

  // ── Drawing ───────────────────────────────────────────────────
  _picture(side, rank, mood, weak) {
    const key = `${side}${rank}${mood}${weak ? 'w' : ''}`;
    let c = this.pieces.get(key);
    if (!c) {
      const s = this.k * this.dpr * 1.12; // Pieces are shown a little larger while they are lifted
      c = canvasOf(PIECE * s, PIECE * s);
      const g = c.getContext('2d');
      g.scale(s, s);
      g.translate(PIECE / 2, PIECE / 2);
      drawPiece(g, this.look[side], rank, { mood, weak });
      this.pieces.set(key, c);
    }
    return c;
  }

  /** lift: height over the ground in units. */
  _piece(p, x, y, { lift = 0, size = 1, sx = 1, sy = 1, turn = 0, alpha = 1, mood = 'calm', weak = false, wet = 0, shadow = 1 } = {}) {
    const { g } = this;
    const pic = this._picture(sideOf(p), rankOf(p), mood, weak);
    if (shadow > 0 && !wet) {
      const spread = 1 + lift * 0.0035;
      g.globalAlpha = (alpha * shadow * 0.42) / (1 + lift * 0.012);
      g.fillStyle = '#10261a';
      g.beginPath();
      g.ellipse(x + 3 + lift * 0.12, y + 9 + lift * 0.1, 43 * size * spread, 40 * size * spread, 0, 0, TAU);
      g.fill();
    }
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y - 3 - lift);
    if (turn) g.rotate(turn);
    g.scale(size * sx, size * sy);
    g.drawImage(pic, -PIECE / 2, -PIECE / 2, PIECE, PIECE);
    if (wet) {
      // Up to the chest in the water
      const wave = Math.sin(this.now / 260) * 2.4;
      g.beginPath();
      g.arc(0, 4, 47, 0, TAU);
      g.clip();
      g.beginPath();
      g.moveTo(-50, 17 + wave);
      g.quadraticCurveTo(-25, 11 - wave, 0, 17);
      g.quadraticCurveTo(25, 23 + wave, 50, 17 - wave);
      g.lineTo(50, 60);
      g.lineTo(-50, 60);
      g.closePath();
      g.fillStyle = 'rgba(37, 142, 196, 0.72)';
      g.fill();
      g.strokeStyle = 'rgba(226, 252, 255, 0.95)';
      g.lineWidth = 3;
      g.stroke();
    }
    g.restore();
    g.globalAlpha = 1;
  }

  _paw(x, y, s, fill, alpha) {
    const { g } = this;
    g.globalAlpha = alpha;
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y + s * 0.32, s * 0.52, s * 0.42, 0, 0, TAU);
    for (const [dx, dy, r] of [[-0.62, -0.08, 0.2], [-0.24, -0.46, 0.22], [0.24, -0.46, 0.22], [0.62, -0.08, 0.2]]) {
      g.moveTo(x + dx * s + r * s, y + dy * s);
      g.ellipse(x + dx * s, y + dy * s, r * s, r * s * 1.25, 0, 0, TAU);
    }
    g.fill();
    g.globalAlpha = 1;
  }

  _water(t) {
    const { g, layout } = this;
    layout.lakes.forEach(({ x, y, w, h }, n) => {
      g.save();
      g.beginPath();
      g.roundRect(x + 6, y + 8, w - 12, h - 14, 25);
      g.clip();
      // Two carp under the surface
      for (let i = 0; i < 2; i++) {
        const a = t * (0.32 + i * 0.09) + i * 3.4 + n * 1.7;
        const fx = x + w / 2 + Math.cos(a) * (w * 0.3) + Math.sin(a * 2.3) * 8;
        const fy = y + h / 2 + Math.sin(a * (i ? 1 : 0.7)) * (h * 0.32);
        const dir = Math.atan2(Math.cos(a * (i ? 1 : 0.7)) * h * 0.32 * (i ? 1 : 0.7), -Math.sin(a) * w * 0.3);
        const wag = Math.sin(t * 7 + i * 2) * 0.3;
        g.save();
        g.translate(fx, fy);
        g.rotate(dir);
        g.globalAlpha = 0.5;
        g.fillStyle = i ? '#ffe9d2' : '#ff8d4d';
        g.beginPath();
        g.ellipse(0, 0, 15, 5.6, 0, 0, TAU);
        g.fill();
        g.beginPath();
        g.moveTo(-12, 0);
        g.lineTo(-24, -6 + wag * 14);
        g.quadraticCurveTo(-20, wag * 9, -24, 6 + wag * 14);
        g.closePath();
        g.fill();
        g.fillStyle = i ? '#ff7a45' : '#fff1e0';
        g.beginPath();
        g.ellipse(4, 0, 4.4, 3.8, 0, 0, TAU);
        g.fill();
        g.restore();
      }
      // Light running over the waves
      g.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const p = (t * 0.075 + i / 9 + n * 0.05) % 1;
        const wy = y + p * h;
        const wx = x + w * (0.5 + 0.34 * Math.sin(i * 2.4 + n));
        const len = 20 + 11 * Math.sin(i * 1.7);
        g.globalAlpha = 0.5 * Math.sin(p * Math.PI);
        g.strokeStyle = '#d6fbff';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(wx - len, wy + Math.sin(t * 1.6 + i) * 2);
        g.quadraticCurveTo(wx - len / 2, wy - 6, wx, wy);
        g.quadraticCurveTo(wx + len / 2, wy + 6, wx + len, wy + Math.cos(t * 1.6 + i) * 2);
        g.stroke();
      }
      for (let i = 0; i < 6; i++) {
        const twinkle = Math.sin(t * 2.2 + i * 2.1 + n) ** 8;
        if (twinkle < 0.05) continue;
        const sx = x + w * (0.14 + ((i * 0.37 + n * 0.21) % 0.74));
        const sy = y + h * (0.1 + ((i * 0.29 + n * 0.13) % 0.8));
        g.globalAlpha = twinkle;
        g.fillStyle = '#ffffff';
        g.beginPath();
        for (let q = 0; q < 8; q++) {
          const r = q % 2 ? 1.6 : 7;
          g.lineTo(sx + Math.cos((q / 8) * TAU) * r, sy + Math.sin((q / 8) * TAU) * r);
        }
        g.fill();
      }
      g.restore();
    });
    g.globalAlpha = 1;
  }

  _marksBelow(t) {
    const { g, layout, ui } = this;
    const { centres } = layout;
    const square = (sq, stroke, width, inset, alpha = 1) => {
      const [x, y] = centres[sq];
      g.globalAlpha = alpha;
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.beginPath();
      g.roundRect(x - 50 + inset, y - 50 + inset, 100 - inset * 2, 100 - inset * 2, 17);
      g.stroke();
      g.globalAlpha = 1;
    };
    if (ui.last) {
      const [ax, ay] = centres[ui.last.from];
      const [bx, by] = centres[ui.last.to];
      square(ui.last.to, '#ffe27a', 5, 5, 0.95);
      square(ui.last.from, '#ffe27a', 4, 7, 0.55);
      const away = Math.hypot(bx - ax, by - ay) > CELL * 1.5;
      for (let i = 0; i < (away ? 1 : 3); i++) this._paw(ax + (bx - ax) * (away ? 0 : i * 0.17), ay + (by - ay) * (away ? 0 : i * 0.17), away ? 26 : 12, '#fff3b8', 0.75);
    }
    if (ui.selected >= 0) {
      const [x, y] = centres[ui.selected];
      const s = 150 + Math.sin(t * 5) * 8;
      g.globalAlpha = 0.85;
      g.drawImage(this.dots.gold, x - s / 2, y - s / 2, s, s);
      g.globalAlpha = 1;
      square(ui.selected, '#fff6c9', 5, 4);
    }
    for (const { to, kind } of ui.targets || []) {
      const [x, y] = centres[to];
      const beat = 0.5 + 0.5 * Math.sin(t * 5.2);
      if (kind === 'banned') {
        g.globalAlpha = 0.75;
        g.strokeStyle = '#e8e4da';
        g.lineWidth = 5;
        g.beginPath();
        g.arc(x, y, 16, 0.6, TAU - 0.5);
        g.stroke();
        g.fillStyle = '#e8e4da';
        g.beginPath();
        g.moveTo(x + 6, y - 14);
        g.lineTo(x + 25, y - 13);
        g.lineTo(x + 15, y + 3);
        g.fill();
        g.globalAlpha = 1;
        continue;
      }
      const eat = kind === 'eat';
      const colour = eat ? '#ff5147' : kind === 'den' ? '#ffd23f' : '#ffffff';
      g.globalAlpha = 0.24 + beat * 0.14;
      g.fillStyle = colour;
      g.beginPath();
      g.roundRect(x - 46, y - 46, 92, 92, 16);
      g.fill();
      square(to, colour, 5, 5, 0.95);
      if (!eat) this._paw(x, y - 2, 21 + beat * 4, colour, 0.95);
    }
  }

  _marksAbove(t) {
    const { g, layout, ui } = this;
    const { centres } = layout;
    const arrow = (from, to, color, high) => {
      const [ax, ay] = centres[from];
      const [bx, by] = centres[to];
      const dist = Math.hypot(bx - ax, by - ay);
      const mid = [(ax + bx) / 2, (ay + by) / 2 - (high ? leapHeight(dist) * 1.25 : 0)];
      g.lineCap = 'round';
      for (const [stroke, width] of [['rgba(30, 20, 10, 0.55)', 11], [color, 6]]) {
        g.strokeStyle = stroke;
        g.lineWidth = width;
        g.setLineDash([15, 14]);
        g.lineDashOffset = -t * 60;
        g.beginPath();
        g.moveTo(ax, ay);
        g.quadraticCurveTo(...mid, bx, by);
        g.stroke();
      }
      g.setLineDash([]);
    };
    for (const { to, kind, leap } of ui.targets || []) {
      if (leap && kind !== 'banned') arrow(ui.selected, to, kind === 'eat' ? '#ff6a5e' : '#ffffff', true);
      if (kind !== 'eat') continue;
      const [x, y] = centres[to];
      g.save();
      g.translate(x, y - 3);
      g.rotate(t * 1.3);
      g.strokeStyle = 'rgba(60, 5, 10, 0.55)';
      for (const [stroke, width] of [['rgba(70, 5, 12, 0.6)', 10], ['#ff4b41', 6]]) {
        g.strokeStyle = stroke;
        g.lineWidth = width;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.arc(0, 0, 49 + Math.sin(t * 6) * 2, (i * TAU) / 4 + 0.22, ((i + 1) * TAU) / 4 - 0.22);
          g.stroke();
        }
      }
      g.restore();
    }
    if (ui.hint) arrow(ui.hint.from, ui.hint.to, '#ffd23f', Math.hypot(centres[ui.hint.from][0] - centres[ui.hint.to][0], centres[ui.hint.from][1] - centres[ui.hint.to][1]) > CELL * 1.5);
    if (ui.hint) {
      const [x, y] = centres[ui.hint.to];
      g.strokeStyle = '#ffd23f';
      g.lineWidth = 7;
      g.beginPath();
      g.arc(x, y, 40 + Math.sin(t * 6) * 4, 0, TAU);
      g.stroke();
    }
    for (const sq of ui.danger || []) {
      if (sq === ui.selected) continue;
      const [x, y] = centres[sq];
      const hop = Math.abs(Math.sin(t * 3.4)) * 5;
      g.save();
      g.translate(x - 30, y - 33 - hop);
      g.beginPath();
      g.arc(0, 0, 13.5, 0, TAU);
      g.fillStyle = '#e8262b';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.roundRect(-2.3, -8, 4.6, 10, 2);
      g.arc(0, 6, 2.6, 0, TAU);
      g.fill();
      g.restore();
    }
    if (ui.cursor >= 0) {
      const [x, y] = centres[ui.cursor];
      const o = 49 + Math.sin(t * 5) * 2;
      g.strokeStyle = 'rgba(20, 20, 30, 0.7)';
      for (const [stroke, width] of [['rgba(20, 20, 30, 0.7)', 11], ['#ffffff', 6]]) {
        g.strokeStyle = stroke;
        g.lineWidth = width;
        g.beginPath();
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
          g.moveTo(x + sx * o, y + sy * (o - 20));
          g.lineTo(x + sx * o, y + sy * o);
          g.lineTo(x + sx * (o - 20), y + sy * o);
        }
        g.stroke();
      }
    }
  }

  _standing(t, now) {
    const { ui, layout, acts, party } = this;
    const busy = new Set(acts.map((a) => a.to));
    const list = [];
    this.board.forEach((p, sq) => {
      if (p && !busy.has(sq)) list.push([layout.centres[sq][1], p, sq]);
    });
    list.sort((a, b) => a[0] - b[0]);
    for (const [, p, sq] of list) {
      const [x, y] = layout.centres[sq];
      const side = sideOf(p);
      const rank = rankOf(p);
      const weak = TRAP_OF[sq] === 1 - side;
      const phase = (sq * 0.618) % 1;
      const said = this.moods.get(sq);
      if (said && said.until < now) this.moods.delete(sq);
      let mood = said?.mood || (weak ? 'dizzy' : !this.still && (t + phase * 5) % 4.6 < 0.14 ? 'blink' : 'calm');
      const look = { weak, wet: rank === RAT && WATER[sq] ? 1 : 0 };
      if (party) {
        mood = side === party.side ? 'happy' : 'dizzy';
        if (side === party.side && !this.still) look.lift = Math.abs(Math.sin(t * 6 + phase * 6)) * 20;
      } else if (ui.awake === side && !weak && !this.still) {
        // Whoever is to move cannot stand still
        const breath = Math.sin(t * 3 + phase * 9);
        look.sy = 1 + breath * 0.016;
        look.sx = 1 - breath * 0.012;
      }
      if (look.wet) look.lift = Math.sin(t * 2.4 + phase * 6) * 2.4;
      if (weak && !this.still) look.turn = Math.sin(t * 4) * 0.05;
      if (this.drag?.sq === sq) continue;
      if (ui.selected === sq) {
        look.lift = this.still ? 10 : 13 + Math.sin(t * 5) * 3;
        look.size = 1.07;
      }
      if (this.born) {
        const age = clamp((now - this.born - 120 - (rank - 1) * 70 - side * 45) / 420);
        if (age <= 0) continue;
        look.lift = (1 - age) ** 2 * 240;
        look.alpha = clamp(age * 3);
        if (age > 0.86) look.sy = 1 - Math.sin(((age - 0.86) / 0.14) * Math.PI) * 0.12;
      }
      this._piece(p, x, y, { ...look, mood });
      if (weak && !party) this._dizzyStars(x, y, t);
    }
    if (this.born && now - this.born > 1300) this.born = 0;
  }

  _dizzyStars(x, y, t) {
    const { g } = this;
    for (let i = 0; i < 3; i++) {
      const a = t * 3 + (i / 3) * TAU;
      this._star(x + Math.cos(a) * 30, y - 40 + Math.sin(a) * 8, 8, '#ffe04a', a);
    }
    g.globalAlpha = 1;
  }

  _star(x, y, r, color, turn = 0) {
    const { g } = this;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = turn + (i / 10) * TAU - Math.PI / 2;
      const q = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(80, 40, 10, 0.55)';
    g.stroke();
  }

  _moving(now) {
    this.acts = this.acts.filter((act) => {
      const age = now - act.at;
      const t = clamp(age / act.walk);
      const [ax, ay] = act.a;
      const [bx, by] = act.b;
      const rank = rankOf(act.piece);
      const dist = Math.hypot(bx - ax, by - ay);
      if (act.prey && age < act.walk) this._piece(act.prey, bx, by, { mood: age > act.walk * 0.35 ? 'dizzy' : 'calm' });
      if (!act.landed && t >= 1) {
        act.landed = true;
        this._land(act);
      }
      const e = act.leap ? t : ease(t);
      const x = ax + (bx - ax) * e;
      const y = ay + (by - ay) * e;
      const arc = Math.sin(t * Math.PI);
      const high = act.low ? 6 : act.leap ? leapHeight(dist) : rank === RAT ? 9 : rank === ELEPHANT ? 8 : 20;
      const mood = act.prey || act.leap ? 'roar' : 'calm';
      const after = clamp((age - act.walk) / 240);
      const squash = act.landed && !this.still ? Math.sin(after * Math.PI) * (act.leap ? 0.16 : 0.07) : 0;
      if (act.leap && !this.still && t < 1) {
        for (const back of [0.16, 0.09]) {
          const q = clamp(t - back);
          this._piece(act.piece, ax + (bx - ax) * q, ay + (by - ay) * q, { lift: Math.sin(q * Math.PI) * high, alpha: 0.22, mood, shadow: 0 });
        }
        if (Math.random() < 0.6) this._bit({ kind: 'leaf', x, y: y - arc * high, vx: rnd(-40, 40), vy: rnd(-30, 40), fall: 200, life: 0.7, size: rnd(6, 11), color: '#9fe06a' });
      }
      this._piece(act.piece, x, y, {
        lift: arc * high,
        size: 1 + (act.leap ? arc * 0.2 : arc * 0.05),
        turn: act.leap && !act.low ? Math.sin(t * TAU) * 0.09 * Math.sign(bx - ax || 1) : 0,
        sx: 1 + squash,
        sy: 1 - squash,
        mood,
        wet: rank === RAT && (t > 0.55 ? WATER[act.to] : WATER[act.from]) ? 1 : 0,
        weak: act.landed && TRAP_OF[act.to] === 1 - act.side,
      });
      if (act.prey && act.landed) {
        // The loser is thrown off the board towards whoever caught it
        const f = clamp((age - act.walk) / act.gone);
        const [dx, dy] = this.layout.lying ? [act.side === this.layout.bottom ? -1 : 1, 0] : [0, act.side === this.layout.bottom ? 1 : -1];
        if (f < 1) this._piece(act.prey, bx + (dx || 0.5 * dy) * 210 * f, by + dy * 210 * f, { lift: Math.sin(f * Math.PI * 0.82) * 190, size: 1.12 - f * 0.62, turn: f * 9 * (dx || dy), alpha: 1 - f ** 3, mood: 'dizzy', shadow: 0 });
      }
      return age < act.walk + (act.prey ? act.gone : 240);
    });
  }

  _drawBits(dt) {
    const { g } = this;
    this.bits = this.bits.filter((b) => {
      b.age += dt;
      if (b.age >= b.life) return false;
      const slow = Math.exp(-b.drag * dt);
      b.vx *= slow;
      b.vy = b.vy * slow + b.fall * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += b.spin * dt;
      const p = b.age / b.life;
      if (b.kind === 'smoke') {
        const s = b.size * (1 + p * 1.6);
        g.globalAlpha = 0.6 * (1 - p);
        g.drawImage(this.dots.smoke, b.x - s, b.y - s, s * 2, s * 2);
      } else if (b.kind === 'ring') {
        g.globalAlpha = 1 - p;
        g.strokeStyle = b.color;
        g.lineWidth = 9 * (1 - p) + 1;
        g.beginPath();
        g.ellipse(b.x, b.y, b.size * (0.25 + p * 0.75), b.size * (0.25 + p * 0.75) * 0.78, 0, 0, TAU);
        g.stroke();
      } else if (b.kind === 'claw') {
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.turn);
        g.globalAlpha = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        const reach = clamp(p * 4);
        for (const dx of [-24, 0, 24]) {
          g.beginPath();
          g.moveTo(dx - 4, -b.size);
          g.quadraticCurveTo(dx + 11, -b.size + b.size * reach, dx - 4, -b.size + 2 * b.size * reach);
          g.quadraticCurveTo(dx - 6, -b.size + b.size * reach, dx - 4, -b.size);
          g.fillStyle = '#ffffff';
          g.fill();
          g.lineWidth = 3;
          g.strokeStyle = '#d3202b';
          g.stroke();
        }
        g.restore();
      } else if (b.kind === 'drop') {
        g.globalAlpha = 1 - p * p;
        g.fillStyle = '#d8f8ff';
        g.beginPath();
        g.ellipse(b.x, b.y, b.size * 0.75, b.size, 0, 0, TAU);
        g.fill();
      } else if (b.kind === 'star') {
        g.globalAlpha = 1 - p * p;
        this._star(b.x, b.y, b.size * (1 - p * 0.4), b.color, b.turn);
      } else {
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.turn);
        g.globalAlpha = 1 - p ** 3;
        g.fillStyle = b.color;
        if (b.kind === 'leaf') {
          g.beginPath();
          g.moveTo(-b.size, 0);
          g.quadraticCurveTo(0, -b.size * 0.75, b.size, 0);
          g.quadraticCurveTo(0, b.size * 0.75, -b.size, 0);
          g.fill();
        } else {
          g.scale(1, Math.cos(b.age * 9 + b.turn));
          g.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * 0.66);
        }
        g.restore();
      }
      return true;
    });
    g.globalAlpha = 1;
  }

  /** Fireflies over the leaves, in pixels. */
  _fireflies(t, dt) {
    const { g, w, h } = this;
    g.globalCompositeOperation = 'lighter';
    for (const f of this.flies) {
      f.a += Math.sin(t * 0.7 + f.p) * dt * 1.6;
      f.x = (f.x + (Math.cos(f.a) * f.v * 14 * dt) / w + 1) % 1;
      f.y = (f.y + (Math.sin(f.a) * f.v * 14 * dt) / h + 1) % 1;
      const glow = Math.max(0, Math.sin(t * 1.4 * f.v + f.p));
      const s = 7 + glow * 7;
      g.globalAlpha = 0.12 + glow * 0.68;
      g.drawImage(this.dots.fire, f.x * w - s / 2, f.y * h - s / 2, s, s);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  frame(now) {
    if (!this.raf) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.layout) return;
    // Full speed only while something happens; a quiet board needs half of it, a still one almost nothing
    const lively = this.acts.length > 0 || this.bits.length > 0 || this.born || this.drag || this.shake > 0.3;
    if (this.drawn && now - this.drawn < (lively ? 0 : this.still ? 400 : 30)) return;
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.drawn = now;
    this.now = now;
    const { g, dpr, k } = this;
    const t = this.still ? 0 : now / 1000;
    this.shake *= Math.exp(-dt * 9);
    const quake = this.still || this.shake < 0.3 ? [0, 0] : [Math.sin(now * 0.09) * this.shake * k * 1.2, Math.cos(now * 0.11) * this.shake * k];
    g.setTransform(1, 0, 0, 1, quake[0] * dpr, quake[1] * dpr);
    g.drawImage(this.back, 0, 0);
    if (!this.still) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._fireflies(t, dt);
    }
    g.setTransform(dpr * k, 0, 0, dpr * k, (this.x + quake[0]) * dpr, (this.y + quake[1]) * dpr);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    this._water(t);
    this._marksBelow(t);
    this._standing(t, now);
    this._marksAbove(t);
    this._moving(now);
    if (this.drag && this.board[this.drag.sq]) this._piece(this.board[this.drag.sq], this.drag.x, this.drag.y, { lift: 26, size: 1.14, mood: 'roar' });
    this._drawBits(dt);
  }
}

export const isLoud = (rank) => rank === LION || rank === TIGER || rank === ELEPHANT;
export { EDGE };
