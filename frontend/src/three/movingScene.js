import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CLOTH_HALF, DONE, FLYING, HELD, PAIR, clothAt, flowAt, heaveAim, heaveReady, planOf } from '../../shared/movingWorld.js';
import { AnimalFactory, limbColor } from './sumoAnimals.js';
import { Workshop } from './movingFurniture.js';

const PX = 48; // Of the painted floor, for one cell
const WALL_H = 1.1;
const LOW_H = 0.42; // Walls that would hide the floor behind them
const BED_Y = 0.4; // Of the truck
const SMALL = 0.62; // The animals are made for the bigger sumo arena
const MAX_PARTICLES = 160;
const MAX_PIXELS = 1_100_000; // Keeps integrated GPUs at 60 fps on high-DPI screens
const MIN_CELL_PX = 27; // On a phone held upright the camera comes closer and follows me instead of showing everything
const ARC_DOTS = 14;
const INSIDE = new Set(['.', '+', 'W', '#']);
const WAIT = 0;
const WARN = 1;
const RUN = 2;

const UP = new Vector3(0, 1, 0);

const damp = (now, goal, rate, dt) => now + (goal - now) * (1 - Math.exp(-rate * dt));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A way through. One that leads outside gets a green mat with arrows pointing out. */
function paintDoorway(g, map, c, r) {
  const out = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dc, dr]) => map[r + dr]?.[c + dc] !== undefined && !INSIDE.has(map[r + dr][c + dc]));
  g.save();
  g.translate((c + 0.5) * PX, (r + 0.5) * PX);
  g.fillStyle = out ? '#3f9b72' : '#d9b98c';
  g.fillRect(-PX / 2, -PX / 2, PX, PX);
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
  }
  g.restore();
}

function paintGround(plan) {
  const { map, w, h, house } = plan;
  const canvas = document.createElement('canvas');
  canvas.width = w * PX;
  canvas.height = h * PX;
  const g = canvas.getContext('2d');
  const yard = house.ground === 'yard';
  // Always the same speckles for the same cell
  const noise = (c, r, n) => {
    const v = Math.sin(c * 127.1 + r * 311.7 + n * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const x = c * PX;
      const y = r * PX;
      const inside = INSIDE.has(map[r][c]);
      if (inside) {
        g.fillStyle = (c + r) % 2 ? '#f4e6cb' : '#e9d3ae';
        g.fillRect(x, y, PX, PX);
        g.strokeStyle = 'rgba(150, 105, 60, 0.22)';
        g.lineWidth = 2;
        g.strokeRect(x + 1, y + 1, PX - 2, PX - 2);
        if (map[r][c] === '+') paintDoorway(g, map, c, r);
        continue;
      }
      g.fillStyle = yard ? ((c + r) % 2 ? '#a9c98a' : '#a2c382') : (c + r) % 2 ? '#a7a3a0' : '#a09c99';
      g.fillRect(x, y, PX, PX);
      for (let i = 0; i < 5; i++) {
        g.fillStyle = yard ? (i % 2 ? 'rgba(70, 120, 50, 0.35)' : 'rgba(235, 245, 190, 0.4)') : i % 2 ? 'rgba(60, 56, 60, 0.18)' : 'rgba(255, 255, 255, 0.14)';
        const px = x + noise(c, r, i) * (PX - 8);
        const py = y + noise(r, c, i + 9) * (PX - 8);
        g.fillRect(px, py, yard ? 3 : 6, yard ? 8 : 4);
      }
    }
  }
  // Where the things go: hazard stripes around the truck
  const { truck } = plan;
  g.save();
  g.lineWidth = 7;
  g.strokeStyle = '#ffd23f';
  g.setLineDash([18, 12]);
  g.strokeRect(truck.x0 * PX - 9, truck.y0 * PX - 9, (truck.x1 - truck.x0) * PX + 18, (truck.y1 - truck.y0) * PX + 18);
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
    g.ellipse((px - 0.3) * PX, (py - 0.3) * PX, 13, 6, -0.5, 0, 7);
    g.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Everything drawn in the moving game. Knows nothing about networking: feed it the predicted world via update(). */
export class MovingScene {
  constructor(container, { lowPower = false, reducedMotion = false } = {}) {
    this.container = container;
    this.reducedMotion = reducedMotion;
    this.time = 0;
    this.shake = 0;
    this.people = new Map();
    this.things = [];
    this.critters = [];
    this.doors = [];
    this.cloths = [];
    this.markers = [];
    this.v = new Vector3();
    this.w = new Vector3();
    this.windows = [];
    this.truckHop = 0;
    this.dummy = new Object3D();
    this.tint = new Color();
    this.ray = new Raycaster();
    this.floorPlane = new Plane(new Vector3(0, 1, 0), 0);
    this.compiled = false;

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);
    // Phones take the graphics memory away in the background; three.js builds everything again except the state below
    this.onRestored = () => {
      this.compiled = false;
      this.renderer.shadowMap.needsUpdate = true;
    };
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onRestored);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(30, 1, 0.5, 160);
    this.focus = new Vector3();
    this.animals = new AnimalFactory();
    this.shop = new Workshop();

    this.scene.add(new HemisphereLight('#fff6e6', '#8a7a6a', 2.1));
    this.sun = new DirectionalLight('#fff0d0', 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(lowPower ? 1024 : 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this._buildEffects();
  }

  _buildEffects() {
    this.dotGeo = new IcosahedronGeometry(1, 0);
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({ life: 0 }));
    this.nextParticle = 0;
    this.particleMesh = new InstancedMesh(this.dotGeo, new MeshBasicMaterial(), MAX_PARTICLES);
    this.arcMesh = new InstancedMesh(this.dotGeo, new MeshBasicMaterial({ color: '#ffffff' }), ARC_DOTS);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, this.tint.set('#ffffff'));
    }
    for (let i = 0; i < ARC_DOTS; i++) this.arcMesh.setMatrixAt(i, this.dummy.matrix);
    this.particleMesh.frustumCulled = false;
    this.arcMesh.frustumCulled = false;
    this.arcMesh.visible = false;

    this.ringGeo = new RingGeometry(0.4, 0.52, 32);
    this.landing = new Mesh(this.ringGeo, new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false }));
    this.landing.rotation.x = -Math.PI / 2;
    this.landing.visible = false;
    // Over the last few things, so nobody has to search for them
    this.markMat = new MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const mark = new Mesh(this.ringGeo, this.markMat);
      mark.rotation.x = -Math.PI / 2;
      mark.visible = false;
      this.markers.push(mark);
    }
    this.scene.add(this.particleMesh, this.arcMesh, this.landing, ...this.markers);
  }

  // ── A new house ────────────────────────────────────────────────

  /** people: [{ id, avatar, color, me }] */
  openHouse(index, people) {
    this._clearHouse();
    const plan = planOf(index);
    this.plan = plan;
    const { house, w, h } = plan;
    this.house = new Group();
    this.scene.add(this.house);
    this.own = []; // Geometry and materials that belong to this house only
    this.leaving = 0;
    this.truckX = 0;
    this.cheering = false;

    const sky = house.ground === 'yard' ? '#7fb8a4' : '#6f7f96';
    this.scene.background = new Color(sky);
    const around = new Mesh(this._own(new PlaneGeometry(w + 60, h + 60)), this._own(new MeshBasicMaterial({ color: sky })));
    around.rotation.x = -Math.PI / 2;
    around.position.set(w / 2, -0.05, h / 2);
    const floor = new Mesh(this._own(new PlaneGeometry(w, h)), this._own(new MeshLambertMaterial({ map: this._own(paintGround(plan)) })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(w / 2, 0, h / 2);
    floor.receiveShadow = true;
    this.house.add(around, floor);

    this._buildWalls(plan);
    this._buildWindows(plan);
    this._buildWater(plan);
    this._buildDoors(plan);
    this._buildTruck(plan);
    this._buildCloth(plan);
    this._buildCritters(plan);

    this.things = house.things.map((thing, n) => {
      const mesh = this.shop.thing(thing.id);
      this.house.add(mesh);
      return { n, id: thing.id, name: thing.name, heavy: thing.heavy, mesh, y: 0, hop: 0, tumble: 0, swing: 0, fresh: true };
    });
    for (const p of people) {
      const root = new Group();
      const model = this.animals.build(p.avatar, p.color, { hands: false });
      model.rotation.order = 'YXZ';
      model.scale.setScalar(SMALL);
      root.add(model);
      const ring = new Mesh(this._own(new RingGeometry(0.38, p.me ? 0.5 : 0.45, 32)), this._own(new MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.9, depthWrite: false })));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      root.add(ring);
      const stars = new Group();
      for (let i = 0; i < 3; i++) {
        const star = new Mesh(this.dotGeo, this.markMat);
        star.scale.setScalar(0.07);
        star.position.set(Math.cos(i * 2.09) * 0.3, 0, Math.sin(i * 2.09) * 0.3);
        stars.add(star);
      }
      stars.position.y = 0.98;
      stars.visible = false;
      root.add(stars);
      const limb = this._own(new MeshLambertMaterial({ color: limbColor(p.avatar) }));
      const arms = [-1, 1].map((side) => {
        const arm = new Mesh(this.animals.geo.cylinder, limb);
        const hand = new Mesh(this.animals.geo.sphere, limb);
        hand.scale.setScalar(0.1);
        hand.castShadow = true;
        root.add(arm, hand);
        return { side, arm, hand, at: new Vector3(side * 0.36, 0.3, 0.1) };
      });
      this.house.add(root);
      this.people.set(p.id, { root, model, stars, arms, slap: 0, me: p.me, walk: 0, heading: Math.PI, x: 0, z: 0, squash: 0 });
    }

    Object.assign(this.sun.shadow.camera, { left: -w / 2 - 1, right: w / 2 + 1, top: h / 2 + 3, bottom: -h / 2 - 3, near: 2, far: 50 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.target.position.set(w / 2, 0, h / 2);
    this.sun.position.set(w / 2 - 7, 20, h / 2 + 7);
    this.followed = false;
    if (this.width) this._fitCamera();
  }

  _own(resource) {
    this.own.push(resource);
    return resource;
  }

  _buildWalls(plan) {
    const { map, w, h } = plan;
    const hides = (c, r) => r > 0 && !['#', 'W'].includes(map[r - 1][c]);
    this.house.add(
      this._ownMesh((k) => {
        for (let r = 0; r < h; r++) {
          for (let c = 0; c < w; c++) {
            const ch = map[r][c];
            if (ch === '#') {
              const high = hides(c, r) ? LOW_H : WALL_H;
              k.block('#fbeccb', c + 0.5, 0, r + 0.5, 1, high - 0.08, 1).block('#c8643c', c + 0.5, high - 0.1, r + 0.5, 1.04, 0.1, 1.04);
            } else if (ch === 'W') {
              if (plan.glassAt.has(r * w + c)) continue; // A window, see _buildWindows()
              // The railing of a balcony: nobody gets through, things fly over it
              k.block('#fbeccb', c + 0.5, 0, r + 0.5, 1, 0.1, 0.4).box('#7d8794', c + 0.5, LOW_H + 0.02, r + 0.5, 1, 0.07, 0.12);
              for (let i = 0; i < 4; i++) k.block('#7d8794', c + 0.125 + i * 0.25, 0.1, r + 0.5, 0.045, LOW_H - 0.08, 0.045);
            } else if (ch === '+') {
              // A door frame where the doorway ends
              const upright = !['#', 'W'].includes(map[r][c - 1]) && !['#', 'W'].includes(map[r][c + 1]); // No wall beside it
              for (const end of [-1, 1]) {
                const next = upright ? map[r + end]?.[c] : map[r]?.[c + end];
                if (next !== '+') k.box('#7a4a26', c + 0.5 + (upright ? 0 : end * 0.5), 0, r + 0.5 + (upright ? end * 0.5 : 0), 0.18, WALL_H, 0.18, { r: 0.03 });
              }
            }
          }
        }
      })
    );
    // What is cut off for the view still stops a throw: a shade of it stays
    const cells = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (map[r][c] === '#' && hides(c, r)) cells.push([c, r]);
    if (!cells.length) return;
    const ghost = new InstancedMesh(this._own(new BoxGeometry(1, WALL_H - LOW_H, 1)), this._own(new MeshBasicMaterial({ color: '#fff1d6', transparent: true, opacity: 0.13, depthWrite: false })), cells.length);
    cells.forEach(([c, r], i) => {
      this.dummy.position.set(c + 0.5, (WALL_H + LOW_H) / 2, r + 0.5);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      ghost.setMatrixAt(i, this.dummy.matrix);
    });
    this.own.push(ghost);
    this.house.add(ghost);
  }

  /** Every window twice: whole, and what is left of it once somebody has been through. */
  _buildWindows(plan) {
    const { map, glass } = plan;
    const pane = this._own(new MeshLambertMaterial({ color: '#8fd6f5', transparent: true, opacity: 0.5, depthWrite: false }));
    this.windows = glass.map((cells) => {
      const [c0, r0] = cells[0];
      const [c1, r1] = cells.at(-1);
      const along = ['#', 'W', '+'].includes(map[r0][c0 - 1]) || ['#', 'W', '+'].includes(map[r0][c0 + 1]); // The wall runs across the picture
      const x = (c0 + c1 + 1) / 2;
      const z = (r0 + r1 + 1) / 2;
      const long = cells.length;
      const size = (thick, len = long) => (along ? [len, thick] : [thick, len]);
      const spot = (at) => (along ? [x + at, z] : [x, z + at]);
      const slab = (k, color, y, h, thick, at = 0, len = long) => {
        const [px, pz] = spot(at);
        const [w, d] = size(thick, len);
        return k.block(color, px, y, pz, w, h, d);
      };
      const whole = this._ownMesh((k) => {
        slab(k, '#fbeccb', 0, 0.26, 0.6);
        slab(k, '#ffffff', 0.26, 0.06, 0.68);
        slab(k, '#ffffff', 0.86, 0.07, 0.14);
        for (let i = 0; i <= long; i++) slab(k, '#ffffff', 0.3, 0.6, 0.12, clamp(i - long / 2, 0.05 - long / 2, long / 2 - 0.05), 0.08);
      });
      const [w, d] = size(0.05, long - 0.1);
      const sheet = new Mesh(this._own(new BoxGeometry(w, 0.54, d)), pane);
      sheet.position.set(x, 0.59, z);
      sheet.renderOrder = 1;
      whole.add(sheet);
      const gone = this._ownMesh((k) => {
        slab(k, '#ffffff', 0, 0.025, 0.68);
        for (const end of [-1, 1]) {
          slab(k, '#fbeccb', 0, 0.24, 0.5, end * (long / 2 - 0.04), 0.08);
          slab(k, '#ffffff', 0.24, 0.56, 0.12, end * (long / 2 - 0.04), 0.08);
          for (const [y, h] of [[0.34, 0.12], [0.5, 0.09]]) slab(k, '#8fd6f5', y, h, 0.04, end * (long / 2 - 0.12), 0.1);
        }
        for (let i = 0; i < long * 5; i++) {
          const [px, pz] = spot(((i + 0.5) / (long * 5) - 0.5) * (long - 0.2));
          const off = Math.sin(i * 12.9) * 0.45;
          k.box('#8fd6f5', px + (along ? 0 : off), 0.02, pz + (along ? off : 0), 0.1, 0.015, 0.06, { r: 0.004, rot: [0, i * 1.7, 0] });
        }
      });
      gone.visible = false;
      this.house.add(whole, gone);
      return { whole, gone, x, z, long, along };
    });
  }

  _ownMesh(maker) {
    const mesh = this.shop.once(maker);
    this.own.push(mesh.geometry);
    return mesh;
  }

  _buildWater({ map, w, h }) {
    this.wet = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (map[r][c] === '~') this.wet.push([c, r]);
    this.foam = null;
    if (!this.wet.length) return;
    this.waterMat = this._own(new MeshLambertMaterial({ color: '#4d93b8', transparent: true, opacity: 0.72, depthWrite: false }));
    const geo = this._own(new PlaneGeometry(1, 1));
    const sheet = new InstancedMesh(geo, this.waterMat, this.wet.length);
    this.dummy.rotation.set(-Math.PI / 2, 0, 0);
    this.dummy.scale.setScalar(1);
    this.wet.forEach(([c, r], i) => {
      this.dummy.position.set(c + 0.5, 0.11, r + 0.5);
      this.dummy.updateMatrix();
      sheet.setMatrixAt(i, this.dummy.matrix);
    });
    sheet.renderOrder = 1;
    this.foam = new InstancedMesh(geo, this._own(new MeshBasicMaterial({ color: '#e8f8ff', transparent: true, opacity: 0.75, depthWrite: false })), 22);
    this.foam.frustumCulled = false;
    this.foam.renderOrder = 2;
    this.foamAt = Array.from({ length: 22 }, () => this._freshFoam());
    this.own.push(sheet, this.foam);
    this.house.add(sheet, this.foam);
  }

  _freshFoam() {
    const [c, r] = this.wet[Math.floor(Math.random() * this.wet.length)];
    return { x: c + Math.random(), z: r + Math.random(), age: Math.random() * 2, long: 0.2 + Math.random() * 0.3 };
  }

  _buildDoors({ house }) {
    this.doors = (house.doors || []).map(({ cells }) => {
      const [c0, r0] = cells[0];
      const [c1, r1] = cells.at(-1);
      const upright = c0 === c1; // The wall runs away from the camera
      return [0, 1].map((end) => {
        const pivot = new Group();
        pivot.position.set(end ? c1 + (upright ? 0.5 : 1) : c0 + (upright ? 0.5 : 0), 0, end ? r1 + (upright ? 1 : 0.5) : r0 + (upright ? 0 : 0.5));
        const long = cells.length / 2;
        const leaf = this._ownMesh((k) => k.box('#7a4a26', long / 2, 0.02, 0, long - 0.02, 0.92, 0.12).box('#d9965a', long / 2, 0.16, 0.05, long * 0.66, 0.62, 0.05).ball('#ffe08a', long * 0.86, 0.42, 0.07, 0.05));
        pivot.add(leaf);
        this.house.add(pivot);
        // Closed: the leaves meet in the middle. rotation.y turns +x into -z
        const shut = upright ? (end ? Math.PI / 2 : -Math.PI / 2) : end ? Math.PI : 0;
        return { pivot, shut, open: shut + (end ? -1.65 : 1.65), turn: shut + (end ? -1.65 : 1.65) };
      });
    });
  }

  _buildTruck({ truck }) {
    const w = truck.x1 - truck.x0;
    const d = truck.y1 - truck.y0;
    this.truck = new Group();
    this.truck.position.set(truck.x0, 0, truck.y0);
    const bed = w - 1; // The last column is the driver's
    this.truck.add(
      this._ownMesh((k) => {
        for (const z of [0.2, d - 0.2]) for (const x of [0.6, bed - 0.5]) k.tube('#2b2f3a', x, 0.24, z - 0.09, 0.24, 0.18, { rot: [Math.PI / 2, 0, 0] }).tube('#f6c244', x, 0.24, z + 0.1, 0.1, 0.03, { rot: [Math.PI / 2, 0, 0] });
        k.box('#2fa7a0', bed / 2 + 0.05, 0.24, d / 2, bed - 0.05, 0.12, d - 0.1);
        for (let i = 0; i < 6; i++) k.box(i % 2 ? '#e0ab6c' : '#d39a58', bed / 2 + 0.05, BED_Y - 0.06, 0.32 + (i * (d - 0.64)) / 5, bed - 0.12, 0.05, (d - 0.3) / 6.2, { r: 0.01 });
        // Rails: high at the back of the picture, low where the camera looks in
        k.box('#f6c244', bed / 2 + 0.05, BED_Y + 0.28, 0.1, bed, 0.08, 0.08).box('#f6c244', bed / 2 + 0.05, BED_Y + 0.08, d - 0.1, bed, 0.07, 0.08).box('#f6c244', 0.09, BED_Y + 0.08, d / 2, 0.08, 0.07, d - 0.2).box('#f6c244', bed, BED_Y + 0.4, d / 2, 0.08, 0.09, d - 0.2);
        for (const x of [0.12, bed / 3, (bed * 2) / 3, bed]) k.box('#2fa7a0', x, BED_Y - 0.05, 0.1, 0.08, 0.36, 0.08);
        for (const z of [0.12, d / 2, d - 0.12]) k.box('#2fa7a0', bed, BED_Y - 0.05, z, 0.08, 0.5, 0.08);
        // The front half of a motorbike pulls it
        const x = bed + 0.42;
        k.box('#e2574c', x - 0.12, 0.36, d / 2, 0.62, 0.24, 0.34, { r: 0.09 }).box('#2b2f3a', x - 0.2, 0.58, d / 2, 0.4, 0.1, 0.36, { r: 0.05 }).box('#e2574c', x + 0.22, 0.26, d / 2, 0.12, 0.52, 0.4, { rot: [0, 0, 0.25], r: 0.05 });
        k.ring('#2b2f3a', x + 0.3, 0.25, d / 2, 0.19, 0.06, [0, 0, 0]).tube('#2b2f3a', x + 0.14, 0.86, d / 2 - 0.36, 0.03, 0.72, { rot: [Math.PI / 2, 0, 0], sides: 8 }).ball('#ffffd0', x + 0.26, 0.66, d / 2, 0.09);
        k.box('#f6c244', bed + 0.3, 1.24, d / 2, 0.98, 0.07, d - 0.7, { r: 0.03 });
        for (const z of [0.5, d - 0.5]) k.box('#c3ccd6', bed + 0.02, 0.4, z, 0.05, 0.86, 0.05).box('#c3ccd6', bed + 0.7, 0.4, z, 0.05, 0.86, 0.05);
      })
    );
    this.house.add(this.truck);
    this.bed = { bed, d };
  }

  /** Where the thing that came in as number `spot` stands on the truck. */
  _spotOf(spot, heavy) {
    const { truck } = this.plan;
    const { bed, d } = this.bed;
    const layer = Math.floor(spot / 9);
    return {
      x: truck.x0 + 0.55 + (spot % 3) * ((bed - 1) / 2) + (layer ? 0.12 : 0),
      y: BED_Y + layer * 0.45,
      z: truck.y0 + 0.55 + (Math.floor(spot / 3) % 3) * ((d - 1.1) / 2),
      size: heavy ? 0.5 : 0.82,
      turn: ((spot * 7) % 5) * 0.12 - 0.24,
    };
  }

  _buildCloth({ house }) {
    this.cloths = (house.cloth || []).map(([row, from, to]) => {
      this.house.add(this._ownMesh((k) => k.box('#c3ccd6', (from + to + 1) / 2, 1.32, row + 0.5, to + 1 - from, 0.025, 0.025, { r: 0.01 }).box('#7d8794', from + 0.03, 0, row + 0.5, 0.06, 1.36, 0.06).box('#7d8794', to + 0.97, 0, row + 0.5, 0.06, 1.36, 0.06)));
      const washing = this._ownMesh((k) => k.box('#f2a0b5', -0.68, 0.62, 0, 0.6, 0.7, 0.04).box('#ffffff', 0, 0.54, 0, 0.62, 0.78, 0.04).box('#4a86cf', 0.68, 0.66, 0, 0.6, 0.66, 0.04).box('#f6c244', 0, 0.86, 0.02, 0.62, 0.1, 0.03));
      washing.position.z = row + 0.5;
      this.house.add(washing);
      return { mesh: washing, from, to };
    });
  }

  _buildCritters({ house }) {
    this.critters = (house.hazards || []).map((hz) => {
      const danger = this._own(new MeshBasicMaterial({ color: hz.look === 'hose' || hz.look === 'wave' ? '#8fdcff' : '#ff5a4f', transparent: true, opacity: 0, depthWrite: false }));
      const strip = (x0, z0, x1, z1) => {
        const mesh = new Mesh(this._own(new PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0))), danger);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set((x0 + x1) / 2, 0.025, (z0 + z1) / 2);
        this.house.add(mesh);
      };
      if (hz.path && hz.kind !== 'patrol') {
        const half = hz.look === 'bike' ? 0.42 : 0.22;
        const seen = new Set();
        hz.path.slice(1).forEach(([x, z], i) => {
          const [px, pz] = hz.path[i];
          const key = [Math.min(px, x), Math.min(pz, z), Math.max(px, x), Math.max(pz, z)].join();
          if (seen.has(key)) return; // There and back again
          seen.add(key);
          strip(Math.min(px, x) - half, Math.min(pz, z) - half, Math.max(px, x) + half, Math.max(pz, z) + half);
        });
      } else if (hz.rect) strip(hz.rect[0], hz.rect[1], hz.rect[2], hz.rect[3]);
      let model = null;
      if (hz.look !== 'wave') {
        model = this.shop.creature(hz.look);
        if (hz.rect) model.position.set(hz.rect[0] + 0.15, 0, (hz.rect[1] + hz.rect[3]) / 2);
        this.house.add(model);
      }
      return { hz, model, danger, turn: 0, was: WAIT, spray: 0 };
    });
  }

  _clearHouse() {
    if (!this.house) return;
    this.scene.remove(this.house);
    for (const r of this.own) r.dispose?.();
    this.own = [];
    this.house = null;
    this.people.clear();
    this.things = [];
    this.critters = [];
    this.doors = [];
    this.windows = [];
    this.cloths = [];
    for (const p of this.particles) p.life = Math.min(p.life, 0.01);
    this.arcMesh.visible = false;
    this.landing.visible = false;
  }

  // ── Effects ────────────────────────────────────────────────────

  puff(x, y, z, { count = 8, color = '#fff6e0', speed = 2, up = 1.6, size = 0.09 } = {}) {
    this.tint.set(color);
    for (let n = 0; n < count; n++) {
      const i = this.nextParticle;
      this.nextParticle = (i + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      const life = 0.35 + Math.random() * 0.35;
      this.particles[i] = { x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: up * (0.5 + Math.random()), size: size * (0.6 + Math.random() * 0.8), life, max: life };
      this.particleMesh.setColorAt(i, this.tint);
    }
    this.particleMesh.instanceColor.needsUpdate = true;
  }

  /** Somebody's arm shoots out. */
  slap(id) {
    const who = this.people.get(id);
    if (who) who.slap = 1;
  }

  /** What an event of the match looks like. */
  show(evt) {
    const thing = this.things[evt.n];
    const at = thing?.mesh.position;
    if (evt.k === 'break') {
      this.puff(at.x, at.y + 0.2, at.z, { count: 22, color: '#cdeef5', speed: 3.2, up: 3, size: 0.1 });
      this.puff(at.x, at.y + 0.2, at.z, { count: 8, color: '#ff8a7a', speed: 2.2, up: 2.4 });
      if (!this.reducedMotion) this.shake = 0.22;
    } else if (evt.k === 'load') {
      thing.hop = 1;
      this.truckHop = thing.heavy ? 1 : 0.5;
      const { truck } = this.plan;
      this.puff((truck.x0 + truck.x1) / 2, 0.9, truck.y0 + 1.5, { count: 14, color: '#ffe08a', speed: 2.6, up: 3, size: 0.1 });
    } else if (evt.k === 'land' && thing.heavy) {
      this.puff(at.x, 0.08, at.z, { count: 20, speed: 3, up: 1.4, size: 0.13 });
      if (!this.reducedMotion) this.shake = 0.3;
    } else if (evt.k === 'glass') {
      const { x, z, long, along } = this.windows[evt.g];
      for (let i = 0; i < long * 2; i++) {
        const off = (i + 0.5) / 2 - long / 2;
        this.puff(x + (along ? off : 0), 0.6, z + (along ? 0 : off), { count: 9, color: i % 2 ? '#e6f8ff' : '#8fd6f5', speed: 3, up: 2.6, size: 0.08 });
      }
      if (!this.reducedMotion) this.shake = 0.2;
    } else if (evt.k === 'slap') {
      this.slap(evt.id);
    } else if (evt.k === 'slapped' || evt.k === 'flat') {
      const who = this.people.get(evt.to ?? evt.id);
      if (who) {
        who.squash = 1;
        this.puff(who.x, 0.6, who.z, { count: 8, color: '#ffd23f', speed: 2.2, up: 2 });
      }
    } else if (evt.k === 'shoo') {
      const model = this.critters[evt.h]?.model;
      if (model) this.puff(model.position.x, 0.4, model.position.z, { count: 8, speed: 2.2, up: 1.8 });
    } else if (evt.k === 'land' || evt.k === 'wall' || evt.k === 'cloth') {
      this.puff(at.x, at.y + 0.05, at.z, { count: 7, speed: 1.6, up: 1 });
    } else if (evt.k === 'hit') {
      const who = this.people.get(evt.id);
      if (who) {
        who.squash = 1;
        this.puff(who.x, 0.6, who.z, { count: 12, color: '#ffd23f', speed: 2.8, up: 2.4 });
        if (who.me && !this.reducedMotion) this.shake = 0.18;
      }
    }
  }

  /** The house is empty: everybody jumps and the truck drives off. */
  depart() {
    this.cheering = true;
    this.leaving = 0.001;
  }

  // ── Every frame ────────────────────────────────────────────────

  /**
   * view: { world, players: { id: { x, y } }, things: [{ x, y, a, z }] } with positions already smoothed.
   * target: number of the thing my button would take. aim: { points, blocked, x, y, good } or null.
   */
  update(dt, view, { target = -1, aim = null } = {}) {
    if (!this.house || !this.home) return; // No size yet: there is no picture to draw
    this.time += dt;
    const { world } = view;
    this.truckWas = this.truckX;
    if (this.leaving > 0) {
      this.leaving += dt;
      if (this.leaving > 0.7) this.truckX += (this.leaving - 0.7) * 9 * dt;
      if (Math.random() < dt * 25 && this.truckX < 30) this.puff(this.plan.truck.x0 + this.truckX, 0.3, this.plan.truck.y1 - 0.6, { count: 1, color: '#d9d9de', speed: 0.7, up: 0.9, size: 0.16 });
      this.truck.position.x = this.plan.truck.x0 + this.truckX;
    }
    this.truckHop = damp(this.truckHop, 0, 7, dt);
    this.truck.position.y = Math.sin(this.time * 24) * 0.05 * this.truckHop;
    this.windows.forEach(({ whole, gone }, g) => {
      whole.visible = !world.glass[g];
      gone.visible = !whole.visible;
    });
    for (const [id, who] of this.people) this._person(id, who, world, view.players[id], dt);
    for (const thing of this.things) this._thing(thing, world, view.things[thing.n], thing.n === target, dt);
    this._marks(world);
    this.critters.forEach((c, i) => this._critter(c, world.hazards[i], dt));
    this.doors.forEach((leaves, i) => {
      for (const leaf of leaves) {
        leaf.turn = damp(leaf.turn, world.doors[i].shut ? leaf.shut : leaf.open, 16, dt);
        leaf.pivot.rotation.y = leaf.turn;
      }
    });
    for (const { mesh, from, to } of this.cloths) {
      mesh.position.x = from + CLOTH_HALF + clothAt(world.t) * (to + 1 - from - 2 * CLOTH_HALF);
      mesh.rotation.x = Math.sin(this.time * 2.2) * 0.08;
    }
    this._water(world, dt);
    this._aim(aim);
    this._particles(dt);
    this._look(dt, view);
    if (!this.compiled) {
      this.compiled = true;
      this.renderer.compile(this.scene, this.camera);
    }
    this.renderer.render(this.scene, this.camera);
  }

  _person(id, who, world, at, dt) {
    const p = world.players[id];
    who.root.visible = Boolean(p && at);
    if (!p || !at) return;
    const speed = Math.min(6, Math.hypot(at.x - who.x, at.y - who.z) / dt);
    who.x = at.x;
    who.z = at.y;
    who.walk += speed * dt * 3.4;
    const run = Math.min(1, speed / 3.5);
    const goal = Math.PI / 2 - p.face;
    who.heading += Math.atan2(Math.sin(goal - who.heading), Math.cos(goal - who.heading)) * (1 - Math.exp(-14 * dt));
    who.squash = damp(who.squash, 0, 7, dt);
    let hop = Math.abs(Math.sin(who.walk)) * 0.07 * run;
    if (this.cheering) hop = Math.abs(Math.sin(this.time * 6 + who.x)) * 0.4;
    const stunned = p.stun > 0;
    const wet = this.plan.map[Math.floor(at.y)]?.[Math.floor(at.x)] === '~';
    who.root.position.set(at.x, hop - (wet ? 0.08 : 0), at.y);
    const wobble = Math.sin(this.time * 28) * who.squash * 0.2;
    who.model.rotation.set((p.hold >= 0 ? -0.1 : 0.12) * run, who.heading, Math.sin(who.walk) * 0.11 * run + (stunned ? Math.sin(this.time * 9) * 0.22 : 0));
    who.model.scale.set(SMALL * (1 + wobble), SMALL * (1 - wobble), SMALL);
    this._arms(who, p, world, run, dt);
    who.stars.visible = stunned;
    who.stars.rotation.y = this.time * 6;
    if (wet && run > 0.4 && Math.random() < dt * 14) this.puff(at.x, 0.12, at.y, { count: 1, color: '#d6f1ff', speed: 0.9, up: 1.5, size: 0.07 });
  }

  /** Hands hang and swing, hold on to whatever is carried, or shoot out for a slap. */
  _arms(who, p, world, run, dt) {
    who.slap = Math.max(0, who.slap - dt * 4);
    const held = p.hold >= 0 ? world.things[p.hold] : null;
    const fx = Math.sin(who.heading);
    const fz = Math.cos(who.heading);
    for (const { side, arm, hand, at } of who.arms) {
      const step = Math.sin(who.walk + (side > 0 ? 0 : Math.PI)) * 0.14 * run;
      if (this.cheering) this.v.set(side * 0.34, 0.86, 0.05);
      else if (p.stun > 0) this.v.set(side * 0.44, 0.34 + Math.sin(this.time * 14 + side) * 0.08, 0.1);
      else if (held) this.v.set(side * (held.heavy ? 0.24 : 0.23), held.heavy ? 0.36 : 0.46, held.heavy ? 0.42 : 0.36);
      else this.v.set(side * 0.37, 0.28, 0.1 + step);
      at.lerp(this.v, 1 - Math.exp(-20 * dt));
      const punch = side > 0 ? Math.sin(who.slap * Math.PI) : 0;
      const across = at.x - side * punch * 0.3;
      const ahead = at.z + punch * 0.5;
      // From across/ahead to the picture: ahead is where the head looks
      hand.position.set(across * fz + ahead * fx, at.y + punch * 0.18, -across * fx + ahead * fz);
      this.v.set(side * 0.28 * fz, 0.42, -side * 0.28 * fx);
      this.w.copy(hand.position).sub(this.v);
      const long = Math.max(0.01, this.w.length());
      arm.position.copy(this.v).addScaledVector(this.w, 0.5);
      arm.quaternion.setFromUnitVectors(UP, this.w.divideScalar(long));
      arm.scale.set(0.062, long, 0.062);
      hand.scale.setScalar(0.1 * (1 + punch * 0.5));
    }
  }

  _thing(thing, world, at, chosen, dt) {
    const it = world.things[thing.n];
    const { mesh } = thing;
    if (it.state === DONE) {
      const to = this._spotOf(Math.max(0, it.spot), thing.heavy);
      if (thing.fresh) mesh.position.set(to.x, to.y, to.z);
      thing.hop = Math.max(0, thing.hop - dt * 2.4);
      mesh.position.set(damp(mesh.position.x - this.truckWas, to.x, 9, dt) + this.truckX, damp(mesh.position.y, to.y, 9, dt) + Math.sin(thing.hop * Math.PI) * 0.12, damp(mesh.position.z, to.z, 9, dt));
      mesh.scale.setScalar(damp(mesh.scale.x, to.size, 9, dt));
      mesh.rotation.set(0, damp(mesh.rotation.y, to.turn, 9, dt), 0);
      mesh.material = it.broken ? this.shop.cracked : this.shop.material;
      thing.fresh = false;
      return;
    }
    const lift = it.state === HELD ? 0.36 : it.state === PAIR ? 0.2 + Math.abs(Math.sin(this.time * 7)) * 0.03 * Math.min(1, Math.hypot(it.vx, it.vy)) : 0;
    const height = it.state === FLYING ? Math.max(0, at.z) : lift;
    thing.y = thing.fresh || it.state === FLYING ? height : damp(thing.y, height, 16, dt);
    const wet = it.state === 0 && this.plan.map[Math.floor(at.y)]?.[Math.floor(at.x)] === '~';
    mesh.position.set(at.x, thing.y + (wet ? 0.03 + Math.sin(this.time * 3 + thing.n) * 0.03 : 0), at.y);
    mesh.scale.setScalar(1);
    const flies = it.state === FLYING;
    // Small things turn over in the air and come to rest the right way up
    if (flies && !thing.heavy) thing.tumble = (thing.tumble + dt * 7) % (Math.PI * 2);
    else thing.tumble = damp(thing.tumble > Math.PI ? thing.tumble - Math.PI * 2 : thing.tumble, 0, 14, dt);
    const rock = flies && thing.heavy ? 0.22 : 0;
    mesh.rotation.set(thing.tumble + Math.sin(this.time * 11) * rock + (it.broken ? 0.1 : 0), -at.a, Math.cos(this.time * 9) * rock + (it.broken ? 0.08 : 0));
    // One, two, heave: it swings the way it is going to fly
    thing.swing = heaveReady(world, it) ? thing.swing + dt : 0;
    if (thing.swing > 0) {
      const aim = heaveAim(world, it);
      const long = Math.hypot(aim.x - it.x, aim.y - it.y) || 1;
      const s = Math.sin(thing.swing * 11) * 0.17;
      mesh.position.x += ((aim.x - it.x) / long) * s;
      mesh.position.z += ((aim.y - it.y) / long) * s;
      mesh.position.y += Math.abs(s) * 0.7;
    }
    mesh.material = chosen ? this.shop.chosen : it.broken ? this.shop.cracked : this.shop.material;
    thing.fresh = false;
  }

  _marks(world) {
    const left = world.things.filter((it) => it.state !== DONE);
    const lying = left.length <= 3 ? left.filter((it) => it.state === 0) : [];
    this.markers.forEach((mark, i) => {
      mark.visible = i < lying.length;
      if (!mark.visible) return;
      const at = this.things[lying[i].n].mesh.position;
      mark.position.set(at.x, 0.05, at.z);
      mark.scale.setScalar((lying[i].heavy ? 2.1 : 1.1) + Math.sin(this.time * 5) * 0.16);
    });
  }

  _critter(c, st, dt) {
    const { hz, model, danger } = c;
    const on = st.mode === RUN;
    const wanted = hz.kind === 'patrol' ? 0 : st.mode === WARN ? 0.34 + Math.sin(this.time * 14) * 0.16 : on ? 0.14 : 0;
    danger.opacity = damp(danger.opacity, wanted, 18, dt);
    if (hz.look === 'hose') {
      if (on && !this.reducedMotion) {
        for (c.spray += dt * 70; c.spray > 1; c.spray -= 1) {
          const [x0, z0, , z1] = hz.rect;
          const i = this.nextParticle;
          this.puff(x0 + 0.4, 0.45, (z0 + z1) / 2, { count: 1, color: '#bfe9ff', speed: 0, up: 1.6, size: 0.1 });
          Object.assign(this.particles[i], { vx: 5 + Math.random() * 2.5, vz: (Math.random() - 0.5) * 3 });
        }
      }
      return;
    }
    if (!model) return;
    const away = hz.kind === 'runner' && st.mode === WAIT; // Off the picture until the next time
    model.visible = !away;
    c.turn += Math.atan2(Math.sin(Math.PI / 2 - st.h - c.turn), Math.cos(Math.PI / 2 - st.h - c.turn)) * (1 - Math.exp(-12 * dt));
    const moving = on && !(st.rest > 0);
    const bounce = moving ? Math.abs(Math.sin(this.time * (hz.look === 'guard' ? 6 : 14))) * (hz.look === 'bike' ? 0.03 : 0.1) : st.mode === WARN ? Math.abs(Math.sin(this.time * 12)) * 0.12 : 0;
    model.position.set(st.x, bounce, st.y);
    const naps = hz.kind === 'dog' && st.mode === WAIT;
    model.rotation.set(0, c.turn, naps ? 0.9 : 0);
    model.scale.set(1, naps ? 0.85 + Math.sin(this.time * 2) * 0.04 : 1, 1);
    if (moving && hz.look === 'bike' && Math.random() < dt * 30) this.puff(st.x, 0.15, st.y, { count: 1, color: '#d9d9de', speed: 0.6, up: 0.8, size: 0.13 });
  }

  _water(world, dt) {
    if (!this.foam) return;
    const surge = this.critters.some((c, i) => c.hz.look === 'wave' && world.hazards[i].mode === RUN);
    const soon = this.critters.some((c, i) => c.hz.look === 'wave' && world.hazards[i].mode === WARN);
    this.waterMat.color.lerp(this.tint.set(surge ? '#9fdcf2' : soon && Math.sin(this.time * 12) > 0 ? '#79bfe0' : '#4d93b8'), 1 - Math.exp(-9 * dt));
    const d = this.dummy;
    d.rotation.set(-Math.PI / 2, 0, 0);
    this.foamAt.forEach((f, i) => {
      const way = flowAt(this.plan, f.x, f.z);
      f.age += dt;
      if (!way || f.age > 3.4) {
        Object.assign(f, this._freshFoam(), { age: 0 });
        return;
      }
      const v = surge ? 3.4 : 0.5;
      f.x += way[0] * v * dt;
      f.z += way[1] * v * dt;
      const k = Math.sin((Math.min(f.age, 3.4) / 3.4) * Math.PI) * (surge ? 1.5 : 1);
      d.position.set(f.x, 0.125, f.z);
      d.scale.set((way[0] ? f.long : 0.05) * k, (way[0] ? 0.05 : f.long) * k, 1);
      d.updateMatrix();
      this.foam.setMatrixAt(i, d.matrix);
    });
    this.foam.instanceMatrix.needsUpdate = true;
  }

  _aim(aim) {
    this.arcMesh.visible = Boolean(aim);
    this.landing.visible = Boolean(aim) && !aim.blocked;
    if (!aim) return;
    const color = aim.blocked ? '#ff6b5e' : aim.good ? '#7dff9a' : '#ffffff';
    this.arcMesh.material.color.set(color);
    this.landing.material.color.set(color);
    const d = this.dummy;
    d.rotation.set(0, 0, 0);
    for (let i = 0; i < ARC_DOTS; i++) {
      const at = aim.points[i];
      if (at) d.position.set(at[0], Math.max(0.05, at[1]), at[2]);
      d.scale.setScalar(at ? 0.055 : 0);
      d.updateMatrix();
      this.arcMesh.setMatrixAt(i, d.matrix);
    }
    this.arcMesh.instanceMatrix.needsUpdate = true;
    this.landing.position.set(aim.x, 0.06, aim.y);
    this.landing.scale.setScalar(1 + Math.sin(this.time * 9) * 0.08);
  }

  _particles(dt) {
    const d = this.dummy;
    d.rotation.set(0, 0, 0);
    let moved = false;
    this.particles.forEach((p, i) => {
      if (p.life <= 0) return;
      moved = true;
      p.life -= dt;
      p.vy -= 9 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.03, p.y + p.vy * dt);
      p.z += p.vz * dt;
      d.position.set(p.x, p.y, p.z);
      d.scale.setScalar(p.life > 0 ? p.size * (p.life / p.max) : 0);
      d.updateMatrix();
      this.particleMesh.setMatrixAt(i, d.matrix);
    });
    if (moved) this.particleMesh.instanceMatrix.needsUpdate = true;
  }

  // ── Camera ─────────────────────────────────────────────────────

  resize(width, height) {
    if (width < 2 || height < 2) return;
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(this.maxPixelRatio, Math.sqrt(MAX_PIXELS / (width * height))));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.house) this._fitCamera();
  }

  _place(dist, x, z) {
    this.camera.position.set(x, Math.sin(this.tilt) * dist, z + Math.cos(this.tilt) * dist);
    this.camera.lookAt(x, 0, z);
    this.camera.updateMatrixWorld();
  }

  /** As close as possible with the whole house in the picture; closer still if the cells would get too small to play. */
  _fitCamera() {
    const { w, h } = this.plan;
    this.tilt = (this.camera.aspect < 1.3 ? 60 : 55) * (Math.PI / 180);
    const rim = [[0, 0, 0], [w, 0, 0], [0, WALL_H, 0], [w, WALL_H, 0], [0, 0, h], [w, 0, h]];
    const box = (dist, z) => {
      this._place(dist, w / 2, z);
      let maxX = 0;
      let minY = 9;
      let maxY = -9;
      for (const p of rim) {
        this.v.set(...p).project(this.camera);
        maxX = Math.max(maxX, Math.abs(this.v.x));
        minY = Math.min(minY, this.v.y);
        maxY = Math.max(maxY, this.v.y);
      }
      return { maxX, minY, maxY };
    };
    let z = h / 2;
    const centred = (dist) => {
      let b = box(dist, z);
      for (let i = 0; i < 6; i++) {
        z -= (b.maxY + b.minY) * dist * 0.15;
        b = box(dist, z);
      }
      return b;
    };
    let lo = 8;
    let hi = 90;
    for (let i = 0; i < 14; i++) {
      const dist = (lo + hi) / 2;
      const b = centred(dist);
      if (b.maxX <= 0.99 && b.maxY - b.minY <= 1.96) hi = dist;
      else lo = dist;
    }
    centred(hi);
    this.dist = hi;
    this.home = [w / 2, z];
    const cellPx = this.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * hi);
    this.follows = cellPx < MIN_CELL_PX;
    if (this.follows) {
      this.dist = hi * (cellPx / MIN_CELL_PX);
      const tall = Math.tan((this.camera.fov * Math.PI) / 360) * this.dist;
      this.reach = [Math.max(0, w / 2 - tall * this.camera.aspect * 0.92), Math.max(0, h / 2 - (tall / Math.sin(this.tilt)) * 0.86)];
    }
    this.followed = false;
  }

  _look(dt, view) {
    let [x, z] = this.home;
    if (this.follows) {
      const me = [...this.people].find(([, who]) => who.me)?.[0];
      const at = view.players[me] || Object.values(view.players)[0];
      const { w, h } = this.plan;
      if (at) {
        x = clamp(at.x, w / 2 - this.reach[0], w / 2 + this.reach[0]);
        z = clamp(at.y, h / 2 - this.reach[1], h / 2 + this.reach[1]);
      }
    }
    if (this.followed) {
      x = damp(this.focus.x, x, 6, dt);
      z = damp(this.focus.z, z, 6, dt);
    }
    this.followed = true;
    this.focus.set(x, 0, z);
    this._place(this.dist, x, z);
    if (this.shake > 0.004) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = damp(this.shake, 0, 9, dt);
      this.camera.updateMatrixWorld();
    }
  }

  _screen(x, y, z) {
    const v = this.v.set(x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  /** Screen position (CSS px) above somebody's head, or null. */
  headOf(id) {
    const who = this.people.get(id);
    return who?.root.visible ? this._screen(who.x, 1.02, who.z) : null;
  }

  overThing(n) {
    const thing = this.things[n];
    return thing ? this._screen(thing.mesh.position.x, thing.mesh.position.y + (thing.heavy ? 0.9 : 0.75), thing.mesh.position.z) : null;
  }

  truckOnScreen() {
    const { truck } = this.plan;
    return this._screen((truck.x0 + truck.x1) / 2, 0.5, (truck.y0 + truck.y1) / 2);
  }

  /** The point on the ground under a point of the picture, in cells. */
  groundAt(px, py) {
    this.ray.setFromCamera(new Vector2((px / this.width) * 2 - 1, 1 - (py / this.height) * 2), this.camera);
    const hit = this.ray.ray.intersectPlane(this.floorPlane, this.v);
    return hit ? { x: hit.x, y: hit.z } : null;
  }

  dispose() {
    this._clearHouse();
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onRestored);
    this.animals.dispose();
    this.shop.dispose();
    this.dotGeo.dispose();
    this.ringGeo.dispose();
    this.markMat.dispose();
    for (const mesh of [this.particleMesh, this.arcMesh, this.landing]) {
      mesh.material.dispose();
      mesh.dispose?.();
    }
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
