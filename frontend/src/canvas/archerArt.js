// Artwork of "Rối Gỗ Bắn Cung": a water-puppet stage. Lacquered wood, brass pins, painted robes, four landscapes.
import { ARENA, ARROWS, GIFTS } from '../../shared/archerData.js';
import {
  ELBOW_BOW,
  ELBOW_STRING,
  FOOT_BACK,
  FOOT_FRONT,
  HAND_BOW,
  HAND_STRING,
  HEAD,
  HEAD_R,
  HIP,
  KNEE_BACK,
  KNEE_FRONT,
  NECK,
} from '../../shared/archerRules.js';
import { makeCanvas, roundRect } from './bombArt';
import { critterLook, drawCritterHead } from './critters';

export const U = 50; // World pixels per unit
export const WORLD_W = ARENA.W * U;
export const WORLD_H = ARENA.H * U;
export const px = (x) => x * U;
export const py = (y) => (ARENA.TOP - y) * U;
export const WATER_Y = py(0);

const INK = '#2a1b2c';
const TAU = Math.PI * 2;

const noise = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export const THEMES = [
  {
    sky: ['#2f5d8c', '#8fb7c9', '#ffd9a8', '#ffb38a'],
    sun: { x: 690, y: 330, r: 46, color: '#fff2cf', glow: 'rgba(255, 214, 150, 0.75)' },
    water: ['#5b9aa0', '#1f4f63'], foam: '#e7fff4', far: '#8aa6b4', mid: '#5e8790', near: '#33606a',
    petal: ['#ffc2d6', '#ff9dbd'], light: 0, haze: 'rgba(255, 214, 170, 0.35)',
  },
  {
    sky: ['#0d1230', '#1d2350', '#4a2f66', '#8c4668'],
    sun: { x: 800, y: 110, r: 30, color: '#fff6dc', glow: 'rgba(190, 200, 255, 0.4)' },
    water: ['#3a3266', '#141433'], foam: '#ffd9a0', far: '#2c2a58', mid: '#241f45', near: '#191634',
    petal: ['#ffcf6b', '#ff9a4d'], light: 1, haze: 'rgba(255, 150, 90, 0.2)',
  },
  {
    sky: ['#3f86b8', '#8cc3d8', '#d6efe9', '#f7f7e4'],
    sun: { x: 300, y: 170, r: 40, color: '#ffffff', glow: 'rgba(255, 255, 235, 0.7)' },
    water: ['#4fb3ae', '#176a78'], foam: '#f2fffb', far: '#a5cbd0', mid: '#6da3a5', near: '#3f7770',
    petal: ['#ffffff', '#dff5ee'], light: 0, haze: 'rgba(235, 255, 250, 0.45)',
  },
  {
    sky: ['#4a94cf', '#9fd3ea', '#fff0c2', '#ffe08f'],
    sun: { x: 500, y: 300, r: 52, color: '#fffbe2', glow: 'rgba(255, 233, 150, 0.8)' },
    water: ['#c3a24a', '#6d5a24'], foam: '#fff6cf', far: '#8fb67a', mid: '#c9b14c', near: '#8f8130',
    petal: ['#ffe58a', '#fff3c0'], light: 0, haze: 'rgba(255, 236, 170, 0.4)',
  },
];

const oval = (g, x, y, rx, ry, rot = 0) => {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
};

function inked(g, fill, line = 2) {
  g.fillStyle = fill;
  g.fill();
  if (!line) return;
  g.lineWidth = line;
  g.strokeStyle = INK;
  g.stroke();
}

export function glow(g, x, y, r, color) {
  const l = g.createRadialGradient(x, y, 0, x, y, r);
  l.addColorStop(0, color);
  l.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = l;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
}

// ── Landscapes ──────────────────────────────────────────────────

function hills(g, color, base, tall, seed, step = 46) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, WATER_Y);
  for (let x = 0; x <= WORLD_W + step; x += step) {
    const h = tall * (0.35 + 0.65 * noise(seed + x));
    g.quadraticCurveTo(x - step / 2, base - h * 1.12, x, base - tall * (0.3 + 0.5 * noise(seed + x + 7)));
  }
  g.lineTo(WORLD_W, WATER_Y);
  g.fill();
}

function karst(g, color, x, w, h, seed) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x - w / 2, WATER_Y);
  g.bezierCurveTo(x - w * 0.5, WATER_Y - h * 0.55, x - w * (0.32 + noise(seed) * 0.1), WATER_Y - h, x - w * 0.05, WATER_Y - h);
  g.bezierCurveTo(x + w * 0.24, WATER_Y - h * 1.02, x + w * 0.28, WATER_Y - h * 0.72, x + w * 0.38, WATER_Y - h * 0.5);
  g.quadraticCurveTo(x + w * 0.5, WATER_Y - h * 0.3, x + w * 0.52, WATER_Y);
  g.fill();
}

function tiledRoof(g, x, y, w, h, tile, edge) {
  g.beginPath();
  g.moveTo(x - w / 2 - 14, y + 3);
  g.quadraticCurveTo(x - w / 2, y - 4, x - w * 0.3, y - h);
  g.lineTo(x + w * 0.3, y - h);
  g.quadraticCurveTo(x + w / 2, y - 4, x + w / 2 + 14, y + 3);
  g.lineTo(x + w / 2, y + 8);
  g.lineTo(x - w / 2, y + 8);
  g.closePath();
  g.fillStyle = tile;
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = 3;
  g.stroke();
}

function lotus(g, x, y, s, open = 1) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.fillStyle = '#ffa7c4';
  for (const a of [-0.95, -0.5, 0, 0.5, 0.95]) {
    g.save();
    g.rotate(a * open);
    oval(g, 0, -11, 5, 12);
    g.fill();
    g.restore();
  }
  g.fillStyle = '#ffd3e0';
  for (const a of [-0.45, 0, 0.45]) {
    g.save();
    g.rotate(a * open);
    oval(g, 0, -8, 4, 9);
    g.fill();
    g.restore();
  }
  g.restore();
}

function palm(g, x, base, h, color, lean) {
  g.strokeStyle = color;
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x, base);
  g.quadraticCurveTo(x + lean * 0.3, base - h * 0.6, x + lean, base - h);
  g.stroke();
  g.lineWidth = 4;
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI + (i * Math.PI) / 8;
    g.beginPath();
    g.moveTo(x + lean, base - h);
    g.quadraticCurveTo(x + lean + Math.cos(a) * 26, base - h + Math.sin(a) * 26 - 8, x + lean + Math.cos(a) * 44, base - h + Math.sin(a) * 18 + 16);
    g.stroke();
  }
}

export function lantern(g, x, y, r, color, lit) {
  if (lit) glow(g, x, y, r * 4.5, 'rgba(255, 150, 60, 0.42)');
  const body = g.createRadialGradient(x, y, r * 0.1, x, y, r);
  body.addColorStop(0, lit ? '#fff0b0' : '#ffd0a0');
  body.addColorStop(1, color);
  oval(g, x, y, r, r * 0.82);
  g.fillStyle = body;
  g.fill();
  g.strokeStyle = 'rgba(80, 20, 20, 0.4)';
  g.lineWidth = 1;
  for (const k of [0.35, 0.75]) {
    oval(g, x, y, r * k, r * 0.82);
    g.stroke();
  }
  g.fillStyle = '#c98b2c';
  g.fillRect(x - r * 0.35, y - r * 0.95, r * 0.7, r * 0.2);
  g.fillRect(x - r * 0.35, y + r * 0.75, r * 0.7, r * 0.2);
  g.fillRect(x - 0.8, y + r * 0.9, 1.6, r * 0.8);
}

const SCENERY = [
  // Lotus pond at sunset, with a water pavilion
  (g, t) => {
    hills(g, t.far, 420, 150, 3, 90);
    hills(g, t.mid, 455, 90, 41, 60);
    g.save();
    g.globalAlpha = 0.8;
    const x = 500;
    g.fillStyle = '#4d5f68';
    for (const dx of [-62, -24, 24, 62]) g.fillRect(x + dx - 4, 408, 8, 94);
    g.fillStyle = '#6c5a5c';
    g.fillRect(x - 92, 480, 184, 12);
    tiledRoof(g, x, 408, 190, 34, '#a3503f', '#74362f');
    g.fillStyle = '#5f4b50';
    g.fillRect(x - 48, 350, 96, 26);
    tiledRoof(g, x, 350, 118, 32, '#b35a45', '#74362f');
    g.restore();
    for (let i = 0; i < 46; i++) {
      const n = noise(i * 3);
      const x2 = noise(i * 7 + 2) * WORLD_W;
      const y = 484 + n * 24;
      oval(g, x2, y, 16 + n * 16, 4 + n * 3);
      g.fillStyle = i % 3 ? '#4c8a5d' : '#67a567';
      g.fill();
      if (i % 5 === 0) {
        g.strokeStyle = '#3c7550';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x2, y);
        g.lineTo(x2 + 3, y - 22);
        g.stroke();
        lotus(g, x2 + 3, y - 20, 0.8 + n * 0.5);
      }
    }
  },
  // Old town by night, strings of lanterns
  (g, t) => {
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(255, 255, 255, ${0.2 + noise(i) * 0.6})`;
      oval(g, noise(i + 60) * WORLD_W, noise(i + 120) * 260, 0.6 + noise(i + 180), 0.6 + noise(i + 180));
      g.fill();
    }
    hills(g, t.far, 430, 120, 9, 110);
    let x = -30;
    for (let i = 0; x < WORLD_W; i++) {
      const w = 84 + noise(i + 5) * 46;
      const h = 92 + noise(i + 15) * 74;
      const top = WATER_Y - 8 - h;
      g.fillStyle = ['#7a5a35', '#6b4a3a', '#80623a', '#5d4a4a'][i % 4];
      g.fillRect(x, top, w, h);
      g.fillStyle = 'rgba(12, 8, 30, 0.42)';
      g.fillRect(x, top, w, h);
      tiledRoof(g, x + w / 2, top, w + 6, 22, '#4b2f3c', '#2d1b2b');
      for (let k = 0; k < 3; k++) {
        const wx = x + 14 + (k * (w - 28)) / 3;
        const lit = noise(i * 9 + k) > 0.35;
        g.fillStyle = lit ? '#ffc766' : '#33263f';
        g.fillRect(wx, top + 24, 15, 22);
        if (lit) glow(g, wx + 7, top + 35, 34, 'rgba(255, 170, 70, 0.28)');
        if (h > 120) {
          g.fillStyle = noise(i * 5 + k) > 0.4 ? '#ffb050' : '#33263f';
          g.fillRect(wx, top + 66, 15, 30);
        }
      }
      x += w;
    }
    const colors = ['#e8503a', '#f0a52c', '#c93a6b', '#3fa27d', '#e8703a'];
    for (const [y, sag, off] of [[66, 58, 0], [34, 40, 70]]) {
      g.strokeStyle = 'rgba(20, 10, 30, 0.8)';
      g.lineWidth = 1.6;
      g.beginPath();
      for (let k = 0; k <= 40; k++) {
        const xx = (k / 40) * WORLD_W;
        g.lineTo(xx, y + Math.abs(Math.sin((xx / WORLD_W) * Math.PI * 3)) * sag);
      }
      g.stroke();
      for (let k = 0; k < 12; k++) {
        const xx = off + 40 + k * 86;
        lantern(g, xx, y + Math.abs(Math.sin((xx / WORLD_W) * Math.PI * 3)) * sag + 14, 10, colors[k % 5], true);
      }
    }
  },
  // Limestone bay in the morning
  (g, t) => {
    for (const [x, w, h, s] of [[120, 190, 210, 1], [360, 150, 170, 2], [610, 230, 250, 3], [880, 200, 200, 4]]) karst(g, t.far, x, w, h, s);
    g.fillStyle = t.haze;
    g.fillRect(0, 330, WORLD_W, 180);
    for (const [x, w, h, s] of [[-10, 210, 250, 5], [470, 130, 120, 6], [760, 150, 160, 7], [1010, 210, 270, 8]]) karst(g, t.mid, x, w, h, s);
    for (const [x, s] of [[330, 1], [640, 0.7]]) {
      g.save();
      g.translate(x, WATER_Y - 6);
      g.scale(s, s);
      g.fillStyle = '#7c4a33';
      g.beginPath();
      g.moveTo(-34, -8);
      g.quadraticCurveTo(0, 14, 38, -10);
      g.lineTo(28, 6);
      g.lineTo(-26, 6);
      g.fill();
      for (const [sx, sh, sw] of [[-14, 52, 24], [12, 66, 30]]) {
        g.fillStyle = '#c8683f';
        g.beginPath();
        g.moveTo(sx, -8);
        g.lineTo(sx, -8 - sh);
        g.quadraticCurveTo(sx + sw * 1.2, -sh * 0.7, sx + sw, -12);
        g.fill();
        g.strokeStyle = 'rgba(90, 40, 25, 0.55)';
        g.lineWidth = 1.4;
        for (const k of [0.25, 0.5, 0.75]) {
          g.beginPath();
          g.moveTo(sx, -8 - sh * k);
          g.lineTo(sx + sw * (1.05 - k * 0.35), -10 - sh * k * 0.86);
          g.stroke();
        }
      }
      g.restore();
    }
  },
  // Ripe rice, palms and kites
  (g, t) => {
    hills(g, '#a9c6b4', 400, 130, 21, 120);
    hills(g, t.far, 430, 80, 33, 80);
    for (let k = 0; k < 5; k++) {
      g.fillStyle = ['#d9c25a', '#c9ad45', '#dcc968', '#bfa03a', '#ab8f33'][k];
      g.beginPath();
      g.moveTo(0, WATER_Y);
      for (let x = 0; x <= WORLD_W; x += 40) g.lineTo(x, 432 + k * 15 + Math.sin(x * 0.009 + k * 1.7) * 10);
      g.lineTo(WORLD_W, WATER_Y);
      g.fill();
    }
    palm(g, 88, 450, 130, '#4e6b3a', 18);
    palm(g, 930, 446, 150, '#4e6b3a', -22);
    palm(g, 878, 452, 100, '#5c7a42', 10);
    g.fillStyle = '#8a5a34';
    g.fillRect(196, 418, 60, 30);
    tiledRoof(g, 226, 420, 74, 22, '#c98a48', '#8a5a34');
    for (const [x, y, c, s] of [[210, 110, '#e8503a', 1], [760, 80, '#3f8fd0', 0.8]]) {
      g.save();
      g.translate(x, y);
      g.rotate(-0.3);
      g.scale(s, s);
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(-34, 0);
      g.quadraticCurveTo(0, -26, 34, 0);
      g.quadraticCurveTo(0, -6, -34, 0);
      g.fill();
      g.fillStyle = '#ffe08a';
      g.beginPath();
      g.moveTo(-14, 4);
      g.quadraticCurveTo(0, 26, 14, 4);
      g.quadraticCurveTo(0, 10, -14, 4);
      g.fill();
      g.strokeStyle = 'rgba(70, 60, 60, 0.5)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, 6);
      g.quadraticCurveTo(30, 150, 90, 300);
      g.stroke();
      g.restore();
    }
  },
];

export function buildBackdrop(map, scale) {
  const t = THEMES[map] || THEMES[0];
  const canvas = makeCanvas(WORLD_W * scale, WORLD_H * scale);
  const g = canvas.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  const sky = g.createLinearGradient(0, 0, 0, WATER_Y);
  t.sky.forEach((c, i) => sky.addColorStop(i / (t.sky.length - 1), c));
  g.fillStyle = sky;
  g.fillRect(0, 0, WORLD_W, WORLD_H);
  glow(g, t.sun.x, t.sun.y, t.sun.r * 5, t.sun.glow);
  oval(g, t.sun.x, t.sun.y, t.sun.r, t.sun.r);
  g.fillStyle = t.sun.color;
  g.fill();
  if (!t.light) {
    for (let i = 0; i < 7; i++) {
      const x = noise(i + 31 + map * 10) * WORLD_W;
      const y = 40 + noise(i + 51 + map * 10) * 190;
      const w = 60 + noise(i + 71) * 90;
      g.fillStyle = 'rgba(255, 255, 255, 0.34)';
      g.beginPath();
      for (const [dx, dy, k] of [[0, 0, 1], [w * 0.3, -7, 0.55], [-w * 0.3, 4, 0.6]]) {
        g.moveTo(x + dx + w * k * 0.6, y + dy);
        g.ellipse(x + dx, y + dy, w * k * 0.6, 8 * k + 3, 0, 0, TAU);
      }
      g.fill();
    }
  }
  SCENERY[map]?.(g, t);
  const haze = g.createLinearGradient(0, WATER_Y - 130, 0, WATER_Y);
  haze.addColorStop(0, 'rgba(0, 0, 0, 0)');
  haze.addColorStop(1, t.haze);
  g.fillStyle = haze;
  g.fillRect(0, WATER_Y - 130, WORLD_W, 130);
  // The far part of the water
  const w = g.createLinearGradient(0, WATER_Y - 12, 0, WORLD_H);
  w.addColorStop(0, t.water[0]);
  w.addColorStop(1, t.water[1]);
  g.fillStyle = w;
  g.fillRect(0, WATER_Y - 12, WORLD_W, WORLD_H);
  return canvas;
}

/** The water in front, drawn over whatever sinks in it. */
export function drawWater(g, map, time) {
  const t = THEMES[map] || THEMES[0];
  for (let k = 0; k < 3; k++) {
    const y = WATER_Y + k * 15;
    g.beginPath();
    g.moveTo(-20, WORLD_H + 20);
    for (let x = -20; x <= WORLD_W + 20; x += 20) g.lineTo(x, y + Math.sin(x * 0.02 + time * (1.3 - k * 0.25) + k * 2) * 3 + Math.sin(x * 0.047 - time * 0.9) * 1.6);
    g.lineTo(WORLD_W + 20, WORLD_H + 20);
    g.closePath();
    g.globalAlpha = 0.5;
    g.fillStyle = t.water[k ? 1 : 0];
    g.fill();
    g.globalAlpha = 0.32 - k * 0.08;
    g.lineWidth = 2;
    g.strokeStyle = t.foam;
    g.stroke();
  }
  g.globalAlpha = 0.28;
  g.fillStyle = t.foam;
  for (let i = 0; i < 22; i++) {
    const x = (noise(i) * WORLD_W + time * (6 + noise(i + 4) * 10)) % WORLD_W;
    const y = WATER_Y + 9 + noise(i + 9) * 38;
    g.fillRect(x, y, 14 + noise(i + 2) * 26, 1.6);
  }
  g.globalAlpha = 1;
}

// ── Perches ─────────────────────────────────────────────────────

const WOOD = ['#c98d54', '#a86c3b', '#7b4a28'];

function bamboo(g, x1, y1, x2, y2, w, color = '#b9b15a') {
  g.lineCap = 'round';
  for (const [lw, c] of [[w + 3.5, INK], [w, color]]) {
    g.lineWidth = lw;
    g.strokeStyle = c;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }
  const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 34));
  const a = Math.atan2(y2 - y1, x2 - x1);
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(70, 60, 20, 0.6)';
  for (let i = 1; i < n; i++) {
    const x = x1 + ((x2 - x1) * i) / n;
    const y = y1 + ((y2 - y1) * i) / n;
    g.beginPath();
    g.moveTo(x - Math.sin(a) * w * 0.5, y + Math.cos(a) * w * 0.5);
    g.lineTo(x + Math.sin(a) * w * 0.5, y - Math.cos(a) * w * 0.5);
    g.stroke();
  }
}

function plank(g, w, h, colors = WOOD) {
  g.beginPath();
  roundRect(g, -w, 0, w * 2, h, 4);
  inked(g, colors[0], 2.4);
  g.fillStyle = colors[1];
  g.fillRect(-w + 2, h * 0.55, w * 2 - 4, h * 0.45 - 2);
  g.strokeStyle = 'rgba(60, 30, 15, 0.45)';
  g.lineWidth = 1.4;
  g.beginPath();
  for (let x = -w + 22; x < w - 6; x += 24) {
    g.moveTo(x, 2);
    g.lineTo(x, h - 2);
  }
  g.stroke();
  g.fillStyle = 'rgba(255, 240, 200, 0.4)';
  g.fillRect(-w + 3, 2, w * 2 - 6, 2.4);
}

/** Drawn behind the puppets. floor: { x, y, a, kind } in world units. */
export function drawPerch(g, perch, floor, w, h, time) {
  const x = px(floor.x);
  const y = py(floor.y);
  const W2 = w * U;
  const H2 = h * U;
  g.lineJoin = 'round';
  if (perch.kind === 'choi') {
    for (const s of [-1, 1]) bamboo(g, x + s * W2 * 0.72, y + H2, x + s * W2 * 0.86, WORLD_H + 8, 8);
    if (WATER_Y - y > 80) {
      bamboo(g, x - W2 * 0.76, y + H2 + 26, x + W2 * 0.8, y + H2 + 74, 5, '#a59d4c');
      bamboo(g, x + W2 * 0.76, y + H2 + 26, x - W2 * 0.8, y + H2 + 74, 5, '#a59d4c');
    }
  } else if (perch.kind === 'cot') {
    const bottom = WORLD_H + 6;
    g.beginPath();
    roundRect(g, x - 15, y + 8, 30, bottom - y, 6);
    inked(g, '#8a5a36', 2.4);
    g.fillStyle = 'rgba(255, 220, 170, 0.2)';
    g.fillRect(x - 10, y + 16, 5, bottom - y);
    g.strokeStyle = 'rgba(50, 25, 12, 0.5)';
    g.lineWidth = 2;
    for (let yy = y + 44; yy < bottom; yy += 52) {
      oval(g, x + 3, yy, 5, 9);
      g.stroke();
    }
    g.fillStyle = '#c43d33';
    g.fillRect(x - 15, y + 28, 30, 7);
  } else if (perch.kind === 'du') {
    const c = Math.cos(floor.a);
    const s = Math.sin(floor.a);
    g.strokeStyle = INK;
    for (const k of [-0.82, 0.82]) {
      const rx = x + k * W2 * c;
      const ry = y - k * W2 * s;
      for (const [lw, color] of [[5, INK], [2.6, '#d9b577']]) {
        g.lineWidth = lw;
        g.strokeStyle = color;
        g.beginPath();
        g.moveTo(rx, ry);
        g.lineTo(rx - s * 620, ry - c * 620);
        g.stroke();
      }
    }
  } else if (perch.kind === 'mai') {
    for (const s of [-1, 1]) {
      g.beginPath();
      g.rect(x + s * W2 * 0.55 - 7, y + 10, 14, WORLD_H - y);
      inked(g, '#9a4a35', 2.2);
    }
    g.fillStyle = 'rgba(60, 30, 25, 0.55)';
    g.fillRect(x - W2 * 0.55, y + H2 + 12, W2 * 1.1, 7);
  } else if (perch.kind === 'con') {
    const dir = perch.mirror ? -1 : 1;
    const cx = px(perch.x);
    const cy = py(perch.y);
    const r = 1.35 * U;
    const spin = (time + perch.phase) * 0.6;
    for (const s of [-1, 1]) bamboo(g, cx, cy, cx + s * 40, WORLD_H + 6, 7, '#9a9148');
    for (const [lw, c] of [[7, INK], [3.8, '#b9b15a']]) {
      g.lineWidth = lw;
      g.strokeStyle = c;
      oval(g, cx, cy, r, r);
      g.stroke();
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = spin + (i * Math.PI) / 3;
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * r * dir, cy - Math.sin(a) * r);
      }
      g.stroke();
    }
    for (let i = 1; i < 6; i++) {
      const a = spin + (i * Math.PI) / 3;
      g.save();
      g.translate(cx + Math.cos(a) * r * dir, cy - Math.sin(a) * r);
      g.beginPath();
      roundRect(g, -9, -5, 18, 12, 3);
      inked(g, '#a86c3b', 2);
      g.restore();
    }
    oval(g, cx, cy, 8, 8);
    inked(g, '#d8a24a', 2.2);
  }

  g.save();
  g.translate(x, y);
  g.rotate(-floor.a);
  if (perch.kind === 'be') {
    for (let i = 0; i < 9; i++) {
      oval(g, -W2 + 8 + (i * (W2 * 2 - 16)) / 8, H2 * 0.5, 8, H2 * 0.5);
      inked(g, i % 2 ? '#a9a24e' : '#c3bb66', 2);
    }
    plank(g, W2, H2 * 0.42, ['#cfc771', '#a59d4c', '#7f7836']);
    g.strokeStyle = '#8a5a34';
    g.lineWidth = 4;
    g.beginPath();
    for (const k of [-0.7, 0.7]) {
      g.moveTo(k * W2, -1);
      g.lineTo(k * W2, H2 * 0.5);
    }
    g.stroke();
  } else if (perch.kind === 'rua') {
    const dir = Math.cos((time + perch.phase) * 0.42) * (perch.mirror ? -1 : 1) >= 0 ? 1 : -1;
    const paddle = Math.sin(time * 4) * 6;
    g.save();
    g.scale(dir, 1);
    oval(g, W2 * 0.55, H2 + 10 + paddle * 0.4, 18, 7, 0.5);
    inked(g, '#6fa05a');
    oval(g, -W2 * 0.7, H2 + 8 - paddle * 0.4, 16, 6, -0.5);
    inked(g, '#6fa05a');
    oval(g, W2 + 16, 6 + Math.sin(time * 1.7) * 2, 17, 13, -0.2);
    inked(g, '#86bb6c', 2.4);
    oval(g, W2 + 22, 2 + Math.sin(time * 1.7) * 2, 3.4, 4);
    inked(g, '#fff', 1.4);
    oval(g, W2 + 23, 2.6 + Math.sin(time * 1.7) * 2, 1.7, 2.3);
    g.fillStyle = INK;
    g.fill();
    g.beginPath();
    g.moveTo(-W2 - 6, H2 + 8);
    g.quadraticCurveTo(-W2, 0, -W2 * 0.8, 0);
    g.lineTo(W2 * 0.8, 0);
    g.quadraticCurveTo(W2, 0, W2 + 6, H2 + 8);
    g.closePath();
    inked(g, '#4f7d4c', 2.6);
    g.strokeStyle = '#345c3a';
    g.lineWidth = 2.6;
    g.beginPath();
    for (let i = -2; i <= 2; i++) {
      g.moveTo(i * W2 * 0.36 - 9, 3);
      g.lineTo(i * W2 * 0.38, H2 * 0.7);
      g.lineTo(i * W2 * 0.36 + 9, 3);
    }
    g.stroke();
    g.fillStyle = 'rgba(220, 255, 190, 0.3)';
    g.fillRect(-W2 * 0.8, 2, W2 * 1.6, 3);
    g.restore();
  } else if (perch.kind === 'may') {
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#7f93b8';
    g.lineWidth = 4;
    const puffs = [[-0.82, 0.55, 0.42], [-0.4, 0.75, 0.5], [0.08, 0.85, 0.52], [0.5, 0.7, 0.48], [0.85, 0.5, 0.4], [0, 0.35, 0.6]];
    for (const pass of [0, 1]) {
      for (const [k, dy, r] of puffs) {
        oval(g, k * W2, dy * H2 + 7, r * W2 * 0.62, r * U * 0.62);
        if (pass) g.fill();
        else g.stroke();
      }
    }
    g.fillStyle = '#ffffff';
    g.beginPath();
    roundRect(g, -W2, 0, W2 * 2, 14, 7);
    g.fill();
    g.strokeStyle = '#e39bb0';
    g.lineWidth = 3;
    g.lineCap = 'round';
    for (const [k, r] of [[-0.45, 8], [0.4, 9]]) {
      g.beginPath();
      g.arc(k * W2, H2 * 0.75, r, -0.3, 4.2);
      g.stroke();
    }
  } else if (perch.kind === 'mai') {
    g.beginPath();
    g.moveTo(-W2 - 12, -5);
    g.quadraticCurveTo(-W2, 1, -W2 + 8, 0);
    g.lineTo(W2 - 8, 0);
    g.quadraticCurveTo(W2, 1, W2 + 12, -5);
    g.lineTo(W2 + 4, H2);
    g.lineTo(-W2 - 4, H2);
    g.closePath();
    inked(g, '#b8503a', 2.4);
    g.strokeStyle = '#8a3527';
    g.lineWidth = 2;
    g.beginPath();
    for (let xx = -W2 + 8; xx < W2; xx += 13) {
      g.moveTo(xx + 6, H2 * 0.45);
      g.arc(xx, H2 * 0.45, 6, 0, Math.PI);
      g.moveTo(xx + 12, H2 * 0.85);
      g.arc(xx + 6, H2 * 0.85, 6, 0, Math.PI);
    }
    g.stroke();
    g.fillStyle = 'rgba(255, 214, 170, 0.45)';
    g.fillRect(-W2 + 6, 2, W2 * 2 - 12, 3);
  } else plank(g, W2, H2);
  g.restore();
}

// ── Puppets ─────────────────────────────────────────────────────

/** A '#rrggbb' colour moved towards red; k 0..1. */
function redder(hex, k) {
  const v = parseInt(hex.slice(1), 16);
  const part = (shift, red) => Math.round(((v >> shift) & 255) * (1 - k) + red * k);
  return `rgb(${part(16, 240)}, ${part(8, 55)}, ${part(0, 44)})`;
}

function limb(g, a, b, c, w, color, shade) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [lw, col] of [[w + 4, INK], [w, color]]) {
    g.lineWidth = lw;
    g.strokeStyle = col;
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b);
    g.lineTo(...c);
    g.stroke();
  }
  g.lineWidth = w * 0.3;
  g.strokeStyle = shade;
  g.beginPath();
  g.moveTo(a[0] - w * 0.18, a[1] - w * 0.18);
  g.lineTo(b[0] - w * 0.18, b[1] - w * 0.18);
  g.lineTo(c[0] - w * 0.18, c[1] - w * 0.18);
  g.stroke();
  // Brass pin in the joint
  oval(g, b[0], b[1], w * 0.3, w * 0.3);
  inked(g, '#f0c25c', 1.2);
}

/** Painted heads of the other side, centred on the origin, about 21 units wide to each side. */
export function drawMask(g, look, side, { hurt = false } = {}) {
  const FACE = ['#e2b98a', '#d9a86e', '#c98a5a', '#cfae6a', '#f1dcc0', '#b98d63', '#e0523f', '#6dbb58', '#8a6a44', '#3f9c93'][look];
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const eye = (x, y, r = 3.6, fill = '#fff') => {
    oval(g, x + side * 4, y, r, r * 1.2);
    inked(g, fill, 1.4);
    if (hurt) return;
    oval(g, x + side * 5.4, y + 0.6, r * 0.5, r * 0.68);
    g.fillStyle = INK;
    g.fill();
  };
  const face = () => {
    g.beginPath();
    g.moveTo(-17, -10);
    g.quadraticCurveTo(-18, 12, -7, 17);
    g.quadraticCurveTo(0, 20, 7, 17);
    g.quadraticCurveTo(18, 12, 17, -10);
    g.quadraticCurveTo(0, -24, -17, -10);
  };
  if (look === 9) {
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 9, -14);
      g.quadraticCurveTo(s * 15, -26, s * 11, -35);
      g.quadraticCurveTo(s * 24, -28, s * 18, -10);
      inked(g, '#f3c64b', 2);
      g.beginPath();
      g.moveTo(s * 16, -4);
      g.lineTo(s * 28, -10);
      g.lineTo(s * 25, 0);
      g.lineTo(s * 29, 6);
      g.lineTo(s * 15, 10);
      inked(g, '#2c7a78', 2);
    }
  }
  if (look === 6) {
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 13, -8);
      g.quadraticCurveTo(s * 32, -16, s * 25, -32);
      g.quadraticCurveTo(s * 24, -22, s * 18, -24);
      g.quadraticCurveTo(s * 18, -14, s * 10, -14);
      inked(g, '#c33a2e', 2);
    }
  }
  if (look === 8) {
    for (let i = 0; i < 7; i++) {
      const a = -2.5 + i * 0.32;
      g.save();
      g.translate(Math.cos(a) * 15, Math.sin(a) * 14);
      g.rotate(a + Math.PI / 2);
      oval(g, 0, -7, 5, 11);
      inked(g, i % 2 ? '#6fa648' : '#4f8a3c', 1.8);
      g.restore();
    }
  }
  face();
  inked(g, FACE, 2.4);
  g.save();
  g.clip();
  g.fillStyle = 'rgba(40, 15, 10, 0.16)';
  g.fillRect(side > 0 ? -22 : 8, -26, 14, 50);
  g.strokeStyle = 'rgba(90, 50, 20, 0.3)';
  g.lineWidth = 1.2;
  if (look <= 3 || look === 8) {
    for (const y of [-9, 4, 13]) {
      g.beginPath();
      g.moveTo(-20, y);
      g.quadraticCurveTo(0, y + 5, 20, y - 1);
      g.stroke();
    }
  }
  if (look === 6 || look === 9) {
    g.fillStyle = look === 6 ? '#ffd9a8' : '#c9f0e0';
    oval(g, side * 4, 12, 12, 8);
    g.fill();
  }
  if (look === 7) {
    g.fillStyle = '#d8f2b8';
    oval(g, side * 3, 13, 15, 9);
    g.fill();
  }
  g.restore();

  // Cheeks like on lacquered water puppets
  g.fillStyle = 'rgba(226, 70, 60, 0.45)';
  for (const s of [-1, 1]) {
    oval(g, s * 10 + side * 3, 7, 3.6, 2.6);
    g.fill();
  }
  eye(-6.5, -2);
  if (look !== 5) eye(6.5, -2);
  else {
    oval(g, 6.5 + side * 4, -2, 5, 4.6);
    inked(g, INK, 0);
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-16, -11);
    g.lineTo(17, 2);
    g.stroke();
  }
  g.strokeStyle = INK;
  g.lineWidth = look >= 6 ? 3.4 : 2.6;
  g.beginPath();
  const angry = look >= 2 ? 3 : 0;
  g.moveTo(-11 + side * 4, -9);
  g.lineTo(-3 + side * 4, -9 + angry);
  g.moveTo(11 + side * 4, -9);
  g.lineTo(3 + side * 4, -9 + angry);
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  if (hurt) g.ellipse(side * 4, 11, 3.4, 4, 0, 0, TAU);
  else if (look === 7) {
    g.moveTo(-9 + side * 3, 9);
    g.quadraticCurveTo(side * 3, 14, 9 + side * 3, 9);
  } else {
    g.moveTo(-5 + side * 4, 11);
    g.quadraticCurveTo(side * 4, look >= 2 ? 8.5 : 14, 5 + side * 4, 11);
  }
  g.stroke();

  if (look === 0) {
    g.strokeStyle = '#c9a03c';
    g.lineWidth = 3;
    g.beginPath();
    for (const k of [-8, -3, 2, 7]) {
      g.moveTo(k * 0.6, -15);
      g.lineTo(k * 1.6, -26);
    }
    g.stroke();
  } else if (look === 1) {
    g.beginPath();
    g.moveTo(-27, -7);
    g.lineTo(0, -31);
    g.lineTo(27, -7);
    g.quadraticCurveTo(0, -1, -27, -7);
    inked(g, '#ecd694', 2.2);
    g.strokeStyle = 'rgba(130, 100, 40, 0.5)';
    g.lineWidth = 1.2;
    for (const k of [0.35, 0.65]) {
      g.beginPath();
      g.moveTo(-27 * k, -31 + 24 * k);
      g.quadraticCurveTo(0, -26 + 24 * k, 27 * k, -31 + 24 * k);
      g.stroke();
    }
  } else if (look === 2) {
    g.beginPath();
    g.moveTo(-18, -8);
    g.quadraticCurveTo(0, -30, 18, -8);
    g.quadraticCurveTo(0, -15, -18, -8);
    inked(g, '#d23c3c', 2);
    g.beginPath();
    g.moveTo(-side * 16, -10);
    g.quadraticCurveTo(-side * 30, -8, -side * 34, 4);
    g.lineTo(-side * 27, 1);
    g.quadraticCurveTo(-side * 25, -4, -side * 15, -5);
    inked(g, '#d23c3c', 2);
  } else if (look === 3) {
    g.beginPath();
    g.moveTo(-20, -5);
    g.quadraticCurveTo(-19, -28, 0, -29);
    g.quadraticCurveTo(19, -28, 20, -5);
    g.quadraticCurveTo(0, -12, -20, -5);
    inked(g, '#a59d4c', 2.2);
    g.strokeStyle = '#6d6630';
    g.lineWidth = 1.8;
    g.beginPath();
    for (const k of [-10, 0, 10]) {
      g.moveTo(k, -27 + Math.abs(k) * 0.35);
      g.lineTo(k * 1.15, -9);
    }
    g.moveTo(-17, -17);
    g.quadraticCurveTo(0, -23, 17, -17);
    g.stroke();
  } else if (look === 4) {
    g.beginPath();
    roundRect(g, -14, -34, 28, 24, 4);
    inked(g, '#2d2a3f', 2.2);
    g.fillStyle = '#e8b845';
    g.fillRect(-14, -17, 28, 4);
    oval(g, 0, -25, 4, 4);
    inked(g, '#e8b845', 1.4);
    g.beginPath();
    g.moveTo(-7 + side * 4, 14);
    g.quadraticCurveTo(side * 4, 40, 7 + side * 4, 14);
    g.quadraticCurveTo(side * 4, 19, -7 + side * 4, 14);
    inked(g, '#f7f7f2', 1.8);
  } else if (look === 5) {
    g.save();
    g.rotate(-side * 0.35);
    oval(g, -side * 6, -27, 4, 13, side * 0.2);
    inked(g, '#f4f0e2', 1.8);
    g.restore();
    g.beginPath();
    g.moveTo(-18, -9);
    g.quadraticCurveTo(0, -20, 18, -9);
    g.lineWidth = 5;
    g.strokeStyle = '#3a6a4c';
    g.stroke();
  } else if (look === 7) {
    for (const s of [-1, 1]) {
      oval(g, s * 27, -19, 13, 4.5, s * -0.1);
      inked(g, '#29263c', 2);
    }
    g.beginPath();
    roundRect(g, -15, -31, 30, 20, 7);
    inked(g, '#29263c', 2.2);
    oval(g, 0, -20, 4.5, 4.5);
    inked(g, '#e0483c', 1.6);
  } else if (look === 9) {
    g.strokeStyle = '#f3c64b';
    g.lineWidth = 2.6;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 8 + side * 4, 8);
      g.quadraticCurveTo(s * 26, 6, s * 30, 22);
      g.stroke();
    }
    oval(g, 0, -17, 5, 5);
    inked(g, '#ff7a4a', 2);
  } else if (look === 6) {
    g.fillStyle = '#ffd36b';
    for (const k of [-6, 0, 6]) {
      oval(g, k, -14, 2, 2);
      g.fill();
    }
  }
}

export function drawArrow(g, type, len = 46) {
  const kind = ARROWS[type] || ARROWS[0];
  g.lineCap = 'round';
  for (const [w, c] of [[4.6, INK], [2.2, type ? kind.color : '#e8cf9c']]) {
    g.lineWidth = w;
    g.strokeStyle = c;
    g.beginPath();
    g.moveTo(-len, 0);
    g.lineTo(-6, 0);
    g.stroke();
  }
  if (type === 4) {
    oval(g, -4, 0, 9, 8);
    inked(g, '#a7a097', 2);
  } else if (type === 1) {
    g.beginPath();
    roundRect(g, -17, -5, 17, 10, 3);
    inked(g, '#e23c2e', 1.8);
    g.fillStyle = '#ffd84a';
    g.fillRect(-12, -5, 3, 10);
  } else {
    g.beginPath();
    g.moveTo(3, 0);
    g.lineTo(-10, -5);
    g.lineTo(-7, 0);
    g.lineTo(-10, 5);
    g.closePath();
    inked(g, type ? kind.color : '#dfe6ee', 1.6);
  }
  g.fillStyle = type ? kind.color : '#e0503f';
  g.strokeStyle = INK;
  g.lineWidth = 1.2;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(-len, 0);
    g.lineTo(-len - 6, s * 5);
    g.lineTo(-len + 7, s * 5);
    g.lineTo(-len + 12, 0);
    g.closePath();
    g.fill();
    g.stroke();
  }
}

/**
 * view: one puppet from unpackArchers (points in units), who: its line in the roster, color: robe.
 * o: { time, blink, stuck: [{ bone, u, rel, type }], bones }
 */
export function drawPuppet(g, view, who, color, o) {
  const at = (i) => [px(view.p[i * 2]), py(view.p[i * 2 + 1])];
  const size = who.size || 1;
  const f = Math.cos(view.aim) >= 0 ? 1 : -1;
  const look = who.foe ? null : critterLook(who.avatar);
  const skin = who.foe ? '#d5a36c' : look.fur;
  const shine = 'rgba(255, 255, 255, 0.35)';
  const w = 7 * size;
  // On the ground the bow dangles, unless it is being drawn
  const loose = view.state !== 'up' && !(view.state === 'down' && view.pull > 0.04);
  const flat = view.state !== 'up';
  // A limb that was hit glows red while it is weak
  const hot = 0.5 + Math.sin(o.time * 9) * 0.25;
  const sore = (i, col) => (view.sore & (1 << i) && view.state !== 'dead' ? redder(col, hot) : col);

  const bowHand = at(HAND_BOW);
  const string = at(HAND_STRING);
  const drawBow = () => {
    const a = loose ? Math.atan2(bowHand[1] - at(ELBOW_BOW)[1], bowHand[0] - at(ELBOW_BOW)[0]) : -view.aim;
    g.save();
    g.translate(...bowHand);
    g.rotate(a);
    g.scale(size, size);
    const bend = view.pull * 7;
    const tip = 25 - view.pull * 3;
    // String first, so the hand covers its knot
    const c = Math.cos(-a);
    const s = Math.sin(-a);
    const lx = ((string[0] - bowHand[0]) * c - (string[1] - bowHand[1]) * s) / size;
    const ly = ((string[0] - bowHand[0]) * s + (string[1] - bowHand[1]) * c) / size;
    const held = !loose && view.pull > 0.04;
    g.strokeStyle = '#fff3d6';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(-6 - bend, -tip);
    if (held) g.lineTo(lx, ly);
    g.lineTo(-6 - bend, tip);
    g.stroke();
    if (held) {
      g.save();
      g.translate(lx + 50, ly * 0.2);
      drawArrow(g, view.armed ? who.special : 0, 48);
      g.restore();
    }
    for (const [lw, col] of [[7, INK], [3.8, '#b5402f']]) {
      g.lineWidth = lw;
      g.strokeStyle = col;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-6 - bend, -tip);
      g.quadraticCurveTo(-2, -tip * 0.86, 3, -8);
      g.quadraticCurveTo(5, 0, 3, 8);
      g.quadraticCurveTo(-2, tip * 0.86, -6 - bend, tip);
      g.stroke();
    }
    g.lineWidth = 4.4;
    g.strokeStyle = '#f0c25c';
    g.beginPath();
    g.moveTo(4, -5);
    g.lineTo(4, 5);
    g.stroke();
    g.restore();
  };
  const hand = (i) => {
    const [x, y] = at(i);
    oval(g, x, y, 5 * size, 5 * size);
    inked(g, skin, 1.8);
  };
  const shoe = (i, knee) => {
    const [x, y] = at(i);
    const [kx, ky] = at(knee);
    g.save();
    g.translate(x, y);
    g.rotate(flat ? Math.atan2(y - ky, x - kx) - Math.PI / 2 : 0);
    g.scale(f * size, size);
    g.beginPath();
    g.moveTo(-6, -5);
    g.quadraticCurveTo(2, -6, 6, -2);
    g.quadraticCurveTo(12, -2, 11, 3);
    g.lineTo(-6, 3);
    g.closePath();
    inked(g, '#3a2a3a', 1.8);
    g.restore();
  };

  // Far arm and leg first
  limb(g, at(NECK), at(ELBOW_STRING), at(HAND_STRING), w * 0.86, sore(1, skin), shine);
  limb(g, at(HIP), at(KNEE_BACK), at(FOOT_BACK), w * 1.1, sore(3, '#e9dcc4'), shine);
  shoe(FOOT_BACK, KNEE_BACK);
  limb(g, at(HIP), at(KNEE_FRONT), at(FOOT_FRONT), w * 1.1, sore(2, '#f7ecd6'), shine);
  shoe(FOOT_FRONT, KNEE_FRONT);

  // Robe: from the shoulders over the hip down to a short skirt
  const [nx, ny] = at(NECK);
  const [hx, hy] = at(HIP);
  const ang = Math.atan2(hy - ny, hx - nx) - Math.PI / 2;
  const len = Math.hypot(hx - nx, hy - ny) / size;
  g.save();
  g.translate(nx, ny);
  g.rotate(ang);
  g.scale(size, size);
  const robe = () => {
    g.beginPath();
    g.moveTo(-10, -2);
    g.quadraticCurveTo(0, -7, 10, -2);
    g.lineTo(9, len - 2);
    g.lineTo(13, len + 13);
    g.quadraticCurveTo(0, len + 18, -13, len + 13);
    g.lineTo(-9, len - 2);
    g.closePath();
  };
  robe();
  inked(g, color, 2.4);
  g.save();
  robe();
  g.clip();
  g.fillStyle = 'rgba(20, 5, 20, 0.2)';
  g.fillRect(f > 0 ? -15 : 5, -8, 10, len + 30);
  g.fillStyle = '#f7d774';
  g.fillRect(-15, len + 8, 30, 3);
  g.fillStyle = '#fff6df';
  g.beginPath();
  g.moveTo(-5, -8);
  g.lineTo(f * 2, 9);
  g.lineTo(6, -8);
  g.fill();
  g.fillStyle = '#5a2a34';
  g.fillRect(-15, len - 6, 30, 6);
  g.fillStyle = '#f0c25c';
  g.fillRect(-3 + f * 2, len - 7, 6, 8);
  g.restore();
  g.restore();

  // Head
  const [x, y] = at(HEAD);
  const tilt = Math.atan2(ny - y, nx - x) - Math.PI / 2;
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  const s = (HEAD_R * U * size) / (who.foe ? 17.5 : 18);
  g.scale(s, s);
  const upset = view.state === 'down' || view.state === 'dead' || view.dizzy || o.flinch > 0;
  if (who.foe) drawMask(g, o.look, f, { hurt: upset });
  else drawCritterHead(g, who.avatar, color, { side: f, blink: o.blink, scared: upset && view.state !== 'dead', charred: false });
  if (view.state === 'dead') {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    for (const pass of [0, 1]) {
      g.lineWidth = pass ? 3 : 6.5;
      g.strokeStyle = pass ? INK : '#ffffff';
      for (const e of [-7, 7]) {
        g.beginPath();
        g.moveTo(e + f * 4 - 4, -6);
        g.lineTo(e + f * 4 + 4, 2);
        g.moveTo(e + f * 4 + 4, -6);
        g.lineTo(e + f * 4 - 4, 2);
        g.stroke();
      }
    }
  }
  g.restore();

  // Stars go round a head that was hit
  if (view.dizzy && view.state !== 'dead') {
    for (let i = 0; i < 3; i++) {
      const a = o.time * 6 + (i * TAU) / 3;
      const [sx, sy, r] = [x + Math.cos(a) * 24 * size, y - 24 * size + Math.sin(a) * 7 * size, 5.5 * size];
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const b = a + (k * Math.PI) / 5;
        g.lineTo(sx + Math.cos(b) * (k % 2 ? r * 0.45 : r), sy + Math.sin(b) * (k % 2 ? r * 0.45 : r));
      }
      g.closePath();
      inked(g, '#ffd84a', 1.6);
    }
  }

  drawBow();
  limb(g, at(NECK), at(ELBOW_BOW), at(HAND_BOW), w * 0.9, sore(0, skin), shine);
  hand(HAND_STRING);
  hand(HAND_BOW);

  for (const st of o.stuck || []) {
    const [i, j] = o.bones[st.bone];
    const [ax, ay] = at(i);
    const [bx, by] = at(j);
    const boneAngle = Math.atan2(by - ay, bx - ax);
    g.save();
    g.translate(ax + (bx - ax) * st.u, ay + (by - ay) * st.u);
    g.rotate(boneAngle - st.rel);
    g.translate(5 * size, 0);
    drawArrow(g, st.type, 32);
    g.restore();
  }

  if (view.frozen > 0) {
    const [cx, cy] = [(x + hx) / 2, (y + hy) / 2 + 12];
    g.save();
    g.translate(cx, cy);
    g.rotate(ang * 0.5);
    g.beginPath();
    const r = 46 * size;
    for (const [dx, dy] of [[-0.5, -0.95], [0.1, -1.08], [0.58, -0.8], [0.66, 0.2], [0.5, 0.95], [-0.1, 1.05], [-0.62, 0.8], [-0.68, -0.2]]) g.lineTo(dx * r, dy * r);
    g.closePath();
    g.fillStyle = 'rgba(150, 224, 255, 0.5)';
    g.fill();
    g.lineWidth = 2.4;
    g.strokeStyle = 'rgba(240, 252, 255, 0.95)';
    g.stroke();
    g.beginPath();
    g.moveTo(-0.35 * r, -0.7 * r);
    g.lineTo(-0.42 * r, 0);
    g.moveTo(0.1 * r, -1.08 * r);
    g.lineTo(-0.05 * r, 0.3 * r);
    g.lineTo(0.5 * r, 0.95 * r);
    g.lineWidth = 1.6;
    g.stroke();
    g.restore();
  }
}

export function drawBubble(g, x, y, r, time) {
  const l = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
  l.addColorStop(0, 'rgba(190, 235, 255, 0.05)');
  l.addColorStop(0.8, 'rgba(130, 210, 255, 0.18)');
  l.addColorStop(1, 'rgba(190, 240, 255, 0.55)');
  oval(g, x, y, r * (1 + Math.sin(time * 3) * 0.02), r * (1 - Math.sin(time * 3) * 0.02));
  g.fillStyle = l;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(225, 248, 255, 0.85)';
  g.stroke();
  g.beginPath();
  g.arc(x, y, r * 0.8, -2.6, -1.9);
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.stroke();
}

/** A paper sky lantern with a gift inside. */
export function drawGift(g, x, y, gift, time) {
  const info = GIFTS[gift];
  const sway = Math.sin(time * 1.6 + x) * 0.08;
  g.save();
  g.translate(x, y);
  g.rotate(sway);
  glow(g, 0, 6, 54, 'rgba(255, 170, 70, 0.5)');
  g.beginPath();
  g.moveTo(-15, 18);
  g.quadraticCurveTo(-24, -14, -11, -22);
  g.quadraticCurveTo(0, -27, 11, -22);
  g.quadraticCurveTo(24, -14, 15, 18);
  g.closePath();
  const paper = g.createLinearGradient(0, 20, 0, -26);
  paper.addColorStop(0, '#fff3b8');
  paper.addColorStop(1, info.color);
  inked(g, paper, 2.2);
  g.strokeStyle = 'rgba(120, 50, 20, 0.35)';
  g.lineWidth = 1.3;
  g.beginPath();
  g.moveTo(0, -25);
  g.lineTo(0, 18);
  g.stroke();
  g.font = '19px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(info.icon, 0, -2);
  oval(g, 0, 20, 15, 3.4);
  inked(g, '#b56a2c', 1.8);
  g.restore();
}
