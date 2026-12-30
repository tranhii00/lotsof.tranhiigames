// What makes the houses of "Chuyển Nhà" look lived in: floors, walls, the street, and the odds and ends on the floor.
// Nothing in here has a say in the match. The odds and ends roll around on every screen for themselves.
import { CanvasTexture, SRGBColorSpace } from 'three';
import { FLOOR, FLYING, MOVING, PAIR } from '../../shared/movingWorld.js';

const PX = 64; // Of the painted floor, for one cell
export const WALL_H = 1.3;
export const LOW_H = 0.42; // Walls that would hide the floor behind them
const INSIDE = new Set(['.', '+', 'W', '#']);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const WOOD = (a, b) => ({ kind: 'wood', a, b });
const TILE = (a, b) => ({ kind: 'tile', a, b });
const FLOWER = (a, b, c) => ({ kind: 'flower', a, b, c }); // Cement tiles with a pattern, as in old houses

/** floors: one for each room in turn. hang: what may hang on the walls. loose: what lies about inside. */
const STYLES = {
  'phong-tro': {
    wall: '#f7e2ac', cap: '#2f8f86', skirt: '#7fc0b5', frame: '#7a4a26', door: '#4fa39a', rug: ['#f0b24e', '#e2574c'],
    floors: [TILE('#f4e6cb', '#e6cfa6')], hang: ['calendar', 'poster', 'clock', 'shelf', 'poster'], loose: ['slippers', 'can', 'paper', 'cushion', 'ball', 'mug', 'book'],
  },
  'nha-cap-bon': {
    wall: '#fbe6bd', cap: '#c8643c', skirt: '#b9793f', frame: '#7a4a26', door: '#3f7fae', rug: ['#c9513f', '#f6d98a'],
    floors: [FLOWER('#f3e4c8', '#c8643c', '#4a8f8a'), TILE('#efdcb8', '#e2c793')], hang: ['calendar', 'picture', 'shutter', 'clock', 'shelf'], loose: ['slippers', 'orange', 'duck', 'cushion', 'ball', 'mug', 'bottle'],
  },
  'nha-ong': {
    wall: '#d9ecdf', cap: '#3f7f6d', skirt: '#8bb8a4', frame: '#6b4326', door: '#9a5b32', rug: ['#5b83b8', '#f3e4c8'],
    floors: [WOOD('#cf9a63', '#b87f49'), FLOWER('#f1ead9', '#4a86a8', '#d9a441'), TILE('#eadfca', '#dccba9')], hang: ['picture', 'lamp', 'clock', 'shelf', 'picture'], loose: ['slippers', 'book', 'duck', 'cushion', 'paper', 'ball', 'can'],
  },
  'quan-ca-phe': {
    wall: '#f0cfa0', cap: '#8a4b2a', skirt: '#6d3d24', frame: '#5b341f', door: '#2f6f5e', rug: null,
    floors: [FLOWER('#efe3cc', '#7a4a30', '#2f6f5e'), TILE('#d9b98c', '#c9a473')], hang: ['menu', 'lamp', 'picture', 'shelf', 'clock'], loose: ['mug', 'bottle', 'can', 'orange', 'paper', 'mug', 'bottle'],
  },
  'nha-ngap': {
    wall: '#cfe3ea', cap: '#55799a', skirt: '#87a6b8', frame: '#6b4a33', door: '#c98a3c', rug: null,
    floors: [WOOD('#b98a5e', '#a37349'), TILE('#dfe3dc', '#cbd3cd')], hang: ['calendar', 'picture', 'shelf', 'lamp', 'clock'], loose: ['duck', 'slippers', 'bottle', 'ball', 'can', 'orange', 'duck'],
  },
  'chung-cu': {
    wall: '#f3d3c0', cap: '#a85a4a', skirt: '#c58a78', frame: '#6b4326', door: '#5a7fa8', rug: ['#4f8f7c', '#f6d98a'],
    floors: [WOOD('#c98f58', '#b27a45'), TILE('#efe6d6', '#dfd0b6'), FLOWER('#f3ead8', '#a85a4a', '#5a7fa8')], hang: ['picture', 'lamp', 'shutter', 'clock', 'shelf', 'poster'], loose: ['slippers', 'ball', 'duck', 'cushion', 'book', 'can', 'paper'],
  },
  'tap-hoa': {
    wall: '#fbe0a6', cap: '#c9513f', skirt: '#d98f4a', frame: '#7a4a26', door: '#2f8f86', rug: null,
    floors: [TILE('#efe2c6', '#dcc79c'), TILE('#dfe3dc', '#c8d1c9')], hang: ['calendar', 'shelf', 'poster', 'clock', 'shelf'], loose: ['can', 'bottle', 'orange', 'paper', 'can', 'ball', 'orange'],
  },
  'day-tro': {
    wall: '#d6e4f2', cap: '#4a6fa5', skirt: '#93aeca', frame: '#6b4326', door: '#c8643c', rug: ['#c9513f', '#f6d98a'],
    floors: [TILE('#f1e6d2', '#dfcba6'), FLOWER('#f0e7d6', '#5a7fa8', '#d9a441')], hang: ['poster', 'calendar', 'shutter', 'clock', 'picture'], loose: ['slippers', 'ball', 'paper', 'duck', 'cushion', 'book', 'mug'],
  },
  'biet-thu': {
    wall: '#f4e3ea', cap: '#8c4f7a', skirt: '#c9a24a', frame: '#7a4a26', door: '#8c4f7a', rug: ['#8c2f45', '#f6c244'],
    floors: [WOOD('#c58a55', '#a96f3d'), FLOWER('#fbf3e4', '#8c4f7a', '#c9a24a'), WOOD('#d3a06a', '#bb8450')], hang: ['picture', 'lamp', 'clock', 'picture', 'shelf'], loose: ['book', 'cushion', 'orange', 'mug', 'slippers', 'ball', 'duck'],
  },
};
export const styleOf = (house) => STYLES[house.id] || STYLES['phong-tro'];

/** Always the same number from 0 to 1 for the same cell. */
const noise = (c, r, n = 0) => {
  const v = Math.sin(c * 127.1 + r * 311.7 + n * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

const oneWayAt = ({ house }, c, r) => (house.oneWay || []).find((d) => d.cells.some(([x, y]) => x === c && y === r));

/** Whether a wall in this cell would hide floor behind it. */
export const hidesFloor = (map, c, r) => r > 0 && !['#', 'W'].includes(map[r - 1][c]);

/** Which floor cells belong together: [[[c, r], ...], ...]. */
function roomsOf({ map, w, h }) {
  const seen = new Set();
  const rooms = [];
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (map[r][c] !== '.' || seen.has(r * w + c)) continue;
      const room = [[c, r]];
      seen.add(r * w + c);
      for (const [x, y] of room) {
        for (const [dc, dr] of SIDES) {
          const key = (y + dr) * w + x + dc;
          if (map[y + dr]?.[x + dc] !== '.' || seen.has(key)) continue;
          seen.add(key);
          room.push([x + dc, y + dr]);
        }
      }
      rooms.push(room);
    }
  }
  return rooms;
}

// ── The floor ───────────────────────────────────────────────────

function paintFloor(g, { kind, a, b, c: third }, c, r) {
  const x = c * PX;
  const y = r * PX;
  g.fillStyle = a;
  g.fillRect(x, y, PX, PX);
  if (kind === 'wood') {
    const plank = PX / 3;
    for (let i = 0; i < 3; i++) {
      g.globalAlpha = 0.25 + noise(c, r, i) * 0.6;
      g.fillStyle = b;
      g.fillRect(x, y + i * plank, PX, plank);
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(70, 38, 16, 0.32)';
      g.fillRect(x, y + (i + 1) * plank - 1.5, PX, 1.5);
      if ((c + i * 2) % 3 === 0) g.fillRect(x + ((i * 23 + r * 31) % PX), y + i * plank, 1.5, plank);
    }
    return;
  }
  if (kind === 'tile') {
    if ((c + r) % 2) {
      g.fillStyle = b;
      g.fillRect(x, y, PX, PX);
    }
  } else {
    // Quarter circles that meet to rings where four tiles touch, and a star in the middle
    g.lineWidth = 6;
    g.strokeStyle = b;
    g.globalAlpha = 0.55;
    g.save();
    g.beginPath();
    g.rect(x, y, PX, PX);
    g.clip();
    for (const [cx, cy] of [[x, y], [x + PX, y], [x, y + PX], [x + PX, y + PX]]) {
      g.beginPath();
      g.arc(cx, cy, PX * 0.32, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
    g.fillStyle = third;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const far = i % 2 ? PX * 0.07 : PX * 0.19;
      g.lineTo(x + PX / 2 + Math.cos((i * Math.PI) / 4) * far, y + PX / 2 + Math.sin((i * Math.PI) / 4) * far);
    }
    g.fill();
    g.globalAlpha = 1;
  }
  g.strokeStyle = 'rgba(130, 90, 50, 0.2)';
  g.lineWidth = 2;
  g.strokeRect(x + 1, y + 1, PX - 2, PX - 2);
}

/** A way through. One that leads outside gets a green mat with arrows pointing out; one-way doors an orange one, red at the end. */
function paintDoorway(g, plan, c, r) {
  const { map } = plan;
  const only = oneWayAt(plan, c, r)?.dir;
  const out = only || SIDES.find(([dc, dr]) => map[r + dr]?.[c + dc] !== undefined && !INSIDE.has(map[r + dr][c + dc]));
  g.save();
  g.translate((c + 0.5) * PX, (r + 0.5) * PX);
  g.scale(PX / 48, PX / 48);
  g.fillStyle = only ? '#e8872b' : out ? '#3f9b72' : '#c99f6b';
  g.fillRect(-24, -24, 48, 48);
  if (out) {
    g.rotate(Math.atan2(out[1], out[0]));
    g.strokeStyle = '#f4fff8';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const x of [-11, 7]) {
      g.beginPath();
      g.moveTo(x, -11);
      g.lineTo(x + 10, 0);
      g.lineTo(x, 11);
      g.stroke();
    }
    if (only) {
      g.fillStyle = '#d63f36';
      g.fillRect(20, -24, 4, 48);
    }
  }
  g.restore();
}

function paintRug(g, room, [main, edge], map) {
  const xs = room.map(([c]) => c);
  const ys = room.map(([, r]) => r);
  const cx = (Math.min(...xs) + Math.max(...xs) + 1) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys) + 1) / 2;
  const w = Math.min(3.4, (Math.max(...xs) - Math.min(...xs) + 1) * 0.55);
  const h = Math.min(2, (Math.max(...ys) - Math.min(...ys) + 1) * 0.5);
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) if (map[Math.floor(cy + (y * h) / 2)]?.[Math.floor(cx + (x * w) / 2)] !== '.') return;
  const [x, y] = [(cx - w / 2) * PX, (cy - h / 2) * PX];
  g.fillStyle = edge;
  g.fillRect(x, y, w * PX, h * PX);
  for (let i = 0; i < h * 8; i++) {
    for (const side of [x - 5, x + w * PX]) g.fillRect(side, y + (i * PX) / 8 + 2, 5, 3); // The fringe
  }
  g.fillStyle = main;
  g.fillRect(x + 7, y + 7, w * PX - 14, h * PX - 14);
  g.strokeStyle = edge;
  g.lineWidth = 3;
  g.strokeRect(x + 15, y + 15, w * PX - 30, h * PX - 30);
}

export function paintGround(plan) {
  const { map, w, h, house } = plan;
  const style = styleOf(house);
  const canvas = document.createElement('canvas');
  canvas.width = w * PX;
  canvas.height = h * PX;
  const g = canvas.getContext('2d');
  const yard = house.ground === 'yard';
  const rooms = roomsOf(plan);
  const roomAt = new Map(rooms.flatMap((room, n) => room.map(([c, r]) => [r * w + c, n])));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const x = c * PX;
      const y = r * PX;
      if (INSIDE.has(map[r][c])) {
        paintFloor(g, style.floors[(roomAt.get(r * w + c) ?? 0) % style.floors.length], c, r);
        if (map[r][c] === '+') paintDoorway(g, plan, c, r);
        continue;
      }
      if (yard) {
        g.fillStyle = (c + r) % 2 ? '#a9c98a' : '#a2c382';
        g.fillRect(x, y, PX, PX);
        for (let i = 0; i < 9; i++) {
          g.fillStyle = i % 2 ? 'rgba(70, 120, 50, 0.35)' : 'rgba(235, 245, 190, 0.4)';
          g.fillRect(x + noise(c, r, i) * (PX - 8), y + noise(r, c, i + 9) * (PX - 10), 3, 9);
        }
        if (noise(c, r, 40) > 0.86) {
          for (let i = 0; i < 5; i++) {
            g.fillStyle = i ? '#fff3f6' : '#f6c244';
            g.beginPath();
            g.arc(x + PX / 2 + (i ? Math.cos(i * 1.57) * 5 : 0), y + PX / 2 + (i ? Math.sin(i * 1.57) * 5 : 0), 3.4, 0, 7);
            g.fill();
          }
        }
      } else {
        // Paving slabs, two to a cell, each row moved by half a slab
        g.fillStyle = '#8f8b89';
        g.fillRect(x, y, PX, PX);
        for (let i = 0; i < 2; i++) {
          const shade = 160 + Math.floor(noise(c, r, i) * 18);
          g.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 8})`;
          const left = i ? x + 1 : x + PX / 2 + 1;
          g.fillRect(left, y + (i * PX) / 2 + 1, PX / 2 - 2, PX / 2 - 2);
          g.fillRect(i ? x + PX / 2 + 1 : x + 1, y + (i * PX) / 2 + 1, PX / 2 - 2, PX / 2 - 2);
        }
      }
    }
  }
  for (const room of rooms) if (style.rug && room.length >= 12) paintRug(g, room, style.rug, map);

  // The light of a lamp in every room, and shade along the walls
  for (const room of rooms) {
    const cx = (room.reduce((s, [c]) => s + c + 0.5, 0) / room.length) * PX;
    const cy = (room.reduce((s, [, r]) => s + r + 0.5, 0) / room.length) * PX;
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, Math.sqrt(room.length) * PX * 0.75);
    glow.addColorStop('0', 'rgba(255, 226, 150, 0.3)');
    glow.addColorStop('1', 'rgba(120, 70, 40, 0.1)');
    g.fillStyle = glow;
    for (const [c, r] of room) g.fillRect(c * PX, r * PX, PX, PX);
  }
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (map[r][c] === '#') continue;
      for (const [dc, dr] of SIDES) {
        if (map[r + dr]?.[c + dc] !== '#') continue;
        const [x0, y0] = [(c + (dc > 0 ? 1 : 0)) * PX, (r + (dr > 0 ? 1 : 0)) * PX];
        const shade = g.createLinearGradient(x0, y0, x0 - dc * 15, y0 - dr * 15);
        shade.addColorStop('0', 'rgba(60, 32, 14, 0.3)');
        shade.addColorStop('1', 'rgba(60, 32, 14, 0)');
        g.fillStyle = shade;
        g.fillRect(dc > 0 ? x0 - 15 : c * PX, dr > 0 ? y0 - 15 : r * PX, dc ? 15 : PX, dr ? 15 : PX);
      }
    }
  }

  // Where the things go: hazard stripes around the truck
  const { truck } = plan;
  g.save();
  g.lineWidth = PX * 0.15;
  g.strokeStyle = '#ffd23f';
  g.setLineDash([PX * 0.375, PX * 0.25]);
  g.strokeRect((truck.x0 - 0.19) * PX, (truck.y0 - 0.19) * PX, (truck.x1 - truck.x0 + 0.38) * PX, (truck.y1 - truck.y0 + 0.38) * PX);
  g.restore();
  if (house.puddle) {
    const [px, py, pr] = house.puddle;
    g.fillStyle = '#5b3a24';
    for (const [dx, dy, k] of [[0, 0, 1], [0.5, 0.35, 0.55], [-0.55, 0.3, 0.5], [0.2, -0.55, 0.45]]) {
      g.beginPath();
      g.ellipse((px + dx * pr) * PX, (py + dy * pr) * PX, pr * k * PX * 0.92, pr * k * PX * 0.8, 0, 0, 7);
      g.fill();
    }
    g.fillStyle = 'rgba(255, 235, 205, 0.4)';
    g.beginPath();
    g.ellipse((px - 0.3) * PX, (py - 0.3) * PX, PX * 0.27, PX * 0.125, -0.5, 0, 7);
    g.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// ── On the walls ────────────────────────────────────────────────

const FLAT = [Math.PI / 2, 0, 0]; // A tube that looks at the camera like a coin

/** Each hangs at x on a wall whose front is at z. */
const HANGINGS = {
  picture: (k, x, z, n) => k.box('#8a5428', x, 0.6, z, 0.56, 0.42, 0.05, { r: 0.015 }).box(['#9fd3e6', '#f3d08a', '#e9a5a0'][n % 3], x, 0.64, z + 0.02, 0.46, 0.32, 0.03, { r: 0.006 }).box(['#4fa35b', '#c8643c', '#6a5aa8'][n % 3], x, 0.65, z + 0.03, 0.44, 0.12, 0.03, { r: 0.006 }),
  poster: (k, x, z, n) => k.box(['#e2574c', '#4a86cf', '#2fa7a0'][n % 3], x, 0.52, z, 0.42, 0.56, 0.02, { r: 0.005, rot: [0, 0, n % 2 ? 0.05 : -0.04] }).tube('#ffe08a', x, 0.82, z, 0.11, 0.025, { rot: FLAT }).box('#fff4dc', x, 0.58, z + 0.01, 0.28, 0.05, 0.02, { r: 0.005 }),
  calendar: (k, x, z) => k.box('#ffffff', x, 0.52, z, 0.34, 0.5, 0.03, { r: 0.006 }).box('#d63f36', x, 0.88, z + 0.01, 0.34, 0.14, 0.03, { r: 0.006 }).box('#d63f36', x, 0.62, z + 0.012, 0.14, 0.17, 0.025, { r: 0.006 }),
  clock: (k, x, z) => k.tube('#7a4a26', x, 0.8, z - 0.02, 0.2, 0.05, { rot: FLAT, sides: 20 }).tube('#fffaf0', x, 0.8, z, 0.165, 0.045, { rot: FLAT, sides: 20 }).box('#2b2f3a', x, 0.8, z + 0.035, 0.02, 0.12, 0.02, { r: 0.004 }).box('#2b2f3a', x + 0.04, 0.79, z + 0.035, 0.09, 0.02, 0.02, { r: 0.004 }),
  shelf: (k, x, z) => {
    k.box('#a86a36', x, 0.66, z + 0.08, 0.78, 0.05, 0.2, { r: 0.01 });
    for (const [dx, color, r, h] of [[-0.28, '#e2574c', 0.06, 0.14], [-0.12, '#fff4dc', 0.055, 0.1], [0.06, '#4a86cf', 0.05, 0.19]]) k.tube(color, x + dx, 0.71, z + 0.09, r, h, { sides: 10 });
    k.tube('#c8643c', x + 0.27, 0.71, z + 0.09, 0.055, 0.09, { top: 0.075, sides: 10 }).ball('#4fa35b', x + 0.27, 0.79, z + 0.09, 0.1, 0.075, 0.09);
  },
  lamp: (k, x, z) => k.box('#7a4a26', x, 0.72, z, 0.1, 0.18, 0.05, { r: 0.012 }).tube('#fff0b8', x, 0.8, z + 0.1, 0.12, 0.17, { top: 0.075, sides: 14 }).tube('#f6c244', x, 0.79, z + 0.1, 0.125, 0.025, { sides: 14 }),
  shutter: (k, x, z) => {
    k.box('#fff4dc', x, 0.44, z, 0.8, 0.66, 0.03, { r: 0.006 });
    for (const side of [-0.19, 0.19]) {
      k.box('#3f8f7a', x + side, 0.48, z + 0.015, 0.35, 0.58, 0.035, { r: 0.006 });
      for (let i = 0; i < 5; i++) k.block('#2f7362', x + side, 0.53 + i * 0.105, z + 0.03, 0.28, 0.025, 0.03);
    }
  },
  menu: (k, x, z) => {
    k.box('#7a4a26', x, 0.5, z, 0.76, 0.58, 0.04, { r: 0.012 }).box('#26382f', x, 0.54, z + 0.015, 0.66, 0.5, 0.035, { r: 0.006 });
    [0.42, 0.3, 0.46, 0.26].forEach((w, i) => k.block(i ? '#f3ead8' : '#f6c244', x - 0.27 + w / 2, 0.93 - i * 0.11, z + 0.035, w, 0.035, 0.01));
  },
};

/** Walls, door frames, open doors and what hangs there, all in one piece. */
export function buildWalls(k, plan) {
  const { map, w, h, house } = plan;
  const style = styleOf(house);
  const at = (c, r) => map[r]?.[c];
  let hung = 0;
  let last = -9;
  for (let r = 0; r < h; r++) {
    last = -9;
    for (let c = 0; c < w; c++) {
      const ch = map[r][c];
      if (ch === '#') {
        const low = hidesFloor(map, c, r);
        const high = low ? LOW_H : WALL_H;
        k.block(style.wall, c + 0.5, 0, r + 0.5, 1, high - 0.08, 1).block(style.cap, c + 0.5, high - 0.1, r + 0.5, 1.05, 0.1, 1.05).block(style.skirt, c + 0.5, 0, r + 0.5, 1.03, 0.13, 1.03);
        if (!low && at(c, r + 1) === '.' && c - last > 1 && noise(c, r, 5) > 0.22) {
          HANGINGS[style.hang[hung % style.hang.length]](k, c + 0.5, r + 1.03, hung);
          hung += 1;
          last = c;
        }
      } else if (ch === 'W' && !plan.glassAt.has(r * w + c)) {
        // The railing of a balcony: nobody gets through, things fly over it
        k.block(style.wall, c + 0.5, 0, r + 0.5, 1, 0.1, 0.4).box('#7d8794', c + 0.5, LOW_H + 0.02, r + 0.5, 1, 0.07, 0.12);
        for (let i = 0; i < 4; i++) k.block('#7d8794', c + 0.125 + i * 0.25, 0.1, r + 0.5, 0.045, LOW_H - 0.08, 0.045);
      } else if (ch === '+') {
        // A door frame where the doorway ends
        const upright = !['#', 'W'].includes(at(c - 1, r)) && !['#', 'W'].includes(at(c + 1, r)); // No wall beside it
        for (const end of [-1, 1]) {
          const next = upright ? at(c, r + end) : at(c + end, r);
          if (next !== '#' && next !== 'W') continue; // Never a post without a wall to hold it
          const lowWall = next === 'W' || hidesFloor(map, upright ? c : c + end, upright ? r + end : r);
          k.box(style.frame, c + 0.5 + (upright ? 0 : end * 0.5), 0, r + 0.5 + (upright ? end * 0.5 : 0), 0.18, lowWall ? LOW_H + 0.06 : WALL_H - 0.12, 0.18, { r: 0.03 });
          // The front door stands wide open, flat against the wall outside
          const out = upright ? [1, -1].find((d) => at(c + d, r) === ',') : [1, -1].find((d) => at(c, r + d) === ',');
          if (!out || next !== '#' || oneWayAt(plan, c, r)) continue; // Those have flaps, see movingScene.js
          const tall = lowWall ? LOW_H - 0.02 : 1.02;
          const [x, z] = upright ? [c + 0.5 + out * 0.57, r + 0.5 + end] : [c + 0.5 + end, r + 0.5 + out * 0.57];
          const leaf = (color, y, long, tallness, thick) => k.box(color, x, y, z, upright ? thick : long, tallness, upright ? long : thick, { r: 0.012 });
          leaf(style.door, 0.02, 0.88, tall, 0.06);
          for (const y of tall > 0.6 ? [0.12, 0.58] : [0.1]) leaf('#fff4dc', y, 0.6, tall > 0.6 ? 0.34 : 0.2, 0.075);
        }
      }
    }
  }
  return k;
}

/** The neighbourhood, just outside the map: hedges round a yard, other people's houses along an alley. */
export function buildStreet(k, { w, h, house }) {
  if (house.ground === 'yard') {
    const bush = (x, z, n) => {
      const size = 0.45 + noise(n, 3) * 0.3;
      k.ball(n % 3 ? '#5a9a55' : '#6fae5c', x, -0.1, z, size, size * 0.85, size * 0.8);
      if (n % 4 === 0) for (let i = 0; i < 3; i++) k.ball('#f08aa8', x + (i - 1) * 0.22, size * 1.1, z + 0.25, 0.06);
    };
    for (let i = 0; i * 0.95 < w + 6; i++) bush(i * 0.95 - 3, -0.9 - noise(i, 1) * 0.5, i);
    for (let i = 0; i * 0.95 < h; i++) for (const side of [-0.9, w + 0.9]) bush(side, i * 0.95, i + (side > 0 ? 50 : 90));
    return k;
  }
  const colors = ['#e7b98f', '#a9c7c9', '#e3cf95', '#c9a4a0', '#a8bd94'];
  for (let i = 0; i * 3.2 < w + 9; i++) {
    const x = i * 3.2 - 3.5;
    const tall = 1.1 + noise(i, 7) * 0.8;
    k.block(colors[i % 5], x, 0, -1.7, 3, tall, 1.6).block('#8c5a42', x, tall, -1.7, 3.15, 0.12, 1.75);
    k.block(i % 2 ? '#55799a' : '#7a4a26', x - 0.75, 0, -0.88, 0.8, 0.95, 0.06).block('#fff4dc', x + 0.65, 0.4, -0.88, 0.9, 0.55, 0.05).block('#7fb6cc', x + 0.65, 0.45, -0.86, 0.78, 0.45, 0.05);
    k.tube('#c8643c', x + 0.1, 0, -0.65, 0.12, 0.2, { top: 0.17, sides: 10 }).ball('#4fa35b', x + 0.1, 0.18, -0.65, 0.22, 0.2, 0.2);
  }
  return k;
}

// ── Odds and ends ───────────────────────────────────────────────

/** r: size to bump into. rolls: slows down later. */
const LOOSE = {
  slippers: { r: 0.17, make: (k) => { for (const [x, a] of [[-0.09, 0.15], [0.1, -0.3]]) k.box('#4a86cf', x, 0, 0, 0.13, 0.04, 0.29, { r: 0.018, rot: [0, a, 0] }).box('#fff4dc', x, 0.035, 0.04, 0.14, 0.035, 0.06, { r: 0.015, rot: [0, a, 0] }); } },
  can: { r: 0.09, rolls: true, make: (k) => k.tube('#e2574c', 0, 0, 0, 0.065, 0.17, { sides: 12 }).tube('#dfe5ea', 0, 0.17, 0, 0.055, 0.012, { sides: 12 }).tube('#fff4dc', 0, 0.06, 0, 0.067, 0.05, { sides: 12 }) },
  paper: { r: 0.09, rolls: true, make: (k) => k.ball('#ffffff', 0, 0, 0, 0.09, 0.08, 0.085).box('#eceff3', 0.02, 0.03, 0.02, 0.11, 0.1, 0.1, { r: 0.02, rot: [0.5, 0.6, 0.3] }) },
  cushion: { r: 0.2, make: (k) => k.box('#f2a0b5', 0, 0, 0, 0.38, 0.14, 0.38, { r: 0.065 }).ball('#ffffff', 0, 0.12, 0, 0.035) },
  ball: { r: 0.15, rolls: true, make: (k) => k.ball('#ffffff', 0, 0, 0, 0.15).ring('#e2574c', 0, 0.15, 0, 0.135, 0.028).ring('#4a86cf', 0, 0.15, 0, 0.135, 0.028, [0, 0, 0]) },
  bottle: { r: 0.08, rolls: true, make: (k) => k.tube('#4fa35b', 0, 0, 0, 0.062, 0.19, { sides: 12 }).tube('#4fa35b', 0, 0.19, 0, 0.055, 0.08, { top: 0.025, sides: 12 }).tube('#f6c244', 0, 0.27, 0, 0.03, 0.03, { sides: 10 }) },
  book: { r: 0.17, make: (k) => k.box('#2fa7a0', 0, 0, 0, 0.3, 0.05, 0.22, { r: 0.01 }).box('#f6c244', 0.03, 0.05, 0.01, 0.27, 0.045, 0.2, { r: 0.01, rot: [0, 0.4, 0] }) },
  duck: { r: 0.12, make: (k) => k.ball('#ffd84a', 0, 0, 0, 0.11, 0.075, 0.13).ball('#ffd84a', 0, 0.12, 0.07, 0.07).box('#f2792b', 0, 0.17, 0.14, 0.06, 0.02, 0.06, { r: 0.008 }) },
  orange: { r: 0.09, rolls: true, make: (k) => k.ball('#f58f2a', 0, 0, 0, 0.09).box('#4fa35b', 0.01, 0.17, 0, 0.05, 0.012, 0.03, { r: 0.004 }) },
  mug: { r: 0.09, make: (k) => k.tube('#fff4dc', 0, 0, 0, 0.07, 0.13, { top: 0.08, sides: 14 }).tube('#6b3f22', 0, 0.115, 0, 0.066, 0.017, { sides: 14 }).ring('#fff4dc', 0.09, 0.065, 0, 0.04, 0.012, [0, 0, 0]) },
  leaves: { r: 0.16, make: (k) => { for (let i = 0; i < 5; i++) k.ball(i % 2 ? '#c98a3c' : '#8fae4a', Math.cos(i * 2.4) * 0.11, 0, Math.sin(i * 2.4) * 0.11, 0.075, 0.012, 0.045); } },
};
const OUTSIDE = { yard: ['leaves', 'slippers', 'ball', 'leaves', 'bottle'], alley: ['can', 'paper', 'slippers', 'leaves', 'bottle'] };

export class Clutter {
  /** shop: the Workshop. add(mesh): puts it into the house. */
  constructor(shop, plan, { shadows = true, add }) {
    const { map, house, starts, truck } = plan;
    this.plan = plan;
    const taken = new Set(house.things.flatMap((t) => t.cells.map(([x, y]) => `${t.x + x},${t.y + y}`)));
    const near = (c, r, chars) => SIDES.some(([dc, dr]) => chars.includes(map[r + dr]?.[c + dc]));
    const spots = (floor, count) => {
      const cells = [];
      map.forEach((row, r) => [...row].forEach((ch, c) => {
        if (ch !== floor || taken.has(`${c},${r}`) || !near(c, r, ['#']) || near(c, r, ['+', 'W', 'T'])) return;
        if (starts.some(([x, y]) => Math.hypot(x - c - 0.5, y - r - 0.5) < 1.1)) return;
        if (Math.hypot(c + 0.5 - Math.max(truck.x0, Math.min(truck.x1, c + 0.5)), r + 0.5 - Math.max(truck.y0, Math.min(truck.y1, r + 0.5))) < 1.6) return;
        cells.push([c, r]);
      }));
      return cells.sort((a, b) => noise(...a, 21) - noise(...b, 21)).slice(0, count);
    };
    const place = (kinds) => ([c, r], i) => {
      const kind = kinds[i % kinds.length];
      const { r: size, rolls = false, make } = LOOSE[kind];
      const mesh = shop.made(`loose:${kind}`, make);
      mesh.castShadow = shadows;
      const wall = SIDES.find(([dc, dr]) => map[r + dr]?.[c + dc] === '#');
      const it = { mesh, size, rolls, x: c + 0.5 + wall[0] * 0.2 + (noise(c, r, 3) - 0.5) * 0.24, z: r + 0.5 + wall[1] * 0.2 + (noise(c, r, 4) - 0.5) * 0.24, y: 0, vx: 0, vy: 0, vz: 0, turn: noise(c, r, 6) * 6, tip: 0, awake: true };
      add(mesh);
      return it;
    };
    this.items = [...spots('.', 14).map(place(styleOf(house).loose)), ...spots(',', 6).map(place(OUTSIDE[house.ground]))];
  }

  _solid(world, x, z) {
    const c = Math.floor(x);
    const r = Math.floor(z);
    const ch = this.plan.map[r]?.[c] ?? '#';
    return ch === '#' || ch === 'T' || (ch === 'W' && !world.glass[this.plan.glassAt.get(r * this.plan.w + c)]);
  }

  /** Something passes at (x, z) with this speed and shoves what is closer than `reach`. */
  _shove(it, x, z, vx, vz, reach) {
    const dx = it.x - x;
    const dz = it.z - z;
    const d = Math.hypot(dx, dz);
    if (d >= reach || it.y > 0.7) return;
    const [nx, nz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
    it.x = x + nx * reach;
    it.z = z + nz * reach;
    it.awake = true;
    const speed = Math.hypot(vx, vz);
    if (speed < 0.5) return;
    it.vx = nx * (speed * 0.8 + 0.5) + vx * 0.45;
    it.vz = nz * (speed * 0.8 + 0.5) + vz * 0.45;
    if (it.y < 0.05) it.vy = Math.min(2.4, speed * 0.5);
  }

  /** A slap in this direction. */
  kick(x, z, dx, dz) {
    for (const it of this.items) {
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < 1.2 && (d < 0.2 || ((it.x - x) * dx + (it.z - z) * dz) / d > 0.35)) Object.assign(it, { vx: dx * 5, vz: dz * 5, vy: 2.8, awake: true });
    }
  }

  /** Something heavy came down here: everything around jumps. */
  quake(x, z) {
    for (const it of this.items) {
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < 3.2) Object.assign(it, { vx: it.vx + ((it.x - x) / (d + 0.3)) * 1.4, vz: it.vz + ((it.z - z) / (d + 0.3)) * 1.4, vy: 3.2 - d * 0.7, awake: true });
    }
  }

  step(dt, world, view) {
    const bodies = [];
    for (const [id, p] of Object.entries(world.players)) {
      const at = view.players[id];
      if (at) bodies.push([at.x, at.y, p.vx, p.vy, MOVING.BODY_R]);
    }
    for (const it of world.things) {
      const at = view.things[it.n];
      const flies = it.state === FLYING && at.z < 0.5;
      if (it.heavy ? !(flies || it.state === FLOOR || it.state === PAIR) : !flies) continue;
      const cos = Math.cos(at.a);
      const sin = Math.sin(at.a);
      for (const [x, y] of this.plan.shapes[it.n].parts) bodies.push([at.x + x * cos - y * sin, at.y + x * sin + y * cos, it.vx, it.vy, it.heavy ? MOVING.PART_R : MOVING.LIGHT_R]);
    }
    for (const it of this.items) {
      const [ox, oz] = [it.x, it.z];
      for (const [x, z, vx, vz, r] of bodies) this._shove(it, x, z, vx, vz, r + it.size);
      if (!it.awake) continue;
      if (this._solid(world, it.x, it.z)) [it.x, it.z] = [ox, oz];
      it.vy -= 12 * dt;
      it.y += it.vy * dt;
      if (it.y <= 0) {
        it.y = 0;
        it.vy = it.vy < -1.2 ? -it.vy * 0.4 : 0;
      }
      const k = Math.exp(-(it.y > 0 ? 0.3 : it.rolls ? 1.5 : 5.5) * dt);
      it.vx *= k;
      it.vz *= k;
      if (this._solid(world, it.x + it.vx * dt + Math.sign(it.vx) * it.size * 0.7, it.z)) it.vx *= -0.45;
      else it.x += it.vx * dt;
      if (this._solid(world, it.x, it.z + it.vz * dt + Math.sign(it.vz) * it.size * 0.7)) it.vz *= -0.45;
      else it.z += it.vz * dt;
      const speed = Math.hypot(it.vx, it.vz);
      it.turn += speed * dt * (it.rolls ? 1.2 : 2.6);
      // Over and over in the air or while rolling, else back onto its feet
      if (it.y > 0.04 || (it.rolls && speed > 0.4)) it.tip = (it.tip + (speed + 1) * dt * 4) % (Math.PI * 2);
      else it.tip += ((it.tip > Math.PI ? Math.PI * 2 : 0) - it.tip) * (1 - Math.exp(-12 * dt));
      it.mesh.position.set(it.x, it.y + Math.abs(Math.sin(it.tip / 2)) * it.size, it.z);
      it.mesh.rotation.set(it.tip, it.turn, 0);
      const level = Math.min(it.tip, Math.PI * 2 - it.tip) < 0.02;
      it.awake = !(speed < 0.05 && it.y === 0 && it.vy === 0 && level);
    }
  }
}
