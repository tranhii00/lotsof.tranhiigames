// Static artwork of the bomb arena: themes, tiles and item icons
import { BOMB_CONFIG } from '../../shared/protocol.js';

export const T = 60; // World pixels per cell
export const MARGIN_X = 26;
export const MARGIN_TOP = 48;
export const MARGIN_BOTTOM = 26;
export const WORLD_W = BOMB_CONFIG.COLS * T + MARGIN_X * 2;
export const WORLD_H = BOMB_CONFIG.ROWS * T + MARGIN_TOP + MARGIN_BOTTOM;
export const BLOCK_H = 16; // How far blocks rise above their cell
const PAD = 8; // Extra space around block sprites for shadows and decorations

export const centerX = (c) => MARGIN_X + (c + 0.5) * T;
export const centerY = (r) => MARGIN_TOP + (r + 0.5) * T;

export const THEMES = [
  {
    name: 'Vườn Cỏ',
    floor: ['#97d873', '#8acc66'],
    detail: 'grass',
    wall: ['#a9763f', '#7d5229', '#c9945a'],
    pillar: ['#b9c2cc', '#8b96a5', '#e3e9ef'],
    cap: '#69b84c',
    crate: ['#d99a4e', '#a86a2c', '#f0bd77', '#7f4c1d'],
    ambient: 'petal',
    shade: 'rgba(38, 70, 28, 0.34)',
    night: 0,
  },
  {
    name: 'Đồi Tuyết',
    floor: ['#e9f4fc', '#d9e9f6'],
    detail: 'snow',
    wall: ['#6f93bd', '#48698f', '#a9c6e6'],
    pillar: ['#8fb4da', '#5f86b1', '#c9e0f5'],
    cap: '#ffffff',
    crate: ['#e0665f', '#a63c44', '#f79a8d', '#fde68a'],
    ambient: 'snow',
    shade: 'rgba(52, 88, 130, 0.3)',
    night: 0,
  },
  {
    name: 'Đêm Đom Đóm',
    floor: ['#4a5290', '#434a85'],
    detail: 'night',
    wall: ['#332f63', '#221f47', '#5a54a0'],
    pillar: ['#8a7ad6', '#5b4ba6', '#c3b6ff'],
    cap: '#7dd3c8',
    crate: ['#3fa7a0', '#256f73', '#79d8cc', '#fcd34d'],
    ambient: 'firefly',
    shade: 'rgba(14, 12, 42, 0.45)',
    night: 0.2,
  },
];

export const ITEM_INFO = {
  bomb: { label: 'Thêm bom', color: '#60a5fa', dark: '#2456a8' },
  fire: { label: 'Lửa xa hơn', color: '#fb7185', dark: '#b3263f' },
  speed: { label: 'Chạy nhanh', color: '#fbbf24', dark: '#a86508' },
  kick: { label: 'Đá bom', color: '#4ade80', dark: '#187a3d' },
  shield: { label: 'Khiên', color: '#c084fc', dark: '#6b2fb0' },
};

export function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  return canvas;
}

export function roundRect(g, x, y, w, h, r) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function box(g, fill, x, y, w, h, r) {
  g.beginPath();
  roundRect(g, x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

// Small deterministic noise so decorations do not jump around when the arena is redrawn
const noise = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Glyph centered on (0, 0), about 30 units wide. */
export function drawItemGlyph(g, kind) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (kind === 'bomb') {
    g.fillStyle = '#1e2238';
    g.beginPath();
    g.arc(-1, 3, 10.5, 0, Math.PI * 2);
    g.fill();
    g.fillRect(3, -11, 6, 6);
    g.strokeStyle = '#fff';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(7, -10);
    g.quadraticCurveTo(9, -16, 14, -13);
    g.stroke();
    g.fillStyle = '#ffb02e';
    g.beginPath();
    g.arc(14, -13, 3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.75)';
    g.beginPath();
    g.ellipse(-5, -1.5, 3, 2, -0.7, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'fire') {
    for (const [color, k] of [['#fff', 1.12], ['#ff6a2b', 1], ['#ffd84a', 0.58]]) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, 13);
      g.bezierCurveTo(-14 * k, 13, -12 * k, 13 - 15 * k, -4 * k, 13 - 27 * k);
      g.bezierCurveTo(-3 * k, 13 - 20 * k, 3 * k, 13 - 21 * k, 4 * k, 13 - 25 * k);
      g.bezierCurveTo(13 * k, 13 - 14 * k, 13 * k, 13, 0, 13);
      g.fill();
    }
  } else if (kind === 'speed') {
    g.beginPath();
    g.moveTo(4, -15);
    g.lineTo(-10, 3);
    g.lineTo(-1, 3);
    g.lineTo(-4, 15);
    g.lineTo(10, -4);
    g.lineTo(1, -4);
    g.closePath();
    g.fillStyle = '#fff';
    g.fill();
    g.strokeStyle = '#a86508';
    g.lineWidth = 2;
    g.stroke();
  } else if (kind === 'kick') {
    g.beginPath();
    g.moveTo(-8, -13);
    g.lineTo(3, -13);
    g.lineTo(3, 1);
    g.quadraticCurveTo(14, 2, 14, 10);
    g.lineTo(-8, 10);
    g.closePath();
    g.fillStyle = '#fff';
    g.fill();
    g.strokeStyle = '#187a3d';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = '#187a3d';
    g.fillRect(-9, 9, 24, 4.5);
    g.fillRect(-8, -9, 11, 3);
  } else {
    g.beginPath();
    g.moveTo(0, -14);
    g.quadraticCurveTo(6, -10, 12, -10);
    g.quadraticCurveTo(13, 7, 0, 15);
    g.quadraticCurveTo(-13, 7, -12, -10);
    g.quadraticCurveTo(-6, -10, 0, -14);
    g.closePath();
    g.fillStyle = '#fff';
    g.fill();
    g.fillStyle = '#c084fc';
    g.beginPath();
    g.moveTo(0, -9);
    g.quadraticCurveTo(4, -6.5, 8, -6.5);
    g.quadraticCurveTo(8.5, 4, 0, 10);
    g.closePath();
    g.fill();
  }
}

/** Item tile centered on (0, 0), 44 units wide. */
export function drawItemTile(g, kind) {
  const info = ITEM_INFO[kind];
  box(g, info.dark, -21, -18, 42, 41, 10);
  box(g, info.color, -21, -22, 42, 40, 10);
  box(g, 'rgba(255, 255, 255, 0.28)', -17, -19, 34, 13, 7);
  g.save();
  g.translate(0, -2);
  drawItemGlyph(g, kind);
  g.restore();
}

function paintCrate(g, theme) {
  const [face, dark, light, trim] = theme.crate;
  const topH = T - 4;
  box(g, dark, 3, 6, T - 6, topH + BLOCK_H - 5, 7); // Front
  box(g, face, 3, 2, T - 6, topH - 2, 7); // Top
  box(g, light, 6, 4, T - 12, 5, 2.5);
  g.strokeStyle = dark;
  if (theme.detail === 'snow') {
    // Gift box
    g.fillStyle = trim;
    g.fillRect(T / 2 - 5, 2, 10, topH - 2);
    g.fillRect(3, topH / 2 - 4, T - 6, 10);
    g.fillStyle = '#d9a72f';
    g.fillRect(T / 2 - 5, topH, 10, BLOCK_H);
    g.fillStyle = trim;
    g.strokeStyle = '#b7791f';
    g.lineWidth = 2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(T / 2 + s * 9, topH / 2 + 1, 9, 5.5, s * 0.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  } else if (theme.detail === 'night') {
    // Metal cargo box with a glowing lamp
    g.lineWidth = 3;
    g.strokeRect(10, 10, T - 20, topH - 18);
    g.fillStyle = dark;
    for (const [x, y] of [[8, 8], [T - 12, 8], [8, topH - 8], [T - 12, topH - 8]]) g.fillRect(x, y, 4, 4);
    g.fillStyle = trim;
    g.beginPath();
    g.arc(T / 2, topH / 2 + 1, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(252, 211, 77, 0.28)';
    g.beginPath();
    g.arc(T / 2, topH / 2 + 1, 13, 0, Math.PI * 2);
    g.fill();
  } else {
    // Planks with a cross brace
    g.lineWidth = 2;
    g.beginPath();
    for (const y of [19, 35]) {
      g.moveTo(6, y);
      g.lineTo(T - 6, y);
    }
    g.stroke();
    g.lineWidth = 8;
    g.strokeStyle = trim;
    g.beginPath();
    g.moveTo(11, topH - 8);
    g.lineTo(T - 11, 10);
    g.stroke();
    g.lineWidth = 5;
    g.strokeStyle = light;
    g.stroke();
    g.strokeStyle = trim;
    g.lineWidth = 2.4;
    g.beginPath();
    roundRect(g, 4.5, 3.5, T - 9, topH - 5, 6);
    g.stroke();
    g.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    g.beginPath();
    g.moveTo(22, topH + 2);
    g.lineTo(22, topH + BLOCK_H - 2);
    g.moveTo(40, topH + 2);
    g.lineTo(40, topH + BLOCK_H - 2);
    g.stroke();
  }
}

function paintPillar(g, theme, seed) {
  const [face, dark, light] = theme.pillar;
  box(g, dark, 1, 6, T - 2, T + BLOCK_H - 8, 9);
  box(g, face, 1, 0, T - 2, T - 3, 9);
  box(g, light, 5, 3, T - 10, 6, 3);
  if (theme.detail === 'night') {
    // Crystal facets
    g.fillStyle = light;
    g.beginPath();
    g.moveTo(T / 2, 10);
    g.lineTo(T / 2 + 14, 27);
    g.lineTo(T / 2, 48);
    g.lineTo(T / 2 - 14, 27);
    g.closePath();
    g.fill();
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(T / 2, 10);
    g.lineTo(T / 2 + 14, 27);
    g.lineTo(T / 2, 48);
    g.closePath();
    g.globalAlpha = 0.45;
    g.fill();
    g.globalAlpha = 1;
    return;
  }
  // Moss or snow hanging over the edge
  g.fillStyle = theme.cap;
  g.beginPath();
  g.moveTo(3, 12);
  g.quadraticCurveTo(3, 1, 13, 1);
  g.lineTo(T - 13, 1);
  g.quadraticCurveTo(T - 3, 1, T - 3, 12);
  for (let i = 0; i < 5; i++) {
    const x1 = T - 3 - (i + 1) * ((T - 6) / 5);
    g.quadraticCurveTo(x1 + 5.5, 21 + noise(seed + i) * 13, x1, 14 + noise(seed + i * 3) * 4);
  }
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(30, 40, 60, 0.28)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(16, 42);
  g.lineTo(26, 37);
  g.lineTo(31, 44);
  g.moveTo(42, 36);
  g.lineTo(47, 41);
  g.stroke();
}

function paintStone(g) {
  box(g, '#3f3a4f', 1, 6, T - 2, T + BLOCK_H - 8, 11);
  box(g, '#6f6883', 1, 0, T - 2, T - 3, 11);
  box(g, '#948da8', 6, 3, T - 14, 7, 3.5);
  g.strokeStyle = '#3f3a4f';
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(30, 12);
  g.lineTo(24, 25);
  g.lineTo(34, 32);
  g.lineTo(28, 48);
  g.moveTo(24, 25);
  g.lineTo(12, 29);
  g.moveTo(34, 32);
  g.lineTo(46, 27);
  g.stroke();
}

function sprite(scale, w, h, paint) {
  const canvas = makeCanvas(w * scale, h * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  paint(g);
  return { canvas, w, h };
}

/** Soft round blob for smoke, dust and burn marks. color: '#rrggbb' */
export function buildPuff(color) {
  return sprite(1, 64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, color);
    grad.addColorStop(0.45, `${color}c0`);
    grad.addColorStop(1, `${color}00`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Pre-rendered tiles for one theme at the current screen resolution. */
export function buildSprites(theme, scale) {
  const block = (paint) =>
    sprite(scale, T + PAD * 2, T + BLOCK_H + PAD * 2, (g) => {
      g.translate(PAD, PAD);
      box(g, theme.shade, 6, 14, T, T + BLOCK_H - 14, 10);
      paint(g);
    });
  const items = {};
  for (const kind of Object.keys(ITEM_INFO)) {
    items[kind] = sprite(scale, 60, 60, (g) => {
      g.translate(30, 30);
      drawItemTile(g, kind);
    });
  }
  const glow = (r, gg, b) =>
    sprite(1, 128, 128, (g) => {
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 0.85)`);
      grad.addColorStop(0.4, `rgba(${r}, ${gg}, ${b}, 0.3)`);
      grad.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    });
  return {
    pad: PAD,
    crate: block((g) => paintCrate(g, theme)),
    pillars: [1, 17, 42].map((seed) => block((g) => paintPillar(g, theme, seed))),
    stone: block(paintStone),
    items,
    glow: glow(255, 150, 50),
    softGlow: glow(255, 244, 170),
  };
}

/** Everything that never moves: outer wall, checkered floor and ground details. */
export function buildBackground(theme, scale) {
  const canvas = makeCanvas(WORLD_W * scale, WORLD_H * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  const [wall, wallDark, wallLight] = theme.wall;
  const boardW = BOMB_CONFIG.COLS * T;
  const boardH = BOMB_CONFIG.ROWS * T;

  g.fillStyle = wall;
  g.fillRect(0, 0, WORLD_W, WORLD_H);
  g.fillStyle = wallLight;
  g.fillRect(0, 0, WORLD_W, 6);
  // Bricks
  g.strokeStyle = wallDark;
  g.lineWidth = 2;
  g.globalAlpha = 0.55;
  g.beginPath();
  for (let y = 0; y <= WORLD_H; y += 18) {
    g.moveTo(0, y);
    g.lineTo(WORLD_W, y);
    for (let x = (y / 18) % 2 ? 0 : 23; x < WORLD_W; x += 46) {
      g.moveTo(x, y);
      g.lineTo(x, y + 18);
    }
  }
  g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = wallDark;
  g.fillRect(MARGIN_X - 5, MARGIN_TOP - 16, boardW + 10, boardH + 21);

  for (let r = 0; r < BOMB_CONFIG.ROWS; r++) {
    for (let c = 0; c < BOMB_CONFIG.COLS; c++) {
      const x = MARGIN_X + c * T;
      const y = MARGIN_TOP + r * T;
      g.fillStyle = theme.floor[(c + r) % 2];
      g.fillRect(x, y, T, T);
      const seed = r * 31 + c * 7;
      const dx = x + 10 + noise(seed) * 38;
      const dy = y + 12 + noise(seed + 9) * 36;
      if (theme.detail === 'grass') {
        g.strokeStyle = 'rgba(62, 128, 50, 0.55)';
        g.lineWidth = 2;
        g.beginPath();
        for (const k of [-4, 0, 4]) {
          g.moveTo(dx + k, dy);
          g.lineTo(dx + k * 1.5, dy - 6);
        }
        g.stroke();
        if (noise(seed + 4) > 0.8) {
          const fx = x + 14 + noise(seed + 5) * 32;
          const fy = y + 14 + noise(seed + 6) * 32;
          g.fillStyle = noise(seed + 7) > 0.5 ? '#fff' : '#ffd1e3';
          for (let i = 0; i < 5; i++) {
            g.beginPath();
            g.arc(fx + Math.cos(i * 1.257) * 3.4, fy + Math.sin(i * 1.257) * 3.4, 2.5, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = '#ffc53d';
          g.beginPath();
          g.arc(fx, fy, 2.2, 0, Math.PI * 2);
          g.fill();
        }
      } else if (theme.detail === 'snow') {
        g.fillStyle = 'rgba(255, 255, 255, 0.8)';
        g.beginPath();
        g.ellipse(dx, dy, 8 + noise(seed + 2) * 6, 4, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(120, 160, 205, 0.35)';
        g.beginPath();
        g.ellipse(dx + 2, dy + 4, 6, 1.6, 0, 0, Math.PI * 2);
        g.fill();
      } else {
        g.fillStyle = 'rgba(160, 170, 255, 0.16)';
        g.beginPath();
        roundRect(g, x + 4, y + 4, T - 8, T - 8, 8);
        g.fill();
        if (noise(seed + 4) > 0.7) {
          g.fillStyle = 'rgba(125, 211, 200, 0.5)';
          g.beginPath();
          g.arc(dx, dy, 2.6, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  }
  // Shadow the outer wall casts on the board
  const top = g.createLinearGradient(0, MARGIN_TOP, 0, MARGIN_TOP + 16);
  top.addColorStop(0, theme.shade);
  top.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = top;
  g.fillRect(MARGIN_X, MARGIN_TOP, boardW, 16);
  const left = g.createLinearGradient(MARGIN_X, 0, MARGIN_X + 11, 0);
  left.addColorStop(0, theme.shade);
  left.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = left;
  g.fillRect(MARGIN_X, MARGIN_TOP, 11, boardH);
  return canvas;
}
