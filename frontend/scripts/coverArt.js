// Draws the lobby covers, the invite-link picture and the app icon from the games' own artwork.
// Runs in a browser page opened by make-covers.mjs; nothing here ships to players.
import { DOWN, LEFT, RIGHT } from '../shared/bombRules.js';
import { Quaternion, Vector3 } from 'three';
import { BONES, poseOf } from '../shared/archerRules.js';
import * as alleyArt from '../src/canvas/alleyArt.js';
import { FAR } from '../src/canvas/alleyScene.js';
import * as puppet from '../src/canvas/archerArt.js';
import * as bomb from '../src/canvas/bombArt.js';
import { drawCritter, drawCritterHead } from '../src/canvas/critters.js';
import * as ice from '../src/canvas/iceArt.js';
import { SIDE_COLORS, drawPiece } from '../src/canvas/jungleAnimals.js';
import { boardLayout, paintBoard, paintJungle } from '../src/canvas/jungleBoard.js';
import * as soccer from '../src/canvas/soccerArt.js';
import { MovingScene } from '../src/three/movingScene.js';
import { PoolScene } from '../src/three/poolScene.js';
import { TunnelScene } from '../src/three/tunnelScene.js';
import { WallScene } from '../src/three/wallScene.js';
import { DONE, FLYING, HELD, PAIR, createMovingWorld, gripAt } from '../shared/movingWorld.js';
import { createWallMatch, fenceId } from '../shared/wallRules.js';
import { LocalRace } from '../src/utils/tunnelSource.js';

const W = 640;
const H = 360;
const TAU = Math.PI * 2;
const INK = '#2a2140';
const CYAN = '#22d3ee';
const ROSE = '#fb7185';
const AMBER = '#fbbf24';
const GREEN = '#34d399';
const STILL = { walk: 0, moving: false };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function backdrop(g, w, h, from, to) {
  const grad = g.createLinearGradient(0, 0, w * 0.4, h);
  grad.addColorStop(0, from);
  grad.addColorStop(1, to);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
}

function glow(g, x, y, r, color) {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, color);
  grad.addColorStop(1, `${color.slice(0, 7)}00`);
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

function rounded(g, x, y, w, h, r, fill) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

function text(g, str, x, y, size, fill, weight = 800) {
  g.font = `${weight} ${size}px 'Be Vietnam Pro', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fill;
  g.fillText(str, x, y + size * 0.04);
}

/** Runs paint with the origin moved, scaled and turned. */
function at(g, x, y, scale, paint, rot = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(scale, scale);
  paint();
  g.restore();
}

/** Raised tile with a letter or a word. */
function tile(g, x, y, w, h, label, size, face, side, ink, rot = 0) {
  at(g, x, y, 1, () => {
    rounded(g, -w / 2 + 6, -h / 2 + 16, w, h, 18, 'rgba(0, 0, 0, 0.28)');
    rounded(g, -w / 2, -h / 2 + 9, w, h, 18, side);
    rounded(g, -w / 2, -h / 2, w, h, 18, face);
    text(g, label, 0, 0, size, ink, 900);
  }, rot);
}

// ── Board games ─────────────────────────────────────────────────

function caro(g) {
  backdrop(g, W, H, '#12395c', '#0a1730');
  glow(g, 330, 190, 330, '#22d3ee44');
  const S = 72;
  const ox = -4;
  const oy = -72;
  g.strokeStyle = 'rgba(150, 215, 255, 0.24)';
  g.lineWidth = 2.5;
  g.beginPath();
  for (let i = 0; i <= 9; i++) {
    g.moveTo(ox + i * S, 0);
    g.lineTo(ox + i * S, H);
  }
  for (let i = 0; i <= 6; i++) {
    g.moveTo(0, oy + i * S);
    g.lineTo(W, oy + i * S);
  }
  g.stroke();
  const mid = (c, r) => [ox + (c + 0.5) * S, oy + (r + 0.5) * S];
  g.lineCap = 'round';
  const [x0, y0] = mid(2, 5);
  const [x1, y1] = mid(6, 1);
  g.strokeStyle = 'rgba(34, 211, 238, 0.3)';
  g.lineWidth = 58;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  g.lineWidth = 13;
  for (const c of [2, 3, 4, 5, 6]) {
    const [x, y] = mid(c, 7 - c);
    g.strokeStyle = '#7df0ff';
    g.beginPath();
    g.moveTo(x - 17, y - 17);
    g.lineTo(x + 17, y + 17);
    g.moveTo(x + 17, y - 17);
    g.lineTo(x - 17, y + 17);
    g.stroke();
  }
  g.strokeStyle = ROSE;
  for (const [c, r] of [[3, 3], [4, 2], [5, 3], [2, 2], [6, 4], [1, 4]]) {
    const [x, y] = mid(c, r);
    g.beginPath();
    g.arc(x, y, 19, 0, TAU);
    g.stroke();
  }
}

function disc(g, x, y, r, white, squash = 1) {
  g.fillStyle = 'rgba(0, 0, 0, 0.32)';
  g.beginPath();
  g.ellipse(x + 5, y + 10, r, r * squash, 0, 0, TAU);
  g.fill();
  g.fillStyle = white ? '#9fb0c8' : '#020617';
  g.beginPath();
  g.ellipse(x, y + 7, r, r * squash, 0, 0, TAU);
  g.fill();
  const face = g.createRadialGradient(x - r * 0.35, y - r * 0.4 * squash, 2, x, y, r * 1.15);
  face.addColorStop(0, white ? '#ffffff' : '#56657f');
  face.addColorStop(1, white ? '#dbe4f0' : '#111a2e');
  g.fillStyle = face;
  g.beginPath();
  g.ellipse(x, y, r, r * squash, 0, 0, TAU);
  g.fill();
}

function othello(g) {
  backdrop(g, W, H, '#1f9d6a', '#0c5b41');
  const S = 104;
  const ox = 8;
  const oy = -30;
  g.strokeStyle = 'rgba(2, 44, 30, 0.6)';
  g.lineWidth = 5;
  g.beginPath();
  for (let i = 0; i <= 6; i++) {
    g.moveTo(ox + i * S, 0);
    g.lineTo(ox + i * S, H);
  }
  for (let i = 0; i <= 4; i++) {
    g.moveTo(0, oy + i * S);
    g.lineTo(W, oy + i * S);
  }
  g.stroke();
  const rows = ['.wwb..', '.bwwb.', '..bww.', '.b..w.'];
  rows.forEach((row, r) => [...row].forEach((k, c) => {
    if (k !== '.') disc(g, ox + (c + 0.5) * S, oy + (r + 0.5) * S - 3, 39, k === 'w');
  }));
  // One disc turning over
  const x = ox + 4.5 * S;
  const y = oy + 0.5 * S;
  glow(g, x, y + 8, 90, '#fde68a88');
  disc(g, x, y + 6, 39, true, 0.36);
}

// ── English games ───────────────────────────────────────────────

function sentence(g) {
  backdrop(g, W, H, '#c2690c', '#6b2c08');
  glow(g, 320, 150, 330, '#fcd34d66');
  g.setLineDash([14, 11]);
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(255, 237, 200, 0.6)';
  g.beginPath();
  g.roundRect(462, 62, 142, 96, 18);
  g.stroke();
  g.setLineDash([]);
  const face = '#fff7e6';
  tile(g, 92, 110, 100, 96, 'We', 46, face, '#e2b56a', '#7c3a06');
  tile(g, 246, 110, 176, 96, 'play', 52, face, '#e2b56a', '#7c3a06');
  tile(g, 396, 110, 100, 96, 'it', 48, face, '#e2b56a', '#7c3a06');
  tile(g, 474, 212, 184, 98, 'now!', 52, '#fde047', '#c78a06', '#5f2f05', -0.13);
  tile(g, 176, 278, 150, 78, 'cat', 38, 'rgba(255, 247, 230, 0.55)', 'rgba(120, 60, 10, 0.5)', '#7c3a06', 0.08);
}

function wordChain(g) {
  backdrop(g, W, H, '#0d7f66', '#064038');
  glow(g, 330, 160, 320, '#34d39955');
  const words = [['appl', 'e', 180, 78], ['', 'eagl', 330, 182], ['', 'egg', 470, 288]];
  g.lineCap = 'round';
  g.lineWidth = 15;
  g.strokeStyle = 'rgba(167, 243, 208, 0.85)';
  g.beginPath();
  g.moveTo(286, 108);
  g.quadraticCurveTo(300, 140, 236, 152);
  g.moveTo(434, 212);
  g.quadraticCurveTo(450, 244, 400, 258);
  g.stroke();
  const label = ['apple', 'eagle', 'egg'];
  words.forEach(([, , x, y], i) => {
    const word = label[i];
    const w = word.length * 46 + 52;
    rounded(g, x - w / 2 + 5, y - 36, w, 86, 43, 'rgba(0, 0, 0, 0.26)');
    rounded(g, x - w / 2, y - 43, w, 86, 43, '#f0fdf6');
    [...word].forEach((ch, k) => {
      const cx = x + (k - (word.length - 1) / 2) * 46;
      const link = (k === 0 && i > 0) || (k === word.length - 1 && i < 2);
      if (link) rounded(g, cx - 25, y - 30, 50, 60, 15, '#059669');
      text(g, ch, cx, y - 2, 50, link ? '#ffffff' : '#0b3b30', 900);
    });
  });
}

function wordBuilder(g) {
  backdrop(g, W, H, '#b3264f', '#570f35');
  glow(g, 320, 170, 330, '#fda4af55');
  const word = ['S', '?', '?', '?', 'E'];
  word.forEach((ch, i) => {
    const x = 92 + i * 114;
    const y = 122;
    if (ch === '?') {
      tile(g, x, y, 92, 106, '?', 54, 'rgba(255, 228, 234, 0.3)', 'rgba(70, 8, 36, 0.55)', 'rgba(255, 240, 244, 0.75)');
    } else {
      tile(g, x, y, 100, 118, ch, 74, '#ffffff', '#e9a3b4', '#a5133d');
    }
  });
  // The first letter is set by one player, the last one by the other
  for (const [x, dir, kind, color] of [[100, 1, 'cat', CYAN], [540, -1, 'frog', AMBER]]) {
    at(g, x, 292, 2.3, () => drawCritterHead(g, kind, color, { side: dir }));
  }
}

// ── Action games ────────────────────────────────────────────────

function drawTank(g, x, y, rot, aim, body, dark) {
  at(g, x, y, 1, () => {
    rounded(g, -45, -37, 100, 86, 16, 'rgba(0, 0, 0, 0.35)');
    for (const s of [-1, 1]) {
      rounded(g, -48, s * 32 - 12, 96, 24, 9, '#111a2e');
      g.fillStyle = '#3c4b6b';
      for (let i = 0; i < 7; i++) g.fillRect(-42 + i * 13, s * 32 - 9, 5, 18);
    }
    rounded(g, -42, -28, 84, 56, 13, dark);
    rounded(g, -42, -28, 78, 50, 13, body);
  }, rot);
  at(g, x, y, 1, () => {
    rounded(g, 8, -10, 62, 20, 7, INK);
    rounded(g, 8, -7, 59, 14, 5, body);
    g.beginPath();
    g.arc(0, 0, 25, 0, TAU);
    g.fillStyle = dark;
    g.fill();
    g.beginPath();
    g.arc(-2, -3, 18, 0, TAU);
    g.fillStyle = body;
    g.fill();
  }, aim);
}

function tanks(g) {
  backdrop(g, W, H, '#33226b', '#150f36');
  glow(g, 320, 180, 330, '#a855f755');
  g.strokeStyle = 'rgba(196, 181, 253, 0.1)';
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= W; x += 64) {
    g.moveTo(x, 0);
    g.lineTo(x, H);
  }
  for (let y = 0; y <= H; y += 60) {
    g.moveTo(0, y);
    g.lineTo(W, y);
  }
  g.stroke();
  const wall = (x, y, w, h) => {
    rounded(g, x + 4, y + 9, w, h, 8, 'rgba(0, 0, 0, 0.4)');
    rounded(g, x, y + 6, w, h, 8, '#4c3a94');
    rounded(g, x, y, w, h, 8, '#8f7be8');
  };
  wall(-10, 0, 660, 20);
  wall(-10, 334, 660, 20);
  wall(214, 150, 22, 190);
  wall(410, 12, 22, 170);

  // One shell bouncing off the walls
  const path = [[172, 220], [212, 118], [252, 26], [330, 206], [386, 334], [474, 176]];
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.setLineDash([3, 17]);
  g.lineWidth = 9;
  g.strokeStyle = '#fde68a';
  g.beginPath();
  path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  g.setLineDash([]);
  for (const [x, y] of [path[2], path[4]]) glow(g, x, y, 46, '#fde68acc');

  drawTank(g, 118, 252, -0.5, -1.05, CYAN, '#0e7490');
  drawTank(g, 540, 108, 2.5, 2.25, ROSE, '#9f1239');
  glow(g, 478, 170, 34, '#fff3c4ff');
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(478, 170, 10, 0, TAU);
  g.fill();
}

function sumo(g) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#2f86c9');
  sky.addColorStop(0.5, '#8fd4f5');
  sky.addColorStop(0.51, '#1f6fb0');
  sky.addColorStop(1, '#0f3f73');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // Icebergs on the horizon
  for (const [x, w, h] of [[70, 170, 84], [560, 210, 104], [420, 100, 46]]) {
    g.fillStyle = '#e8f7ff';
    g.beginPath();
    g.moveTo(x - w / 2, 184);
    g.lineTo(x - w * 0.18, 184 - h);
    g.lineTo(x + w * 0.1, 184 - h * 0.72);
    g.lineTo(x + w / 2, 184);
    g.fill();
    g.fillStyle = '#b5dcf3';
    g.beginPath();
    g.moveTo(x - w * 0.18, 184 - h);
    g.lineTo(x + w * 0.1, 184 - h * 0.72);
    g.lineTo(x + w / 2, 184);
    g.lineTo(x, 184);
    g.fill();
  }
  // Hexagon floor, with one tile about to drop
  const RX = 62;
  const RY = 30;
  const hex = (cx, cy, k, fill) => {
    g.beginPath();
    for (let i = 0; i < 6; i++) g.lineTo(cx + Math.cos(i * TAU / 6) * RX * k, cy + Math.sin(i * TAU / 6) * RY * 1.1 * k);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  const cells = [];
  for (let c = -3; c <= 3; c++) {
    const n = 5 - Math.abs(c);
    for (let r = 0; r < n; r++) cells.push([320 + c * RX * 1.53, 256 + (r - (n - 1) / 2) * RY * 1.95, Math.abs(c * 3 + r) % 3]);
  }
  cells.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of cells) hex(x, y + 26, 0.97, '#5ba4d4');
  for (const [x, y, tone] of cells) {
    const drops = x > 550;
    hex(x, y, 0.96, drops ? '#ff7a6b' : ['#f1fbff', '#d5f0fd', '#bfe6fa'][tone]);
  }
  // Charge!
  g.lineCap = 'round';
  g.lineWidth = 9;
  g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  g.beginPath();
  for (const [x, y, l] of [[96, 196, 72], [70, 232, 84], [104, 268, 58]]) {
    g.moveTo(x, y);
    g.lineTo(x + l, y);
  }
  g.stroke();
  for (const [x, y] of [[226, 312], [486, 292]]) {
    g.fillStyle = 'rgba(24, 82, 130, 0.35)';
    g.beginPath();
    g.ellipse(x, y, 66, 17, 0, 0, TAU);
    g.fill();
  }
  at(g, 478, 282, 3, () => drawCritter(g, 'frog', ROSE, { face: LEFT, walk: 1, moving: true, scared: true }), 0.32);
  at(g, 222, 312, 3.2, () => drawCritter(g, 'panda', CYAN, { face: RIGHT, walk: 1.4, moving: true }), 0.16);
  g.fillStyle = '#fff6c2';
  g.strokeStyle = '#f59e0b';
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? 20 : 44;
    g.lineTo(361 + Math.cos(i * TAU / 16) * r, 214 + Math.sin(i * TAU / 16) * r);
  }
  g.closePath();
  g.fill();
  g.stroke();
}

function drawBombBall(g, x, y, r) {
  g.fillStyle = 'rgba(30, 60, 20, 0.35)';
  g.beginPath();
  g.ellipse(x + 4, y + r * 0.86, r, r * 0.34, 0, 0, TAU);
  g.fill();
  const body = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 2, x, y, r * 1.1);
  body.addColorStop(0, '#66709a');
  body.addColorStop(0.45, '#2b3050');
  body.addColorStop(1, '#141729');
  g.fillStyle = body;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.strokeStyle = '#d8b98a';
  g.lineWidth = r * 0.15;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x + r * 0.5, y - r * 0.85);
  g.quadraticCurveTo(x + r * 0.7, y - r * 1.4, x + r * 1.15, y - r * 1.25);
  g.stroke();
  glow(g, x + r * 1.15, y - r * 1.25, r * 0.9, '#ffd84aff');
}

function bombs(g) {
  const Z = 1.72;
  const theme = bomb.THEMES[0];
  const art = bomb.buildSprites(theme, Z);
  const { T } = bomb;
  const cell = (c, r) => [bomb.centerX(c), bomb.centerY(r)];
  g.save();
  g.scale(Z, Z);
  g.translate(-22, -40);
  g.drawImage(bomb.buildBackground(theme, Z), 0, 0, bomb.WORLD_W, bomb.WORLD_H);
  const put = (s, c, r) => {
    const [x, y] = cell(c, r);
    g.drawImage(s.canvas, x - T / 2 - art.pad, y - T / 2 - bomb.BLOCK_H - art.pad, s.w, s.h);
  };
  put(art.crate, 3, 0);
  put(art.crate, 5, 0);
  put(art.pillars[0], 1, 1);
  put(art.pillars[1], 3, 1);
  put(art.pillars[2], 5, 1);

  // Cross-shaped blast from the right, soft edges first
  const [fx, fy] = cell(4, 2);
  g.lineCap = 'round';
  for (const [w, color] of [[46, 'rgba(255, 106, 43, 0.55)'], [35, '#ff7a2e'], [21, '#ffd84a'], [9, '#fffbe0']]) {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(fx - 72, fy);
    g.lineTo(fx + 130, fy);
    g.moveTo(fx, fy - 110);
    g.lineTo(fx, fy + 90);
    g.stroke();
  }
  const [ix, iy] = cell(2, 0);
  g.drawImage(art.items.fire.canvas, ix - 30, iy - 30, 60, 60);
  const [bx, by] = cell(1, 2);
  drawBombBall(g, bx + 22, by - 2, 23);
  g.restore();
  at(g, 92, 252, 2.5, () => drawCritter(g, 'fox', CYAN, { face: LEFT, walk: 1.2, moving: true }));
  at(g, 548, 330, 2.5, () => drawCritter(g, 'dragon', ROSE, { ...STILL, face: DOWN, scared: true }));
}

function football(g) {
  const Z = 1.18;
  const stadium = soccer.buildStadium(soccer.THEMES[0], Z);
  g.save();
  g.scale(Z, Z);
  g.translate(-358, -163);
  for (const layer of [stadium.back, ...stadium.crowd, stadium.front]) g.drawImage(layer, 0, 0, soccer.WORLD_W, soccer.WORLD_H);
  soccer.drawGoalBack(g, 'B', 2.9, 0, 0);
  const ball = soccer.buildBall(5);
  const ground = soccer.py(0);
  const bx = 640;
  const by = ground - 122;
  // Hot shot on its way to the goal
  const trail = g.createLinearGradient(bx - 150, by + 70, bx, by);
  trail.addColorStop(0, 'rgba(255, 140, 40, 0)');
  trail.addColorStop(1, 'rgba(255, 190, 60, 0.95)');
  g.strokeStyle = trail;
  g.lineWidth = 40;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(bx - 140, by + 66);
  g.lineTo(bx, by);
  g.stroke();
  const size = ball.size * 1.45;
  g.drawImage(ball.canvas, bx - size / 2, by - size / 2, size, size);
  const pose = { run: 1.2, moving: true, air: false, kick: 0, squash: 0 };
  at(g, 462, ground + 26, 1.5, () => soccer.drawFootballer(g, 'cat', '#ef4444', '7', 1, { ...pose, kick: 0.45, moving: false }));
  at(g, 762, ground + 26, 1.5, () => soccer.drawFootballer(g, 'panda', '#3b82f6', '9', -1, { ...pose, air: true, scared: true }));
  soccer.drawGoalFront(g, 'B', 2.9, false);
  g.restore();
}

function archery(g) {
  const Z = 1.52;
  g.save();
  g.scale(Z, Z);
  g.translate(-470, -290);
  g.drawImage(puppet.buildBackdrop(0, Z), 0, 0, puppet.WORLD_W, puppet.WORLD_H);
  const floors = [{ x: 11, y: 1.35, a: 0 }, { x: 16.2, y: 1.6, a: 0.16 }];
  puppet.drawPerch(g, { kind: 'choi' }, floors[0], 1.05, 0.3, 0);
  puppet.drawPerch(g, { kind: 'du' }, floors[1], 0.85, 0.16, 0);
  const stand = (floor, avatar, color, o, more = {}) => {
    const pose = { stance: 0, pull: 1, size: 1.35, time: 0, ...o };
    const view = { p: poseOf(pose, floor.x, floor.y), aim: pose.aim, pull: pose.pull, stance: pose.stance, state: 'up', frozen: 0, armed: true };
    puppet.drawPuppet(g, view, { id: avatar, avatar, size: pose.size, special: 1 }, color, { time: 0, blink: false, bones: BONES, ...more });
  };
  stand(floors[1], 'panda', '#e0563f', { aim: Math.PI - 0.1, stance: 6, ground: 0.16 });
  stand(floors[0], 'fox', '#22b8cf', { aim: 0.3, stance: 2 });
  for (const [x, y, a, type] of [[13.6, 4.35, 0.25, 0], [14.25, 2.75, Math.PI - 0.12, 3]]) {
    at(g, puppet.px(x), puppet.py(y), 1.25, () => puppet.drawArrow(g, type), -a);
  }
  puppet.drawWater(g, 0, 0.6);
  g.restore();
}

/** A real picture of the 3D table, taken from low over the cloth. */
function billiards(g) {
  backdrop(g, W, H, '#1c3a78', '#0a1430');
  glow(g, 330, 60, 330, '#5b8cff55');
  const box = document.createElement('div');
  box.style.cssText = `position: fixed; left: 0; top: 0; width: ${W}px; height: ${H}px`;
  document.body.append(box);
  const scene = new PoolScene(box, { mode: 'eight' });
  scene.resize(W, H);
  const balls = [
    [0, -0.02, -0.012], [8, 0.2, 0.045], [1, 0.3, -0.12], [11, 0.38, 0.17], [2, 0.46, 0.03], [14, 0.52, -0.16],
    [5, 0.62, 0.12], [9, 0.66, -0.03], [4, 0.76, 0.24], [3, 0.84, -0.2], [12, 0.9, 0.06], [6, 0.98, 0.34],
  ];
  scene.setBalls(balls.map(([id, x, y]) => ({ id, x, y })));
  // Numbers towards the camera
  const face = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -1.05);
  const upright = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2);
  balls.slice(1).forEach(([id], i) => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), ((i * 5) % 7) * 0.13 - 0.4);
    scene.balls.get(id).mesh.quaternion.copy(turn).multiply(face).multiply(upright);
  });
  scene.setCue({ x: -0.02, y: -0.012, dx: 0.966, dy: 0.259, gap: 0.03 });
  scene.setView('cue');
  scene._look(-0.36, -0.14, 0.17, 0.4, 0.035, 0.02, 0, 0, 1, 36);
  scene.frame(0.016);
  g.drawImage(scene.renderer.domElement, 0, 0, W, H);
  scene.dispose();
  box.remove();
}

/** The real race: three friends on three walls of a red lantern. */
function lanterns(g) {
  const box = document.createElement('div');
  box.style.cssText = `position: fixed; left: 0; top: 0; width: ${W}px; height: ${H}px`;
  document.body.append(box);
  const scene = new TunnelScene(box);
  scene.resize(W, H);
  const source = new LocalRace('a');
  source.start({ seed: 12, shape: 1, sections: 8, hard: 0.55 }, ['a', 'b', 'c'].map((id) => ({ id, shoe: 0 })));
  const people = [['a', 'fox', AMBER], ['b', 'panda', ROSE], ['c', 'frog', GREEN]].map(([id, avatar, color]) => ({ id, avatar, color }));
  scene.setRace(source, people, 0);
  const pose = [{ f: 0, x: 1.6, h: 1.1, s: 77, ground: 0 }, { f: 1, x: 2.2, h: 0, s: 80.5, ground: 1 }, { f: 5, x: 2, h: 0, s: 83, ground: 1 }];
  source.race.runners.forEach((r, i) => Object.assign(r, pose[i], { vs: 11, boost: i === 1 ? 50 : 0 }));
  for (let i = 0; i < 60; i++) scene.update(0.03, 'a');
  g.drawImage(scene.renderer.domElement, 0, 0, W, H);
  scene.dispose();
  box.remove();
}

/** The real yard: the fox jumps the frog, bamboo everywhere. */
function wallChess(g) {
  const screen = document.createElement('canvas');
  const scene = new WallScene(screen);
  scene.stopped = true; // Painted by hand below
  const ids = ['a', 'b', 'c', 'd'];
  const view = createWallMatch(ids, { size: 7, mode: 'race', hammer: false });
  Object.assign(view.pawns, { a: 4 * 7 + 3, b: 2 * 7 + 1, c: 3 * 7 + 3, d: 2 * 7 + 5 });
  view.fences = [[4, 1, false, 'b'], [2, 2, true, 'a'], [1, 3, false, 'd'], [3, 4, true, 'c'], [4, 4, false, 'a'], [5, 2, true, 'd'], [2, 5, false, 'b']].map(([r, c, v, by]) => ({ id: fenceId(r, c, v, 7), by }));
  scene.setMatch(view, { colors: { a: CYAN, b: ROSE, c: GREEN, d: AMBER }, avatars: { a: 'fox', b: 'panda', c: 'frog', d: 'cat' } });
  scene.resize(W, H);
  scene.pose = { az: 0.42, pitch: 0.66, far: 11.6, shift: -0.15 };
  scene.aim = { ...scene.pose };
  for (let i = 0; i < 20; i++) scene._step(0.05);
  const fox = scene.pawns.get('a');
  const frog = scene.pawns.get('c');
  Object.assign(fox, { still: false, look: Math.PI - 0.5 });
  fox.group.position.set(0.1, 1.28, 0.62);
  fox.body.rotation.set(-0.25, 0.75, 0.12); // Looks at the camera while it flies
  frog.body.rotation.y = 0.5;
  for (const id of ['b', 'd']) scene.pawns.get(id).body.rotation.y = 0.42;
  scene._placeCamera();
  scene.renderer.shadowMap.needsUpdate = true;
  scene.renderer.render(scene.scene, scene.camera);
  g.drawImage(screen, 0, 0, W, H);
  scene.dispose();
}

/** One UNO card, 100 x 150 around the origin. */
function unoCard(g, color, label, { wild = false, size = 74 } = {}) {
  g.shadowColor = 'rgba(0, 0, 0, 0.45)';
  g.shadowBlur = 18;
  g.shadowOffsetY = 8;
  rounded(g, -50, -75, 100, 150, 14, '#fdfcf7');
  g.shadowColor = 'transparent';
  rounded(g, -44, -69, 88, 138, 10, color);
  g.save();
  g.rotate(0.42);
  g.beginPath();
  g.ellipse(0, 0, 36, 62, 0, 0, TAU);
  g.fillStyle = '#fdfcf7';
  g.fill();
  if (wild) {
    g.clip();
    ['#e2342f', '#1b6fd8', '#1f9d4d', '#f2b10f'].forEach((c, i) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 80, (i * TAU) / 4 - 0.42, ((i + 1) * TAU) / 4 - 0.42);
      g.fillStyle = c;
      g.fill();
    });
  }
  g.restore();
  outlined(g, label, size, 10, wild ? '#ffffff' : color);
}

/** Fat letters with a dark edge. */
function outlined(g, label, size, edge, fill, style = '') {
  g.font = `${style} 900 ${size}px 'Be Vietnam Pro', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = edge;
  g.strokeStyle = '#14182a';
  g.strokeText(label, 0, size * 0.04);
  g.fillStyle = fill;
  g.fillText(label, 0, size * 0.04);
}

function uno(g) {
  backdrop(g, W, H, '#c42d3a', '#3a0f2c');
  glow(g, 330, 190, 330, '#ffcf4a88');
  const cards = [
    ['#1b6fd8', '7', -0.62, 120, 214], ['#1f9d4d', '+2', -0.32, 220, 166, 54], ['#f2b10f', '1', 0.02, 326, 150],
    ['#e2342f', '5', 0.34, 432, 168],
  ];
  for (const [color, label, rot, x, y, size] of cards) at(g, x, y, 1.42, () => unoCard(g, color, label, { size }), rot);
  at(g, 530, 220, 1.42, () => unoCard(g, '#14182a', '+4', { wild: true, size: 54 }), 0.64);
  at(g, 322, 300, 1, () => outlined(g, 'UNO!', 96, 24, '#ffd84a', 'italic'), -0.09);
}

const HORSE = new Path2D('M11 40c0-8 7-11 7.5-17.5C15 25 11.5 27.5 8.500 26.500 5 25.300 5.200 21 8 18.500l6.200-8.300L13 3.500l6.500 4.200C29.500 8.500 34.500 18 33 28c-.7 4.600-1.800 8-1 12-5 2.500-16 2.500-21 0z');
const HORSE_FOOT = new Path2D('M6 43c0-4 6-6 14-6s14 2 14 6-6 5.500-14 5.500S6 47 6 43z');

/** The chess-like horse of the board, 40 x 50 with its foot on the origin. */
function horse(g, color) {
  g.translate(-20, -46);
  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  g.beginPath();
  g.ellipse(22, 46, 19, 6, 0, 0, TAU);
  g.fill();
  g.lineJoin = 'round';
  g.lineWidth = 2.4;
  g.strokeStyle = '#1b1320';
  for (const part of [HORSE_FOOT, HORSE]) {
    g.fillStyle = color;
    g.fill(part);
    const shine = g.createLinearGradient(4, 4, 36, 34);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
    shine.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    shine.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
    g.fillStyle = shine;
    g.fill(part);
    g.stroke(part);
  }
  g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  g.lineCap = 'round';
  g.stroke(new Path2D('M22 9.500c6 2.500 8.800 9 7.800 17'));
  g.fillStyle = '#1b1320';
  g.beginPath();
  g.arc(17, 15.500, 2.200, 0, TAU);
  g.fill();
}

function die(g, face) {
  rounded(g, -50, -44, 100, 100, 22, '#b9b3a2');
  rounded(g, -50, -50, 100, 100, 22, '#fffdf6');
  const at3 = { 1: [[0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] }[face];
  for (const [x, y] of at3) {
    g.beginPath();
    g.arc(x * 26, y * 27, face === 1 ? 17 : 11, 0, TAU);
    g.fillStyle = face === 1 ? '#d9321f' : '#1d2438';
    g.fill();
  }
}

function ludo(g) {
  backdrop(g, W, H, '#2a7a63', '#10263f');
  // The board, seen from low over one corner
  g.save();
  g.transform(1.05, -0.2, 0.34, 0.66, -6, 176);
  rounded(g, -20, -20, 640, 440, 30, '#7a4a26');
  rounded(g, -8, -8, 616, 416, 22, '#f5e0b0');
  [[0, 0, CYAN], [360, 0, ROSE], [0, 240, GREEN], [360, 240, AMBER]].forEach(([x, y, c]) => {
    rounded(g, x + 6, y + 6, 228, 148, 24, c);
    rounded(g, x + 28, y + 24, 184, 112, 18, 'rgba(255, 250, 235, 0.4)');
  });
  for (let i = 0; i < 15; i++) {
    for (let k = 0; k < 3; k++) {
      const mid = k === 1 && i > 0 && i < 14;
      rounded(g, i * 40 + 3, 162 + k * 27, 34, 23, 7, mid ? (i < 7 ? CYAN : AMBER) : '#fffdf5');
      if (i < 6 || i > 8) rounded(g, 243 + k * 40, i * 26.5 + 3, 34, 22, 7, mid ? (i < 7 ? ROSE : GREEN) : '#fffdf5');
    }
  }
  g.restore();
  at(g, 120, 196, 2.300, () => horse(g, CYAN));
  at(g, 512, 178, 2.300, () => horse(g, ROSE));
  at(g, 520, 322, 3.300, () => horse(g, AMBER));
  at(g, 300, 318, 4.700, () => horse(g, GREEN), -0.12);
  at(g, 398, 96, 0.900, () => die(g, 6), 0.32);
  at(g, 132, 296, 0.780, () => die(g, 1), -0.28);
}

function iceCream(g) {
  backdrop(g, W, H, '#8fd4f4', '#4a86cc');
  glow(g, 320, 60, 330, '#ffffff88');
  const theme = ice.ICE_THEMES[0];
  const sprites = ice.buildIceSprites(theme, 1.7);
  // Snowy floor
  g.fillStyle = '#eef6fd';
  g.beginPath();
  g.ellipse(320, 420, 560, 270, 0, 0, TAU);
  g.fill();
  g.fillStyle = '#dcebf8';
  g.beginPath();
  g.ellipse(330, 470, 470, 200, 0, 0, TAU);
  g.fill();
  const put = (s, x, y, k) => g.drawImage(s.canvas, x, y, s.w * k, s.h * k);
  put(sprites.igloo, 208, 6, 1.12);
  [[-22, 96], [62, 96], [146, 96], [428, 96], [512, 96], [596, 96]].forEach(([x, y]) => put(sprites.ice, x - 14, y, 1.38));
  const fruits = [['banana', 262, 250, 1.5], ['grape', 326, 292, 1.6], ['orange', 404, 256, 1.4]];
  for (const [kind, x, y, k] of fruits) at(g, x, y, k, () => ice.drawFruit(g, kind));
  const shadow = (x, y, r) => {
    g.fillStyle = 'rgba(40, 70, 120, 0.28)';
    g.beginPath();
    g.ellipse(x, y, r, r * 0.3, 0, 0, TAU);
    g.fill();
  };
  shadow(136, 334, 82);
  at(g, 136, 336, 3.7, () => ice.drawScoop(g, 'fox', CYAN, { ...STILL, face: DOWN, cheer: true }), -0.05);
  shadow(510, 334, 84);
  at(g, 510, 336, 3.5, () => ice.drawMob(g, 'yeti', { d: LEFT, moving: false, t: 0.2 }), 0.04);
  at(g, 262, 318, 1.5, () => ice.drawFruit(g, 'berry'));
}

// ── Invite link picture and icon ────────────────────────────────

function solo2048(g) {
  backdrop(g, W, H, '#8a5a2c', '#2b1a10');
  glow(g, 320, 170, 330, '#ffcf6a66');
  const tiles = [
    ['2', '#eee4da', 96, 96, 84, -0.14], ['16', '#f69664', 172, 262, 96, 0.1], ['64', '#f04e29', 486, 270, 104, -0.09],
    ['8', '#f3b27a', 556, 104, 88, 0.16], ['2048', '#edc22e', 320, 178, 196, -0.05],
  ];
  for (const [label, color, x, y, size, rot] of tiles) {
    at(g, x, y, 1, () => {
      g.shadowColor = 'rgba(0, 0, 0, 0.45)';
      g.shadowBlur = 22;
      g.shadowOffsetY = 10;
      rounded(g, -size / 2, -size / 2, size, size, size * 0.13, color);
      g.shadowColor = 'transparent';
      g.font = `900 ${size * [0.6, 0.6, 0.5, 0.4, 0.31][label.length]}px 'Be Vietnam Pro', sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#2b2116';
      g.fillText(label, 0, size * 0.025);
    }, rot);
  }
}

function invite(g, w, h) {
  backdrop(g, w, h, '#153a63', '#0a1022');
  glow(g, 150, 80, 520, '#22d3ee3a');
  glow(g, 1080, 560, 560, '#a855f74a');
  text(g, 'Đấu Trường Mini', w / 2, 128, 100, '#ffffff', 900);
  text(g, 'Vào phòng chơi cùng bạn bè, 2–4 người', w / 2, 226, 40, '#c5e9f7', 700);
  g.fillStyle = 'rgba(3, 8, 22, 0.55)';
  g.beginPath();
  g.ellipse(w / 2, 588, 560, 52, 0, 0, TAU);
  g.fill();
  const team = [['fox', CYAN], ['panda', ROSE], ['frog', AMBER], ['dragon', GREEN]];
  team.forEach(([kind, color], i) => {
    at(g, 216 + i * 256, 588, 4.3, () => drawCritter(g, kind, color, { ...STILL, face: DOWN, cheer: i % 2 === 1 }));
  });
  drawBombBall(g, 344, 560, 34);
  const ball = soccer.buildBall(4);
  g.drawImage(ball.canvas, 560, 522, 80, 80);
}

/** share: how much of the picture the head takes. Android cuts a maskable icon into a circle, so its head is smaller. */
function icon(g, w, _h, share = 1) {
  g.beginPath();
  g.rect(0, 0, w, w);
  g.save();
  g.clip();
  backdrop(g, w, w, '#1fb6d6', '#1b3f8f');
  g.restore();
  at(g, w / 2, w * (0.5 + 0.07 * share), (w / 54) * share, () => drawCritterHead(g, 'fox', '#fde047', {}));
}

// The lion leaps over the river, the mouse looks the elephant in the eye
function jungle(g) {
  g.beginPath();
  g.rect(0, 0, W, H);
  g.save();
  g.clip();
  paintJungle(g, W, H, 1);
  const layout = boardLayout(true, 0);
  g.save();
  g.translate(W / 2, H / 2 + 6);
  g.rotate(-0.05);
  g.scale(0.86, 0.86);
  g.translate(-layout.w / 2, -layout.h / 2);
  paintBoard(g, layout, SIDE_COLORS);
  g.restore();
  const shade = g.createLinearGradient(0, H * 0.35, 0, H);
  shade.addColorStop(0, 'rgba(4,24,20,0)');
  shade.addColorStop(1, 'rgba(4,24,20,0.5)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  // The way of the leap
  g.lineCap = 'round';
  g.setLineDash([2, 21]);
  g.lineWidth = 9;
  g.strokeStyle = '#fff3c4';
  g.beginPath();
  g.moveTo(96, 236);
  g.quadraticCurveTo(200, 40, 330, 92);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = 'rgba(0,20,30,0.35)';
  g.beginPath();
  g.ellipse(338, 282, 82, 20, 0, 0, TAU);
  g.fill();
  at(g, 338, 140, 2.7, () => {
    g.rotate(0.1);
    drawPiece(g, 0, 7, { mood: 'roar' });
  });
  at(g, 530, 212, 2.15, () => drawPiece(g, 1, 8, { mood: 'dizzy' }));
  at(g, 122, 268, 1.62, () => drawPiece(g, 0, 1, { mood: 'happy' }));
  g.restore();
}

// Nearly at the bread van: over the mop, past the slippers, and somebody has not made it
let market = null; // The painted houses, loaded in drawAll
function alley(g) {
  const u = 47;
  const thing = (item, x, y, look) => at(g, x, y, 1, () => alleyArt.drawItem(g, item, look));
  const animal = (kind, color, x, y, look, rot = 0) => at(g, x, y, 1.75 / 66, () => drawCritter(g, kind, color, { ...STILL, face: RIGHT, ...look }), rot);
  g.save();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.clip();
  g.scale(u, u);
  g.translate(-6, -3.7);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  alleyArt.paintAlley(g, { id: 'cho-dem', blocks: [[4, 9.4, 5.2, 5], [15.4, 8.6, 6, 6]] }, market);
  at(g, 18, 8.6, 1.42, () => alleyArt.drawVan(g, 0, 0, 0.4));
  thing('grill', 9.7, 10.1, { heat: 'hot' });
  thing('plank', 12.2, 9.7);
  thing('slipper', 6.2, 5.1, { rot: 0 });
  alleyArt.drawSlipper(g, 8.3, 5.5, 0.35);
  alleyArt.drawSlipper(g, 10, 5.2, -0.4);
  const hub = [12.6, 6.6];
  const turn = -0.55;
  alleyArt.drawMopArms(g, ...hub, [1, -1].map((s) => [hub[0] + s * Math.cos(turn) * 1.9, hub[1] + s * Math.sin(turn) * 1.9]));
  thing('mop', hub[0] - 0.5, hub[1] - 0.5, { ends: [] });
  animal('panda', ROSE, 7.6, 9.4, { walk: 1.1, moving: true });
  animal('fox', CYAN, 14.6, 8.1, { walk: 1.1, moving: true, cheer: true }, 0.12);
  animal('frog', AMBER, 9.9, 9.1, { scared: true }, -0.75);
  g.restore();
  // A little darkness below, where the name of the game stands
  const shade = g.createLinearGradient(0, H * 0.6, 0, H);
  shade.addColorStop(0, 'rgba(20, 12, 38, 0)');
  shade.addColorStop(1, 'rgba(20, 12, 38, 0.45)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
}

// The fridge on its way out, a rice cooker in the air and the cat in between
function movingHouse(g) {
  const box = document.createElement('div');
  const scene = new MovingScene(box, { reducedMotion: true });
  const ids = ['a', 'b', 'c', 'd'];
  const world = createMovingWorld({ house: 1, ids, seconds: 100, fightAt: 0 });
  scene.openHouse(1, [['a', 'fox', CYAN], ['b', 'panda', ROSE], ['c', 'frog', AMBER], ['d', 'dog', GREEN]].map(([id, avatar, color]) => ({ id, avatar, color })));
  scene.resize(W, H);
  const byId = (id) => world.things.find((it) => world.plan.house.things[it.n].id === id);
  const fridge = Object.assign(byId('tu-lanh'), { state: PAIR, x: 11.7, y: 5.05, a: 0.1 });
  const grips = world.plan.shapes[fridge.n].grips;
  const side = (dir) => grips.findIndex(([x, y]) => Math.sign(x) === dir && Math.abs(x) > 1 && Math.abs(y) < 0.1);
  Object.assign(world.players.a, gripAt(world, fridge, side(-1)), { hold: fridge.n });
  Object.assign(world.players.b, gripAt(world, fridge, side(1)), { hold: fridge.n });
  Object.assign(world.players.c, { x: 9.3, y: 7.3, face: -0.5 });
  Object.assign(byId('noi-com'), { state: FLYING, x: 12.3, y: 6.9, z: 1.25 });
  const tv = Object.assign(byId('tivi'), { state: HELD, x: 15.2, y: 7.2, a: -0.9 });
  Object.assign(world.players.d, { x: 14.8, y: 7.4, face: -0.4, hold: tv.n });
  ['giuong', 'thung-gao', 'hoa-giay', 'quat-cay', 'ghe-nhua'].forEach((id, spot) => Object.assign(byId(id), { state: DONE, spot }));
  scene.home = [12.9, 5.2];
  scene.dist = 12.6;
  scene.tilt = 0.72;
  scene.follows = false;
  const view = { world, players: world.players, things: world.things };
  for (let i = 0; i < 40; i++) scene.update(0.05, view);
  scene.people.get('a').model.rotation.y = 1.1;
  scene.people.get('b').model.rotation.y = -0.9;
  scene.people.get('c').model.rotation.y = 0.9;
  scene.people.get('d').model.rotation.y = 0.7;
  scene.renderer.render(scene.scene, scene.camera);
  g.drawImage(scene.renderer.domElement, 0, 0, W, H);
  scene.dispose();
}

const COVERS = {
  moving_house: movingHouse,
  trap_alley: alley,
  jungle,
  caro,
  othello,
  sentence_scramble: sentence,
  word_chain: wordChain,
  english_word_builder: wordBuilder,
  ricochet_tanks: tanks,
  sumo_arena: sumo,
  bomb_arena: bombs,
  ice_cream: iceCream,
  head_soccer: football,
  puppet_archers: archery,
  lantern_run: lanterns,
  pool: billiards,
  uno,
  ludo,
  wall_chess: wallChess,
  solo_2048: solo2048,
};

/** { name: data URL } of every picture, or only of the covers in `only`. */
export async function drawAll(only = []) {
  await Promise.all([700, 800, 900].map((w) => document.fonts.load(`${w} 40px 'Be Vietnam Pro'`, 'Đấu Trường')));
  market = new Image();
  market.src = FAR['cho-dem'];
  await market.decode();
  const out = {};
  const shoot = (name, w, h, type, quality, paint) => {
    const [c, g] = canvas(w, h);
    paint(g, w, h);
    out[name] = c.toDataURL(type, quality);
  };
  for (const [id, paint] of Object.entries(COVERS)) if (!only.length || only.includes(id)) shoot(`${id}.webp`, W, H, 'image/webp', 0.84, paint);
  if (only.length && !only.includes('icons')) return out;
  if (!only.length) shoot('invite.jpg', 1200, 630, 'image/jpeg', 0.86, invite);
  for (const size of [64, 180, 192, 512]) shoot(`icon-${size}.png`, size, size, 'image/png', 1, icon);
  shoot('icon-maskable-512.png', 512, 512, 'image/png', 1, (g, w, h) => icon(g, w, h, 0.72));
  return out;
}
