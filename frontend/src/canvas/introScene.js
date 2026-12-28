// The opening film and the stage behind the front door. Everything is a pure function of time, so it can be skipped,
// replayed or shown as a still picture. One object travels through all the games: every cut is that object filling the screen.
import { AVATARS } from '../constants';
import { DOWN, LEFT, RIGHT, UP } from '../../shared/bombRules.js';
import { drawCritter } from './critters';

const TAU = Math.PI * 2;
const FONT = "'Be Vietnam Pro', system-ui, sans-serif";

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const span = (t, from, to) => clamp01((t - from) / (to - from));
const lerp = (a, b, k) => a + (b - a) * k;
const easeIn = (k) => k * k;
const easeInHard = (k) => k * k * k;
const easeOut = (k) => 1 - (1 - k) * (1 - k);
const easeBoth = (k) => (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2);
const overshoot = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
const dice = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Where each scene begins, in seconds. */
const POOL = 1.35;
const TILES = 2.4;
const CARDS = 3.42;
const BOMB = 4.2;
const TUNNEL = 5;
export const ARENA = 5.85;
/** Seconds into the arena: the title lands, and the picture makes room for the door. */
export const LANDED = 0.62;
const MAKE_ROOM = 1.5;
export const FILM_END = ARENA + MAKE_ROOM + 0.45;

const MERGES = [2.72, 2.84, 2.94, 3.03, 3.11, 3.18, 3.24, 3.3]; // 8 becomes 2048 in eight steps, faster and faster

/** Sounds of the film, on top of its music (scripts/make-music.mjs knows the same times). */
export const CUES = [
  ...[0.14, 0.28, 0.42, 0.56, 0.7].map((t) => [t, (s) => s.playStep()]),
  [0.421, (s) => s.playBallBounce(9)],
  [0.92, (s) => s.playBallHead()],
  [POOL - 0.2, (s) => s.playWhoosh()],
  [1.86, (s) => s.playPoolStrike(0.9)],
  [1.92, (s) => s.playPoolHit(4)],
  [2.02, (s) => s.playPoolHit(2.4)],
  [2.12, (s) => s.playPoolCushion(3)],
  [TILES - 0.18, (s) => s.playWhoosh()],
  ...MERGES.map((t, i) => [t, (s) => s.playTiles(i + 4)]),
  [CARDS + 0.06, (s) => s.playCard(true)],
  [3.92, (s) => s.playCard()],
  [4, (s) => s.playWhoosh()],
  [BOMB + 0.05, (s) => s.playBombPlace()],
  [BOMB + 0.08, (s) => s.playFuse(4.8 - BOMB - 0.08)],
  ...[4.36, 4.46, 4.56, 4.66, 4.76].map((t) => [t, (s) => s.playStep()]),
  [4.8, (s) => s.playBombExplode(4)],
  [TUNNEL + 0.15, (s) => s.playMagic()],
  [ARENA - 0.4, (s) => s.playWhoosh(1.6)],
  // Everybody lands on the stage, the title on top, then the one who climbs it
  ...[0, 1, 2, 3, 4, 5].map((i) => [ARENA + 0.36 + i * 0.05, (s) => s.playHop(i * 2)]),
  [ARENA + LANDED, (s) => s.playGong()],
  [ARENA + LANDED + 0.01, (s) => s.playBombExplode(1)],
  [ARENA + LANDED + 0.1, (s) => s.playCrowd()],
  [ARENA + LANDED + 0.6, (s) => s.playHop(12)],
];

function disc(g, x, y, r, fill) {
  g.beginPath();
  g.arc(x, y, Math.max(0, r), 0, TAU);
  g.fillStyle = fill;
  g.fill();
}

function pad(g, x, y, w, h, r, fill) {
  g.beginPath();
  g.roundRect(x - w / 2, y - h / 2, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

function label(g, text, x, y, size, fill) {
  g.font = `900 ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fill;
  g.fillText(text, x, y + size * 0.05);
}

/** Radial glow over the whole picture. */
function wash(g, v, inner, outer, y = 0) {
  const grad = g.createRadialGradient(0, y, 0, 0, y, v.R);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(-v.X - 2, -v.Y - 2, v.X * 2 + 4, v.Y * 2 + 4);
}

function critter(g, kind, x, y, scale, pose) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  const av = AVATARS.find((a) => a.id === kind) || AVATARS[0];
  drawCritter(g, kind, av.color, { face: DOWN, walk: 0, moving: false, ...pose });
  g.restore();
}

function shadow(g, x, y, r, alpha = 0.35) {
  g.beginPath();
  g.ellipse(x, y, r, r * 0.26, 0, 0, TAU);
  g.fillStyle = `rgba(8, 3, 26, ${alpha})`;
  g.fill();
}

/** plain: 0 a football, 1 the bare white ball it turns into. */
function football(g, x, y, r, turn, plain = 0, squash = 0) {
  g.save();
  g.translate(x, y);
  g.scale(1 + squash, 1 - squash);
  disc(g, 0, 0, r, '#ffffff');
  if (plain < 1) {
    g.globalAlpha = 1 - plain;
    g.save();
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.clip();
    g.rotate(turn);
    g.fillStyle = '#2b2f45';
    g.strokeStyle = '#2b2f45';
    g.lineWidth = r * 0.07;
    const patch = (cx, cy, s, rot) => {
      g.beginPath();
      for (let i = 0; i < 5; i++) g.lineTo(cx + Math.cos(rot + (i * TAU) / 5) * s, cy + Math.sin(rot + (i * TAU) / 5) * s);
      g.fill();
    };
    patch(0, 0, r * 0.38, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      const [c, s] = [Math.cos(a) * r, Math.sin(a) * r];
      g.beginPath();
      g.moveTo(c * 0.38, s * 0.38);
      g.lineTo(c * 0.75, s * 0.75);
      g.stroke();
      patch(c, s, r * 0.34, a);
    }
    g.restore();
    const shade = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.2, 0, 0, r);
    shade.addColorStop(0.5, 'rgba(30, 20, 70, 0)');
    shade.addColorStop(1, 'rgba(30, 20, 70, 0.34)');
    disc(g, 0, 0, r, shade);
  }
  g.restore();
}

// ── 1. A ball drops out of the dark, and the fox is there ──
function sceneBall(g, v, t) {
  wash(g, v, '#4a2f8a', '#120b30', 10);
  const floor = 32;
  g.beginPath();
  g.ellipse(0, floor + 3, 46, 9, 0, 0, TAU);
  g.fillStyle = 'rgba(255, 255, 255, 0.09)';
  g.fill();

  const run = span(t, 0.1, 0.8);
  const jump = Math.sin(span(t, 0.74, 1.12) * Math.PI) * 9;
  shadow(g, lerp(60, 0, easeOut(run)), floor, 13 - jump * 0.5);
  critter(g, 'fox', lerp(60, 0, easeOut(run)), floor - jump, 0.58, {
    face: run < 1 ? LEFT : DOWN,
    moving: run < 1,
    walk: t * 22,
    cheer: t > 0.92,
  });

  const r = 8.5;
  const head = floor - 0.58 * 62 - 9 - r;
  let x;
  let y;
  let size = r;
  let plain = 0;
  if (t < 0.42) {
    x = lerp(-44, -26, t / 0.42);
    y = lerp(-v.Y - r * 2, floor - r, easeIn(t / 0.42));
  } else if (t < 0.92) {
    const k = (t - 0.42) / 0.5;
    x = lerp(-26, 0, k);
    y = lerp(floor - r, head, k) - 4 * 13 * k * (1 - k);
  } else {
    const k = span(t, 0.92, POOL);
    x = 0;
    y = lerp(head, 0, easeOut(k)) - Math.sin(k * Math.PI) * 8;
    size = lerp(r, v.R * 1.15, easeInHard(k));
    plain = span(k, 0.55, 0.95);
  }
  if (t < 0.92) shadow(g, x, floor, 8 * clamp01(t / 0.3)); // Nothing yet while the film waits for its first touch
  const squash = 0.26 * Math.max(0, 1 - Math.abs(t - 0.43) / 0.05) + 0.2 * Math.max(0, 1 - Math.abs(t - 0.93) / 0.05);
  football(g, x, y, size, t * 7, plain, squash);
}

// ── 2. The white ball breaks the rack ──
const RACK_COLORS = ['#f4c21f', '#1f5fd0', '#e03a2f', '#6a35b0', '#f0801c', '#138a4b', '#8c1f2b'];
const RACK = [];
for (let row = 0; row < 5; row++) {
  for (let i = 0; i <= row; i++) RACK.push([(i - row / 2) * 8.6, -row * 7.5]);
}

function poolBall(g, x, y, r, color, text, striped = false) {
  shadow(g, x + r * 0.2, y + r * 0.75, r * 0.95, 0.3);
  disc(g, x, y, r, striped ? '#ffffff' : color);
  if (striped) {
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.clip();
    g.fillStyle = color;
    g.fillRect(x - r, y - r * 0.55, r * 2, r * 1.1);
    g.restore();
  }
  disc(g, x, y, r * 0.46, '#ffffff');
  label(g, text, x, y, r * 0.55, '#1a1530');
  disc(g, x - r * 0.38, y - r * 0.45, r * 0.17, 'rgba(255, 255, 255, 0.75)');
}

function scenePool(g, v, t) {
  wash(g, v, '#23a06a', '#0b5a3b');
  const rail = 6;
  g.strokeStyle = '#7a4320';
  g.lineWidth = rail * 2;
  g.strokeRect(-v.X, -v.Y, v.X * 2, v.Y * 2);
  g.strokeStyle = 'rgba(0, 0, 0, 0.25)';
  g.lineWidth = 1.4;
  g.strokeRect(-v.X + rail, -v.Y + rail, (v.X - rail) * 2, (v.Y - rail) * 2);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) disc(g, sx * (v.X - 5), sy * (v.Y - 5), 7, '#0b0a14');

  const top = -4;
  const hit = 1.9;
  const away = easeOut(span(t, hit, hit + 0.75));
  RACK.forEach(([x, y], i) => {
    if (i === 4) return; // The 8 has other plans
    const a = Math.atan2(y - 6, x) + (dice(i) - 0.5) * 0.7;
    const far = away * (26 + dice(i + 20) * 46);
    poolBall(g, x + Math.cos(a) * far, top + y + Math.sin(a) * far, 4.2, RACK_COLORS[i % 7], String(i + 1), i > 7);
  });

  const roll = span(t, 1.68, hit);
  const back = easeOut(span(t, hit, hit + 0.5));
  const cueY = lerp(lerp(36, top + 8.4, easeIn(roll)), 27, back);
  const shrink = easeOut(span(t, POOL, POOL + 0.32));
  const r = lerp(v.R * 1.15, 4.2, shrink);
  if (shrink === 1) shadow(g, 0.8, cueY + 3.2, 4, 0.3);
  disc(g, back * 7, lerp(0, cueY, shrink), r, '#ffffff');

  const k = span(t, hit + 0.02, TILES);
  const [x8, y8] = RACK[4];
  const size = lerp(4.2, v.R * 2.35, easeInHard(k));
  poolBall(g, lerp(x8, 0, easeOut(k)), lerp(top + y8, 0, easeOut(k)), size, '#17151f', '8');
}

// ── 3. Its white spot is a tile with an 8 on it ──
const TILE_LOOK = [
  ['8', '#f3b27a'], ['16', '#f69664'], ['32', '#f77c5f'], ['64', '#f04e29'], ['128', '#edd073'],
  ['256', '#edcc62'], ['512', '#edc950'], ['1024', '#edc53f'], ['2048', '#edc22e'],
];

function tile(g, x, y, size, step, white = 0) {
  const [text, color] = TILE_LOOK[step];
  pad(g, x, y, size, size, size * 0.13, color);
  if (white > 0) {
    g.globalAlpha = white;
    pad(g, x, y, size, size, size * lerp(0.13, 0.5, white), '#ffffff');
    g.globalAlpha = 1;
  }
  label(g, text, x, y, size * [0.6, 0.6, 0.52, 0.42, 0.31][text.length], '#2b2116');
}

function sceneTiles(g, v, t) {
  g.fillStyle = '#4a3b30';
  g.fillRect(-v.X - 2, -v.Y - 2, v.X * 2 + 4, v.Y * 2 + 4);
  const cell = 40;
  const reach = Math.ceil(v.R / cell);
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) pad(g, i * cell, j * cell, 35, 35, 4.5, '#5d4c3f');

  const step = MERGES.filter((m) => t >= m).length;
  const next = MERGES[step];
  if (next) {
    const k = span(t, next - 0.13, next);
    const a = (step * TAU) / 4;
    const far = lerp(v.R + 30, 0, k);
    if (k > 0) tile(g, Math.cos(a) * far, Math.sin(a) * far, 35, step);
  }
  const last = step > 0 ? MERGES[step - 1] : 0;
  const pop = 0.24 * Math.max(0, 1 - (t - last) / 0.1);
  const arrive = easeOut(span(t, TILES, TILES + 0.26));
  const size = lerp(v.R * 2.2, 35, arrive) * (1 + pop);
  // The tile turns around, and what comes back is a card
  g.save();
  g.scale(Math.max(0.02, 1 - easeIn(span(t, CARDS - 0.08, CARDS))), 1);
  tile(g, 0, 0, size, step, 1 - span(t, TILES + 0.08, TILES + 0.26));
  g.restore();
}

// ── 4. A hand of cards ──
function card(g, color, text, wild = false) {
  pad(g, 0, 0, 30, 45, 4, '#fdfcf7');
  pad(g, 0, 0, 26.6, 41.6, 3, color);
  g.save();
  g.rotate(0.42);
  g.beginPath();
  g.ellipse(0, 0, 10.8, 18.6, 0, 0, TAU);
  g.fillStyle = '#fdfcf7';
  g.fill();
  if (wild) {
    g.clip();
    ['#e2342f', '#1b6fd8', '#1f9d4d', '#f2b10f'].forEach((c, i) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 26, (i * TAU) / 4 - 0.42, ((i + 1) * TAU) / 4 - 0.42);
      g.fillStyle = c;
      g.fill();
    });
  }
  g.restore();
  g.font = `900 17px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = '#14182a';
  g.strokeText(text, 0, 1);
  g.fillStyle = wild ? '#ffffff' : color;
  g.fillText(text, 0, 1);
}

const HAND = [['#1b6fd8', '7'], ['#1f9d4d', '+2'], ['#14121f', '+4'], ['#f2b10f', '1'], ['#e2342f', '5']];

function sceneCards(g, v, t) {
  g.fillStyle = '#4a3b30';
  g.fillRect(-v.X - 2, -v.Y - 2, v.X * 2 + 4, v.Y * 2 + 4);
  disc(g, 0, 0, v.R * easeOut(span(t, CARDS, CARDS + 0.25)), '#c42d3a');
  disc(g, 0, 0, v.R * 0.7 * easeOut(span(t, CARDS + 0.05, CARDS + 0.4)), '#d8414a');

  const open = overshoot(span(t, CARDS + 0.05, CARDS + 0.38));
  const drop = easeInHard(span(t, 3.92, BOMB));
  const turned = span(t, CARDS, CARDS + 0.09);
  for (const i of [0, 4, 1, 3]) {
    const [color, text] = HAND[i];
    g.save();
    g.translate(0, 34 + drop * 90);
    g.rotate((i - 2) * 0.3 * open);
    g.translate(0, -36);
    card(g, color, text);
    g.restore();
  }
  // The one in front turns its black back to us and comes closer
  const flip = span(t, 3.92, 4.04);
  const zoom = lerp(1.12, v.R / 12, easeInHard(span(t, 3.98, BOMB)));
  g.save();
  g.scale(zoom * Math.max(0.03, Math.abs(Math.cos(flip * Math.PI))) * Math.max(0.03, turned), zoom);
  if (flip < 0.5) card(g, HAND[2][0], HAND[2][1], true);
  else pad(g, 0, 0, 30, 45, 4, '#14121f');
  g.restore();
}

// ── 5. A spark in the black, and everybody runs ──
function sceneBomb(g, v, t) {
  const k = span(t, BOMB, 4.8);
  g.fillStyle = '#14121f';
  g.fillRect(-v.X - 2, -v.Y - 2, v.X * 2 + 4, v.Y * 2 + 4);
  g.globalAlpha = 0.35 + 0.65 * k;
  wash(g, v, '#7a2b4a', '#14121f', 8);
  g.globalAlpha = 1;

  const run = easeIn(span(t, BOMB + 0.14, 4.95));
  const far = 32 + run * (v.X + 10);
  const show = span(t, BOMB, BOMB + 0.12);
  g.globalAlpha = show;
  critter(g, 'cat', -far, 32, 0.46, { face: LEFT, moving: true, walk: t * 30, scared: true });
  critter(g, 'panda', far, 32, 0.46, { face: RIGHT, moving: true, walk: t * 30 + 1, scared: true });
  shadow(g, 0, 31, 19, 0.5);

  const r = 18 * (1 + 0.05 * Math.sin(t * 46) + 0.16 * easeInHard(k));
  const body = g.createRadialGradient(-r * 0.35, 12 - r * 0.4, 1, 0, 12, r * 1.1);
  body.addColorStop(0, '#6b75a0');
  body.addColorStop(0.45, '#2e3355');
  body.addColorStop(1, '#141729');
  disc(g, 0, 12, r, body);
  pad(g, 9, 12 - r * 0.92, 11, 6, 2, '#3d4469');
  g.globalAlpha = 1;

  // The fuse gets shorter
  const at = (s) => [lerp(10, 27, s), lerp(-8, -20, s) - Math.sin(s * Math.PI) * 9];
  const left = 1 - k * 0.94;
  g.beginPath();
  for (let s = 0; s <= 1.001; s += 0.1) g.lineTo(...at(s * left));
  g.strokeStyle = '#d8b98a';
  g.lineWidth = 2;
  g.lineCap = 'round';
  g.stroke();
  const [sx, sy] = at(left);
  for (let i = 0; i < 9; i++) {
    const a = dice(i + Math.floor(t * 30)) * TAU;
    const d = 3 + dice(i * 7 + Math.floor(t * 30)) * 7;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + Math.cos(a) * d, sy + Math.sin(a) * d);
    g.strokeStyle = '#ffd84a';
    g.lineWidth = 0.7;
    g.stroke();
  }
  disc(g, sx, sy, 2.6, '#fff6d0');

  const blast = span(t, 4.8, TUNNEL);
  if (blast > 0) {
    disc(g, 0, 10, v.R * 1.2 * easeOut(blast), '#ff8a3c');
    disc(g, 0, 10, v.R * 1.2 * easeOut(span(blast, 0.15, 1)), '#ffd23f');
    disc(g, 0, 10, v.R * 1.2 * easeOut(span(blast, 0.4, 1)), '#fff6d8');
  }
}

// ── 6. Through the great lantern ──
const PAPER = ['#d8402f', '#f28a2e', '#c02c3c', '#ffb53a'];

function sceneTunnel(g, v, t) {
  const p = t - TUNNEL;
  g.fillStyle = '#2a0d1e';
  g.fillRect(-v.X - 2, -v.Y - 2, v.X * 2 + 4, v.Y * 2 + 4);
  const travel = p * 11;
  const turn = p * 0.9;
  const near = Math.floor(travel);
  const corners = 10;
  // From near to far, each ring painted over the inside of the one before it
  for (let i = near + 1; i < near + 18; i++) {
    const r = 62 / (i - travel) ** 0.92;
    const dark = clamp01((i - travel) / 17);
    for (let c = 0; c < corners; c++) {
      if (dice(i * 13 + c) < 0.16 && i % 3) continue; // Holes to the night outside
      const a = (c * TAU) / corners + turn + Math.PI / corners;
      const b = a + TAU / corners;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * r * 1.16, Math.sin(a) * r * 1.16);
      g.lineTo(Math.cos(b) * r * 1.16, Math.sin(b) * r * 1.16);
      g.closePath();
      g.fillStyle = PAPER[(i + c) % 4];
      g.fill();
      g.strokeStyle = 'rgba(60, 14, 20, 0.55)';
      g.lineWidth = r * 0.02;
      g.stroke();
    }
    disc(g, 0, 0, r * 0.98, `rgba(42, 13, 30, ${0.25 + dark * 0.2})`);
  }
  const light = g.createRadialGradient(0, 0, 0, 0, 0, 34);
  light.addColorStop(0, '#fff6d8');
  light.addColorStop(0.3, 'rgba(255, 214, 110, 0.9)');
  light.addColorStop(1, 'rgba(255, 170, 60, 0)');
  disc(g, 0, 0, 34, light);

  const step = p * 24;
  shadow(g, 0, 34, 12, 0.4);
  critter(g, 'dragon', Math.sin(p * 7) * 3, 34, 0.6, { face: UP, moving: true, walk: step });

  const out = easeInHard(span(t, 5.45, ARENA));
  disc(g, 0, 0, v.R * 1.1 * out, '#fff6d8');
  const flash = 1 - span(t, TUNNEL, TUNNEL + 0.18);
  if (flash > 0) {
    g.fillStyle = `rgba(255, 246, 216, ${flash})`;
    g.fillRect(-v.X - 2, -v.Y - 2, v.X * 2 + 4, v.Y * 2 + 4);
  }
}

// ── 7. The stage everybody meets on ──
// Six in the row, one on top of the title, and my own character in front
const ROW = [-70, -50, -30, 30, 50, 70];
const ROW_Y = 36;
const PASS_S = 0.72; // How long the ball flies from one head to the next
const PATH = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1];
const FLAGS = ['#ffd23f', '#fb7185', '#22d3ee', '#a3e635', '#c08bfa'];

/** The part of the picture that never moves. */
export function paintBackdrop(g, w, h) {
  const sky = g.createRadialGradient(w * 0.35, h * 0.35, 0, w * 0.5, h * 0.4, Math.hypot(w, h) * 0.65);
  sky.addColorStop(0, '#5a379f');
  sky.addColorStop(0.45, '#2f1f66');
  sky.addColorStop(1, '#130c33');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    g.globalAlpha = 0.15 + dice(i) * 0.4;
    disc(g, dice(i + 100) * w, dice(i + 200) * h * 0.7, 0.6 + dice(i + 300) * 1.1, '#e9ddff');
  }
  g.globalAlpha = 1;
}

function bunting(g, w, t) {
  const gap = Math.max(26, Math.min(44, w / 22));
  const y = (x) => 6 + Math.sin((x / w) * Math.PI * 3) ** 2 * gap * 0.9;
  g.beginPath();
  for (let x = 0; x <= w + 12; x += 12) g.lineTo(x, y(x));
  g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  g.lineWidth = 1.5;
  g.stroke();
  for (let i = 0, x = gap / 2; x < w; x += gap, i++) {
    const sway = Math.sin(t * 1.6 + i * 0.7) * 2.5;
    g.beginPath();
    g.moveTo(x - gap * 0.3, y(x - gap * 0.3));
    g.lineTo(x + gap * 0.3, y(x + gap * 0.3));
    g.lineTo(x + sway, y(x) + gap * 0.72);
    g.closePath();
    g.fillStyle = FLAGS[i % FLAGS.length];
    g.fill();
  }
}

function beams(g, t, on) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  [[-95, 0.52, '#7c4dff'], [95, -0.52, '#ff5c9a'], [-45, 0.2, '#22b8e8'], [45, -0.2, '#ffb53a']].forEach(([x, tilt, color], i) => {
    g.save();
    g.translate(x, -112);
    g.rotate(-tilt + Math.sin(t * 0.6 + i * 1.9) * 0.13);
    const light = g.createLinearGradient(0, 0, 0, 190);
    light.addColorStop(0, color);
    light.addColorStop(1, 'transparent');
    g.globalAlpha = 0.24 * on;
    g.fillStyle = light;
    g.beginPath();
    g.moveTo(-3, 0);
    g.lineTo(3, 0);
    g.lineTo(34, 190);
    g.lineTo(-34, 190);
    g.fill();
    g.restore();
  });
  g.restore();
}

/** Thick letters with a side, like cut out of wood. */
function sign(g, text, x, y, size, fill) {
  g.font = `900 ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.24;
  g.strokeStyle = '#150a36';
  for (let d = size * 0.14; d >= 0; d -= 1) g.strokeText(text, x, y + d);
  g.fillStyle = fill[1];
  g.fillText(text, x, y + size * 0.055);
  g.fillStyle = fill[0];
  g.fillText(text, x, y);
}

function title(g, t) {
  const land = span(t, LANDED - 0.24, LANDED);
  if (land <= 0) return;
  const size = land < 1 ? lerp(3.4, 0.94, easeIn(land)) : 0.94 + 0.06 * overshoot(span(t, LANDED, LANDED + 0.22));
  g.save();
  g.translate(0, -30);
  g.scale(size, size);
  g.rotate(-0.045);
  g.globalAlpha = clamp01(land * 2);
  sign(g, 'MINI', 0, 29, 39, ['#ffd23f', '#e0930f']);
  sign(g, 'ĐẤU TRƯỜNG', 0, -8, 21.5, ['#ffffff', '#c9bdf0']);
  g.restore();
}

function confetti(g, t) {
  const age = t - LANDED;
  if (age < 0 || age > 4) return;
  for (let i = 0; i < 80; i++) {
    const side = i % 2 ? 1 : -1;
    const up = 70 + dice(i) * 95;
    const x = side * 84 - side * dice(i + 50) * 120 * easeOut(clamp01(age / 1.4)) + Math.sin(age * 3 + i) * 3;
    const y = 44 - up * age * 1.7 + 62 * age * age;
    if (y > 70) continue;
    g.save();
    g.translate(x, y);
    g.rotate(age * (4 + dice(i + 9) * 6) + i);
    g.scale(1, Math.cos(age * 9 + i));
    g.fillStyle = FLAGS[i % FLAGS.length];
    g.fillRect(-1.7, -1, 3.4, 2);
    g.restore();
  }
}

/** Places on the stage for everybody but `chosen`, always in the same order. */
function cast(chosen) {
  const others = AVATARS.filter((a) => a.id !== chosen).map((a) => a.id);
  return { row: others.slice(0, 6), climber: others[6] };
}

/** Where the stage goes inside `area`: { x, y, s }, in CSS pixels. */
function placeStage(area) {
  const s = Math.min(area.w / 164, area.h / 146);
  return { x: area.x + area.w / 2, y: area.y + area.h / 2 + 9 * s, s };
}

/** Which character is at this point of the picture, or null. */
export function critterAt(px, py, area, chosen) {
  const at = placeStage(area);
  const x = (px - at.x) / at.s;
  const y = (py - at.y) / at.s;
  if (y < ROW_Y - 32 || y > ROW_Y + 6) return null;
  const i = ROW.findIndex((rx) => Math.abs(rx - x) < 10);
  return i < 0 ? null : cast(chosen).row[i];
}

/** t: seconds since everybody began to hop onto the stage. picked: seconds since I chose this character. */
function sceneArena(g, w, h, t, { area, chosen, picked, backdrop }) {
  if (backdrop) g.drawImage(backdrop, 0, 0, w, h);
  else paintBackdrop(g, w, h);
  bunting(g, w, t);

  const at = placeStage(area);
  const shake = Math.max(0, 1 - (t - LANDED) / 0.28) * (t >= LANDED ? 1 : 0);
  g.save();
  g.translate(at.x + Math.sin(t * 90) * shake * 2.4 * at.s, at.y + Math.cos(t * 77) * shake * 2.4 * at.s);
  g.scale(at.s, at.s);
  beams(g, t, clamp01(t * 3));

  // Stage with running lights
  const oval = (y, rx, ry, fill) => {
    g.beginPath();
    g.ellipse(0, y, rx, ry, 0, 0, TAU);
    g.fillStyle = fill;
    g.fill();
  };
  oval(52, 84, 17, '#150a36');
  oval(46, 84, 17, '#7a4fd0');
  oval(45, 80, 15, '#4b2f94');
  oval(45, 58, 10.5, 'rgba(255, 255, 255, 0.07)');
  for (let i = 0; i < 17; i++) {
    const a = Math.PI * (0.06 + (i / 16) * 0.88);
    const lit = (i + Math.floor(t * 5)) % 3 === 0;
    disc(g, Math.cos(a) * 84, 49 + Math.sin(a) * 17, 1.5, lit ? '#fff1b8' : '#c7922a');
  }

  // The ball wanders from head to head
  const { row, climber } = cast(chosen);
  const since = t - 1.5;
  const turn = Math.floor(since / PASS_S);
  const k = since / PASS_S - turn;
  const from = PATH[((turn % 10) + 10) % 10];
  const to = PATH[(((turn + 1) % 10) + 10) % 10];
  const nod = (i) => (since > 0 ? Math.max(i === from ? 1 - k * 5 : 0, i === to ? (k - 0.86) * 7 : 0, 0) : 0);

  row.forEach((kind, i) => {
    const order = [2, 3, 1, 4, 0, 5].indexOf(i);
    const come = span(t, order * 0.05, 0.42 + order * 0.05);
    if (come <= 0) return;
    const side = ROW[i] < 0 ? -1 : 1;
    const x = lerp(side * 130, ROW[i], easeOut(come));
    const y = ROW_Y - Math.sin(come * Math.PI) * 34 - clamp01(nod(i)) * 4;
    shadow(g, x, ROW_Y + 1, 9);
    critter(g, kind, x, y, 0.44, {
      cheer: t > LANDED && t < 2.2,
      blink: (t * 0.31 + dice(i)) % 1 > 0.965,
    });
  });

  if (since > 0) {
    const bx = lerp(ROW[from], ROW[to], k);
    const wide = Math.abs(ROW[to] - ROW[from]) > 30 ? 26 : 15;
    football(g, bx, ROW_Y - 32.5 - wide * 4 * k * (1 - k), 4, t * 5);
  }

  title(g, t);

  // The seventh climbs the title once it is standing
  const climb = span(t, LANDED + 0.2, LANDED + 0.62);
  if (climb > 0) {
    critter(g, climber, lerp(90, 48, easeOut(climb)), lerp(-30, -56.5, easeOut(climb)) - Math.sin(climb * Math.PI) * 22, 0.36, {
      cheer: Math.sin(t * 1.3) > 0.2,
      blink: (t * 0.27) % 1 > 0.965,
    });
  }

  const mine = span(t, 0.16, 0.56);
  if (mine > 0) {
    const hop = Math.sin(span(picked, 0, 0.42) * Math.PI) * 15 + Math.abs(Math.sin(t * 2.1)) * 1.2;
    const y = lerp(150, 56, easeOut(mine)) - Math.sin(mine * Math.PI) * 30 - hop;
    shadow(g, 0, 57, 16 - hop * 0.4);
    critter(g, chosen, 0, y, 0.82, { cheer: t < 2.4 || picked < 1.1, blink: (t * 0.29 + 0.4) % 1 > 0.965 });
  }
  confetti(g, t);
  g.restore();
}

const FILM = [
  [0, sceneBall], [POOL, scenePool], [TILES, sceneTiles], [CARDS, sceneCards], [BOMB, sceneBomb], [TUNNEL, sceneTunnel],
];

/**
 * One picture. t: seconds since the film began; from ARENA on it is the stage. view: { area, chosen, picked, backdrop },
 * area being the place beside the door, in CSS pixels. `whole`: the film was seen, so the stage starts on the full screen.
 */
export function drawIntro(g, w, h, t, view, whole = true) {
  if (t < ARENA) {
    const u = Math.min(w, h) / 100;
    const v = { X: w / u / 2, Y: h / u / 2, R: Math.hypot(w, h) / u / 2 };
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(u, u);
    FILM.findLast(([from]) => t >= from)[1](g, v, t);
    g.restore();
    return;
  }
  const at = t - ARENA;
  const k = whole ? easeBoth(span(at, MAKE_ROOM, MAKE_ROOM + 0.5)) : 1;
  const { area } = view;
  const now = { x: area.x * k, y: area.y * k, w: lerp(w, area.w, k), h: lerp(h, area.h, k) };
  sceneArena(g, w, h, at, { ...view, area: now });
  const flash = whole ? 1 - span(at, 0, 0.3) : 0;
  if (flash > 0) {
    g.fillStyle = `rgba(255, 246, 216, ${flash})`;
    g.fillRect(0, 0, w, h);
  }
}
