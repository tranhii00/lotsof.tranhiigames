import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, Euler, Matrix4, Mesh, MeshLambertMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WOOD = '#b9793f';
const DARK = '#8a5428';
const PALE = '#e0ab6c';
const CREAM = '#fff4dc';
const TEAL = '#2fa7a0';
const MINT = '#a5e0cd';
const RED = '#e2574c';
const YELLOW = '#f6c244';
const STEEL = '#c3ccd6';
const GREY = '#7d8794';
const INK = '#2b2f3a';
const PINK = '#f2a0b5';
const GLASS = '#cdeef5';
const LEAF = '#4fa35b';
const CLAY = '#c8643c';
const BLUE = '#4a86cf';

const ONE = new Vector3(1, 1, 1);

/** Collects painted shapes and melts them into one geometry, so a whole wardrobe costs one draw call. */
export class Kit {
  constructor() {
    this.parts = [];
  }

  add(geo, color, x, y, z, rot = [0, 0, 0]) {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (flat !== geo) geo.dispose();
    flat.deleteAttribute('uv');
    flat.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(...rot)), ONE));
    const n = flat.attributes.position.count;
    const rgb = new Float32Array(n * 3);
    const c = new Color(color);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    flat.setAttribute('color', new BufferAttribute(rgb, 3));
    this.parts.push(flat);
    return this;
  }

  /** y is the bottom of every shape. */
  box(color, x, y, z, w, h, d, { r = 0.035, rot } = {}) {
    const geo = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    return this.add(geo.translate(0, h / 2, 0), color, x, y, z, rot);
  }

  /** The same with sharp edges, for what there is a lot of. */
  block(color, x, y, z, w, h, d) {
    return this.add(new BoxGeometry(w, h, d).translate(0, h / 2, 0), color, x, y, z);
  }

  tube(color, x, y, z, radius, h, { top = radius, rot, sides = 16 } = {}) {
    return this.add(new CylinderGeometry(top, radius, h, sides).translate(0, h / 2, 0), color, x, y, z, rot);
  }

  ball(color, x, y, z, rx, ry = rx, rz = rx) {
    return this.add(new SphereGeometry(1, 14, 10).scale(rx, ry, rz).translate(0, ry, 0), color, x, y, z);
  }

  /** Lies flat; y is its middle. */
  ring(color, x, y, z, radius, thick, rot = [Math.PI / 2, 0, 0]) {
    return this.add(new TorusGeometry(radius, thick, 6, 20), color, x, y, z, rot);
  }

  legs(color, x, z, h, r = 0.04) {
    for (const sx of [-x, x]) for (const sz of [-z, z]) this.tube(color, sx, 0, sz, r, h, { sides: 8 });
    return this;
  }

  bake() {
    const merged = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return merged;
  }
}

function plant(k, pot, leaf, { tall = 0.4, flowers = null, blades = false } = {}) {
  k.tube(pot, 0, 0, 0, 0.17, 0.26, { top: 0.24 }).tube(DARK, 0, 0.24, 0, 0.2, 0.03);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const out = i === 0 ? 0 : 0.13;
    if (blades) k.box(i % 2 ? leaf : '#7fbf5a', Math.cos(a) * out, 0.24, Math.sin(a) * out, 0.07, tall + (i % 3) * 0.09, 0.03, { rot: [Math.sin(a) * 0.25, a, -Math.cos(a) * 0.25] });
    else k.ball(leaf, Math.cos(a) * out * 1.3, 0.26 + (i % 3) * 0.09, Math.sin(a) * out * 1.3, 0.15, 0.13, 0.15);
    if (flowers) k.ball(flowers, Math.cos(a + 1) * 0.2, 0.42 + (i % 3) * 0.08, Math.sin(a + 1) * 0.2, 0.065);
  }
}

function fan(k, color, h) {
  k.tube(color, 0, 0, 0, 0.2, 0.05).tube(STEEL, 0, 0.05, 0, 0.03, h);
  k.tube(CREAM, 0, h + 0.05, -0.05, 0.23, 0.08, { rot: [Math.PI / 2, 0, 0] });
  k.ring(color, 0, h + 0.05, 0.05, 0.24, 0.022, [0, 0, 0]).ring(STEEL, 0, h + 0.05, 0.05, 0.13, 0.012, [0, 0, 0]);
  for (let i = 0; i < 3; i++) k.box(TEAL, 0, h + 0.05, 0.05, 0.09, 0.2, 0.02, { rot: [0, 0, i * 2.09] });
  k.ball(color, 0, h, 0.08, 0.05);
}

function books(k) {
  [RED, BLUE, YELLOW, TEAL, PINK].forEach((c, i) => {
    k.box(c, (i % 2) * 0.05 - 0.02, i * 0.1, 0, 0.5, 0.095, 0.38, { rot: [0, (i % 3) * 0.16 - 0.14, 0], r: 0.015 });
    k.box(CREAM, (i % 2) * 0.05 + 0.02, i * 0.1 + 0.018, 0.012, 0.48, 0.06, 0.375, { rot: [0, (i % 3) * 0.16 - 0.14, 0], r: 0.01 });
  });
}

function carton(k, color, label, stripe) {
  k.box(color, 0, 0, 0, 0.62, 0.46, 0.48).box(stripe, 0, 0.44, 0, 0.12, 0.03, 0.485, { r: 0.01 }).box(label, 0, 0.13, 0.235, 0.36, 0.2, 0.02, { r: 0.008 });
}

function fridge(k) {
  // Carried lying on its back: it covers two cells
  k.box('#e9eef2', 0, 0.02, 0, 1.84, 0.68, 0.84, { r: 0.08 }).box(GREY, 0.32, 0.03, 0, 0.03, 0.685, 0.85, { r: 0.01 });
  k.box(STEEL, 0.16, 0.7, 0.28, 0.24, 0.05, 0.05).box(STEEL, 0.5, 0.7, 0.28, 0.24, 0.05, 0.05);
  k.box(RED, -0.5, 0.69, -0.1, 0.13, 0.02, 0.13, { r: 0.006 }).box(YELLOW, -0.25, 0.69, 0.05, 0.11, 0.02, 0.11, { r: 0.006 }).box(BLUE, 0.7, 0.69, -0.15, 0.1, 0.02, 0.12, { r: 0.006 });
}

function bed(k) {
  k.box(WOOD, 0, 0.12, 0, 1.84, 0.2, 1.84).legs(DARK, 0.8, 0.8, 0.14, 0.06);
  k.box(DARK, 0, 0, -0.88, 1.86, 0.74, 0.1).box(CREAM, 0, 0.3, 0.03, 1.72, 0.18, 1.7, { r: 0.08 });
  k.box(TEAL, 0, 0.42, 0.34, 1.76, 0.12, 1.1, { r: 0.05 }).box(MINT, 0, 0.43, -0.16, 1.77, 0.13, 0.18, { r: 0.05 });
  for (const x of [-0.42, 0.42]) k.box('#ffffff', x, 0.46, -0.56, 0.66, 0.15, 0.36, { r: 0.07 });
}

function washer(k) {
  // With its lid and drainpipe it is two cells long
  k.box('#f1f4f6', -0.2, 0, 0, 1.4, 0.8, 0.86, { r: 0.06 }).box(TEAL, -0.2, 0.72, 0.2, 1.36, 0.1, 0.4, { r: 0.03 });
  k.tube(INK, -0.42, 0.36, 0.42, 0.26, 0.05, { rot: [Math.PI / 2, 0, 0], sides: 22 }).tube(GLASS, -0.42, 0.36, 0.45, 0.2, 0.03, { rot: [Math.PI / 2, 0, 0], sides: 22 });
  k.ball(YELLOW, 0.2, 0.76, 0.24, 0.05).ball(RED, 0.34, 0.76, 0.24, 0.05);
  k.box(BLUE, 0.7, 0, 0, 0.42, 0.42, 0.6, { r: 0.06 }).tube(CREAM, 0.7, 0.4, 0, 0.16, 0.05).ring(GREY, 0.62, 0.52, -0.18, 0.13, 0.03);
}

function sofa(k) {
  // Cells (0,0), (1,0) and (0,1); their middle is a third of a cell away from the corner's own
  const [cx, cz] = [-1 / 3, -1 / 3];
  k.box(TEAL, cx + 0.5, 0.06, cz, 1.88, 0.3, 0.88, { r: 0.08 }).box(TEAL, cx, 0.06, cz + 0.5, 0.88, 0.3, 1.88, { r: 0.08 });
  k.box('#24857f', cx + 0.5, 0.1, cz - 0.34, 1.88, 0.62, 0.22, { r: 0.08 }).box('#24857f', cx - 0.34, 0.1, cz + 0.5, 0.22, 0.62, 1.88, { r: 0.08 });
  k.box(MINT, cx + 0.98, 0.34, cz + 0.08, 0.76, 0.12, 0.6, { r: 0.05 }).box(MINT, cx + 0.1, 0.34, cz + 0.96, 0.6, 0.12, 0.76, { r: 0.05 }).box(MINT, cx + 0.12, 0.34, cz + 0.1, 0.7, 0.12, 0.7, { r: 0.05 });
  k.box(YELLOW, cx + 1.1, 0.42, cz - 0.12, 0.34, 0.32, 0.12, { rot: [-0.35, 0.2, 0], r: 0.05 });
}

function wardrobe(k, body, doors, knob) {
  k.box(body, 0, 0.04, 0, 2.84, 0.8, 0.84, { r: 0.05 }).box(DARK, 0, 0, 0, 2.7, 0.08, 0.74);
  for (const x of [-0.92, 0, 0.92]) k.box(doors, x, 0.82, 0, 0.84, 0.04, 0.68, { r: 0.015 }).box(doors, x, 0.14, 0.42, 0.84, 0.58, 0.03, { r: 0.012 }).ball(knob, x + 0.3, 0.84, 0.1, 0.05).ball(knob, x + 0.3, 0.4, 0.42, 0.04);
}

function glassCase(k, frame, inside) {
  k.box(frame, 0, 0, 0, 1.84, 0.3, 0.84).box(GLASS, 0, 0.3, 0, 1.76, 0.44, 0.76, { r: 0.05 }).box(frame, 0, 0.72, 0, 1.84, 0.07, 0.84);
  inside.forEach((c, i) => k.ball(c, -0.66 + i * 0.33, 0.36, 0.34, 0.11, 0.09, 0.08));
  k.box(CREAM, 0, 0.08, 0.42, 0.9, 0.14, 0.02, { r: 0.008 });
}

function cooler(k) {
  k.box(BLUE, 0, 0, 0, 1.84, 0.78, 0.84, { r: 0.05 }).box(GLASS, -0.1, 0.77, 0, 1.4, 0.03, 0.66, { r: 0.01 }).box(CREAM, 0.76, 0.77, 0, 0.24, 0.04, 0.7);
  for (let i = 0; i < 8; i++) k.tube([RED, YELLOW, LEAF, '#ff9a4a'][i % 4], -0.62 + (i % 4) * 0.34, 0.78, i < 4 ? -0.16 : 0.16, 0.08, 0.06);
  k.box(CREAM, -0.1, 0.26, 0.42, 1.2, 0.26, 0.02, { r: 0.008 });
}

function counter(k) {
  k.box(WOOD, 0, 0, 0, 2.84, 0.62, 0.8).box(DARK, 0, 0.6, 0, 2.88, 0.09, 0.88);
  for (let i = 0; i < 7; i++) k.box(i % 2 ? PALE : WOOD, -1.2 + i * 0.4, 0.06, 0.4, 0.36, 0.5, 0.03, { r: 0.01 });
  k.box(STEEL, -0.85, 0.69, -0.05, 0.62, 0.36, 0.46).box(INK, -0.85, 0.78, 0.18, 0.36, 0.14, 0.04).tube(RED, 0.1, 0.69, 0, 0.12, 0.26).tube(YELLOW, 0.45, 0.69, 0.05, 0.1, 0.2).tube(CREAM, 0.85, 0.69, 0, 0.09, 0.12).tube(CREAM, 1.08, 0.69, 0.1, 0.09, 0.12);
}

function table(k, top, legs) {
  k.box(top, 0, 0.5, 0, 1.86, 0.1, 0.88).box(DARK, 0, 0.42, 0, 1.6, 0.09, 0.66).legs(legs, 0.78, 0.32, 0.46, 0.06);
}

function desk(k) {
  table(k, PALE, DARK);
  k.box(WOOD, 0.6, 0.06, 0, 0.48, 0.4, 0.7).box(CREAM, 0.6, 0.26, 0.36, 0.4, 0.14, 0.02, { r: 0.008 }).box(CREAM, -0.4, 0.6, 0, 0.42, 0.02, 0.32, { rot: [0, 0.25, 0], r: 0.006 }).tube(RED, 0.1, 0.6, -0.2, 0.06, 0.14);
}

function bench(k) {
  k.box(DARK, 0, 0.32, 0.04, 2.84, 0.1, 0.8).legs(DARK, 1.3, 0.32, 0.34, 0.07).box(DARK, 0, 0.38, -0.38, 2.84, 0.5, 0.08);
  for (let i = 0; i < 5; i++) k.box(i === 2 ? RED : PALE, -1.12 + i * 0.56, 0.46, -0.33, 0.34, 0.32, 0.03, { r: 0.012 });
  for (const x of [-1.38, 1.38]) k.box(DARK, x, 0.4, 0.04, 0.08, 0.26, 0.78);
  k.box(RED, 0, 0.42, 0.08, 2.5, 0.04, 0.6, { r: 0.015 });
}

function stools(k, color, n, seat = 0.23) {
  for (let i = 0; i < n; i++) k.tube(i % 2 ? color : '#ffffff', 0, i * 0.14, 0, seat, 0.13, { top: seat * 0.8 });
  k.tube(color, 0, n * 0.14, 0, seat * 0.86, 0.05);
}

function tray(k, cup, pot) {
  k.tube(STEEL, 0, 0.1, 0, 0.34, 0.04, { sides: 22 }).box(RED, 0, 0, 0, 0.4, 0.1, 0.4);
  for (let i = 0; i < 5; i++) k.tube(cup, Math.cos(i * 1.26) * 0.2, 0.14, Math.sin(i * 1.26) * 0.2, 0.05, 0.17, { top: 0.07, sides: 10 });
  if (pot) k.ball(pot, 0, 0.14, 0, 0.12, 0.11, 0.12).tube(pot, 0.1, 0.24, 0, 0.022, 0.13, { rot: [0, 0, -0.9], sides: 8 });
}

function suitcase(k, color) {
  k.box(color, 0, 0.04, 0, 0.56, 0.52, 0.3, { r: 0.07 }).box(INK, 0, 0.56, 0, 0.2, 0.04, 0.05).box(CREAM, -0.14, 0.05, 0, 0.05, 0.515, 0.305, { r: 0.01 }).box(CREAM, 0.14, 0.05, 0, 0.05, 0.515, 0.305, { r: 0.01 });
  for (const x of [-0.2, 0.2]) k.ball(INK, x, 0, 0.08, 0.04);
}

function cooker(k, body, lid) {
  k.tube(body, 0, 0.03, 0, 0.27, 0.27, { top: 0.29, sides: 22 }).tube(lid, 0, 0.3, 0, 0.29, 0.1, { top: 0.2, sides: 22 }).ball(INK, 0, 0.39, 0, 0.05, 0.035, 0.05);
  k.box(CREAM, 0, 0.1, 0.27, 0.18, 0.14, 0.04).ball(RED, 0, 0.12, 0.29, 0.03);
}

const MAKERS = {
  'noi-com': (k) => cooker(k, PINK, CREAM),
  'noi-ap-suat': (k) => cooker(k, STEEL, GREY),
  'am-sieu-toc': (k) => k.tube(GREY, 0, 0, 0, 0.2, 0.04).tube(RED, 0, 0.04, 0, 0.2, 0.36, { top: 0.15 }).tube(INK, 0, 0.4, 0, 0.13, 0.04).box(INK, -0.23, 0.12, 0, 0.05, 0.26, 0.06).tube(RED, 0.15, 0.28, 0, 0.05, 0.12, { rot: [0, 0, -0.9], sides: 8 }),
  'thung-mi': (k) => carton(k, '#d9a066', RED, YELLOW),
  'thung-do': (k) => carton(k, '#cf9a5f', CREAM, PALE),
  'thung-quan-ao': (k) => {
    k.box('#cf9a5f', 0, 0, 0, 0.62, 0.36, 0.5);
    k.ball(RED, -0.14, 0.3, 0.02, 0.17, 0.1, 0.18).ball(TEAL, 0.13, 0.3, -0.06, 0.16, 0.1, 0.15).ball(YELLOW, 0.08, 0.31, 0.13, 0.12, 0.08, 0.1);
  },
  'thung-do-choi': (k) => {
    k.box(YELLOW, 0, 0, 0, 0.62, 0.34, 0.48).box(RED, 0, 0.12, 0.235, 0.4, 0.1, 0.02, { r: 0.008 });
    k.ball(BLUE, -0.14, 0.27, 0, 0.13).ball('#c98f52', 0.14, 0.28, 0.04, 0.12).ball('#c98f52', 0.06, 0.48, 0.04, 0.045).ball('#c98f52', 0.22, 0.48, 0.04, 0.045).box(LEAF, 0, 0.32, -0.14, 0.14, 0.14, 0.12, { rot: [0.3, 0.4, 0.2] });
  },
  'chong-sach': books,
  'ba-lo': (k) => k.box(BLUE, 0, 0, 0, 0.46, 0.54, 0.28, { r: 0.12 }).box('#2f5f9e', 0, 0.05, 0.16, 0.34, 0.24, 0.1, { r: 0.05 }).ring(INK, 0, 0.56, 0, 0.07, 0.018, [0, 0, 0]).box(YELLOW, 0, 0.22, 0.21, 0.1, 0.03, 0.02, { r: 0.008 }),
  'quat-ban': (k) => fan(k, BLUE, 0.24),
  'quat-cay': (k) => fan(k, RED, 0.62),
  'quat-hop': (k) => k.box(CREAM, 0, 0, 0, 0.6, 0.6, 0.24, { r: 0.06 }).ring(TEAL, 0, 0.3, 0.12, 0.23, 0.025, [0, 0, 0]).ring(TEAL, 0, 0.3, 0.12, 0.13, 0.018, [0, 0, 0]).ball(RED, 0, 0.25, 0.1, 0.05).ball(INK, 0.23, 0.05, 0.1, 0.035),
  'xo-nhua': (k) => k.tube(RED, 0, 0, 0, 0.19, 0.36, { top: 0.27 }).ring('#b93f36', 0, 0.36, 0, 0.27, 0.025).tube('#8f2f28', 0, 0.345, 0, 0.24, 0.02).ring(CREAM, 0, 0.36, 0, 0.27, 0.014, [0.5, 0, 0]),
  'thau-nhua': (k) => k.tube(LEAF, 0, 0, 0, 0.25, 0.2, { top: 0.37, sides: 22 }).ring('#3c8247', 0, 0.2, 0, 0.37, 0.028).tube('#357540', 0, 0.185, 0, 0.33, 0.02, { sides: 22 }).ball(YELLOW, 0.1, 0.18, 0.05, 0.09),
  'ghe-nhua': (k) => stools(k, RED, 5, 0.27),
  'ghe-coc': (k) => stools(k, BLUE, 4, 0.25),
  'ghe-xep': (k) => {
    for (let i = 0; i < 4; i++) k.box(i % 2 ? STEEL : TEAL, -0.18 + i * 0.12, 0, 0, 0.07, 0.6, 0.46, { rot: [0, 0, -0.1], r: 0.02 });
  },
  'ban-xep': (k) => k.box(STEEL, 0, 0, 0, 0.68, 0.6, 0.14, { rot: [-0.14, 0, 0] }).box(GREY, 0, 0.6, -0.09, 0.72, 0.05, 0.17, { rot: [-0.14, 0, 0] }).box(GREY, -0.2, 0, 0.08, 0.05, 0.54, 0.05).box(GREY, 0.2, 0, 0.08, 0.05, 0.54, 0.05),
  'chan-goi': (k) => k.ball(PINK, 0, 0, 0, 0.36, 0.26, 0.3).ball('#ffffff', 0.05, 0.34, 0.02, 0.24, 0.1, 0.2).ring(YELLOW, 0, 0.27, 0, 0.35, 0.025, [Math.PI / 2, 0.25, 0]),
  'den-hoc': (k) => k.tube(YELLOW, 0, 0, 0, 0.18, 0.06).tube(STEEL, 0, 0.05, 0, 0.025, 0.36, { rot: [0.2, 0, 0], sides: 8 }).tube(YELLOW, 0, 0.36, 0.1, 0.2, 0.16, { top: 0.07, rot: [-0.35, 0, 0] }).ball('#fffbe0', 0, 0.32, 0.12, 0.08),
  giuong: bed,
  'tu-lanh': fridge,
  'ban-an': (k) => {
    table(k, WOOD, DARK);
    k.box(MINT, 0, 0.6, 0, 0.6, 0.012, 0.7, { r: 0.004 }).tube(CREAM, 0, 0.61, 0, 0.16, 0.05, { top: 0.2 });
  },
  tivi: (k) => k.box(INK, 0, 0.1, 0, 0.78, 0.48, 0.09).box('#6fc4dd', 0, 0.14, 0.035, 0.7, 0.39, 0.03, { r: 0.012 }).box('#b9e8f2', -0.18, 0.3, 0.046, 0.2, 0.05, 0.02, { r: 0.008, rot: [0, 0, 0.7] }).box(INK, 0, 0, 0, 0.36, 0.05, 0.24).box(INK, 0, 0.03, 0, 0.08, 0.1, 0.06),
  'bep-ga': (k) => {
    k.box(STEEL, 0, 0.03, 0, 0.7, 0.16, 0.42);
    for (const x of [-0.18, 0.18]) k.tube(INK, x, 0.19, -0.03, 0.13, 0.03).ring(GREY, x, 0.23, -0.03, 0.1, 0.018).ball(RED, x, 0.07, 0.2, 0.035);
  },
  'bep-tu': (k) => k.box(INK, 0, 0.02, 0, 0.7, 0.1, 0.46).ring(RED, 0, 0.125, -0.04, 0.14, 0.012).ring(GREY, 0, 0.125, -0.04, 0.2, 0.008).box(TEAL, 0, 0.115, 0.17, 0.26, 0.012, 0.05, { r: 0.004 }),
  'phich-nuoc': (k) => k.tube(TEAL, 0, 0, 0, 0.17, 0.46).tube(YELLOW, 0, 0.1, 0, 0.176, 0.08).tube(STEEL, 0, 0.46, 0, 0.12, 0.1, { top: 0.1 }).ring(STEEL, 0.17, 0.3, 0, 0.09, 0.016, [0, 0, 0]),
  'binh-thuy': (k) => k.tube(PINK, 0, 0, 0, 0.17, 0.46).tube(CREAM, 0, 0.16, 0, 0.176, 0.12).tube(STEEL, 0, 0.46, 0, 0.12, 0.1, { top: 0.1 }).ring(STEEL, 0.17, 0.3, 0, 0.09, 0.016, [0, 0, 0]),
  'thung-gao': (k) => k.tube('#f3e3bd', 0, 0, 0, 0.26, 0.42, { sides: 20 }).tube(LEAF, 0, 0.42, 0, 0.28, 0.07, { sides: 20 }).box(RED, 0, 0.12, 0.25, 0.24, 0.16, 0.03),
  'hoa-giay': (k) => plant(k, CLAY, LEAF, { flowers: '#e64c94' }),
  'luoi-ho': (k) => plant(k, CREAM, LEAF, { blades: true, tall: 0.36 }),
  'chau-lan': (k) => plant(k, DARK, LEAF, { flowers: '#b06ad6' }),
  'binh-hoa': (k) => k.tube(BLUE, 0, 0, 0, 0.13, 0.32, { top: 0.09 }).ring(CREAM, 0, 0.16, 0, 0.125, 0.016).ball(LEAF, 0, 0.32, 0, 0.13, 0.09, 0.13).ball(RED, 0.09, 0.42, 0.03, 0.08).ball(YELLOW, -0.08, 0.45, 0.05, 0.08).ball(PINK, 0, 0.5, -0.06, 0.08),
  'tu-quan-ao': (k) => wardrobe(k, WOOD, PALE, YELLOW),
  'tu-go': (k) => wardrobe(k, '#a3512e', '#c97a45', CREAM),
  'sofa-goc': sofa,
  'may-giat': washer,
  'ban-hoc': desk,
  guong: (k) => k.box(YELLOW, 0, 0, 0, 0.52, 0.74, 0.07, { rot: [-0.1, 0, 0], r: 0.06 }).box('#dff5fb', 0, 0.05, 0.03, 0.42, 0.62, 0.05, { rot: [-0.1, 0, 0], r: 0.05 }).box('#ffffff', -0.05, 0.3, 0.02, 0.05, 0.3, 0.05, { rot: [-0.1, 0, 0.6], r: 0.01 }),
  'ke-giay': (k) => {
    for (const y of [0, 0.22, 0.44]) k.box(WOOD, 0, y, 0, 0.7, 0.04, 0.32);
    for (const x of [-0.33, 0.33]) k.box(DARK, x, 0, 0, 0.04, 0.5, 0.32);
    [[RED, -0.17, 0.04], [BLUE, 0.15, 0.04], [YELLOW, -0.13, 0.26], [INK, 0.17, 0.26]].forEach(([c, x, y]) => k.ball(c, x - 0.05, y, 0.05, 0.05, 0.05, 0.11).ball(c, x + 0.06, y, 0.05, 0.05, 0.05, 0.11));
  },
  'binh-loc-nuoc': (k) => k.box('#ffffff', 0, 0, 0, 0.38, 0.36, 0.36).tube('#7cc6ec', 0, 0.36, 0, 0.16, 0.28, { sides: 18 }).ball('#7cc6ec', 0, 0.56, 0, 0.16, 0.08, 0.16).ball(RED, -0.07, 0.22, 0.17, 0.03).ball(BLUE, 0.07, 0.22, 0.17, 0.03),
  'lo-vi-song': (k) => k.box('#eef1f3', 0, 0, 0, 0.72, 0.42, 0.44).box(INK, -0.09, 0.07, 0.215, 0.44, 0.28, 0.02, { r: 0.008 }).box(YELLOW, 0.25, 0.28, 0.215, 0.12, 0.06, 0.02, { r: 0.008 }).ball(GREY, 0.25, 0.1, 0.2, 0.05),
  'tu-kinh': (k) => glassCase(k, YELLOW, [PINK, DARK, CREAM, RED, '#ffb36b']),
  'quay-pha-che': counter,
  'tu-mat': cooler,
  'khay-ly': (k) => tray(k, GLASS, null),
  'khay-phin': (k) => tray(k, STEEL, DARK),
  'am-chen': (k) => tray(k, '#ffffff', BLUE),
  'may-xay': (k) => k.box(RED, 0, 0, 0, 0.32, 0.2, 0.32, { r: 0.06 }).tube(GLASS, 0, 0.2, 0, 0.12, 0.3, { top: 0.17 }).tube('#ff9a4a', 0, 0.21, 0, 0.121, 0.14, { top: 0.15 }).tube(INK, 0, 0.5, 0, 0.17, 0.06).ball(CREAM, 0, 0.07, 0.15, 0.035),
  'binh-tra-da': (k) => k.tube(YELLOW, 0, 0, 0, 0.24, 0.42, { sides: 20 }).tube(RED, 0, 0.42, 0, 0.25, 0.08, { sides: 20 }).ring(CREAM, 0, 0.2, 0, 0.24, 0.02).box(INK, 0, 0.08, 0.25, 0.06, 0.06, 0.1),
  'hu-duong': (k) => k.tube(GLASS, 0, 0, 0, 0.21, 0.32, { sides: 18 }).tube('#ffffff', 0, 0.02, 0, 0.212, 0.2, { sides: 18 }).tube(RED, 0, 0.32, 0, 0.2, 0.08, { sides: 18 }),
  'loa-keo': (k) => k.box(INK, 0, 0.04, 0, 0.46, 0.7, 0.36, { r: 0.05 }).tube(YELLOW, 0, 0.22, 0.17, 0.16, 0.03, { rot: [Math.PI / 2, 0, 0] }).tube(GREY, 0, 0.22, 0.19, 0.12, 0.03, { rot: [Math.PI / 2, 0, 0] }).tube(YELLOW, 0, 0.54, 0.17, 0.09, 0.03, { rot: [Math.PI / 2, 0, 0] }).box(GREY, 0, 0.74, -0.1, 0.26, 0.12, 0.04),
  'truong-ky': bench,
  vali: (k) => suitcase(k, '#8e5bc9'),
  'ke-hang': (k) => {
    for (const y of [0.04, 0.34, 0.64]) k.box(STEEL, 0, y, 0, 2.84, 0.05, 0.78, { r: 0.015 });
    for (const x of [-1.38, 0, 1.38]) for (const z of [-0.35, 0.35]) k.box(TEAL, x, 0, z, 0.06, 0.92, 0.06, { r: 0.015 });
    for (let i = 0; i < 12; i++) {
      const [x, z] = [-1.22 + (i % 6) * 0.49, i < 6 ? 0.2 : -0.18];
      const color = [RED, YELLOW, BLUE, LEAF, PINK, CREAM][(i * 5) % 6];
      if (i % 3) k.block(color, x, 0.69, z, 0.3, 0.2 + (i % 2) * 0.06, 0.24);
      else k.tube(color, x, 0.69, z, 0.11, 0.24, { sides: 12 });
      if (i < 6) k.block([BLUE, CREAM, RED][i % 3], x, 0.39, z, 0.34, 0.2, 0.26).block([YELLOW, PINK, LEAF][i % 3], x, 0.09, z, 0.36, 0.2, 0.26);
    }
  },
  'tu-kem': (k) => {
    k.box('#f1f6fa', 0, 0, 0, 1.84, 0.68, 0.84, { r: 0.07 }).box(BLUE, 0, 0.16, 0.41, 1.5, 0.34, 0.03, { r: 0.01 }).box(GLASS, 0, 0.67, 0, 1.66, 0.05, 0.68, { r: 0.015 });
    for (let i = 0; i < 5; i++) k.box([PINK, YELLOW, MINT, RED, CREAM][i], -0.64 + i * 0.32, 0.7, i % 2 ? 0.12 : -0.12, 0.13, 0.05, 0.3, { r: 0.02 });
    k.tube(PALE, -0.42, 0.22, 0.44, 0.02, 0.14, { top: 0.08, sides: 10 }).ball(PINK, -0.42, 0.34, 0.44, 0.09).tube(PALE, 0.42, 0.22, 0.44, 0.02, 0.14, { top: 0.08, sides: 10 }).ball(MINT, 0.42, 0.34, 0.44, 0.09);
  },
  'can-dong-ho': (k) => k.box(TEAL, 0, 0, 0, 0.42, 0.4, 0.28, { r: 0.05 }).tube('#ffffff', 0, 0.2, 0.13, 0.16, 0.03, { rot: [Math.PI / 2, 0, 0], sides: 22 }).box(RED, 0.03, 0.2, 0.165, 0.02, 0.13, 0.01, { r: 0.003, rot: [0, 0, -0.4] }).tube(STEEL, 0, 0.4, 0, 0.04, 0.05).tube(STEEL, 0, 0.45, 0, 0.2, 0.05, { top: 0.28, sides: 22 }),
  'ket-nuoc': (k) => {
    k.box(RED, 0, 0, 0, 0.64, 0.26, 0.46, { r: 0.03 }).box(CREAM, 0, 0.08, 0.225, 0.36, 0.1, 0.02, { r: 0.006 });
    for (let i = 0; i < 12; i++) k.tube(i % 3 ? '#6b3f22' : LEAF, -0.22 + (i % 4) * 0.147, 0.1, -0.14 + Math.floor(i / 4) * 0.14, 0.052, 0.24, { sides: 8 }).tube(YELLOW, -0.22 + (i % 4) * 0.147, 0.34, -0.14 + Math.floor(i / 4) * 0.14, 0.026, 0.07, { sides: 8 });
  },
  'hu-keo': (k) => {
    k.tube(GLASS, 0, 0, 0, 0.24, 0.06, { sides: 18 });
    for (let i = 0; i < 13; i++) k.ball([RED, YELLOW, LEAF, PINK, BLUE][i % 5], Math.cos(i * 2.4) * (i % 3) * 0.075, 0.05 + Math.floor(i / 5) * 0.1, Math.sin(i * 2.4) * (i % 3) * 0.075, 0.075);
    k.ring(GLASS, 0, 0.12, 0, 0.23, 0.02).ring(GLASS, 0, 0.32, 0, 0.22, 0.02).tube(RED, 0, 0.36, 0, 0.21, 0.09, { sides: 18 }).ball(CREAM, 0, 0.44, 0, 0.05);
  },
  'long-chim': (k) => {
    k.tube(WOOD, 0, 0, 0, 0.26, 0.05, { sides: 18 }).ring(WOOD, 0, 0.28, 0, 0.25, 0.012).ball(WOOD, 0, 0.55, 0, 0.05).ring(STEEL, 0, 0.68, 0, 0.05, 0.012, [0, 0, 0]);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      k.tube(PALE, Math.cos(a) * 0.25, 0.04, Math.sin(a) * 0.25, 0.011, 0.4, { sides: 5 }).tube(PALE, Math.cos(a) * 0.25, 0.43, Math.sin(a) * 0.25, 0.011, 0.28, { sides: 5, rot: [-Math.sin(a) * 1.1, 0, Math.cos(a) * 1.1] });
    }
    k.tube(DARK, 0, 0.18, 0, 0.012, 0.4, { sides: 5, rot: [0, 0, Math.PI / 2] }).ball(YELLOW, 0, 0.18, 0, 0.08, 0.09, 0.1).ball(YELLOW, 0, 0.31, 0.05, 0.06).tube(RED, 0, 0.36, 0.1, 0.018, 0.05, { top: 0.001, sides: 6, rot: [Math.PI / 2, 0, 0] });
  },
  'dan-piano': (k) => {
    k.box(INK, 0, 0, -0.16, 2.84, 0.9, 0.5, { r: 0.05 }).box(INK, 0, 0.38, 0.2, 2.84, 0.12, 0.44, { r: 0.03 }).box('#fffdf5', 0, 0.49, 0.24, 2.56, 0.035, 0.3, { r: 0.008 });
    for (let i = 0; i < 20; i++) if (i % 7 !== 2 && i % 7 !== 6) k.block(INK, -1.2 + i * 0.128, 0.515, 0.18, 0.06, 0.03, 0.17);
    for (const x of [-1.3, 1.3]) k.box(INK, x, 0, 0.32, 0.14, 0.4, 0.14, { r: 0.02 });
    k.box(CREAM, 0, 0.6, 0.1, 0.5, 0.24, 0.02, { r: 0.006, rot: [-0.15, 0, 0] }).tube(YELLOW, 1.05, 0.9, -0.16, 0.05, 0.12).ball(YELLOW, -1.05, 0.9, -0.16, 0.1);
  },
  'be-ca': (k) => {
    k.box(DARK, 0, 0, 0, 1.84, 0.2, 0.84).box('#9adcf0', 0, 0.2, 0, 1.76, 0.44, 0.76, { r: 0.03 }).box(PALE, 0, 0.6, 0, 1.6, 0.05, 0.6, { r: 0.015 }).box(INK, 0, 0.64, 0, 1.84, 0.1, 0.84, { r: 0.03 });
    [[-0.55, 0.4, RED], [0.1, 0.32, '#ff9a4a'], [0.6, 0.45, YELLOW]].forEach(([x, y, c], i) => k.ball(c, x, y - 0.06, 0.38, 0.12, 0.07, 0.03).tube(c, x + (i % 2 ? 0.1 : -0.1), y - 0.05, 0.385, 0.07, 0.09, { top: 0.001, sides: 4 }).ball(INK, x + (i % 2 ? -0.07 : 0.07), y + 0.01, 0.405, 0.015));
    for (const x of [-0.8, -0.25, 0.38]) k.box(LEAF, x, 0.22, 0.375, 0.05, 0.26, 0.03, { r: 0.012, rot: [0, 0, 0.15] });
  },
  'xe-dap': (k) => {
    for (const x of [-0.56, 0.56]) k.ring(INK, x, 0.34, 0, 0.3, 0.035, [0, 0, 0]).ring(STEEL, x, 0.34, 0, 0.17, 0.008, [0, 0, 0]).ball(STEEL, x, 0.3, 0, 0.045);
    const bar = (x0, y0, x1, y1, r = 0.032) => k.tube(BLUE, x0, y0, 0, r, Math.hypot(x1 - x0, y1 - y0), { sides: 8, rot: [0, 0, Math.atan2(x0 - x1, y1 - y0)] });
    bar(-0.56, 0.34, -0.14, 0.3);
    bar(-0.14, 0.3, -0.24, 0.78);
    bar(-0.56, 0.34, -0.2, 0.66);
    bar(-0.2, 0.66, 0.4, 0.7);
    bar(-0.14, 0.3, 0.42, 0.62);
    bar(0.56, 0.34, 0.4, 0.88);
    k.box(INK, -0.26, 0.77, 0, 0.26, 0.07, 0.15, { r: 0.03 }).tube(STEEL, 0.4, 0.88, -0.27, 0.022, 0.54, { sides: 8, rot: [Math.PI / 2, 0, 0] }).tube(STEEL, -0.14, 0.3, 0.02, 0.09, 0.03, { rot: [Math.PI / 2, 0, 0] });
    k.box(PALE, 0.72, 0.62, 0, 0.3, 0.22, 0.34, { r: 0.03 }).ball(RED, 0.7, 0.78, 0.05, 0.08).ball(LEAF, 0.78, 0.78, -0.08, 0.08);
  },
  'tuong-sep': (k) => {
    // The owner of the company, see movingBoss.js
    const stone = '#efe9dc';
    k.box('#b8b0a0', 0, 0, 0, 0.46, 0.14, 0.4, { r: 0.02 }).box(YELLOW, 0, 0.04, 0.2, 0.24, 0.06, 0.015, { r: 0.005 }).ball(stone, 0, 0.12, 0, 0.23, 0.13, 0.15).ball(stone, 0, 0.3, 0, 0.16, 0.18, 0.15);
    k.ball(stone, 0, 0.4, 0.14, 0.035).tube('#e2dac8', 0, 0.55, 0, 0.21, 0.03, { sides: 18 }).ball('#e2dac8', 0, 0.5, 0, 0.17, 0.11, 0.16);
    for (const x of [-1, 1]) k.box('#a89f8d', x * 0.065, 0.36, 0.145, 0.14, 0.05, 0.05, { r: 0.022, rot: [0, 0, x * -0.3] }).ball('#8d8574', x * 0.06, 0.47, 0.13, 0.018);
  },
  'cup-vang': (k) => k.box(DARK, 0, 0, 0, 0.3, 0.12, 0.3, { r: 0.02 }).tube(YELLOW, 0, 0.12, 0, 0.1, 0.05, { top: 0.04 }).tube(YELLOW, 0, 0.16, 0, 0.03, 0.12).tube(YELLOW, 0, 0.27, 0, 0.06, 0.26, { top: 0.2, sides: 20 }).tube('#d99e22', 0, 0.515, 0, 0.17, 0.02, { sides: 20 }).ring(YELLOW, 0.2, 0.42, 0, 0.08, 0.02, [0, 0, 0]).ring(YELLOW, -0.2, 0.42, 0, 0.08, 0.02, [0, 0, 0]),
};

const CREATURES = {
  cat: (k) => {
    k.ball('#f2a64a', 0, 0.12, 0, 0.15, 0.14, 0.27).ball('#f2a64a', 0, 0.24, 0.27, 0.14, 0.13, 0.13).ball(CREAM, 0, 0.26, 0.37, 0.07, 0.05, 0.05);
    for (const x of [-1, 1]) {
      k.tube('#f2a64a', x * 0.08, 0.46, 0.27, 0.05, 0.11, { top: 0.001, sides: 6 }).ball(INK, x * 0.055, 0.35, 0.375, 0.022, 0.028, 0.015);
      for (const z of [-0.16, 0.16]) k.tube('#d98a30', x * 0.08, 0, z, 0.04, 0.18, { sides: 8 });
    }
    for (const z of [-0.12, 0, 0.12]) k.box('#c4701f', 0, 0.38, z, 0.17, 0.03, 0.05, { r: 0.012 });
    k.tube('#d98a30', 0, 0.28, -0.24, 0.035, 0.34, { rot: [-0.5, 0, 0], sides: 8 });
  },
  dog: (k) => {
    k.ball('#c98a4b', 0, 0.16, 0, 0.18, 0.16, 0.32).ball('#c98a4b', 0, 0.32, 0.32, 0.16, 0.15, 0.16).ball(CREAM, 0, 0.32, 0.45, 0.09, 0.075, 0.1).ball(INK, 0, 0.42, 0.54, 0.035);
    for (const x of [-1, 1]) {
      k.ball('#8a5428', x * 0.15, 0.36, 0.28, 0.045, 0.12, 0.08).ball(INK, x * 0.065, 0.47, 0.45, 0.024, 0.03, 0.016);
      for (const z of [-0.2, 0.18]) k.tube('#a86f38', x * 0.1, 0, z, 0.05, 0.24, { sides: 8 });
    }
    k.tube('#a86f38', 0, 0.36, -0.28, 0.045, 0.28, { rot: [-0.8, 0, 0], sides: 8 }).ring(RED, 0, 0.36, 0.22, 0.13, 0.025, [0.3, 0, 0]);
  },
  rooster: (k) => {
    k.ball('#d1572e', 0, 0.16, 0, 0.17, 0.17, 0.23).ball('#f4b23c', 0, 0.36, 0.17, 0.1, 0.13, 0.1).tube(YELLOW, 0, 0.5, 0.25, 0.035, 0.1, { top: 0.001, rot: [Math.PI / 2, 0, 0], sides: 6 }).ball(RED, 0, 0.42, 0.28, 0.03, 0.05, 0.03);
    for (const z of [0.1, 0.17, 0.24]) k.ball(RED, 0, 0.58, z, 0.03, 0.05, 0.04);
    ['#1f6e5c', '#2c9b7a', '#174f6b'].forEach((c, i) => k.box(c, (i - 1) * 0.08, 0.28, -0.2, 0.06, 0.4, 0.05, { rot: [-0.7, 0, (1 - i) * 0.3] }));
    for (const x of [-1, 1]) k.ball(INK, x * 0.07, 0.5, 0.24, 0.018).ball('#a8421f', x * 0.16, 0.22, -0.02, 0.05, 0.11, 0.16).tube(YELLOW, x * 0.07, 0, 0, 0.018, 0.18, { sides: 6 });
  },
  bike: (k) => {
    for (const z of [-0.5, 0.5]) k.ring(INK, 0, 0.21, z, 0.17, 0.05, [0, Math.PI / 2, 0]).ball(STEEL, 0, 0.16, z, 0.05);
    k.box(TEAL, 0, 0.26, 0, 0.2, 0.18, 0.74, { r: 0.07 }).box(TEAL, 0, 0.26, 0.4, 0.24, 0.4, 0.1, { rot: [-0.25, 0, 0], r: 0.05 }).box(INK, 0, 0.44, -0.08, 0.2, 0.07, 0.42).tube(INK, 0, 0.68, 0.36, 0.022, 0.5, { rot: [0, 0, Math.PI / 2], sides: 8 });
    k.box('#7cc6ec', 0, 0.46, -0.48, 0.56, 0.42, 0.42).box('#ffffff', 0, 0.86, -0.48, 0.58, 0.06, 0.44).ball('#ffffd0', 0, 0.55, 0.47, 0.06);
    // The driver
    k.ball(YELLOW, 0, 0.48, 0, 0.18, 0.22, 0.15).ball('#f3c79a', 0, 0.84, 0.04, 0.12).ball(RED, 0, 0.89, 0.02, 0.15, 0.11, 0.16).box(INK, 0, 0.92, 0.17, 0.2, 0.05, 0.03);
    for (const x of [-1, 1]) k.tube(YELLOW, x * 0.17, 0.72, 0.05, 0.04, 0.32, { rot: [1.75, x * -0.15, 0], sides: 8 }).box(BLUE, x * 0.13, 0.26, 0.08, 0.09, 0.26, 0.12, { rot: [0.4, 0, 0] });
  },
  guard: (k) => {
    k.ball('#3d6fb5', 0, 0.2, 0, 0.26, 0.27, 0.22).box(INK, 0, 0.36, 0, 0.5, 0.05, 0.44, { r: 0.02 }).ball('#f3c79a', 0, 0.68, 0, 0.17).ball('#dfe5ea', 0, 0.74, 0.14, 0.09, 0.035, 0.05);
    k.tube('#29508a', 0, 0.92, 0, 0.18, 0.1, { top: 0.21 }).box(INK, 0, 0.92, 0.17, 0.26, 0.03, 0.14).ball(YELLOW, 0, 0.94, 0.17, 0.035);
    for (const x of [-1, 1]) k.ball(INK, x * 0.06, 0.82, 0.15, 0.022).ball(INK, x * 0.11, 0, 0.05, 0.1, 0.08, 0.15).box(INK, x * 0.11, 0.08, 0, 0.13, 0.2, 0.14).ball('#3d6fb5', x * 0.28, 0.34, 0.06, 0.08, 0.14, 0.08);
    k.tube('#ffffff', 0.3, 0.34, 0.12, 0.035, 0.3, { rot: [1.2, 0, 0], sides: 8 });
  },
  hose: (k) => k.tube(GREY, 0, 0, 0, 0.05, 0.6).box(RED, 0, 0.58, 0, 0.18, 0.04, 0.05).tube(LEAF, 0, 0.42, 0, 0.055, 0.34, { rot: [0, 0, -Math.PI / 2] }).ring(LEAF, -0.05, 0.05, 0.28, 0.2, 0.04).ring(LEAF, -0.05, 0.12, 0.28, 0.18, 0.04),
};

/** Models stand on y = 0 with their front towards +z. Furniture lies the way its cells do, around their middle. */
export class Workshop {
  constructor() {
    this.material = new MeshLambertMaterial({ vertexColors: true });
    this.chosen = new MeshLambertMaterial({ vertexColors: true, emissive: '#ffb52e', emissiveIntensity: 0.42 });
    this.cracked = new MeshLambertMaterial({ vertexColors: true, color: '#8f8b98' });
    this.baked = new Map();
  }

  _get(key, maker) {
    if (!this.baked.has(key)) {
      const kit = new Kit();
      maker(kit);
      this.baked.set(key, kit.bake());
    }
    const mesh = new Mesh(this.baked.get(key), this.material);
    mesh.castShadow = true;
    return mesh;
  }

  thing(id) {
    return this._get(id, MAKERS[id] || ((k) => carton(k, '#cf9a5f', CREAM, PALE)));
  }

  creature(look) {
    return this._get(`creature:${look}`, CREATURES[look]);
  }

  /** Anything else that comes back in several houses. */
  made(key, maker) {
    return this._get(key, maker);
  }

  /** Anything built just once, like the walls of a house. */
  once(maker) {
    const kit = new Kit();
    maker(kit);
    const mesh = new Mesh(kit.bake(), this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  dispose() {
    for (const geo of this.baked.values()) geo.dispose();
    this.baked.clear();
    for (const m of [this.material, this.chosen, this.cracked]) m.dispose();
  }
}
