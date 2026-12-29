import {
  BoxGeometry,
  BufferAttribute,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const INK = '#1b1f2e';

/**
 * Builds the lobby avatars as round low-poly wrestlers out of shared primitives (no model files).
 * Models stand on y = 0 and face +z. Every animal is baked into a single vertex-colored mesh, so it
 * costs one draw call instead of ~25.
 */
export class AnimalFactory {
  constructor() {
    this.geo = {
      sphere: new SphereGeometry(1, 18, 12),
      cone: new ConeGeometry(1, 1, 16),
      cylinder: new CylinderGeometry(1, 1, 1, 12),
      box: new BoxGeometry(1, 1, 1),
      belt: new TorusGeometry(0.56, 0.085, 8, 28),
    };
    this.material = new MeshLambertMaterial({ vertexColors: true });
    this.baked = new Map(); // avatar + belt color -> merged geometry
  }

  bake(group) {
    const color = new Color();
    const parts = group.children.map((mesh) => {
      mesh.updateMatrix();
      const geo = mesh.geometry.clone().applyMatrix4(mesh.matrix);
      const count = geo.attributes.position.count;
      const rgb = new Float32Array(count * 3);
      color.set(mesh.userData.color);
      for (let i = 0; i < count; i++) color.toArray(rgb, i * 3);
      return geo.setAttribute('color', new BufferAttribute(rgb, 3));
    });
    const merged = mergeGeometries(parts);
    for (const geo of parts) geo.dispose();
    return merged;
  }

  part(group, geo, color, [x, y, z], [sx, sy, sz], [rx, ry, rz] = [0, 0, 0]) {
    const mesh = new Mesh(this.geo[geo]);
    mesh.userData.color = color;
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(rx, ry, rz);
    group.add(mesh);
  }

  // Mirror a part across the x axis (ears, hands, feet...)
  pair(group, geo, color, [x, y, z], scale, [rx, ry, rz] = [0, 0, 0]) {
    this.part(group, geo, color, [-x, y, z], scale, [rx, -ry, -rz]);
    this.part(group, geo, color, [x, y, z], scale, [rx, ry, rz]);
  }

  /** hands: false for whoever draws arms that move, in the color of limbColor(). */
  build(avatarId, beltColor, { hands = true } = {}) {
    const key = `${avatarId}|${beltColor}|${hands}`;
    if (!this.baked.has(key)) this.baked.set(key, this.bake(this.assemble(avatarId, beltColor, hands)));
    const mesh = new Mesh(this.baked.get(key), this.material);
    mesh.castShadow = true;
    return mesh;
  }

  assemble(avatarId, beltColor, hands = true) {
    const g = new Group();
    const spec = ANIMALS[avatarId] || ANIMALS.fox;
    const limb = spec.limb || spec.body;

    this.part(g, 'sphere', spec.body, [0, 0.58, 0], [0.6, 0.58, 0.58]);
    this.part(g, 'sphere', spec.belly, [0, 0.47, 0.29], [0.37, 0.39, 0.34]);
    this.pair(g, 'sphere', limb, [0.25, 0.09, 0.12], [0.19, 0.11, 0.26]);
    if (hands) this.pair(g, 'sphere', limb, [0.6, 0.5, 0.2], [0.15, 0.17, 0.16]);

    this.part(g, 'belt', beltColor, [0, 0.33, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
    this.part(g, 'box', beltColor, [0, 0.22, 0.58], [0.24, 0.26, 0.07], [0.12, 0, 0]);

    spec.features(this, g);
    if (!spec.ownEyes) this.eyes(g);
    return g;
  }

  eyes(g, { x = 0.2, y = 0.78, z = 0.5, r = 0.085 } = {}) {
    this.pair(g, 'sphere', INK, [x, y, z], [r, r * 1.15, r * 0.7]);
    const s = r * 0.36;
    for (const side of [-1, 1]) {
      this.part(g, 'sphere', '#ffffff', [side * x + 0.03, y + 0.035, z + r * 0.62], [s, s, s * 0.6]);
    }
  }

  dispose() {
    for (const geo of Object.values(this.geo)) geo.dispose();
    for (const geo of this.baked.values()) geo.dispose();
    this.baked.clear();
    this.material.dispose();
  }
}

export const limbColor = (avatarId) => {
  const spec = ANIMALS[avatarId] || ANIMALS.fox;
  return spec.limb || spec.body;
};

const ANIMALS = {
  fox: {
    body: '#f97316',
    belly: '#fff3e2',
    limb: '#7c2d12',
    features(f, g) {
      f.pair(g, 'cone', '#f97316', [0.32, 1.16, 0], [0.18, 0.4, 0.12], [0, 0, -0.22]);
      f.pair(g, 'cone', '#7c2d12', [0.36, 1.31, 0], [0.085, 0.16, 0.07], [0, 0, -0.22]);
      f.part(g, 'cone', '#fff3e2', [0, 0.64, 0.64], [0.17, 0.3, 0.14], [Math.PI / 2, 0, 0]);
      f.part(g, 'sphere', INK, [0, 0.65, 0.79], [0.06, 0.05, 0.05]);
      f.part(g, 'sphere', '#f97316', [0, 0.5, -0.72], [0.2, 0.2, 0.34], [0.5, 0, 0]);
      f.part(g, 'sphere', '#fff3e2', [0, 0.65, -0.97], [0.14, 0.14, 0.17], [0.5, 0, 0]);
    },
  },
  cat: {
    body: '#fbbf24',
    belly: '#fff8e1',
    features(f, g) {
      f.pair(g, 'cone', '#fbbf24', [0.33, 1.12, 0], [0.19, 0.32, 0.12], [0, 0, -0.3]);
      f.pair(g, 'cone', '#fda4af', [0.33, 1.1, 0.06], [0.1, 0.2, 0.08], [0, 0, -0.3]);
      f.part(g, 'sphere', '#fb7185', [0, 0.66, 0.6], [0.055, 0.04, 0.04]);
      for (const y of [0.61, 0.67]) {
        f.pair(g, 'cylinder', '#92400e', [0.36, y, 0.5], [0.009, 0.28, 0.009], [0, 0.5, Math.PI / 2]);
      }
      for (const z of [-0.12, -0.3]) {
        f.part(g, 'sphere', '#d97706', [0, 0.84 + z * 0.12, z], [0.4, 0.33, 0.06], [0.3, 0, 0]);
      }
      f.part(g, 'cylinder', '#d97706', [0, 0.72, -0.72], [0.06, 0.6, 0.06], [-0.5, 0, 0]);
    },
  },
  panda: {
    body: '#f8fafc',
    belly: '#ffffff',
    limb: '#1e293b',
    features(f, g) {
      f.pair(g, 'sphere', '#1e293b', [0.38, 1.05, 0], [0.18, 0.18, 0.12]);
      f.pair(g, 'sphere', '#1e293b', [0.21, 0.76, 0.46], [0.14, 0.17, 0.09], [0, 0.3, 0.35]);
      f.part(g, 'sphere', INK, [0, 0.62, 0.6], [0.07, 0.05, 0.05]);
      f.pair(g, 'sphere', '#ffffff', [0.2, 0.78, 0.54], [0.055, 0.06, 0.03]);
      f.pair(g, 'sphere', INK, [0.195, 0.775, 0.565], [0.032, 0.036, 0.02]);
    },
    ownEyes: true,
  },
  frog: {
    body: '#22c55e',
    belly: '#dcfce7',
    features(f, g) {
      f.pair(g, 'sphere', '#22c55e', [0.27, 1.08, 0.16], [0.19, 0.19, 0.18]);
      f.pair(g, 'sphere', '#ffffff', [0.27, 1.1, 0.27], [0.13, 0.13, 0.1]);
      f.pair(g, 'sphere', INK, [0.26, 1.1, 0.36], [0.065, 0.08, 0.04]);
      f.part(g, 'box', '#14532d', [0, 0.68, 0.56], [0.34, 0.022, 0.05]);
      f.pair(g, 'sphere', '#fda4af', [0.35, 0.68, 0.44], [0.08, 0.05, 0.05]);
    },
    ownEyes: true,
  },
  octopus: {
    body: '#ec4899',
    belly: '#f9a8d4',
    features(f, g) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        f.part(g, 'sphere', '#db2777', [Math.sin(a) * 0.56, 0.1, Math.cos(a) * 0.56], [0.15, 0.12, 0.22], [0, a, 0]);
      }
      f.part(g, 'sphere', '#ec4899', [0, 0.98, -0.08], [0.44, 0.34, 0.44]);
      f.part(g, 'sphere', '#9d174d', [0, 0.6, 0.6], [0.07, 0.07, 0.04]);
    },
  },
  unicorn: {
    body: '#f5f0ff',
    belly: '#ffffff',
    limb: '#c4b5fd',
    features(f, g) {
      f.part(g, 'cone', '#fbbf24', [0, 1.3, 0.24], [0.09, 0.46, 0.09], [0.28, 0, 0]);
      f.pair(g, 'cone', '#f5f0ff', [0.34, 1.13, 0], [0.11, 0.26, 0.08], [0, 0, -0.3]);
      const mane = ['#a855f7', '#ec4899', '#38bdf8', '#a855f7'];
      mane.forEach((c, i) => {
        f.part(g, 'sphere', c, [0, 1.13 - i * 0.19, -0.2 - i * 0.14], [0.13, 0.17, 0.17]);
      });
      f.part(g, 'sphere', '#ec4899', [0, 0.42, -0.72], [0.12, 0.26, 0.16], [0.6, 0, 0]);
      f.pair(g, 'sphere', '#f9a8d4', [0.34, 0.64, 0.45], [0.08, 0.05, 0.05]);
    },
  },
  dragon: {
    body: '#ef4444',
    belly: '#fde68a',
    limb: '#b91c1c',
    features(f, g) {
      f.pair(g, 'cone', '#fde68a', [0.26, 1.2, -0.04], [0.08, 0.34, 0.08], [-0.25, 0, -0.25]);
      for (let i = 0; i < 4; i++) {
        const a = 0.15 + i * 0.42;
        f.part(g, 'cone', '#fbbf24', [0, 0.58 + Math.cos(a) * 0.62, -Math.sin(a) * 0.62], [0.09, 0.22, 0.12], [-a, 0, 0]);
      }
      f.pair(g, 'cone', '#f97316', [0.66, 0.86, -0.3], [0.24, 0.5, 0.05], [0, 0.5, -1.0]);
      f.part(g, 'sphere', '#f87171', [0, 0.64, 0.54], [0.22, 0.14, 0.14]);
      f.pair(g, 'sphere', '#7f1d1d', [0.08, 0.68, 0.67], [0.03, 0.03, 0.02]);
      f.part(g, 'cone', '#ef4444', [0, 0.28, -0.72], [0.17, 0.6, 0.17], [-Math.PI / 2, 0, 0]);
    },
  },
  alien: {
    body: '#2dd4bf',
    belly: '#99f6e4',
    features(f, g) {
      f.pair(g, 'cylinder', '#0f766e', [0.2, 1.23, 0], [0.025, 0.32, 0.025], [0, 0, -0.3]);
      f.pair(g, 'sphere', '#a3e635', [0.26, 1.42, 0], [0.085, 0.085, 0.085]);
      f.pair(g, 'sphere', INK, [0.22, 0.76, 0.46], [0.15, 0.2, 0.1], [0, 0.35, 0.4]);
      f.pair(g, 'sphere', '#ffffff', [0.24, 0.84, 0.55], [0.035, 0.045, 0.02]);
      f.part(g, 'box', '#0f766e', [0, 0.54, 0.61], [0.13, 0.022, 0.03]);
    },
    ownEyes: true,
  },
  duck: {
    body: '#fde047',
    belly: '#fef9c3',
    limb: '#f97316',
    features(f, g) {
      f.part(g, 'sphere', '#f97316', [0, 0.63, 0.62], [0.21, 0.06, 0.2]);
      f.part(g, 'sphere', '#ea580c', [0, 0.57, 0.6], [0.16, 0.04, 0.15]);
      f.pair(g, 'sphere', '#facc15', [0.6, 0.62, -0.08], [0.09, 0.24, 0.32], [0.3, 0, 0]);
      f.part(g, 'cone', '#fde047', [0, 1.24, -0.02], [0.08, 0.26, 0.08], [-0.35, 0, 0]);
      f.part(g, 'cone', '#facc15', [0, 0.62, -0.68], [0.2, 0.36, 0.12], [-0.9, 0, 0]);
    },
  },
  owl: {
    body: '#92400e',
    belly: '#f3dcb8',
    limb: '#78350f',
    features(f, g) {
      f.pair(g, 'cone', '#78350f', [0.32, 1.17, 0.04], [0.13, 0.32, 0.1], [0, 0, -0.35]);
      f.pair(g, 'sphere', '#fef3c7', [0.2, 0.8, 0.45], [0.19, 0.2, 0.1], [0, 0.35, 0]);
      f.pair(g, 'sphere', INK, [0.2, 0.8, 0.54], [0.09, 0.1, 0.05]);
      f.pair(g, 'sphere', '#ffffff', [0.23, 0.84, 0.58], [0.032, 0.036, 0.02]);
      f.part(g, 'cone', '#f59e0b', [0, 0.66, 0.6], [0.07, 0.18, 0.08], [Math.PI, 0, 0]);
      f.pair(g, 'sphere', '#78350f', [0.6, 0.6, -0.08], [0.09, 0.3, 0.3], [0.25, 0, 0]);
    },
    ownEyes: true,
  },
  dog: {
    body: '#e9c08a',
    belly: '#fff6e6',
    limb: '#c98f52',
    features(f, g) {
      f.pair(g, 'sphere', '#7c4a24', [0.5, 0.92, 0.05], [0.11, 0.28, 0.17], [0, 0, 0.3]);
      f.part(g, 'sphere', '#fff6e6', [0, 0.62, 0.56], [0.2, 0.15, 0.16]);
      f.part(g, 'sphere', INK, [0, 0.69, 0.71], [0.075, 0.055, 0.05]);
      f.part(g, 'sphere', '#fb7185', [0, 0.51, 0.68], [0.06, 0.08, 0.03]);
      f.part(g, 'sphere', '#7c4a24', [0, 0.74, -0.68], [0.09, 0.26, 0.1], [-0.5, 0, 0]);
    },
  },
  bee: {
    body: '#facc15',
    belly: '#fef9c3',
    limb: '#3a2b18',
    features(f, g) {
      for (const [y, r] of [[0.98, 0.45], [0.62, 0.605]]) f.part(g, 'cylinder', '#3a2b18', [0, y, -0.04], [r, 0.09, r * 0.95]);
      f.pair(g, 'cylinder', '#3a2b18', [0.18, 1.24, 0.06], [0.022, 0.28, 0.022], [0, 0, -0.35]);
      f.pair(g, 'sphere', '#3a2b18', [0.24, 1.39, 0.06], [0.065, 0.065, 0.065]);
      f.pair(g, 'sphere', '#dbeafe', [0.42, 0.98, -0.42], [0.34, 0.22, 0.04], [0, 0.5, 0.5]);
      f.part(g, 'cone', '#3a2b18', [0, 0.42, -0.68], [0.07, 0.24, 0.07], [-Math.PI / 2, 0, 0]);
      f.part(g, 'box', '#7c2d12', [0, 0.65, 0.6], [0.14, 0.022, 0.03]);
    },
  },
};
