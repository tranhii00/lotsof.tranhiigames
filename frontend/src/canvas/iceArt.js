// Artwork of the ice cream game: boards, ice, igloo, fruit, monsters and the ice cream people
import { DOWN, LEFT, RIGHT, UP, cellIndex } from '../../shared/bombRules.js';
import { HOUSE, ROCK } from '../../shared/iceRules.js';
import { BLOCK_H, MARGIN_TOP, MARGIN_X, T, buildBackground, buildSprites, centerX, centerY, makeCanvas, roundRect } from './bombArt.js';
import { drawCritterHead } from './critters.js';

const TAU = Math.PI * 2;
const INK = '#2a2140';
const PAD = 10;

const crate = ['#d99a4e', '#a86a2c', '#f0bd77', '#7f4c1d'];
export const ICE_THEMES = [
  {
    name: 'Tuyết',
    floor: ['#eef6fd', '#dfecf8'],
    detail: 'snow',
    wall: ['#5f8fc4', '#3f6796', '#a5cbf0'],
    pillar: ['#a9b6c9', '#74839c', '#dbe5f0'],
    cap: '#ffffff',
    ice: ['#8fdcf7', '#4fb3df', '#e4fbff'],
    crate,
    shade: 'rgba(52, 88, 130, 0.28)',
  },
  {
    name: 'Kẹo Đêm',
    floor: ['#6e66b4', '#645ca8'],
    detail: 'tile',
    wall: ['#3b3478', '#272154', '#6a60bb'],
    pillar: ['#b08be0', '#7a57b0', '#dcc5ff'],
    cap: '#f6e9ff',
    ice: ['#86e6f5', '#3fa9d6', '#e6feff'],
    crate,
    shade: 'rgba(20, 14, 58, 0.42)',
  },
  {
    name: 'Bánh Nướng',
    floor: ['#fbe3c0', '#f3d3a6'],
    detail: 'tile',
    wall: ['#b8583f', '#833a29', '#e48b6b'],
    pillar: ['#cf9a63', '#96653a', '#efc592'],
    cap: '#fff3dc',
    ice: ['#7fd4f5', '#3d9fd2', '#def7ff'],
    crate,
    shade: 'rgba(110, 56, 24, 0.3)',
  },
];

function shape(g, fill, path, line = 2.2) {
  g.beginPath();
  path();
  g.fillStyle = fill;
  g.fill();
  if (line) {
    g.lineWidth = line;
    g.strokeStyle = INK;
    g.stroke();
  }
}
const oval = (g, x, y, rx, ry, rot = 0) => g.ellipse(x, y, rx, ry, rot, 0, TAU);
const blob = (g, fill, x, y, rx, ry, line = 2.2, rot = 0) => shape(g, fill, () => oval(g, x, y, rx, ry, rot), line);

function sprite(scale, w, h, paint) {
  const canvas = makeCanvas(w * scale, h * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  paint(g);
  return { canvas, w, h };
}

// ── Fruit: centered on the origin, about 34 units wide ──────────

const leaf = (g, x, y, rot, size = 7) => {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  shape(g, '#5cc46a', () => {
    g.moveTo(0, 0);
    g.quadraticCurveTo(size * 0.6, -size * 0.8, size * 1.6, 0);
    g.quadraticCurveTo(size * 0.6, size * 0.6, 0, 0);
  }, 1.8);
  g.restore();
};
const shine = (g, x, y, rx = 3.4, ry = 2, rot = -0.6) => blob(g, 'rgba(255, 255, 255, 0.75)', x, y, rx, ry, 0, rot);
const eyes = (g, y, gap = 5, size = 2.2) => {
  for (const s of [-1, 1]) {
    blob(g, INK, s * gap, y, size, size * 1.25, 0);
    blob(g, '#fff', s * gap + 0.7, y - 0.9, size * 0.4, size * 0.45, 0);
  }
};

const FRUIT = {
  banana(g) {
    shape(g, '#ffd93d', () => {
      g.moveTo(-13, -12);
      g.quadraticCurveTo(-13, 16, 14, 11);
      g.quadraticCurveTo(17, 7, 14, 4);
      g.quadraticCurveTo(-3, 5, -6, -13);
      g.closePath();
    });
    shape(g, '#8a5a24', () => g.rect(-13.5, -16, 8, 5), 1.8);
    g.beginPath();
    g.moveTo(-8, -6);
    g.quadraticCurveTo(-4, 9, 10, 8);
    g.lineWidth = 1.8;
    g.strokeStyle = 'rgba(160, 100, 10, 0.6)';
    g.stroke();
  },
  grape(g) {
    for (const [x, y] of [[-9, -5], [0, -6], [9, -5], [-5, 3], [5, 3], [0, 11]]) {
      blob(g, '#9a5be0', x, y, 6.2, 6.2, 2);
      shine(g, x - 2, y - 2.2, 1.7, 1.2);
    }
    shape(g, '#7a4a20', () => g.rect(-1.5, -17, 3, 6), 1.4);
    leaf(g, 1, -14, -0.2);
  },
  melon(g) {
    shape(g, '#3fae5a', () => {
      g.arc(0, -8, 18, 0.1, Math.PI - 0.1);
      g.closePath();
    });
    shape(g, '#e9ffd9', () => {
      g.arc(0, -8, 14.5, 0.1, Math.PI - 0.1);
      g.closePath();
    }, 0);
    shape(g, '#ff5d6c', () => {
      g.arc(0, -8, 12.5, 0.1, Math.PI - 0.1);
      g.closePath();
    }, 0);
    for (const [x, y] of [[-6, -3], [0, -2], [6, -3], [-3, 1.5], [3, 1.5]]) blob(g, INK, x, y, 1.2, 1.8, 0);
  },
  orange(g) {
    blob(g, '#ff9b32', 0, 1, 14, 13.5);
    shine(g, -5, -5);
    for (const [x, y] of [[4, 6], [8, 1], [-2, 9]]) blob(g, '#e57c12', x, y, 0.9, 0.9, 0);
    leaf(g, 0, -12, -0.4, 8);
  },
  berry(g) {
    shape(g, '#ff4d6d', () => {
      g.moveTo(0, 15);
      g.bezierCurveTo(-10, 9, -17, -1, -11, -8);
      g.quadraticCurveTo(0, -13, 11, -8);
      g.bezierCurveTo(17, -1, 10, 9, 0, 15);
    });
    for (const [x, y] of [[-6, -2], [0, 0], [6, -2], [-3, 6], [3, 6]]) blob(g, '#ffe48a', x, y, 1, 1.6, 0);
    for (const a of [-0.9, -0.3, 0.3, 0.9]) leaf(g, 0, -10, -Math.PI / 2 + a, 6);
  },
  kiwi(g) {
    for (const s of [-1, 1]) blob(g, '#8a5a2c', s * 6, 13, 4.5, 2.8, 1.8);
    blob(g, '#a8743c', 0, 0, 14.5, 13);
    blob(g, '#9ede5a', 0, 0, 11, 9.8, 1.4);
    blob(g, '#f6ffe0', 0, 5, 4, 3, 0);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + (i / 8) * Math.PI;
      blob(g, INK, Math.cos(a) * 7.5, Math.sin(a) * 6.5, 0.9, 0.9, 0);
    }
    eyes(g, 0, 4.2);
  },
  pine(g) {
    for (const a of [-0.8, -0.4, 0, 0.4, 0.8]) {
      g.save();
      g.translate(0, -7);
      g.rotate(a);
      shape(g, '#4fb95f', () => {
        g.moveTo(-3, 0);
        g.lineTo(0, -13);
        g.lineTo(3, 0);
        g.closePath();
      }, 1.6);
      g.restore();
    }
    for (const s of [-1, 1]) blob(g, '#c8841a', s * 5.5, 15, 4, 2.6, 1.8);
    blob(g, '#ffc53a', 0, 4, 10.5, 12);
    g.beginPath();
    for (const k of [-6, 0, 6]) {
      g.moveTo(-9 + Math.abs(k) * 0.4, k + 1);
      g.lineTo(9 - Math.abs(k) * 0.4, k + 9);
      g.moveTo(9 - Math.abs(k) * 0.4, k + 1);
      g.lineTo(-9 + Math.abs(k) * 0.4, k + 9);
    }
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(170, 95, 0, 0.55)';
    g.stroke();
    eyes(g, 2, 4);
  },
  cherry(g) {
    g.beginPath();
    g.moveTo(-7, 3);
    g.quadraticCurveTo(-4, -10, 5, -14);
    g.quadraticCurveTo(7, -4, 8, 3);
    g.lineWidth = 2.4;
    g.strokeStyle = '#4a8f3d';
    g.stroke();
    leaf(g, 5, -14, 0.2, 7);
    for (const [x, y] of [[-7, 7], [8, 6]]) {
      blob(g, '#e8274b', x, y, 7.2, 7);
      shine(g, x - 2.5, y - 2.8, 2, 1.4);
    }
    // A sparkle tells it apart: this one jumps
    g.fillStyle = '#fff6c2';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const r = i % 2 ? 1.6 : 5.5;
      g.lineTo(-10 + Math.cos(a) * r, -9 + Math.sin(a) * r);
    }
    g.fill();
  },
};

/** One fruit centered on the origin, about 34 units wide. */
export function drawFruit(g, kind) {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  FRUIT[kind]?.(g);
  g.restore();
}

// ── Tiles ───────────────────────────────────────────────────────

function box(g, fill, x, y, w, h, r) {
  g.beginPath();
  roundRect(g, x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

/** See-through, so fruit frozen inside stays visible. */
function paintIce(g, [face, dark, light]) {
  g.globalAlpha = 0.86;
  box(g, dark, 1, 7, T - 2, T + BLOCK_H - 8, 10);
  g.globalAlpha = 0.72;
  box(g, face, 1, 1, T - 2, T - 3, 10);
  g.globalAlpha = 1;
  g.strokeStyle = light;
  g.lineWidth = 2.6;
  g.beginPath();
  roundRect(g, 3.5, 3.5, T - 7, T - 8, 8);
  g.stroke();
  g.globalAlpha = 0.85;
  g.strokeStyle = '#fff';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(13, 26);
  g.lineTo(26, 13);
  g.stroke();
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(14, 37);
  g.lineTo(20, 31);
  g.moveTo(43, 47);
  g.lineTo(48, 42);
  g.stroke();
  g.globalAlpha = 1;
}

function paintHotPlate(g, x, y) {
  g.save();
  g.translate(x, y);
  box(g, '#4a3b46', 5, 5, T - 10, T - 10, 12);
  box(g, '#2f2530', 9, 9, T - 18, T - 18, 9);
  for (const [r, color] of [[17, '#ff7a3c'], [11, '#ffa24a'], [5, '#ffd36a']]) {
    g.beginPath();
    g.arc(T / 2, T / 2, r, 0, TAU);
    g.lineWidth = 3.4;
    g.strokeStyle = color;
    g.stroke();
  }
  g.restore();
}

/** Igloo ice cream shop on 3×2 cells; origin = its top left cell corner. */
function paintIgloo(g) {
  const w = T * 3;
  const base = T * 2 - 4;
  const cx = w / 2;
  g.fillStyle = 'rgba(40, 50, 100, 0.25)';
  g.beginPath();
  oval(g, cx, base - 2, w / 2 - 1, 17);
  g.fill();
  const dome = () => {
    g.moveTo(6, base);
    g.bezierCurveTo(2, 14, 44, -26, cx, -26);
    g.bezierCurveTo(w - 44, -26, w - 2, 14, w - 6, base);
    g.quadraticCurveTo(cx, base + 13, 6, base);
    g.closePath();
  };
  shape(g, '#e6f4ff', dome, 3);
  g.save();
  g.beginPath();
  dome();
  g.clip();
  g.strokeStyle = '#a9cbea';
  g.lineWidth = 2.4;
  g.beginPath();
  [0, 1, 2, 3, 4].forEach((i) => {
    const y = base - 24 - i * 26;
    g.moveTo(0, y + 8);
    g.quadraticCurveTo(cx, y - 8, w, y + 8);
    for (let x = i % 2 ? 10 : 30; x < w; x += 40) {
      g.moveTo(x, y + 4);
      g.lineTo(x + (x < cx ? 2 : -2), y + 30);
    }
  });
  g.stroke();
  g.fillStyle = 'rgba(120, 160, 215, 0.2)';
  g.fillRect(cx + 34, -40, 70, 200);
  // Strawberry sauce running down the roof
  shape(g, '#ff86ab', () => {
    g.moveTo(-4, -40);
    g.lineTo(w + 4, -40);
    g.lineTo(w - 22, 18);
    const drips = [[-34, 30], [-54, 12], [-74, 36], [-96, 14], [-118, 30], [-136, 12]];
    let x = w - 22;
    for (const [dx, y] of drips) {
      const nx = w - 22 + dx * 1.0;
      g.quadraticCurveTo((x + nx) / 2, y + 16, nx, y);
      x = nx;
    }
    g.lineTo(-4, 0);
    g.closePath();
  }, 2.6);
  g.globalAlpha = 0.55;
  blob(g, '#fff', cx - 34, -4, 13, 6, 0, -0.6);
  g.globalAlpha = 1;
  g.restore();
  // Cherry on top
  g.beginPath();
  g.moveTo(cx, -34);
  g.quadraticCurveTo(cx + 3, -48, cx + 12, -50);
  g.lineWidth = 3;
  g.strokeStyle = '#4a8f3d';
  g.stroke();
  blob(g, '#e8274b', cx, -30, 11, 10.5, 2.6);
  shine(g, cx - 4, -34, 3, 2);
  // Doorway
  shape(g, '#cfe6fa', () => {
    g.moveTo(cx - 33, base + 7);
    g.lineTo(cx - 33, base - 30);
    g.quadraticCurveTo(cx - 31, base - 60, cx, base - 60);
    g.quadraticCurveTo(cx + 31, base - 60, cx + 33, base - 30);
    g.lineTo(cx + 33, base + 7);
    g.closePath();
  }, 3);
  shape(g, '#33406e', () => {
    g.moveTo(cx - 22, base + 7);
    g.lineTo(cx - 22, base - 26);
    g.quadraticCurveTo(cx - 20, base - 47, cx, base - 47);
    g.quadraticCurveTo(cx + 20, base - 47, cx + 22, base - 26);
    g.lineTo(cx + 22, base + 7);
    g.closePath();
  }, 2.4);
  g.fillStyle = 'rgba(255, 205, 110, 0.5)';
  g.beginPath();
  oval(g, cx, base - 10, 14, 20);
  g.fill();
}

/** Everything that never moves on this board. */
export function buildBoard(theme, scale, hot) {
  const canvas = buildBackground(theme, scale);
  const g = canvas.getContext('2d');
  for (const i of hot) paintHotPlate(g, MARGIN_X + (i % 13) * T, MARGIN_TOP + Math.floor(i / 13) * T);
  return canvas;
}

export function buildIceSprites(theme, scale) {
  const { pillars, pad } = buildSprites(theme, scale);
  const fruits = {};
  for (const kind of Object.keys(FRUIT)) {
    fruits[kind] = sprite(scale, 48, 48, (g) => {
      g.translate(24, 25);
      FRUIT[kind](g);
    });
  }
  return {
    rocks: pillars,
    rockPad: pad,
    pad: PAD,
    ice: sprite(scale, T + PAD * 2, T + BLOCK_H + PAD * 2, (g) => {
      g.translate(PAD, PAD);
      paintIce(g, theme.ice);
    }),
    igloo: sprite(scale, T * 3 + 20, T * 2 + 80, (g) => {
      g.translate(10, 60);
      paintIgloo(g);
    }),
    fruits,
  };
}

/** Top left cell of the igloo, or null. */
export function findIgloo(grid) {
  const i = grid.indexOf(HOUSE);
  return i < 0 ? null : [i % 13, Math.floor(i / 13)];
}
export const isRock = (grid, c, r) => grid[cellIndex(c, r)] === ROCK;

// ── Monsters. Origin = point between the feet ───────────────────

const sideOf = (d) => (d === RIGHT ? 1 : d === LEFT ? -1 : 0);

const MOB = {
  // Shaggy snow monster that marches straight ahead
  yeti(g, { side, back, step, t }) {
    for (const s of [-1, 1]) blob(g, '#5aa7c9', s * 9, -4 - Math.max(0, s * step) * 5, 8, 5.5);
    for (const s of [-1, 1]) blob(g, '#bfe6f3', s * 20, -21 + s * step * 4, 6, 10, 2.2, s * -0.35);
    shape(g, '#d9f3fb', () => {
      g.moveTo(-19, -6);
      for (let i = 0; i < 5; i++) g.quadraticCurveTo(-15.5 + i * 7.6, 3, -11.4 + i * 7.6, -6);
      g.bezierCurveTo(25, -30, 17, -53, 0, -53);
      g.bezierCurveTo(-17, -53, -25, -30, -19, -6);
    });
    for (const s of [-1, 1]) {
      shape(g, '#ffe9b8', () => {
        g.moveTo(s * 9, -49);
        g.quadraticCurveTo(s * 22, -50, s * 20, -64);
        g.quadraticCurveTo(s * 12, -58, s * 3, -53);
      });
    }
    if (back) return;
    blob(g, '#6fb6d8', side * 6, -33, 12.5, 11);
    for (const s of [-1, 1]) {
      blob(g, '#fff', side * 7 + s * 5, -36, 4, 4.6, 1.4);
      blob(g, INK, side * 8.5 + s * 5, -35.5, 2, 2.6, 0);
    }
    g.beginPath();
    g.moveTo(side * 7 - 9, -43);
    g.lineTo(side * 7 - 2, -40);
    g.moveTo(side * 7 + 9, -43);
    g.lineTo(side * 7 + 2, -40);
    g.lineWidth = 2.8;
    g.stroke();
    shape(g, '#fff', () => {
      g.moveTo(side * 7 - 5, -28);
      g.lineTo(side * 7 - 3, -23.5 + Math.sin(t * 3) * 0.4);
      g.lineTo(side * 7 - 1, -28);
      g.lineTo(side * 7 + 1, -28);
      g.lineTo(side * 7 + 3, -23.5);
      g.lineTo(side * 7 + 5, -28);
      g.closePath();
    }, 1.6);
  },
  // Dozy sheep that turns wherever it likes
  ram(g, { side, back, step, t }) {
    for (const s of [-1, 1]) blob(g, '#4b3f57', s * 9, -4 - Math.max(0, s * step) * 5, 5, 5);
    g.save();
    g.translate(0, Math.abs(step) * -1.5);
    for (const [x, y, r] of [[-15, -20, 10], [15, -20, 10], [-9, -32, 11], [9, -32, 11], [0, -14, 13], [0, -24, 15]]) blob(g, '#fff4e6', x, y, r, r);
    blob(g, '#fff4e6', 0, -23, 17, 13, 0);
    const x = side * 11;
    if (!back) {
      blob(g, '#6b5877', x, -29, 10, 11.5);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.arc(x + s * 13, -34, 5, 0, TAU * 0.8);
        g.lineWidth = 7;
        g.strokeStyle = INK;
        g.stroke();
        g.lineWidth = 3.6;
        g.strokeStyle = '#ffcf70';
        g.stroke();
        blob(g, '#fff', x + s * 4.2, -31, 3.6, 3.6, 1.2);
        blob(g, INK, x + s * 4.2 + Math.sin(t * 1.3 + s) * 1.2, -30.5 + Math.cos(t * 1.7 * s), 1.5, 1.5, 0);
      }
      blob(g, '#4b3f57', x, -23, 4, 2.4, 0);
    }
    blob(g, '#fffaf2', x, -43, 9, 6);
    g.restore();
  },
  // Mole with a drill that eats its way through ice
  drill(g, { side, back, step, t, state }) {
    const busy = state === 'drill';
    const shake = busy ? Math.sin(t * 60) * 1.5 : 0;
    g.save();
    g.translate(shake, 0);
    for (const s of [-1, 1]) blob(g, '#ffb39e', s * 9, -4 - Math.max(0, s * step) * 4, 7, 4.5);
    const drill = () => {
      g.save();
      g.translate(side * 17, back ? -30 : -17);
      g.rotate(side ? (side > 0 ? 0 : Math.PI) : back ? -Math.PI / 2 : Math.PI / 2);
      shape(g, '#dfe6f1', () => {
        g.moveTo(-2, -9);
        g.lineTo(20, 0);
        g.lineTo(-2, 9);
        g.closePath();
      });
      g.beginPath();
      const turn = (t * (busy ? 9 : 2)) % 1;
      for (let i = 0; i < 3; i++) {
        const x = ((i + turn) / 3) * 18;
        const h = 8 * (1 - x / 20);
        g.moveTo(x, -h);
        g.lineTo(x + 3, h);
      }
      g.lineWidth = 2;
      g.strokeStyle = '#7f8aa3';
      g.stroke();
      blob(g, '#ef5a4c', -4, 0, 4, 10, 2);
      g.restore();
    };
    if (back) drill();
    blob(g, '#8c6a8f', 0, -24, 18.5, 21);
    blob(g, '#c9a5c0', side * 4, -15, 11, 10, back ? 2.2 : 0);
    if (back) blob(g, '#8c6a8f', 0, -24, 17, 19, 0);
    // Miner's helmet
    shape(g, '#ffcf3f', () => {
      g.moveTo(-18, -34);
      g.quadraticCurveTo(-16, -52, 0, -52);
      g.quadraticCurveTo(16, -52, 18, -34);
      g.closePath();
    });
    if (!back) {
      blob(g, '#fff9d8', side * 9, -43, 5, 5);
      for (const s of [-1, 1]) blob(g, INK, side * 6 + s * 6, -28, 2.2, 2.8, 0);
      blob(g, '#ff8fa3', side * 9, -22, 4.5, 3.5, 1.8);
      drill();
    }
    g.restore();
  },
  // Snow bat: flies over everything, then has to rest
  bat(g, { side, back, t, state }) {
    const rest = state === 'rest';
    const flap = rest ? 0.9 : Math.sin(t * 16);
    const lift = rest ? 0 : 16 + Math.sin(t * 5) * 3;
    g.save();
    g.translate(0, -lift);
    for (const s of [-1, 1]) {
      g.save();
      g.translate(s * 10, -24);
      g.rotate(s * (rest ? 1.1 : -flap * 0.55));
      shape(g, '#7fa6e8', () => {
        g.moveTo(0, -5);
        g.quadraticCurveTo(s * 16, -18, s * 29, -4);
        g.quadraticCurveTo(s * 23, -3, s * 21, 5);
        g.quadraticCurveTo(s * 15, 0, s * 12, 7);
        g.quadraticCurveTo(s * 7, 2, 0, 7);
        g.closePath();
      });
      g.restore();
    }
    for (const s of [-1, 1]) {
      shape(g, '#5d7fd0', () => {
        g.moveTo(s * 4, -36);
        g.lineTo(s * 14, -49);
        g.lineTo(s * 14, -31);
        g.closePath();
      });
    }
    blob(g, '#5d7fd0', 0, -24, 14.5, 15);
    if (!back) {
      blob(g, '#dfe9ff', side * 3, -17, 8, 6.5, 0);
      for (const s of [-1, 1]) {
        if (rest) {
          g.beginPath();
          g.moveTo(side * 4 + s * 5 - 3, -27);
          g.lineTo(side * 4 + s * 5 + 3, -27);
          g.lineWidth = 2.4;
          g.strokeStyle = '#fff';
          g.stroke();
        } else {
          blob(g, '#ffe45c', side * 4 + s * 5, -27, 4, 4.4, 1.4);
          blob(g, INK, side * 5 + s * 5, -26.5, 1.6, 2.6, 0);
        }
      }
      for (const s of [-1, 1]) shape(g, '#fff', () => {
        g.moveTo(side * 3 + s * 4 - 1.5, -19);
        g.lineTo(side * 3 + s * 4, -14.5);
        g.lineTo(side * 3 + s * 4 + 1.5, -19);
        g.closePath();
      }, 1);
    }
    g.restore();
  },
  // Hedgehog that curls up and rolls when somebody stands in its row
  roller(g, { side, back, step, t, state }) {
    const spikes = (r, y, spin, color) => {
      shape(g, color, () => {
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * TAU + spin;
          const rr = i % 2 ? r : r + 7;
          g.lineTo(Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.closePath();
      });
    };
    if (state === 'roll' || state === 'wind') {
      const spin = t * (state === 'roll' ? 22 : 9) * (side || 1);
      const squash = state === 'wind' ? 1 + Math.sin(t * 40) * 0.05 : 1;
      g.save();
      g.scale(squash, 2 - squash);
      spikes(17, -20, spin, '#d8557a');
      blob(g, '#f58aa8', 0, -20, 12, 12, 2);
      g.beginPath();
      g.arc(0, -20, 7, spin, spin + 4.4);
      g.lineWidth = 3;
      g.strokeStyle = '#d8557a';
      g.stroke();
      g.restore();
      return;
    }
    const dizzy = state === 'dizzy';
    for (const s of [-1, 1]) blob(g, '#f7c9a8', s * 8, -4 - Math.max(0, s * step) * 4, 5.5, 4.5);
    spikes(16, -24, 0.14, '#d8557a');
    if (back) return;
    blob(g, '#ffe3c8', side * 6, -21, 12, 11.5);
    for (const s of [-1, 1]) {
      const x = side * 7 + s * 5;
      if (dizzy) {
        g.beginPath();
        g.arc(x, -24, 3, t * 9, t * 9 + 4.6);
        g.lineWidth = 2;
        g.strokeStyle = INK;
        g.stroke();
      } else blob(g, INK, x, -24, 2.2, 3, 0);
    }
    blob(g, INK, side * 13, -19, 3, 2.4, 0);
    if (dizzy) {
      for (let i = 0; i < 3; i++) {
        const a = t * 5 + (i / 3) * TAU;
        blob(g, '#ffe45c', Math.cos(a) * 17, -49 + Math.sin(a) * 5, 3, 3, 1.4);
      }
    }
  },
};

/** pose: { d, moving, t, state } */
export function drawMob(g, kind, { d = DOWN, moving = true, t = 0, state = 'walk' } = {}) {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = INK;
  const step = moving ? Math.sin(t * 11) : 0;
  MOB[kind]?.(g, { side: sideOf(d), back: d === UP && state !== 'roll', step, t, state });
  g.restore();
}

// ── Ice cream people ────────────────────────────────────────────

/**
 * An animal scoop in a waffle cone, with sauce in the player's color. Origin = point between the feet.
 * pose: { face, walk, moving, blink, scared, cheer, melt (0..1), hunter }
 */
export function drawScoop(g, kind, color, pose = {}) {
  const side = sideOf(pose.face);
  const back = pose.face === UP;
  const swing = pose.moving ? Math.sin(pose.walk || 0) : 0;
  const hop = pose.moving ? Math.abs(Math.cos(pose.walk || 0)) * 3 : 0;
  const melt = pose.melt || 0;
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const s of [-1, 1]) {
    const step = s * swing;
    blob(g, color, side ? step * 7 : s * 6.5, -3 - Math.max(0, step) * 4, 5.6, 4, 2);
  }
  g.translate(0, -hop);
  g.rotate(swing * 0.05);
  // Cone
  const cone = () => {
    g.moveTo(-13.5, -24);
    g.lineTo(-7.5, -5);
    g.quadraticCurveTo(0, -1.5, 7.5, -5);
    g.lineTo(13.5, -24);
    g.closePath();
  };
  shape(g, '#eeb25f', cone);
  g.save();
  g.beginPath();
  cone();
  g.clip();
  g.strokeStyle = '#b9752c';
  g.lineWidth = 1.7;
  g.beginPath();
  for (let i = -4; i <= 4; i++) {
    g.moveTo(i * 7, -26);
    g.lineTo(i * 7 + 14, 0);
    g.moveTo(i * 7, -26);
    g.lineTo(i * 7 - 14, 0);
  }
  g.stroke();
  g.restore();
  const arm = (s) => blob(g, '#eeb25f', s * (side ? 9 : 14.5), -15 + (pose.cheer ? -13 : 0) - s * swing * 3, 4, 5.5, 2, s * (pose.cheer ? 0.6 : -0.4));
  arm(-1);
  arm(1);
  // Scoop with the animal's face
  g.save();
  g.translate(0, -39 + melt * 7);
  g.scale(1 + melt * 0.16, 1 - melt * 0.3);
  if (back) {
    g.save();
    drawCritterHead(g, kind, color, { side: 0, blink: true, back: true });
    g.restore();
  } else drawCritterHead(g, kind, color, { side, blink: pose.blink, scared: pose.scared });
  g.restore();
  // Sauce collar in the player's color, dripping over the cone
  const y = -26 + melt * 3;
  shape(g, color, () => {
    g.moveTo(-17, y - 2);
    g.quadraticCurveTo(0, y + 5, 17, y - 2);
    g.quadraticCurveTo(19, y + 6, 13, y + 7);
    g.quadraticCurveTo(10, y + 4, 8, y + 9 + melt * 7);
    g.quadraticCurveTo(5, y + 13 + melt * 7, 3, y + 7);
    g.quadraticCurveTo(-2, y + 4, -5, y + 11 + melt * 9);
    g.quadraticCurveTo(-9, y + 14 + melt * 7, -10, y + 7);
    g.quadraticCurveTo(-20, y + 9, -17, y - 2);
  }, 2);
  if (pose.hunter) {
    // Butterfly net over the shoulder: this one catches
    g.save();
    g.translate(side < 0 ? -13 : 13, -20);
    g.rotate((side < 0 ? -1 : 1) * (0.5 + swing * 0.12));
    g.beginPath();
    g.moveTo(0, 6);
    g.lineTo(0, -26);
    g.lineWidth = 6;
    g.strokeStyle = INK;
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = '#c98b4a';
    g.stroke();
    shape(g, 'rgba(255, 255, 255, 0.55)', () => oval(g, 0, -36, 10, 11), 2.4);
    g.beginPath();
    for (const k of [-4, 0, 4]) {
      g.moveTo(k, -46);
      g.lineTo(k, -26);
      g.moveTo(-9, -36 + k);
      g.lineTo(9, -36 + k);
    }
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(42, 33, 64, 0.5)';
    g.stroke();
    g.restore();
  }
  g.restore();
}

/** Somebody who was touched: a melted puddle with the cone stuck in it (or a block of ice in a hunt). */
export function drawDown(g, kind, color, { frozen, t }) {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (frozen) {
    g.save();
    g.translate(Math.sin(t * 30) * (Math.sin(t * 2) > 0.7 ? 1.4 : 0), 0);
    drawScoop(g, kind, color, { face: DOWN, scared: true });
    g.globalAlpha = 0.62;
    box(g, '#7fd6f7', -26, -64, 52, 68, 12);
    g.globalAlpha = 1;
    g.lineWidth = 3;
    g.strokeStyle = '#e4fbff';
    g.beginPath();
    roundRect(g, -26, -64, 52, 68, 12);
    g.stroke();
    g.beginPath();
    g.moveTo(-17, -40);
    g.lineTo(-5, -54);
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.stroke();
    g.restore();
  } else {
    shape(g, color, () => {
      g.moveTo(-26, -1);
      g.bezierCurveTo(-32, -11, -14, -13, -6, -11);
      g.bezierCurveTo(6, -15, 30, -12, 27, -2);
      g.bezierCurveTo(24, 6, 8, 3, 1, 6);
      g.bezierCurveTo(-10, 8, -22, 6, -26, -1);
    });
    g.save();
    g.translate(0, -3);
    drawScoop(g, kind, color, { face: DOWN, scared: true, melt: 0.85 + Math.sin(t * 4) * 0.12 });
    g.restore();
  }
  g.restore();
}

export { BLOCK_H, MARGIN_TOP, MARGIN_X, T, centerX, centerY };
