// Everything on the billiard table that is painted rather than modelled: textures and reflections.
import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
} from 'three';
import { CAROM_COLORS, IVORY, ballColor, isStriped } from '../utils/poolLook.js';

const TAU = Math.PI * 2;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function texture(c, { srgb = true, anisotropy = 4 } = {}) {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

// ── Balls ───────────────────────────────────────────────────────

const BW = 512;
const BH = 256;

function dots(g, color, r) {
  g.fillStyle = color;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc((i + 0.5) * (BW / 4), BH / 2, r, 0, TAU);
    g.fill();
  }
  g.fillRect(0, 0, BW, r); // The poles: a full row of the map shrinks to one point
  g.fillRect(0, BH - r, BW, r);
}

/** @param mode 'carom' paints the white, yellow and red ball */
export function ballTexture(id, mode) {
  const [c, g] = canvas(BW, BH);
  if (mode === 'carom') {
    g.fillStyle = CAROM_COLORS[id];
    g.fillRect(0, 0, BW, BH);
    dots(g, id === 2 ? '#7d0f0c' : '#c1272d', 9); // Without marks nobody could see the ball spin
    return texture(c);
  }
  if (id === 0) {
    g.fillStyle = IVORY;
    g.fillRect(0, 0, BW, BH);
    dots(g, '#c1272d', 9);
    return texture(c);
  }
  const color = ballColor(id);
  g.fillStyle = isStriped(id) ? IVORY : color;
  g.fillRect(0, 0, BW, BH);
  if (isStriped(id)) {
    g.fillStyle = color;
    g.fillRect(0, BH / 2 - 47, BW, 94);
  }
  const label = String(id);
  for (const x of [BW / 4, (BW * 3) / 4]) {
    g.fillStyle = IVORY;
    g.beginPath();
    g.arc(x, BH / 2, 31, 0, TAU);
    g.fill();
    g.fillStyle = '#16171b';
    g.font = `800 ${label.length > 1 ? 36 : 42}px 'Be Vietnam Pro', Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, x, BH / 2 + 2);
    if (id === 6 || id === 9) g.fillRect(x - 11, BH / 2 + 18, 22, 4);
  }
  return texture(c);
}

export function blobTexture() {
  const [c, g] = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return texture(c);
}

// ── Table ───────────────────────────────────────────────────────

const CLOTH = {
  pool: { base: '#0f7d58', lit: '#179a6d', dark: '#064b39', rail: '#0f8a60' },
  carom: { base: '#1a56a4', lit: '#2a72c4', dark: '#0f3468', rail: '#2066b6' },
};

export const railColor = (table) => new Color(CLOTH[table.id].rail);

/** Felt under the lamp, with the lines and spots of the table. Covers the rectangle ±w, ±h. */
export function clothTexture(table, w, h) {
  const cw = 1536;
  const ch = Math.round((cw * h) / w);
  const [c, g] = canvas(cw, ch);
  const tone = CLOTH[table.id];
  const px = (x) => ((x + w) / (2 * w)) * cw;
  const py = (y) => ((h - y) / (2 * h)) * ch;

  const light = g.createRadialGradient(cw / 2, ch / 2, ch * 0.1, cw / 2, ch / 2, cw * 0.6);
  light.addColorStop(0, tone.lit);
  light.addColorStop(0.5, tone.base);
  light.addColorStop(1, tone.dark);
  g.fillStyle = light;
  g.fillRect(0, 0, cw, ch);

  // Woven felt: fine speckle, slightly stretched along the table
  const speck = g.getImageData(0, 0, cw, ch);
  const { data } = speck;
  let carry = 0;
  for (let i = 0; i < data.length; i += 4) {
    carry = carry * 0.45 + (Math.random() - 0.5) * 13;
    data[i] += carry;
    data[i + 1] += carry;
    data[i + 2] += carry;
  }
  g.putImageData(speck, 0, 0);

  g.strokeStyle = 'rgba(255, 255, 255, 0.3)';
  g.lineWidth = 2.5;
  if (table.pockets.length > 0) {
    g.beginPath();
    g.moveTo(px(table.headX), py(-table.halfW));
    g.lineTo(px(table.headX), py(table.halfW));
    g.stroke();
  }
  const spots = table.pockets.length > 0 ? [[table.footX, 0]] : [[table.footX, 0], [0, 0], [table.headX, 0], [table.headX, -0.1825], [table.headX, 0.1825]];
  g.fillStyle = 'rgba(255, 255, 255, 0.55)';
  for (const [x, y] of spots) {
    g.beginPath();
    g.arc(px(x), py(y), 4.5, 0, TAU);
    g.fill();
  }

  // The cushions keep some of the light away from the edge
  const shade = (x0, y0, x1, y1, rx, ry, rw, rh) => {
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(rx, ry, rw, rh);
  };
  const e = px(-table.halfL);
  const t = py(table.halfW);
  const d = cw * 0.016;
  shade(0, t, 0, t + d, 0, 0, cw, t + d);
  shade(0, ch - t, 0, ch - t - d, 0, ch - t - d, cw, t + d);
  shade(e, 0, e + d, 0, 0, 0, e + d, ch);
  shade(cw - e, 0, cw - e - d, 0, cw - e - d, 0, e + d, ch);
  return texture(c, { anisotropy: 8 });
}

export function woodTexture(table) {
  const [c, g] = canvas(1024, 256);
  const [base, vein, light] = table.id === 'pool' ? ['#5c220d', '#2c0d04', '#94481d'] : ['#47180b', '#200a04', '#7a3a1c'];
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 230; i++) {
    const y = Math.random() * 256;
    const amp = 2 + Math.random() * 7;
    const freq = (1 + Math.floor(Math.random() * 3)) * (TAU / 1024); // Whole waves, so the picture tiles
    const phase = Math.random() * TAU;
    g.strokeStyle = Math.random() < 0.62 ? vein : light;
    g.globalAlpha = 0.07 + Math.random() * 0.2;
    g.lineWidth = 0.6 + Math.random() * 2.4;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin(x * freq + phase) * amp);
    g.stroke();
  }
  g.globalAlpha = 1;
  const t = texture(c, { anisotropy: 8 });
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  return t;
}

/** Soft darkness the table throws on the floor. */
export function floorTexture() {
  const [c, g] = canvas(256, 128);
  g.filter = 'blur(12px)';
  g.fillStyle = 'rgba(0, 0, 0, 0.8)';
  g.fillRect(30, 26, 196, 76);
  return texture(c);
}

// ── Reflections ─────────────────────────────────────────────────

/** A dark club room with three lamps above the table: what the balls and the lacquer mirror. */
export function buildEnvironment(renderer) {
  const room = new Scene();
  const parts = [];
  const box = (w, h, d, x, y, z, color, power, side) => {
    const geo = new BoxGeometry(w, h, d);
    const mat = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), ...(side ? { side } : {}) });
    const mesh = new Mesh(geo, mat);
    mesh.position.set(x, y, z);
    room.add(mesh);
    parts.push(geo, mat);
  };
  box(14, 7, 10, 0, 2, 0, '#46557a', 0.42, BackSide);
  box(14, 0.1, 10, 0, -1.2, 0, '#20402f', 0.5);
  for (const x of [-2.1, 0, 2.1]) box(1.5, 0.08, 0.75, x, 3.4, 0, '#fff3d8', 13);
  box(0.1, 2.2, 3.4, 6.8, 2.2, 0, '#9ec7ff', 1.6);
  box(0.1, 2.2, 3.4, -6.8, 2.2, 0, '#ffc89e', 1.2);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.015, 0.1, 30);
  pmrem.dispose();
  for (const p of parts) p.dispose();
  return target;
}
