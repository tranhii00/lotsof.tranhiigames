// The board of Cờ Thú: meadow, lakes, traps, dens, the wooden frame and the jungle around it. Drawn once per size and kept.
// One square is 100 units wide; the frame adds EDGE units on every side.
import { COLS, DENS, ROWS, SQUARES, TRAP_OF, WATER, colOf, rowOf } from '../../shared/jungleRules.js';
import { SIDE_COLORS } from './jungleAnimals.js';

const TAU = Math.PI * 2;
export const CELL = 100;
export const EDGE = 40;

/** Upright on phones, lying down where the page is low. The side called `bottom` sits at the bottom (or on the left). */
export function boardLayout(lying, bottom) {
  const w = (lying ? ROWS : COLS) * CELL + EDGE * 2;
  const h = (lying ? COLS : ROWS) * CELL + EDGE * 2;
  const place = (sq) => {
    let r = rowOf(sq);
    let c = colOf(sq);
    if (bottom === 1) {
      r = ROWS - 1 - r;
      c = COLS - 1 - c;
    }
    return lying ? [ROWS - 1 - r, c] : [c, r];
  };
  const centres = Array.from({ length: SQUARES }, (_, sq) => place(sq).map((v) => EDGE + (v + 0.5) * CELL));
  const squareAt = (x, y) => {
    const [cx, cy] = [Math.floor((x - EDGE) / CELL), Math.floor((y - EDGE) / CELL)];
    if (cx < 0 || cy < 0 || cx >= (lying ? ROWS : COLS) || cy >= (lying ? COLS : ROWS)) return -1;
    return centres.findIndex(([px, py]) => Math.abs(px - EDGE - (cx + 0.5) * CELL) < 1 && Math.abs(py - EDGE - (cy + 0.5) * CELL) < 1);
  };
  // The two lakes as rectangles
  const lakes = [[1, 2], [4, 5]].map((cols) => {
    const points = centres.filter((_, sq) => WATER[sq] && cols.includes(colOf(sq)));
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x = Math.min(...xs) - CELL / 2;
    const y = Math.min(...ys) - CELL / 2;
    return { x, y, w: Math.max(...xs) + CELL / 2 - x, h: Math.max(...ys) + CELL / 2 - y };
  });
  return { lying, bottom, w, h, centres, squareAt, lakes };
}

function dice(seed) {
  let s = seed;
  return (a = 1, b = 0) => {
    s = (s * 16807) % 2147483647;
    const v = s / 2147483647;
    return b ? a + v * (b - a) : v * a;
  };
}

function blob(g, x, y, rx, ry = rx, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
}

function box(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** One leaf from its stem at the origin towards -y. */
function leaf(g, len, wide, light, dark, vein = 'rgba(255, 255, 255, 0.22)') {
  const grad = g.createLinearGradient(-wide, 0, wide, 0);
  grad.addColorStop(0, light);
  grad.addColorStop(0.5, light);
  grad.addColorStop(0.52, dark);
  grad.addColorStop(1, dark);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-wide * 1.25, -len * 0.3, -wide * 0.8, -len * 0.8, 0, -len);
  g.bezierCurveTo(wide * 0.8, -len * 0.8, wide * 1.25, -len * 0.3, 0, 0);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = vein;
  g.lineWidth = Math.max(0.8, wide * 0.07);
  g.beginPath();
  g.moveTo(0, -len * 0.04);
  g.lineTo(0, -len * 0.92);
  for (const k of [0.25, 0.42, 0.58, 0.73]) {
    g.moveTo(0, -len * k);
    g.lineTo(-wide * 0.62 * (1.15 - k), -len * (k + 0.13));
    g.moveTo(0, -len * k);
    g.lineTo(wide * 0.62 * (1.15 - k), -len * (k + 0.13));
  }
  g.stroke();
}

function bush(g, rnd, x, y, size, turn, greens) {
  const n = 7;
  g.save();
  g.translate(x, y);
  g.shadowColor = 'rgba(8, 30, 20, 0.45)';
  g.shadowBlur = size * 0.16;
  g.shadowOffsetY = size * 0.07;
  for (let i = 0; i < n; i++) {
    const k = (i % 2 ? 1 : -1) * Math.ceil(i / 2);
    g.save();
    g.rotate(turn + k * 0.42 + rnd(-0.1, 0.1));
    const pair = greens[Math.floor(rnd(greens.length))];
    leaf(g, size * rnd(0.72, 1.05), size * 0.24, pair[0], pair[1]);
    g.restore();
  }
  g.restore();
}

function flower(g, x, y, r, petal, heart, n = 5) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    blob(g, x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75, r * 0.62, r * 0.42, a);
    g.fillStyle = petal;
    g.fill();
  }
  blob(g, x, y, r * 0.42);
  g.fillStyle = heart;
  g.fill();
}

function grassTile(g, rnd, x, y, even) {
  const pad = 2.6;
  const [l, d] = even ? ['#a9dc6a', '#83c14b'] : ['#93cd58', '#6fb03f'];
  // Edge of the turf, then the turf
  box(g, x - 50 + pad, y - 50 + pad + 3, 100 - pad * 2, 100 - pad * 2, 17);
  g.fillStyle = '#4b8332';
  g.fill();
  const grad = g.createLinearGradient(x - 40, y - 50, x + 40, y + 50);
  grad.addColorStop(0, l);
  grad.addColorStop(1, d);
  box(g, x - 50 + pad, y - 50 + pad, 100 - pad * 2, 100 - pad * 2 - 3, 17);
  g.fillStyle = grad;
  g.fill();
  g.save();
  g.clip();
  for (let i = 0; i < 4; i++) {
    blob(g, x + rnd(-44, 44), y + rnd(-44, 44), rnd(10, 26), rnd(6, 14), rnd(3));
    g.fillStyle = i % 2 ? 'rgba(255, 255, 190, 0.1)' : 'rgba(30, 90, 30, 0.09)';
    g.fill();
  }
  g.strokeStyle = 'rgba(48, 110, 38, 0.42)';
  g.lineWidth = 1.8;
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < 9; i++) {
    const [bx, by] = [x + rnd(-42, 42), y + rnd(-38, 42)];
    for (const s of [-1, 0, 1]) {
      g.moveTo(bx + s * 1.6, by);
      g.quadraticCurveTo(bx + s * 2.4, by - 4, bx + s * 5, by - rnd(6, 9));
    }
  }
  g.stroke();
  g.restore();
  g.strokeStyle = 'rgba(255, 255, 220, 0.34)';
  g.lineWidth = 2;
  box(g, x - 50 + pad + 1.4, y - 50 + pad + 1.4, 100 - pad * 2 - 2.8, 100 - pad * 2 - 6, 16);
  g.stroke();
  const luck = rnd();
  const [fx, fy] = [x + (rnd() < 0.5 ? -1 : 1) * rnd(26, 36), y + (rnd() < 0.5 ? -1 : 1) * rnd(26, 34)];
  if (luck < 0.16) flower(g, fx, fy, 6.5, '#ffffff', '#ffc93c');
  else if (luck < 0.26) flower(g, fx, fy, 6, '#ffb3d1', '#fff0a6');
  else if (luck < 0.33) flower(g, fx, fy, 5.6, '#ffe066', '#e8892b', 6);
  else if (luck < 0.4) {
    for (const [dx, dy, r] of [[0, 0, 5.5], [8, 3, 3.6]]) {
      blob(g, fx + dx, fy + dy + 1.6, r, r * 0.8);
      g.fillStyle = 'rgba(40, 60, 40, 0.35)';
      g.fill();
      blob(g, fx + dx, fy + dy, r, r * 0.78);
      g.fillStyle = '#c7ccc4';
      g.fill();
      blob(g, fx + dx - r * 0.25, fy + dy - r * 0.25, r * 0.45, r * 0.28);
      g.fillStyle = 'rgba(255, 255, 255, 0.6)';
      g.fill();
    }
  }
}

function lilyPad(g, x, y, r, turn, bloom) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  for (const [dy, fill] of [[3, 'rgba(8, 50, 80, 0.35)'], [0, '#5fb84a']]) {
    g.beginPath();
    g.moveTo(0, dy);
    g.arc(0, dy, r, 0.3, TAU - 0.3);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }
  g.strokeStyle = 'rgba(225, 255, 190, 0.6)';
  g.lineWidth = 1.4;
  g.beginPath();
  for (let i = 1; i < 7; i++) {
    const a = 0.3 + (i / 7) * (TAU - 0.6);
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
  }
  g.stroke();
  g.restore();
  if (bloom) {
    flower(g, x, y - 2, r * 0.62, '#ff9fc6', '#ffe27a', 7);
    flower(g, x, y - 3, r * 0.4, '#ffd3e4', '#ffc93c', 6);
  }
}

function lake(g, rnd, { x, y, w, h }) {
  // Sandy bank
  box(g, x - 7, y - 5, w + 14, h + 14, 34);
  g.fillStyle = '#9c7a45';
  g.fill();
  box(g, x - 7, y - 8, w + 14, h + 13, 34);
  g.fillStyle = '#ecd598';
  g.fill();
  g.save();
  g.clip();
  for (let i = 0; i < 90; i++) {
    blob(g, x + rnd(-6, w + 6), y + rnd(-6, h + 6), rnd(0.8, 1.8));
    g.fillStyle = 'rgba(150, 110, 60, 0.4)';
    g.fill();
  }
  g.restore();
  // Water, deep in the middle
  const water = g.createLinearGradient(x, y, x + w * 0.4, y + h);
  water.addColorStop(0, '#3fc6d8');
  water.addColorStop(0.55, '#2596c8');
  water.addColorStop(1, '#1c79b3');
  box(g, x + 4, y + 4, w - 8, h - 8, 27);
  g.fillStyle = water;
  g.fill();
  g.save();
  g.clip();
  const deep = g.createRadialGradient(x + w / 2, y + h / 2, 10, x + w / 2, y + h / 2, Math.max(w, h) * 0.6);
  deep.addColorStop(0, 'rgba(8, 62, 120, 0.42)');
  deep.addColorStop(1, 'rgba(8, 62, 120, 0)');
  g.fillStyle = deep;
  g.fillRect(x, y, w, h);
  // The bank throws a shadow on the water, the shallows shimmer
  g.strokeStyle = 'rgba(6, 50, 90, 0.4)';
  g.lineWidth = 13;
  box(g, x + 2, y - 1, w - 4, h + 14, 29);
  g.stroke();
  g.strokeStyle = 'rgba(190, 250, 255, 0.55)';
  g.lineWidth = 3;
  box(g, x + 11, y + 13, w - 22, h - 23, 22);
  g.stroke();
  // Squares, just visible
  g.strokeStyle = 'rgba(205, 245, 255, 0.34)';
  g.lineWidth = 2.6;
  g.setLineDash([9, 11]);
  g.beginPath();
  for (let i = CELL; i < w; i += CELL) {
    g.moveTo(x + i, y + 16);
    g.lineTo(x + i, y + h - 14);
  }
  for (let i = CELL; i < h; i += CELL) {
    g.moveTo(x + 14, y + i);
    g.lineTo(x + w - 14, y + i);
  }
  g.stroke();
  g.setLineDash([]);
  g.restore();
  // Stones and reeds on the bank
  const stones = Math.round((w + h) / 46);
  for (let i = 0; i < stones; i++) {
    const t = rnd((w + h) * 2);
    const [sx, sy] = t < w ? [x + t, y - 3] : t < w + h ? [x + w + 2, y + t - w] : t < w * 2 + h ? [x + t - w - h, y + h + 1] : [x - 2, y + t - w * 2 - h];
    const r = rnd(4, 8.5);
    blob(g, sx, sy + 2.5, r * 1.1, r * 0.8);
    g.fillStyle = 'rgba(60, 50, 40, 0.4)';
    g.fill();
    blob(g, sx, sy, r * 1.1, r * 0.82, rnd(1));
    g.fillStyle = ['#b9beb8', '#a5aaa6', '#cfcdbf'][Math.floor(rnd(3))];
    g.fill();
    blob(g, sx - r * 0.3, sy - r * 0.3, r * 0.5, r * 0.3);
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fill();
  }
  lilyPad(g, x + 25, y + h - 27, 15, 2.3, true);
  lilyPad(g, x + 47, y + h - 17, 9.5, 0.8, false);
  lilyPad(g, x + w - 24, y + 28, 13.5, 4.1, false);
  lilyPad(g, x + w - 43, y + 21, 8.5, 5.4, true);
}

function trap(g, x, y, color) {
  // A pit with a rope around it and pointed bamboo inside
  blob(g, x, y + 3, 42, 40);
  g.fillStyle = 'rgba(70, 48, 24, 0.42)';
  g.fill();
  blob(g, x, y, 39, 37);
  g.fillStyle = '#a97b49';
  g.fill();
  blob(g, x, y + 1.5, 33, 31);
  const pit = g.createRadialGradient(x, y + 10, 4, x, y, 34);
  pit.addColorStop(0, '#4a2f22');
  pit.addColorStop(1, '#1c100f');
  g.fillStyle = pit;
  g.fill();
  g.save();
  g.beginPath();
  g.ellipse(x, y + 1.5, 33, 31, 0, 0, Math.PI);
  g.lineTo(x - 33, y - 40);
  g.lineTo(x + 33, y - 40);
  g.closePath();
  g.clip();
  for (const [dx, dy, s] of [[-13, -5, 0.82], [4, -8, 0.82], [19, -3, 0.78], [-22, 10, 0.95], [-4, 9, 1], [13, 12, 0.98], [-13, 25, 1.08], [5, 27, 1.1], [23, 24, 0.95]]) {
    const [bx, by] = [x + dx, y + dy];
    const cane = g.createLinearGradient(bx - 5, 0, bx + 5, 0);
    cane.addColorStop(0, '#fff3c4');
    cane.addColorStop(0.5, '#e4bd6d');
    cane.addColorStop(1, '#a8752f');
    g.beginPath();
    g.moveTo(bx - 5 * s, by + 4);
    g.lineTo(bx, by - 25 * s);
    g.lineTo(bx + 5 * s, by + 4);
    g.closePath();
    g.fillStyle = cane;
    g.fill();
    g.strokeStyle = 'rgba(45, 22, 14, 0.9)';
    g.lineWidth = 1.7;
    g.stroke();
  }
  g.restore();
  // Rope in the colour of its owner
  g.strokeStyle = color.dark;
  g.lineWidth = 7.5;
  blob(g, x, y + 1.5, 36, 34);
  g.stroke();
  g.strokeStyle = color.rim;
  g.lineWidth = 5;
  blob(g, x, y + 0.8, 36, 34);
  g.stroke();
  g.strokeStyle = color.light;
  g.lineWidth = 1.8;
  g.setLineDash([5, 6]);
  blob(g, x, y + 0.2, 36, 34);
  g.stroke();
  g.setLineDash([]);
}

function paw(g, x, y, s, fill) {
  g.fillStyle = fill;
  blob(g, x, y + s * 0.32, s * 0.52, s * 0.42);
  g.fill();
  for (const [dx, dy, r] of [[-0.62, -0.08, 0.2], [-0.24, -0.46, 0.22], [0.24, -0.46, 0.22], [0.62, -0.08, 0.2]]) {
    blob(g, x + dx * s, y + dy * s, r * s, r * s * 1.25, dx * 0.5);
    g.fill();
  }
}

function den(g, rnd, x, y, color) {
  const glow = g.createRadialGradient(x, y, 20, x, y, 66);
  glow.addColorStop(0, `${color.glow}cc`);
  glow.addColorStop(1, `${color.glow}00`);
  g.fillStyle = glow;
  g.fillRect(x - 66, y - 66, 132, 132);
  blob(g, x, y + 36, 47, 11);
  g.fillStyle = 'rgba(20, 40, 20, 0.4)';
  g.fill();
  // A mound of rock with a doorway
  const mound = () => {
    g.beginPath();
    g.moveTo(x - 45, y + 38);
    g.bezierCurveTo(x - 50, y + 14, x - 41, y - 8, x - 31, y - 16);
    g.bezierCurveTo(x - 27, y - 33, x - 12, y - 42, x + 2, y - 41);
    g.bezierCurveTo(x + 18, y - 42, x + 30, y - 30, x + 32, y - 14);
    g.bezierCurveTo(x + 45, y - 4, x + 48, y + 16, x + 45, y + 38);
    g.closePath();
  };
  const rock = g.createLinearGradient(x - 30, y - 42, x + 26, y + 40);
  rock.addColorStop(0, '#d5d7e2');
  rock.addColorStop(0.5, '#9698a8');
  rock.addColorStop(1, '#5f606f');
  mound();
  g.fillStyle = rock;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(50, 46, 62, 0.42)';
  g.lineWidth = 2.2;
  g.beginPath();
  for (const [ax, ay, bx, by, cx, cy] of [[-46, 14, -34, 10, -26, 18], [-31, -16, -24, -8, -12, -14], [32, -14, 22, -8, 14, -16], [46, 12, 36, 8, 29, 17], [-4, -41, -2, -32, -8, -26], [-38, 28, -30, 25, -26, 30], [40, 28, 33, 24, 27, 31]]) {
    g.moveTo(x + ax, y + ay);
    g.quadraticCurveTo(x + bx, y + by, x + cx, y + cy);
  }
  g.stroke();
  for (const [dx, dy, r] of [[-26, -24, 11], [14, -38, 13], [36, -4, 9]]) {
    blob(g, x + dx, y + dy, r, r * 0.55, dx * 0.01);
    g.fillStyle = '#79b647';
    g.fill();
    blob(g, x + dx - 2, y + dy - 1.5, r * 0.6, r * 0.26, dx * 0.01);
    g.fillStyle = '#a5d96a';
    g.fill();
  }
  g.restore();
  mound();
  g.strokeStyle = '#38303f';
  g.lineWidth = 2.6;
  g.stroke();
  const door = (grow) => {
    g.beginPath();
    g.moveTo(x - 22 - grow, y + 38);
    g.lineTo(x - 22 - grow, y + 10);
    g.bezierCurveTo(x - 22 - grow, y - 17 - grow, x + 22 + grow, y - 17 - grow, x + 22 + grow, y + 10);
    g.lineTo(x + 22 + grow, y + 38);
    g.closePath();
  };
  door(4.5);
  g.fillStyle = color.rim;
  g.fill();
  g.strokeStyle = color.dark;
  g.lineWidth = 2.2;
  g.stroke();
  const dark = g.createLinearGradient(x, y - 14, x, y + 38);
  dark.addColorStop(0, '#120a18');
  dark.addColorStop(1, color.dark);
  door(0);
  g.fillStyle = dark;
  g.fill();
  g.save();
  g.shadowColor = color.glow;
  g.shadowBlur = 16;
  paw(g, x, y + 16, 15.5, color.light);
  g.restore();
  for (let i = 0; i < 6; i++) {
    const s = i < 3 ? -1 : 1;
    const r = rnd(4.5, 7);
    const [px, py] = [x + s * (28 + (i % 3) * 7), y + 37 + rnd(-2, 2)];
    blob(g, px, py, r, r * 0.75);
    g.fillStyle = '#b8bac6';
    g.fill();
    g.strokeStyle = '#4b4756';
    g.lineWidth = 1.5;
    g.stroke();
  }
}

function frame(g, layout) {
  const { w, h } = layout;
  g.save();
  g.shadowColor = 'rgba(0, 0, 0, 0.55)';
  g.shadowBlur = 34;
  g.shadowOffsetY = 14;
  box(g, 6, 6, w - 12, h - 12, 44);
  g.fillStyle = '#5b3518';
  g.fill();
  g.restore();
  const wood = g.createLinearGradient(0, 0, w, h);
  wood.addColorStop(0, '#c98d4e');
  wood.addColorStop(0.5, '#9a6231');
  wood.addColorStop(1, '#70421e');
  box(g, 6, 4, w - 12, h - 14, 44);
  g.fillStyle = wood;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(60, 30, 10, 0.24)';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = -h; i < w + h; i += 23) {
    g.moveTo(i, 0);
    g.bezierCurveTo(i + 22, h * 0.3, i - 20, h * 0.7, i + 12, h);
  }
  g.stroke();
  g.restore();
  g.strokeStyle = 'rgba(255, 230, 180, 0.6)';
  g.lineWidth = 3;
  box(g, 10, 8, w - 20, h - 22, 41);
  g.stroke();
  // The hollow the meadow lies in
  box(g, EDGE - 9, EDGE - 9, w - EDGE * 2 + 18, h - EDGE * 2 + 18, 26);
  g.fillStyle = '#33200f';
  g.fill();
  box(g, EDGE - 5, EDGE - 4, w - EDGE * 2 + 10, h - EDGE * 2 + 9, 22);
  g.fillStyle = '#3f6d2b';
  g.fill();
}

const FRESH = [['#6fbf4a', '#4c9a36'], ['#4fa83f', '#34812f'], ['#86cf55', '#5da63c']];

/** Bushes on the corners and rims, over the frame but never over a square. */
function overgrowth(g, rnd, { w, h }) {
  const corners = [[14, 16, 2.35], [w - 14, 16, -2.35], [16, h - 20, 0.8], [w - 16, h - 20, -0.8]];
  corners.forEach(([x, y, turn], i) => {
    bush(g, rnd, x, y, i < 2 ? 46 : 50, turn + Math.PI, FRESH);
    flower(g, x + (x < w / 2 ? 7 : -7), y + (y < h / 2 ? 6 : -6), 10, i % 2 ? '#ff8fb8' : '#fff3f8', '#ffd23f', 6);
  });
  for (const [x, y, turn] of [[w * 0.3, 7, 0], [w * 0.72, 7, 0.3], [4, h * 0.36, -Math.PI / 2], [w - 4, h * 0.63, Math.PI / 2], [w * 0.66, h - 13, Math.PI], [w * 0.24, h - 13, Math.PI]]) {
    bush(g, rnd, x, y, 25, turn, FRESH);
  }
}

/** The whole board. The canvas must already be scaled to units. colors: palette of [side 0, side 1]. */
export function paintBoard(g, layout, colors) {
  const rnd = dice(4177);
  frame(g, layout);
  layout.centres.forEach(([x, y], sq) => {
    if (!WATER[sq]) grassTile(g, rnd, x, y, (rowOf(sq) + colOf(sq)) % 2 === 0);
  });
  for (const one of layout.lakes) lake(g, rnd, one);
  layout.centres.forEach(([x, y], sq) => {
    if (TRAP_OF[sq] >= 0) trap(g, x, y, colors[TRAP_OF[sq]]);
  });
  DENS.forEach((sq, side) => den(g, rnd, ...layout.centres[sq], colors[side]));
  overgrowth(g, rnd, layout);
}

/** The jungle behind the board, in pixels. */
export function paintJungle(g, w, h, unit) {
  const rnd = dice(911);
  const sky = g.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.45, Math.hypot(w, h) * 0.62);
  sky.addColorStop(0, '#3f8a56');
  sky.addColorStop(0.55, '#1d5440');
  sky.addColorStop(1, '#0a2626');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  // Shafts of light
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const x = w * (0.05 + i * 0.24) + rnd(-20, 20);
    const beam = g.createLinearGradient(x, 0, x - h * 0.3, h);
    beam.addColorStop(0, 'rgba(255, 245, 170, 0.13)');
    beam.addColorStop(1, 'rgba(255, 245, 170, 0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + w * 0.07, 0);
    g.lineTo(x - h * 0.24, h);
    g.lineTo(x - h * 0.44, h);
    g.closePath();
    g.fill();
  }
  g.restore();
  // Three layers of leaves growing in from the rim, the nearest darkest
  const layers = [
    { n: 34, size: 1.5, greens: [['#2c7a4d', '#1e6240'], ['#357f45', '#22663a']], out: 0.02 },
    { n: 30, size: 2.1, greens: [['#1c5f41', '#134a36'], ['#24693f', '#175237']], out: 0.03 },
    { n: 22, size: 2.6, greens: [['#0d3f33', '#082e29'], ['#114a36', '#0a352b']], out: 0.06 },
  ];
  for (const { n, size, greens, out } of layers) {
    for (let i = 0; i < n; i++) {
      const t = ((i + rnd(0.1, 0.9)) / n) * (w + h) * 2;
      const [x, y, turn] = t < w ? [t, -h * out, Math.PI] : t < w + h ? [w * (1 + out), t - w, -Math.PI / 2] : t < w * 2 + h ? [t - w - h, h * (1 + out), 0] : [-w * out, t - w * 2 - h, Math.PI / 2];
      g.save();
      g.translate(x, y);
      g.rotate(turn + rnd(-0.6, 0.6));
      const pair = greens[Math.floor(rnd(greens.length))];
      const len = unit * size * rnd(0.7, 1.2);
      leaf(g, len, len * 0.27, pair[0], pair[1], 'rgba(170, 230, 160, 0.12)');
      g.restore();
    }
  }
  const dim = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  dim.addColorStop(0, 'rgba(3, 16, 18, 0)');
  dim.addColorStop(1, 'rgba(3, 16, 18, 0.55)');
  g.fillStyle = dim;
  g.fillRect(0, 0, w, h);
}
