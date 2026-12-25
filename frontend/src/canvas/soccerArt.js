// Artwork of the football game: stadium, goals, ball and the big-headed players
import { SOCCER_CONFIG as C } from '../../shared/protocol.js';
import { goalLine } from '../../shared/soccerRules.js';
import { makeCanvas, roundRect } from './bombArt';
import { critterLook, drawCritterHead } from './critters';

export const U = 50; // World pixels per physics unit
const TOP = C.CEILING + 0.15;
const BOTTOM = 1.15; // Grass in front of the players
export const WORLD_W = C.WIDTH * U;
export const WORLD_H = (TOP + BOTTOM) * U;
export const px = (x) => x * U;
export const py = (y) => (TOP - y) * U;

const INK = '#2a2140';
const TAU = Math.PI * 2;

export const THEMES = [
  {
    name: 'Chiều Nắng',
    sky: ['#58b7f2', '#a9defa', '#fdf1cf'],
    stand: ['#5a6d9c', '#46567f'],
    seat: 'rgba(255, 255, 255, 0.08)',
    grass: ['#62c254', '#56b34a'],
    line: 'rgba(255, 255, 255, 0.85)',
    lamp: 0,
    dim: 0,
  },
  {
    name: 'Hoàng Hôn',
    sky: ['#4b3b8f', '#e8748a', '#ffc07a'],
    stand: ['#4c3a72', '#3a2b5c'],
    seat: 'rgba(255, 220, 190, 0.08)',
    grass: ['#5cae57', '#4f9f4d'],
    line: 'rgba(255, 246, 226, 0.85)',
    lamp: 0.35,
    dim: 0.12,
  },
  {
    name: 'Đêm Đèn Pha',
    sky: ['#0b1130', '#1a2558', '#33407f'],
    stand: ['#28315e', '#1d2449'],
    seat: 'rgba(160, 180, 255, 0.08)',
    grass: ['#43a35c', '#399352'],
    line: 'rgba(235, 245, 255, 0.85)',
    lamp: 0.8,
    dim: 0.2,
  },
];

const CROWD = ['#ff8a8a', '#ffd166', '#8ecbff', '#f4f4ff', '#a8e6a1', '#d5a6ff', '#ffb27a', '#7fe0d8'];

const noise = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function layer(scale, paint) {
  const canvas = makeCanvas(WORLD_W * scale, WORLD_H * scale);
  const g = canvas.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  paint(g);
  return canvas;
}

const STAND_TOP = 150;
const STAND_BOTTOM = 352;
const BOARD_H = 34;
const GRASS_TOP = STAND_BOTTOM + BOARD_H;

function paintSky(g, theme) {
  const sky = g.createLinearGradient(0, 0, 0, STAND_BOTTOM);
  theme.sky.forEach((c, i) => sky.addColorStop(i / 2, c));
  g.fillStyle = sky;
  g.fillRect(0, 0, WORLD_W, WORLD_H);

  if (theme.lamp > 0.5) {
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(255, 255, 255, ${0.25 + noise(i) * 0.6})`;
      g.beginPath();
      g.arc(noise(i + 60) * WORLD_W, noise(i + 120) * 150, 0.6 + noise(i + 180) * 1.1, 0, TAU);
      g.fill();
    }
  } else {
    g.fillStyle = theme.lamp ? 'rgba(255, 214, 190, 0.45)' : 'rgba(255, 255, 255, 0.85)';
    for (const [x, y, s] of [[150, 62, 1], [430, 38, 0.75], [700, 78, 1.15]]) {
      g.beginPath();
      for (const [dx, dy, r] of [[-34, 6, 17], [-10, -5, 24], [20, 0, 20], [40, 8, 13]]) {
        g.moveTo(x + dx * s + r * s, y + dy * s);
        g.arc(x + dx * s, y + dy * s, r * s, 0, TAU);
      }
      g.fill();
    }
  }
}

const standEdge = (x) => STAND_TOP + 26 - Math.sin((x / WORLD_W) * Math.PI) * 26;

function paintStand(g, theme) {
  const body = g.createLinearGradient(0, STAND_TOP, 0, STAND_BOTTOM);
  body.addColorStop(0, theme.stand[0]);
  body.addColorStop(1, theme.stand[1]);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(0, STAND_BOTTOM);
  for (let x = 0; x <= WORLD_W; x += 30) g.lineTo(x, standEdge(x));
  g.lineTo(WORLD_W, STAND_BOTTOM);
  g.fill();
  g.fillStyle = theme.seat;
  for (let y = STAND_TOP + 32; y < STAND_BOTTOM; y += 24) g.fillRect(0, y, WORLD_W, 3);
  for (const x of [225, 450, 675]) {
    g.beginPath();
    g.moveTo(x - 7, standEdge(x) + 4);
    g.lineTo(x + 7, standEdge(x) + 4);
    g.lineTo(x + 12, STAND_BOTTOM);
    g.lineTo(x - 12, STAND_BOTTOM);
    g.fill();
  }
}

/** Every second spectator, so two layers can hop in turn when somebody scores. */
function paintCrowd(g, theme, half) {
  for (let row = 0; row < 8; row++) {
    const y = STAND_TOP + 42 + row * 24;
    for (let i = 0; i < 48; i++) {
      const n = row * 48 + i;
      if (n % 2 !== half || noise(n) < 0.16) continue;
      const x = i * 19 + (row % 2) * 9 + noise(n + 500) * 5;
      if ([225, 450, 675].some((a) => Math.abs(x - a) < 15) || y < standEdge(x) + 14) continue;
      g.fillStyle = CROWD[Math.floor(noise(n + 900) * CROWD.length)];
      g.beginPath();
      roundRect(g, x - 6, y - 2, 12, 15, 5);
      g.fill();
      g.fillStyle = ['#ffdcb8', '#e8b48a', '#c98f66'][Math.floor(noise(n + 1300) * 3)];
      g.beginPath();
      g.arc(x, y - 6, 5, 0, TAU);
      g.fill();
    }
  }
  // Keep the crowd behind the action
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = theme.stand[1];
  g.globalAlpha = 0.4 + theme.dim;
  g.fillRect(0, 0, WORLD_W, STAND_BOTTOM);
}

function paintPitch(g, theme) {
  // Boards around the pitch
  const boards = ['#1f6feb', '#e5484d', '#0f9f6e', '#f59e0b'];
  const words = ['ĐẤU TRƯỜNG MINI', 'BÓNG ĐÁ ĐẦU TO', 'VÀO! VÀO! VÀO!', 'SÚT ĐI CHỜ CHI'];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 16px system-ui, sans-serif';
  const at = [150, 337, 563, 750]; // The outer boards are half hidden behind the goals
  for (let i = 0; i < 4; i++) {
    const w = WORLD_W / 4;
    g.fillStyle = boards[i];
    g.fillRect(i * w, STAND_BOTTOM, w, BOARD_H);
    g.fillStyle = 'rgba(255, 255, 255, 0.92)';
    g.fillText(words[i], at[i], STAND_BOTTOM + BOARD_H / 2 + 1);
  }
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  g.fillRect(0, STAND_BOTTOM + BOARD_H - 5, WORLD_W, 5);

  // Grass stripes, slightly fanned out towards the viewer
  const h = WORLD_H - GRASS_TOP;
  g.fillStyle = theme.grass[0];
  g.fillRect(0, GRASS_TOP, WORLD_W, h);
  g.fillStyle = theme.grass[1];
  const mid = WORLD_W / 2;
  for (let i = -8; i < 8; i += 2) {
    g.beginPath();
    g.moveTo(mid + i * 62, GRASS_TOP);
    g.lineTo(mid + (i + 1) * 62, GRASS_TOP);
    g.lineTo(mid + (i + 1) * 74, WORLD_H);
    g.lineTo(mid + i * 74, WORLD_H);
    g.fill();
  }
  const shade = g.createLinearGradient(0, GRASS_TOP, 0, WORLD_H);
  shade.addColorStop(0, 'rgba(0, 40, 20, 0.28)');
  shade.addColorStop(0.35, 'rgba(0, 40, 20, 0)');
  shade.addColorStop(1, 'rgba(0, 40, 20, 0.2)');
  g.fillStyle = shade;
  g.fillRect(0, GRASS_TOP, WORLD_W, h);

  g.strokeStyle = theme.line;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(mid, GRASS_TOP + 4);
  g.lineTo(mid, WORLD_H);
  g.moveTo(mid + 92, GRASS_TOP + 52);
  g.ellipse(mid, GRASS_TOP + 52, 92, 25, 0, 0, TAU);
  for (const [team, dir] of [['A', 1], ['B', -1]]) {
    const x = px(goalLine(team));
    g.moveTo(x + dir * 6, GRASS_TOP + 14);
    g.lineTo(x - dir * 10, WORLD_H);
    g.moveTo(x + dir * 4, GRASS_TOP + 22);
    g.lineTo(x + dir * 118, GRASS_TOP + 22);
    g.lineTo(x + dir * 106, WORLD_H - 14);
    g.lineTo(x - dir * 8, WORLD_H - 14);
  }
  g.stroke();
  g.fillStyle = theme.line;
  g.beginPath();
  g.ellipse(mid, GRASS_TOP + 52, 6, 3, 0, 0, TAU);
  g.fill();
}

function paintLights(g, theme) {
  if (theme.dim) {
    const v = g.createRadialGradient(WORLD_W / 2, WORLD_H * 0.62, 170, WORLD_W / 2, WORLD_H * 0.62, 620);
    v.addColorStop(0, 'rgba(8, 10, 36, 0)');
    v.addColorStop(1, `rgba(8, 10, 36, ${theme.dim * 1.6})`);
    g.fillStyle = v;
    g.fillRect(0, 0, WORLD_W, WORLD_H);
  }
  for (const [x, dir] of [[62, 1], [WORLD_W - 62, -1]]) {
    g.fillStyle = theme.lamp > 0.5 ? '#141a3a' : '#54607e';
    g.fillRect(x - 3, 44, 6, 142);
    g.beginPath();
    roundRect(g, x - 27, 18, 54, 30, 5);
    g.fill();
    for (let i = 0; i < 6; i++) {
      const lx = x - 17 + (i % 3) * 17;
      const ly = 26 + Math.floor(i / 3) * 13;
      g.fillStyle = theme.lamp ? '#fffbe0' : '#dfe8f5';
      g.beginPath();
      g.arc(lx, ly, 5, 0, TAU);
      g.fill();
    }
    if (!theme.lamp) continue;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(x, 33, 4, x, 33, 120);
    halo.addColorStop(0, `rgba(255, 246, 205, ${0.55 * theme.lamp})`);
    halo.addColorStop(1, 'rgba(255, 246, 205, 0)');
    g.fillStyle = halo;
    g.fillRect(x - 120, -90, 240, 240);
    const beam = g.createLinearGradient(x, 33, x + dir * 330, GRASS_TOP + 40);
    beam.addColorStop(0, `rgba(255, 246, 205, ${0.15 * theme.lamp})`);
    beam.addColorStop(1, 'rgba(255, 246, 205, 0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(x - 18, 30);
    g.lineTo(x + 18, 30);
    g.lineTo(x + dir * 520, WORLD_H);
    g.lineTo(x + dir * 130, WORLD_H);
    g.fill();
    g.restore();
  }
}

/** Prerendered layers: sky and stand, two halves of the crowd, pitch with lights. */
export function buildStadium(theme, scale) {
  return {
    back: layer(scale, (g) => {
      paintSky(g, theme);
      paintStand(g, theme);
    }),
    crowd: [0, 1].map((half) => layer(scale, (g) => paintCrowd(g, theme, half))),
    front: layer(scale, (g) => {
      paintPitch(g, theme);
      paintLights(g, theme);
    }),
  };
}

// ── Goals ───────────────────────────────────────────────────────

/** ripple: 0..1 how hard the net still shakes. */
export function drawGoalBack(g, team, height, ripple, time) {
  const line = px(goalLine(team));
  const back = team === 'A' ? 6 : WORLD_W - 6;
  const top = py(height);
  const ground = py(0);
  const out = Math.sign(back - line);
  g.fillStyle = 'rgba(10, 18, 40, 0.2)';
  g.fillRect(Math.min(line, back), top, Math.abs(back - line), ground - top);
  const wave = (u, v) => Math.sin(time * 26 + u * 5 + v * 4) * ripple * 7 * Math.sin(Math.PI * v);
  g.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  g.lineWidth = 1.2;
  g.beginPath();
  const cols = 6;
  const rows = Math.round(height * 3.6);
  for (let i = 0; i <= cols; i++) {
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const x = line + ((back - line) * i) / cols + out * wave(i / cols, v);
      const y = top + (ground - top) * v;
      if (j) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
  }
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= cols; i++) {
      const x = line + ((back - line) * i) / cols + out * wave(i / cols, v);
      const y = top + (ground - top) * v;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
  }
  g.stroke();
}

export function drawGoalFront(g, team, height, golden) {
  const line = px(goalLine(team));
  const back = team === 'A' ? 4 : WORLD_W - 4;
  const top = py(height);
  const ground = py(0) + 5;
  g.lineCap = 'round';
  for (const [w, color] of [[13, INK], [8.5, golden ? '#ffd84a' : '#ffffff']]) {
    g.lineWidth = w;
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(back, top);
    g.lineTo(line, top);
    g.lineTo(line, ground);
    g.stroke();
  }
}

/** life: 1 = just built, 0 = gone. */
export function drawWall(g, team, life, shake) {
  const dir = team === 'A' ? 1 : -1;
  const x = px(goalLine(team) + dir * C.WALL_GAP) - dir * 11 + shake;
  const h = C.WALL_HEIGHT * U * Math.min(1, life * 6);
  const y = py(0) + 4;
  g.save();
  g.globalAlpha = Math.min(1, life * 5);
  g.lineWidth = 2;
  g.strokeStyle = INK;
  const rows = 6;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (const [ox, w] of r % 2 ? [[-13, 26]] : [[-13, 13], [0, 13]]) {
      g.fillStyle = ['#d98b4f', '#c8743c', '#e39d62'][(r * 2 + (ox ? 0 : 1)) % 3];
      g.beginPath();
      g.rect(x + ox, y - (r + 1) * rh, w, rh);
      g.fill();
      g.stroke();
    }
  }
  if (life < 0.45) {
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x - 9, y - h * 0.85);
    g.lineTo(x + 3, y - h * 0.62);
    g.lineTo(x - 5, y - h * 0.4);
    g.lineTo(x + 8, y - h * 0.16);
    g.stroke();
  }
  g.restore();
}

// ── Ball ────────────────────────────────────────────────────────

export function buildBall(scale) {
  const r = C.BALL_R * U;
  const size = (r + 3) * 2;
  const canvas = makeCanvas(size * scale, size * scale);
  const g = canvas.getContext('2d');
  g.setTransform(scale, 0, 0, scale, (size / 2) * scale, (size / 2) * scale);
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fillStyle = '#ffffff';
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = '#2b2f45';
  const penta = (cx, cy, s, rot) => {
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = rot + (i * TAU) / 5;
      g.lineTo(cx + Math.cos(a) * s, cy + Math.sin(a) * s);
    }
    g.fill();
  };
  penta(0, 0, r * 0.4, -Math.PI / 2);
  g.strokeStyle = '#2b2f45';
  g.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 5;
    g.beginPath();
    g.moveTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4);
    g.lineTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78);
    g.stroke();
    penta(Math.cos(a) * r * 1.02, Math.sin(a) * r * 1.02, r * 0.36, a);
  }
  g.restore();
  g.lineWidth = 2;
  g.strokeStyle = INK;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.stroke();
  return { canvas, size };
}

// ── Players ─────────────────────────────────────────────────────

function shoe(g, x, y, rot, color, dir) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(dir, 1);
  g.beginPath();
  g.moveTo(-9, -9);
  g.quadraticCurveTo(1, -10, 5, -5);
  g.quadraticCurveTo(16, -4, 15, 4);
  g.lineTo(-10, 4);
  g.quadraticCurveTo(-12, -3, -9, -9);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 2.2;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fillRect(-9, 2.2, 23, 2.6);
  g.restore();
}

/**
 * Feet on the origin, facing dir (1 = right).
 * pose: { run (radians), moving, air, kick 0..1, blink, scared, cheer, dizzy, tilt, squash }
 */
export function drawFootballer(g, kind, shirt, number, dir, pose) {
  const look = critterLook(kind);
  const swing = pose.moving ? Math.sin(pose.run) : 0;
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.rotate(pose.tilt || 0);
  g.scale(1 + pose.squash * 0.12, 1 - pose.squash * 0.12);

  // Back foot, body, front foot: the kicking leg is always the one near the viewer
  const lift = pose.air ? 5 : 0;
  shoe(g, dir * (-7 - swing * 9), -4 - lift - Math.max(0, -swing) * 6, dir * (pose.air ? 0.35 : swing * 0.3), '#3d4666', dir);

  const bob = pose.moving && !pose.air ? Math.abs(Math.cos(pose.run)) * 2.5 : 0;
  g.translate(0, -bob);
  const body = () => {
    g.beginPath();
    g.moveTo(-13, -31);
    g.quadraticCurveTo(-19, -9, -11, -8);
    g.lineTo(11, -8);
    g.quadraticCurveTo(19, -9, 13, -31);
    g.closePath();
  };
  g.lineWidth = 2.4;
  g.strokeStyle = INK;
  body();
  g.fillStyle = shirt;
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = '#ffffff';
  g.fillRect(-22, -14, 44, 8);
  g.fillStyle = 'rgba(0, 0, 0, 0.12)';
  g.fillRect(-dir * 16 - 8, -34, 16, 22);
  g.restore();
  body();
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '800 13px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(number, dir * 2, -21);

  // Hand
  const handY = pose.cheer ? -44 : -20 - swing * 3 - lift;
  g.beginPath();
  g.ellipse(-dir * (pose.cheer ? 25 : 16), handY, 5.4, 6.4, 0, 0, TAU);
  g.fillStyle = look.fur;
  g.fill();
  g.stroke();
  if (pose.cheer) {
    g.beginPath();
    g.ellipse(dir * 25, handY, 5.4, 6.4, 0, 0, TAU);
    g.fill();
    g.stroke();
  }

  // Head: matches the circle the ball really bounces off
  g.save();
  g.translate(0, -C.HEAD_Y * U + 1);
  g.scale(1.42, 1.58);
  if (pose.dizzy) g.rotate(Math.sin(pose.run * 1.7) * 0.12);
  drawCritterHead(g, kind, shirt, { side: dir, blink: pose.blink, scared: pose.scared, charred: false });
  g.restore();

  // Kicking foot swings up in an arc
  const k = pose.kick;
  const a = k > 0 ? -1.25 * Math.sin(Math.min(1, k * 1.25) * Math.PI) : 0;
  shoe(
    g,
    dir * (7 + swing * 9 + Math.sin(-a) * 22),
    -4 + bob - lift - Math.max(0, swing) * 6 + a * 15,
    dir * (a * 0.9 + (pose.air ? 0.2 : -swing * 0.3)),
    pose.hot ? '#ff7a33' : shirt,
    dir
  );
  g.restore();
}

export function drawIceBlock(g, w, h, left) {
  g.save();
  g.beginPath();
  roundRect(g, -w / 2, -h, w, h + 5, 13);
  g.fillStyle = 'rgba(150, 224, 255, 0.52)';
  g.fill();
  g.lineWidth = 2.6;
  g.strokeStyle = 'rgba(235, 251, 255, 0.95)';
  g.stroke();
  g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-w * 0.32, -h * 0.82);
  g.lineTo(-w * 0.32, -h * 0.5);
  g.moveTo(-w * 0.18, -h * 0.84);
  g.lineTo(-w * 0.18, -h * 0.7);
  g.stroke();
  if (left < 0.6) {
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(w * 0.1, -h);
    g.lineTo(-w * 0.05, -h * 0.7);
    g.lineTo(w * 0.2, -h * 0.45);
    g.lineTo(0, -h * 0.1);
    g.stroke();
  }
  g.restore();
}
