// Shapes and textures of "Cờ Chặn Tường": a tiled yard on a lotus pond, bamboo fences, lanterns. All made here, no files.
import {
  BufferAttribute, CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry, Euler, LatheGeometry, Matrix4, Quaternion,
  RepeatWrapping, SRGBColorSpace, ShaderMaterial, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const FENCE_LONG = 1.86; // Two squares and the groove between them
export const FENCE_HIGH = 0.62;

/** Collects simple shapes with a colour each and turns them into one geometry, so a thing costs one draw call. */
class Bake {
  constructor() {
    this.parts = [];
  }

  add(geo, color, [x = 0, y = 0, z = 0] = [], [rx = 0, ry = 0, rz = 0] = [], scale = 1) {
    const s = Array.isArray(scale) ? new Vector3(...scale) : new Vector3(scale, scale, scale);
    const part = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), s));
    const n = part.attributes.position.count;
    const rgb = new Float32Array(n * 3);
    const c = new Color(color);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    part.setAttribute('color', new BufferAttribute(rgb, 3));
    this.parts.push(part);
    return this;
  }

  done() {
    const merged = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    return merged;
  }
}

/** Bamboo poles and rails; the cloth is a shape of its own because it wears the colour of the owner. */
export function fenceShapes() {
  const bamboo = new Bake();
  const pole = new CylinderGeometry(0.06, 0.067, 1, 9);
  const knot = new TorusGeometry(0.064, 0.013, 5, 10);
  const cap = new CylinderGeometry(0.057, 0.057, 0.012, 9);
  const greens = ['#d8b65c', '#c9a447', '#e0c274', '#bd9a45'];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const x = (i / (count - 1) - 0.5) * (FENCE_LONG - 0.12);
    const post = i === 0 || i === count - 1 || i === 4;
    const high = FENCE_HIGH + (post ? 0.07 : i % 2 ? -0.035 : 0);
    const wide = post ? 1.22 : 1;
    bamboo.add(pole, greens[(i * 7) % 4], [x, high / 2, 0], [0, i, 0], [wide, high, wide]);
    bamboo.add(cap, '#fff0bd', [x, high, 0], [], wide);
    for (const k of [0.36, 0.78]) bamboo.add(knot, '#8f6f2c', [x, high * k, 0], [Math.PI / 2, 0, 0], wide);
  }
  for (const y of [0.12, 0.52]) {
    bamboo.add(pole, '#a77f35', [0, y, 0.066], [0, 0, Math.PI / 2], [0.55, FENCE_LONG - 0.03, 0.55]);
    bamboo.add(pole, '#a77f35', [0, y, -0.066], [0, 0, Math.PI / 2], [0.55, FENCE_LONG - 0.03, 0.55]);
  }
  const cloth = new Bake();
  const band = new RoundedBoxGeometry(FENCE_LONG - 0.02, 0.2, 0.21, 2, 0.05);
  cloth.add(band, '#ffffff', [0, 0.36, 0]);
  const rope = new RoundedBoxGeometry(FENCE_LONG, 0.085, 0.19, 2, 0.035); // Seen from above as well
  cloth.add(rope, '#ffffff', [0, FENCE_HIGH - 0.035, 0]);
  const tip = new ConeGeometry(0.115, 0.14, 4);
  for (let i = 0; i < 8; i++) {
    const x = (i / 7 - 0.5) * (FENCE_LONG - 0.27);
    for (const z of [0.099, -0.099]) cloth.add(tip, i % 2 ? '#ffffff' : '#dfe3ea', [x, 0.215, z], [Math.PI, Math.PI / 4, 0], [1, 1, 0.12]);
  }
  const shapes = { bamboo: bamboo.done(), cloth: cloth.done() };
  for (const g of [pole, knot, cap, band, rope, tip]) g.dispose();
  return shapes;
}

export function lanternShape() {
  const b = new Bake();
  const post = new CylinderGeometry(0.07, 0.1, 0.9, 8);
  const foot = new RoundedBoxGeometry(0.5, 0.2, 0.5, 2, 0.05);
  const roof = new ConeGeometry(0.46, 0.26, 4);
  const ball = new SphereGeometry(0.07, 10, 8);
  b.add(foot, '#8d8b93', [0, 0.1, 0]).add(post, '#a5a3ab', [0, 0.55, 0]);
  b.add(new RoundedBoxGeometry(0.46, 0.08, 0.46, 2, 0.03), '#8d8b93', [0, 1.0, 0]);
  b.add(roof, '#7a3b34', [0, 1.6, 0], [0, Math.PI / 4, 0]).add(ball, '#d9b45a', [0, 1.76, 0]);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.add(post, '#7a3b34', [x * 0.17, 1.26, z * 0.17], [], [0.3, 0.5, 0.3]);
  return b.done();
}

/** The light inside a lantern. */
export const flameShape = () => new RoundedBoxGeometry(0.29, 0.4, 0.29, 2, 0.05).translate(0, 1.25, 0);

export function padShape() {
  const b = new Bake();
  const leaf = new CircleGeometry(1, 26, 0.22, Math.PI * 2 - 0.44);
  b.add(leaf, '#3f9b62', [0, 0.02, 0], [-Math.PI / 2, 0, 0]);
  b.add(leaf, '#57b678', [0, 0.03, 0], [-Math.PI / 2, 0, 0], 0.82);
  b.add(new CircleGeometry(0.1, 10), '#a5dba0', [0, 0.04, 0], [-Math.PI / 2, 0, 0]);
  return b.done();
}

export function lotusShape() {
  const b = new Bake();
  const petal = new SphereGeometry(1, 10, 8);
  const ring = (n, tilt, out, size, color, turn) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + turn) / n) * Math.PI * 2;
      const q = new Quaternion().setFromEuler(new Euler(0, -a, 0)).multiply(new Quaternion().setFromEuler(new Euler(0, 0, -tilt)));
      const e = new Euler().setFromQuaternion(q);
      b.add(petal, color, [Math.cos(a) * out, 0.1 + size * 0.42 * Math.cos(tilt), Math.sin(a) * out], [e.x, e.y, e.z], [size * 0.1, size * 0.5, size * 0.26]);
    }
  };
  ring(9, 1.15, 0.34, 0.8, '#f58fb8', 0);
  ring(8, 0.75, 0.22, 0.78, '#fbb1cf', 0.5);
  ring(6, 0.35, 0.11, 0.66, '#ffd9e8', 0);
  b.add(new CylinderGeometry(0.1, 0.06, 0.16, 10), '#ffd65c', [0, 0.26, 0]);
  return b.done();
}

export function crownShape() {
  const b = new Bake();
  const gold = '#ffc93c';
  b.add(new LatheGeometry([[0.27, 0], [0.31, 0.02], [0.31, 0.12], [0.28, 0.14], [0.26, 0.12]].map(([x, y]) => new Vector2(x, y)), 24), gold);
  const spike = new ConeGeometry(0.085, 0.27, 4);
  const pearl = new SphereGeometry(0.045, 10, 8);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    b.add(spike, i % 2 ? '#ffd65c' : gold, [Math.cos(a) * 0.29, 0.24, Math.sin(a) * 0.29], [0, -a, 0], [0.5, 1, 1]);
    b.add(pearl, i % 2 ? '#ff6b7d' : '#6be3ff', [Math.cos(a) * 0.29, 0.38, Math.sin(a) * 0.29]);
  }
  return b.done();
}

export const tileShape = () => new RoundedBoxGeometry(0.87, 0.2, 0.87, 3, 0.05);

function canvasOf(w, h = w) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')];
}

function textureOf(canvas, { mips = true } = {}) {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = mips;
  return t;
}

/** An old Saigon floor tile, painted in light greys so every tile can be tinted. */
export function tileTexture() {
  const S = 256;
  const [canvas, g] = canvasOf(S);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.strokeStyle = '#d9d4cc';
  g.lineWidth = 5;
  g.strokeRect(-104, -104, 208, 208);
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i * Math.PI) / 2);
    g.fillStyle = '#e4dfd6';
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(34, -20, 40, -58, 0, -88);
    g.bezierCurveTo(-40, -58, -34, -20, 0, 0);
    g.fill();
    g.fillStyle = '#d3ccc0';
    g.beginPath();
    g.moveTo(0, -18);
    g.bezierCurveTo(13, -34, 14, -54, 0, -72);
    g.bezierCurveTo(-14, -54, -13, -34, 0, -18);
    g.fill();
    g.rotate(Math.PI / 4);
    g.fillStyle = '#ddd7cd';
    g.beginPath();
    g.arc(0, -128, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f4f0e9';
    g.beginPath();
    g.arc(0, -128, 17, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  g.fillStyle = '#f6f2ea';
  g.beginPath();
  g.arc(0, 0, 13, 0, Math.PI * 2);
  g.fill();
  return textureOf(canvas);
}

/** One paw print, pointing up in the picture. */
export function pawTexture() {
  const [canvas, g] = canvasOf(128);
  g.fillStyle = '#ffffff';
  const oval = (x, y, rx, ry, rot = 0) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    g.fill();
  };
  oval(64, 82, 27, 22);
  oval(28, 58, 10, 14, -0.45);
  oval(51, 36, 10.5, 15, -0.12);
  oval(77, 36, 10.5, 15, 0.12);
  oval(100, 58, 10, 14, 0.45);
  return textureOf(canvas);
}

export function glowTexture() {
  const [canvas, g] = canvasOf(128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255, 255, 255, 1)');
  r.addColorStop(0.35, 'rgba(255, 255, 255, 0.42)');
  r.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return textureOf(canvas, { mips: false });
}

/** Mark on a square I may go to: a ring with a dot. */
export function markTexture() {
  const [canvas, g] = canvasOf(192);
  g.translate(96, 96);
  g.lineWidth = 27;
  g.strokeStyle = 'rgba(20, 24, 40, 0.5)';
  g.beginPath();
  g.arc(0, 0, 66, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 17;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.fillStyle = 'rgba(20, 24, 40, 0.5)';
  g.beginPath();
  g.arc(0, 0, 36, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(0, 0, 30, 0, Math.PI * 2);
  g.fill();
  return textureOf(canvas);
}

/** The carpet at a goal: checks like a finish line, fading outwards. Repeats along the edge. */
export function goalTexture() {
  const [canvas, g] = canvasOf(128, 64);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = 'rgba(20, 24, 40, 0.34)';
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) g.fillRect(x * 32, y * 32, 32, 32);
  const t = textureOf(canvas);
  t.wrapS = RepeatWrapping;
  return t;
}

/** Evening water: slow ripples, darker around the yard. half: half the width of the yard. */
export function waterMaterial(half) {
  return new ShaderMaterial({
    uniforms: { time: { value: 0 }, reach: { value: half } },
    vertexShader: `
      varying vec2 at;
      void main() {
        at = vec2(position.x, -position.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      uniform float reach;
      varying vec2 at;
      void main() {
        float d = length(max(abs(at) - vec2(reach), 0.0));
        vec3 color = mix(vec3(0.028, 0.15, 0.17), vec3(0.018, 0.055, 0.105), smoothstep(0.0, 12.0, d));
        float a = sin(at.x * 1.25 + sin(at.y * 0.8 + time * 0.31) * 1.6 + time * 0.42);
        float b = sin(at.y * 1.6 + sin(at.x * 0.7 - time * 0.27) * 1.4 - time * 0.3);
        float c = sin((at.x + at.y) * 0.62 + time * 0.2);
        float wave = a * b * 0.7 + c * 0.3;
        color += vec3(0.02, 0.075, 0.085) * smoothstep(0.1, 0.85, wave);
        color += vec3(0.34, 0.42, 0.36) * smoothstep(0.86, 0.985, wave) * 0.42;
        // The lanterns at the corners glow on the water
        vec2 corner = abs(at) - vec2(reach - 0.2);
        color += vec3(0.5, 0.24, 0.06) * exp(-dot(corner, corner) * 0.42) * (0.75 + 0.25 * wave);
        color *= 0.5 + 0.5 * smoothstep(0.0, 0.8, d);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
