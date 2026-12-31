import {
  BoxGeometry,
  BufferAttribute,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BALL, BEAM, BUMPER_RADIUS } from '../../shared/sumoMaps.js';

/** The look of every arena: sky, water, the hills around it and three tones of tiles. */
export const SUMO_THEMES = {
  ice: { sky: '#143056', sea: '#17508a', hill: '#cfeaff', tones: ['#e8f7ff', '#c9ebfd', '#aedff8'] },
  tilt: { sky: '#3a2352', sea: '#5b2a6e', hill: '#ffcfae', tones: ['#f3eaff', '#dccafb', '#c6abf4'] },
  beam: { sky: '#223b2c', sea: '#1d5a5c', hill: '#7fb069', tones: ['#e6f2b8', '#cfe48e', '#b9d56c'] },
  ring: { sky: '#3d2032', sea: '#4b2a1c', hill: '#f7c6d9', tones: ['#fff0d6', '#ffdfb0', '#ffcf90'] },
  bumper: { sky: '#12302a', sea: '#0f4a45', hill: '#3e8e5a', tones: ['#d6f5e1', '#b2e8c8', '#8fd9b0'] },
  clover: { sky: '#1f4e6b', sea: '#2a7fb0', hill: '#a7d46f', tones: ['#e2f7c4', '#c5eb95', '#a9dc70'] },
  swirl: { sky: '#0b2b44', sea: '#0a5f7a', hill: '#46b5c9', tones: ['#d5fbfb', '#a6eff0', '#7de0e6'] },
  snowball: { sky: '#2b3350', sea: '#3c4a6e', hill: '#ffffff', tones: ['#ffffff', '#e4e9f5', '#ccd4e8'] },
};

export const ITEM_COLORS = { bun: '#ffe3b8', spring: '#a78bfa', bubble: '#7dd3fc', boots: '#c08457', cracker: '#fb7185', patch: '#e0f7ff' };

/** Small things made of shared primitives, each baked into one mesh. Nothing is loaded from a file. */
export class SumoProps {
  constructor() {
    this.material = new MeshLambertMaterial({ vertexColors: true });
    this.made = [this.material];
    this.geo = { ...this._items(), ...this._big() };
    const glass = (color, opacity) => this._keep(new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    this.glass = { bubble: glass('#7dd3fc', 0.32), shield: glass('#fde047', 0.4), lane: glass('#ff5a4f', 0.35), spot: glass('#ff5a4f', 0.7), charge: glass('#ffb020', 0.85), boots: glass('#c08457', 0.9) };
    this.ball = this._keep(new SphereGeometry(1, 20, 14));
    this.ring = this._keep(new RingGeometry(0.78, 1, 32));
    this.star = this._keep(new IcosahedronGeometry(0.11, 0));
    this.starMat = this._keep(new MeshBasicMaterial({ color: '#fde047' }));
    this.snowMat = this._keep(new MeshLambertMaterial({ color: '#ffffff' }));
    this.plane = this._keep(new PlaneGeometry(1, 1));
  }

  _keep(thing) {
    this.made.push(thing);
    return thing;
  }

  /** parts: [geometry, color, [x,y,z], [sx,sy,sz], [rx,ry,rz]] */
  _bake(parts) {
    const color = new Color();
    const list = parts.map(([geo, tone, [x, y, z] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]]) => {
      const mesh = new Mesh(geo);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.set(rx, ry, rz);
      mesh.updateMatrix();
      let one = geo.clone().applyMatrix4(mesh.matrix);
      if (one.index === null) one = one.setIndex([...Array(one.attributes.position.count).keys()]);
      const count = one.attributes.position.count;
      const rgb = new Float32Array(count * 3);
      color.set(tone);
      for (let i = 0; i < count; i++) color.toArray(rgb, i * 3);
      return one.setAttribute('color', new BufferAttribute(rgb, 3));
    });
    const merged = mergeGeometries(list);
    for (const g of [...list, ...parts.map((p) => p[0])]) g.dispose();
    return this._keep(merged);
  }

  _items() {
    const ball = () => new SphereGeometry(1, 16, 12);
    const tube = () => new CylinderGeometry(1, 1, 1, 14);
    const cone = () => new ConeGeometry(1, 1, 10);
    const coil = (y, r) => [new TorusGeometry(r, 0.07, 8, 20), '#a78bfa', [0, y, 0], [1, 1, 1], [Math.PI / 2 + 0.12, 0, 0]];
    const boot = (x) => [
      [tube(), '#9a5b2d', [x, 0.12, -0.08], [0.15, 0.5, 0.15]],
      [ball(), '#9a5b2d', [x, -0.16, 0.08], [0.16, 0.13, 0.28]],
      [cone(), '#e5e7eb', [x, -0.34, 0.2], [0.05, 0.14, 0.05], [Math.PI, 0, 0]],
      [cone(), '#e5e7eb', [x, -0.34, -0.05], [0.05, 0.14, 0.05], [Math.PI, 0, 0]],
    ];
    return {
      bun: this._bake([[ball(), '#fff6e6', [0, 0, 0], [0.5, 0.38, 0.5]], [cone(), '#f3dcb8', [0, 0.38, 0], [0.16, 0.18, 0.16]], [ball(), '#f59e0b', [0, 0.46, 0], [0.07, 0.07, 0.07]]]),
      spring: this._bake([coil(-0.3, 0.3), coil(-0.1, 0.3), coil(0.1, 0.3), coil(0.3, 0.3), [tube(), '#f1f5f9', [0, 0.42, 0], [0.36, 0.08, 0.36]]]),
      bubble: this._bake([[ball(), '#7dd3fc', [0, 0, 0], [0.42, 0.42, 0.42]], [ball(), '#ffffff', [-0.16, 0.2, 0.3], [0.1, 0.1, 0.07]]]),
      boots: this._bake([...boot(-0.2), ...boot(0.2)]),
      cracker: this._bake([[tube(), '#e11d48', [0, 0, 0], [0.22, 0.62, 0.22]], [tube(), '#fde047', [0, 0.2, 0], [0.225, 0.08, 0.225]], [tube(), '#fde047', [0, -0.2, 0], [0.225, 0.08, 0.225]], [tube(), '#e5e7eb', [0.04, 0.42, 0], [0.03, 0.24, 0.03], [0, 0, -0.35]], [ball(), '#fbbf24', [0.09, 0.55, 0], [0.08, 0.08, 0.08]]]),
      patch: this._bake([[new CylinderGeometry(0.48, 0.42, 0.26, 6), '#bfeaff'], [new CylinderGeometry(0.34, 0.34, 0.04, 6), '#ffffff', [0, 0.15, 0]]]),
      crown: this._bake([
        [new CylinderGeometry(0.34, 0.3, 0.2, 10), '#fbbf24'],
        ...[0, 1, 2, 3, 4].map((i) => [cone(), '#fbbf24', [Math.cos((i * Math.PI * 2) / 5) * 0.29, 0.22, Math.sin((i * Math.PI * 2) / 5) * 0.29], [0.1, 0.28, 0.1]]),
        ...[0, 1, 2, 3, 4].map((i) => [ball(), '#fb7185', [Math.cos((i * Math.PI * 2) / 5) * 0.29, 0.38, Math.sin((i * Math.PI * 2) / 5) * 0.29], [0.055, 0.055, 0.055]]),
      ]),
    };
  }

  _big() {
    const ball = () => new SphereGeometry(1, 18, 12);
    const length = BEAM.REACH + BEAM.BACK;
    const dots = [0, 1, 2, 3, 4].map((i) => [ball(), '#ffffff', [Math.cos(i * 1.257) * 0.42, 0.86, Math.sin(i * 1.257) * 0.42], [0.13, 0.07, 0.13]]);
    return {
      // Lies along +x from the pole in the middle; its full length is one unit so a bigger arena can stretch it
      beam: this._bake([
        [new BoxGeometry(1, 0.5, BEAM.HALF * 2), '#a9713c', [0.5 - BEAM.BACK / length, 0, 0]],
        [new BoxGeometry(0.05, 0.54, BEAM.HALF * 2.1), '#e11d48', [0.97 - BEAM.BACK / length, 0, 0]],
        [new BoxGeometry(0.05, 0.54, BEAM.HALF * 2.1), '#f8fafc', [0.92 - BEAM.BACK / length, 0, 0]],
        [new BoxGeometry(0.05, 0.54, BEAM.HALF * 2.1), '#e11d48', [0.87 - BEAM.BACK / length, 0, 0]],
      ]),
      pole: this._bake([[new CylinderGeometry(0.42, 0.5, 1, 12), '#6b4423'], [ball(), '#fbbf24', [0, 0.62, 0], [0.32, 0.26, 0.32]]]),
      mushroom: this._bake([[new CylinderGeometry(0.28, 0.36, 0.6, 12), '#fff3e2', [0, 0.3, 0]], [ball(), '#ef4444', [0, 0.58, 0], [BUMPER_RADIUS * 1.12, 0.4, BUMPER_RADIUS * 1.12]], ...dots]),
      buoy: this._bake([[new TorusGeometry(0.72, 0.24, 10, 24), '#fb7a3c', [0, 0, 0], [1, 1, 1], [Math.PI / 2, 0, 0]], ...[0, 1, 2, 3].map((i) => [new TorusGeometry(0.72, 0.255, 8, 5, 0.42), '#ffffff', [0, 0, 0], [1, 1, 1], [Math.PI / 2, 0, i * 1.571]])]),
    };
  }

  mesh(kind) {
    const mesh = new Mesh(this.geo[kind], this.material);
    mesh.castShadow = true;
    return mesh;
  }

  glow(kind, geo = this.ball) {
    return new Mesh(geo, this.glass[kind]);
  }

  stars() {
    const group = new Group();
    for (let i = 0; i < 3; i++) {
      const star = new Mesh(this.star, this.starMat);
      star.position.set(Math.cos(i * 2.094) * 0.5, 0, Math.sin(i * 2.094) * 0.5);
      group.add(star);
    }
    return group;
  }

  snow(radius) {
    const mesh = new Mesh(this.ball, this.snowMat);
    mesh.scale.setScalar(radius);
    mesh.castShadow = true;
    return mesh;
  }

  /** The strip a rolling snowball will take. */
  lane() {
    const mesh = new Mesh(this.plane, this.glass.lane);
    mesh.scale.set(BALL.START * 2, BALL.RADIUS * 2, 1);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }

  dispose() {
    for (const thing of this.made) thing.dispose();
  }
}
