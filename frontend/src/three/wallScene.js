// The picture of Cờ Chặn Tường. Knows nothing about turns or the network: it is told what stands where and animates
// the difference. World: one square = 1, x to the right, z towards player side 0, y up; the middle of the board is 0.
import {
  AdditiveBlending, BoxGeometry, CircleGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, InstancedMesh,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry,
  Raycaster, Scene, Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fenceAt, isGoal } from '../../shared/wallRules.js';
import { AnimalFactory } from './sumoAnimals.js';
import {
  crownShape, fenceShapes, flameShape, glowTexture, goalTexture, lanternShape, lotusShape, markTexture, padShape, pawTexture, tileShape, tileTexture, waterMaterial,
} from './wallArt.js';

const TOP = 0.1; // Surface of the tiles
const PAWN = 0.6; // Size of an animal against the ones in Sumo
const FOV = 26;
const MAX_PIXELS = 1_500_000;
const PARTICLES = 170;
const PAWS = 90;
const FLIES = 26;
const TONES = ['#f3e4c8', '#ecd9b8', '#f7ebd5', '#e6d0ab'];
const DARK_TONES = ['#d98f6a', '#d18560', '#df9a77', '#cb7e5b'];
const FACING = [Math.PI, Math.PI / 2, 0, -Math.PI / 2]; // Turn of an animal that looks from its edge across the board

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const damp = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
const nearAngle = (from, to) => from + ((((to - from) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

export class WallScene {
  constructor(canvas, { lowPower = false, reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.calm = reducedMotion;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.75 : 2);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene = new Scene();
    this.scene.background = new Color('#071320');
    this.camera = new PerspectiveCamera(FOV, 1, 1, 120);
    this.pose = null; // { az, pitch, far, shift } as drawn; this.aim is where it goes
    this.aim = { az: 0, pitch: 1.05, far: 24, shift: 0 };
    this.time = 0;
    this.shake = 0;
    this.awake = 0; // Seconds of full frame rate left
    this.tweens = [];
    this.pawns = new Map();
    this.fences = new Map();
    this.kept = []; // To dispose at the end
    this.yard = null;
    this.dummy = new Object3D();
    this.tint = new Color();
    this.ray = new Raycaster();
    this.floor = new Plane(new Vector3(0, 1, 0), -TOP);
    this.side = 0;
    this.top = false;
    this.size = 9;
    this.box = { w: 300, h: 300, left: 0, top: 0, right: 0, bottom: 0 };

    this.animals = new AnimalFactory();
    this.shapes = this._keep({ ...fenceShapes(), tile: tileShape(), pad: padShape(), lotus: lotusShape(), lantern: lanternShape(), flame: flameShape(), crown: crownShape() });
    this.textures = this._keep({ tile: tileTexture(), paw: pawTexture(), glow: glowTexture(), mark: markTexture(), goal: goalTexture() });
    this.bamboo = this._keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }));
    this.painted = this._keep(new MeshLambertMaterial({ vertexColors: true }));
    this.cloths = new Map(); // Colour -> material

    this._lights();
    this._marks();
    this._ghost();
    this._sparks();
    this._flies();

    this.onRestored = () => this.wake(1);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.stopped = false;
    this.last = performance.now();
    this.drawn = 0;
    this.loop = (now) => {
      if (this.stopped) return;
      this.raf = requestAnimationFrame(this.loop);
      // Water and lanterns are fine with half the frames; a phone stays cool while somebody is thinking
      const slow = this.awake <= 0;
      if (slow && now - this.drawn < (this.calm ? 400 : this.weak ? 140 : 31)) return;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this._weigh(slow ? 0 : now - this.last);
      this.last = now;
      this.drawn = now;
      this._step(dt);
      if (this.cold) {
        this.cold = false;
        const { visible } = this.ghost;
        this.ghost.visible = true;
        this.renderer.compile(this.scene, this.camera);
        this.ghost.visible = visible;
      }
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Without a real graphics card every picture blocks the page: then smaller ones, and few while nothing moves. */
  _weigh(ms) {
    if (!ms || ms > 400 || this.weak) return;
    this.load = (this.load ?? 16) * 0.94 + ms * 0.06;
    if (this.load < 48) return;
    this.weak = true;
    this.maxRatio = Math.min(this.maxRatio, 1);
    const { w, h, left, top, right, bottom } = this.box;
    this.resize(w, h, { left, top, right, bottom });
  }

  _keep(thing) {
    if (thing.dispose) this.kept.push(thing);
    else this.kept.push(...Object.values(thing));
    return thing;
  }

  wake(seconds = 0.6) {
    this.awake = Math.max(this.awake, seconds);
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ── Things that are always there ──────────────────────────────

  _lights() {
    this.scene.add(new HemisphereLight('#cfe4ff', '#5b4a63', 1.75));
    const sun = new DirectionalLight('#ffe0b0', 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(2048);
    Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 2, far: 34 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.022;
    this.sun = sun;
    this.scene.add(sun, sun.target);
  }

  _marks() {
    const flat = this._keep(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    this.flat = flat;
    this.markMat = this._keep(new MeshBasicMaterial({ map: this.textures.mark, transparent: true, depthWrite: false }));
    this.marks = Array.from({ length: 12 }, () => {
      const m = new Mesh(flat, this.markMat);
      m.visible = false;
      m.renderOrder = 3;
      this.scene.add(m);
      return m;
    });
    this.marked = [];
    this.hot = -1;

    this.paws = new InstancedMesh(flat, this._keep(new MeshBasicMaterial({ map: this.textures.paw, transparent: true, depthWrite: false, opacity: 0.85 })), PAWS);
    this.paws.frustumCulled = false;
    this.paws.renderOrder = 2;
    this.paws.count = 0;
    for (let i = 0; i < PAWS; i++) this.paws.setColorAt(i, this.tint.set('#ffffff'));
    this.scene.add(this.paws);
    this.ways = [];

    this.halo = new Mesh(flat, this._keep(new MeshBasicMaterial({ map: this.textures.glow, transparent: true, depthWrite: false, blending: AdditiveBlending })));
    this.halo.renderOrder = 1;
    this.halo.visible = false;
    this.scene.add(this.halo);
    this.active = null;
  }

  _ghost() {
    this.ghostMat = this._keep(new MeshLambertMaterial({ color: '#7dffb0', emissive: '#1c8f4e', transparent: true, opacity: 0.78 }));
    this.ghost = new Group();
    this.ghost.add(new Mesh(this.shapes.bamboo, this.ghostMat), new Mesh(this.shapes.cloth, this.ghostMat));
    const beam = new Mesh(this.flat, this._keep(new MeshBasicMaterial({ map: this.textures.glow, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.8 })));
    beam.scale.set(2.7, 1, 1.1);
    beam.position.y = 0.02;
    this.ghostBeam = beam;
    this.ghost.add(beam);
    this.ghost.visible = false;
    this.ghostTo = null;
    this.scene.add(this.ghost);
  }

  _sparks() {
    this.bits = Array.from({ length: PARTICLES }, () => ({ life: 0 }));
    this.nextBit = 0;
    this.bitMesh = new InstancedMesh(this._keep(new BoxGeometry(1, 1, 1)), this._keep(new MeshLambertMaterial({ emissive: '#ffffff', emissiveIntensity: 0.12 })), PARTICLES);
    this.bitMesh.frustumCulled = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < PARTICLES; i++) {
      this.bitMesh.setMatrixAt(i, this.dummy.matrix);
      this.bitMesh.setColorAt(i, this.tint);
    }
    this.scene.add(this.bitMesh);
  }

  _flies() {
    if (this.calm) return;
    const material = this._keep(new SpriteMaterial({ map: this.textures.glow, color: '#ffe48a', transparent: true, depthWrite: false, blending: AdditiveBlending }));
    this.flies = Array.from({ length: FLIES }, (_, i) => {
      const s = new Sprite(material);
      const a = i * 2.4;
      const r = 5.6 + (i % 7) * 0.8;
      Object.assign(s.userData, { a, r, y: 0.5 + (i % 5) * 0.35, w: 0.12 + (i % 4) * 0.05, p: i * 1.7 });
      this.scene.add(s);
      return s;
    });
  }

  // ── The yard ──────────────────────────────────────────────────

  /** view: a match; colors: { id: css colour }. Builds floor, goals and pawns anew. avatars: { id: kind }. */
  setMatch(view, { colors, avatars, side = 0 }) {
    this._clearMatch();
    const { size, mode } = view.settings;
    this.size = size;
    this.mid = (size - 1) / 2;
    this.colors = colors;
    this.avatars = avatars;
    this.side = side;
    this.view = view;
    const yard = new Group();
    const own = []; // Belongs to this yard only
    const keep = (x) => {
      own.push(x);
      return x;
    };
    const half = size / 2 + 0.62;
    yard.userData = { own, half };

    const water = new Mesh(keep(new CircleGeometry(60, 40)), keep(waterMaterial(half)));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.75;
    yard.add(water);
    this.water = water;

    const stone = (w, h, color, y, round = 0.12) => {
      const m = new Mesh(keep(new RoundedBoxGeometry(w, h, w, 3, round)), keep(new MeshStandardMaterial({ color, roughness: 0.85 })));
      m.position.y = y;
      m.receiveShadow = true;
      yard.add(m);
      return m;
    };
    stone(half * 2 + 0.5, 0.5, '#6d6a78', -0.6);
    stone(half * 2, 0.55, '#93624a', -0.36);
    stone(size + 0.12, 0.3, '#54382f', -0.13, 0.04);

    const tiles = new InstancedMesh(this.shapes.tile, keep(new MeshStandardMaterial({ map: this.textures.tile, roughness: 0.55 })), size * size);
    tiles.receiveShadow = true;
    for (let cell = 0; cell < size * size; cell++) {
      const { x, z } = this._at(cell);
      this.dummy.position.set(x, 0, z);
      this.dummy.rotation.set(0, ((cell * 7) % 4) * (Math.PI / 2), 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      tiles.setMatrixAt(cell, this.dummy.matrix);
      const r = Math.floor(cell / size);
      const c = cell % size;
      this.tint.set((r + c) % 2 ? DARK_TONES[(r * 3 + c) % 4] : TONES[(r + c * 3) % 4]);
      tiles.setColorAt(cell, this.tint);
    }
    yard.add(tiles);
    this.tiles = tiles;

    // Goals: a carpet in the colour of whoever has to get there
    const people = view.order;
    if (mode === 'crown') {
      const gold = new Mesh(this.flat, keep(new MeshBasicMaterial({ map: this.textures.glow, color: '#ffc93c', transparent: true, depthWrite: false, opacity: 0.95 })));
      gold.scale.set(1.5, 1, 1.5);
      gold.position.y = TOP + 0.012;
      yard.add(gold);
      tiles.setColorAt((size * size - 1) / 2, this.tint.set('#ffd65c'));
      const crown = new Mesh(this.shapes.crown, keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.25, emissive: '#7a4a00', emissiveIntensity: 0.5 })));
      crown.castShadow = true;
      crown.scale.setScalar(1.25);
      yard.add(crown);
      this.crown = crown;
    } else {
      this.crown = null;
      for (const id of people) {
        const to = (view.sides[id] + 2) % 4; // The edge across
        const map = keep(this.textures.goal.clone());
        map.repeat.set(size / 2, 1);
        const carpet = new Mesh(keep(new PlaneGeometry(size - 0.1, 0.44).rotateX(-Math.PI / 2)), keep(new MeshStandardMaterial({ map, color: colors[id], roughness: 0.8, emissive: colors[id], emissiveIntensity: 0.22 })));
        carpet.receiveShadow = true;
        this._onEdge(carpet, to, size / 2 + 0.32);
        carpet.position.y = -0.075;
        carpet.userData.goalOf = id;
        yard.add(carpet);
      }
    }

    const lanternMat = this.painted;
    const flameMat = keep(new MeshBasicMaterial({ color: '#ffcf7a' }));
    const glowMat = keep(new SpriteMaterial({ map: this.textures.glow, color: '#ff9d3c', transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.75 }));
    this.glows = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lamp = new Group();
      const body = new Mesh(this.shapes.lantern, lanternMat);
      body.castShadow = true;
      const glow = new Sprite(glowMat);
      glow.scale.setScalar(1.7);
      glow.position.y = 1.25;
      lamp.add(body, new Mesh(this.shapes.flame, flameMat), glow);
      lamp.scale.setScalar(0.62);
      lamp.position.set(sx * (half - 0.3), -0.1, sz * (half - 0.3));
      yard.add(lamp);
      this.glows.push(glow);
    }

    this._pond(yard, half);
    this.scene.add(yard);
    this.yard = yard;

    for (const id of people) if (!view.quit[id]) this._addPawn(id, avatars[id], colors[id], view);
    for (const f of view.fences) this._addFence(f, false);
    const reach = half + 1;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    this.sun.shadow.camera.updateProjectionMatrix();
    this._aimCamera(true);
    this.cold = true; // Shaders are built before the first picture, also those only needed later
    this.wake(1);
  }

  _onEdge(mesh, side, out) {
    // 0 near, 1 left, 2 far, 3 right
    mesh.position.set([0, -out, 0, out][side], 0, [out, 0, -out, 0][side]);
    mesh.rotation.y = side % 2 ? Math.PI / 2 : 0;
  }

  _pond(yard, half) {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const spots = [];
    for (let tries = 0; spots.length < 34 && tries < 600; tries++) {
      const a = rnd() * Math.PI * 2;
      const r = half + 0.9 + rnd() * 8;
      const spot = { x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.45 + rnd() * 0.65, turn: rnd() * 6, p: rnd() * 6 };
      if (Math.max(Math.abs(spot.x), Math.abs(spot.z)) < half + spot.s + 0.35) continue;
      if (spots.some((o) => Math.hypot(o.x - spot.x, o.z - spot.z) < (o.s + spot.s) * 0.95)) continue;
      spots.push(spot);
    }
    const pads = new InstancedMesh(this.shapes.pad, this.painted, spots.length);
    spots.forEach((s, i) => {
      this.dummy.position.set(s.x, -0.74, s.z);
      this.dummy.rotation.set(0, s.turn, 0);
      this.dummy.scale.set(s.s, 1, s.s);
      this.dummy.updateMatrix();
      pads.setMatrixAt(i, this.dummy.matrix);
    });
    pads.receiveShadow = true;
    yard.add(pads);
    this.flowers = spots.filter((_, i) => i % 4 === 1).map((s) => {
      const m = new Mesh(this.shapes.lotus, this.painted);
      m.position.set(s.x + s.s * 0.2, -0.72, s.z);
      m.scale.setScalar(0.55 + s.s * 0.45);
      m.rotation.y = s.turn;
      m.userData.p = s.p;
      yard.add(m);
      return m;
    });
  }

  _clearMatch() {
    this.tweens = [];
    for (const p of this.pawns.values()) this._dropPawn(p);
    this.pawns.clear();
    for (const f of this.fences.values()) this.scene.remove(f.group);
    this.fences.clear();
    if (this.yard) {
      this.scene.remove(this.yard);
      this.tiles.dispose();
      for (const x of this.yard.userData.own) x.dispose();
    }
    this.yard = null;
    this.party = null;
    this.setMarks([]);
    this.setWays([]);
    this.setGhost(null);
    this.setActive(null);
  }

  _at(cell) {
    const mid = (this.size - 1) / 2;
    return { x: (cell % this.size) - mid, z: Math.floor(cell / this.size) - mid };
  }

  // ── Pawns and fences ──────────────────────────────────────────

  _addPawn(id, avatar, color, view) {
    const group = new Group();
    const body = new Group();
    const model = this.animals.build(avatar, color);
    model.scale.setScalar(PAWN);
    model.position.y = 0.05;
    body.add(model);
    const ringMat = new MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.28 });
    const base = new Mesh((this.baseGeo ||= this._keep(new CylinderGeometry(0.37, 0.4, 0.07, 28))), ringMat);
    base.position.y = 0.035;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base, body);
    const { x, z } = this._at(view.pawns[id]);
    group.position.set(x, TOP, z);
    body.rotation.y = FACING[view.sides[id]];
    this.scene.add(group);
    this.pawns.set(id, { id, group, body, ringMat, cell: view.pawns[id], home: FACING[view.sides[id]], look: FACING[view.sides[id]], phase: this.pawns.size * 1.3, still: true });
  }

  _dropPawn(p) {
    this.scene.remove(p.group);
    p.ringMat.dispose();
  }

  _clothOf(color) {
    if (!this.cloths.has(color)) this.cloths.set(color, this._keep(new MeshStandardMaterial({ vertexColors: true, color, roughness: 0.7, emissive: color, emissiveIntensity: 0.2 })));
    return this.cloths.get(color);
  }

  _placeOf(id) {
    const { r, c, vertical } = fenceAt(id, this.size);
    const mid = (this.size - 1) / 2;
    return { x: c + 0.5 - mid, z: r + 0.5 - mid, turn: vertical ? Math.PI / 2 : 0 };
  }

  _addFence({ id, by }, animate) {
    const group = new Group();
    const poles = new Mesh(this.shapes.bamboo, this.bamboo);
    const cloth = new Mesh(this.shapes.cloth, this._clothOf(this.colors[by] || '#d8c9a8'));
    poles.castShadow = true;
    cloth.castShadow = true;
    poles.receiveShadow = true;
    group.add(poles, cloth);
    const { x, z, turn } = this._placeOf(id);
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    this.scene.add(group);
    this.fences.set(id, { id, group, by });
    if (!animate || this.calm) return;
    group.position.y = 2.4;
    this._tween(0.24, (t) => {
      group.position.y = 2.4 * (1 - t * t);
      group.rotation.z = (1 - t) * 0.16;
    }, () => {
      this.shake = 0.5;
      this._dust(x, z, turn);
      this._tween(0.2, (t) => {
        group.scale.y = 1 - Math.sin(t * Math.PI) * 0.2;
      });
    });
  }

  _breakFence(f) {
    const { x, z, turn } = this._placeOf(f.id);
    this.scene.remove(f.group);
    if (this.calm) return;
    this.shake = 1;
    const along = [Math.cos(turn), -Math.sin(turn)];
    for (let i = 0; i < 26; i++) {
      const k = ((i % 13) / 12 - 0.5) * 1.8;
      this._bit({
        x: x + along[0] * k, y: 0.2 + (i % 3) * 0.16, z: z + along[1] * k, vx: (Math.random() - 0.5) * 4.6, vy: 2.4 + Math.random() * 3.2, vz: (Math.random() - 0.5) * 4.6,
        sx: 0.05, sy: 0.3 + Math.random() * 0.2, sz: 0.05, color: i % 5 ? '#d8b65c' : this.colors[f.by] || '#ffffff', life: 0.95 + Math.random() * 0.4, spin: 9,
      });
    }
    this._dust(x, z, turn);
  }

  /**
   * Shows a position. Whatever differs from what is on the board moves, drops or breaks; `instant` puts it up at once.
   * jump: the move went over somebody.
   */
  show(view, { instant = false } = {}) {
    if (!this.yard) return;
    this.view = view;
    const now = new Set(view.fences.map((f) => f.id));
    for (const f of [...this.fences.values()]) {
      if (now.has(f.id)) continue;
      this.fences.delete(f.id);
      if (instant) this.scene.remove(f.group);
      else this._breakFence(f);
    }
    for (const f of view.fences) if (!this.fences.has(f.id)) this._addFence(f, !instant);
    for (const p of [...this.pawns.values()]) {
      if (view.quit[p.id]) {
        this.pawns.delete(p.id);
        if (!instant) this._puff(p.group.position.x, p.group.position.z, this.colors[p.id]);
        this._dropPawn(p);
        continue;
      }
      const to = view.pawns[p.id];
      if (to !== p.cell) this._movePawn(p, to, instant);
    }
    // Rewound to when somebody was still here
    for (const id of view.order) if (!view.quit[id] && !this.pawns.has(id)) this._addPawn(id, this.avatars[id], this.colors[id], view);
    this.wake(1);
  }

  _movePawn(p, to, instant, seconds = null) {
    const from = p.group.position.clone();
    const { x, z } = this._at(to);
    p.cell = to;
    const apart = Math.abs(x - from.x) + Math.abs(z - from.z);
    if (instant || this.calm) {
      p.group.position.set(x, TOP, z);
      p.tween = null;
      return;
    }
    const jump = apart > 1.4;
    const high = jump ? 1.15 : 0.34;
    p.look = nearAngle(p.body.rotation.y, Math.atan2(x - from.x, z - from.z));
    p.still = false;
    p.tween = this._tween(seconds ?? (jump ? 0.46 : 0.28), (t, tween) => {
      if (p.tween !== tween) return;
      const k = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      p.group.position.set(from.x + (x - from.x) * k, TOP + Math.sin(t * Math.PI) * high, from.z + (z - from.z) * k);
      const stretch = Math.sin(t * Math.PI) * 0.16;
      p.body.scale.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);
      if (jump) p.body.rotation.x = Math.sin(t * Math.PI) * -0.3;
    }, (tween) => {
      if (p.tween !== tween) return;
      p.body.rotation.x = 0;
      p.group.position.set(x, TOP, z);
      this._puff(x, z, '#f1e2c4', jump ? 9 : 4);
      this._tween(0.2, (t) => {
        if (p.tween !== tween) return;
        const s = Math.sin(t * Math.PI) * 0.17;
        p.body.scale.set(1 + s, 1 - s, 1 + s);
      }, () => {
        if (p.tween === tween) p.still = true;
      });
    });
  }

  /** An animal runs along a way, one square after the other (solved mazes). Resolves when it is there. */
  async run(id, cells, msEach, onStep) {
    const p = this.pawns.get(id);
    for (let i = 1; p && i < cells.length; i++) {
      if (this.stopped || !this.pawns.has(id)) return;
      onStep?.(i);
      this._movePawn(p, cells[i], false, (msEach / 1000) * 0.92);
      this.wake(1);
      await new Promise((done) => setTimeout(done, msEach));
    }
  }

  // ── Help on the board ─────────────────────────────────────────

  /** Squares to choose from; hot: the one under the pointer. */
  setMarks(cells, color = '#ffffff', hot = -1) {
    this.marked = cells;
    this.hot = hot;
    this.markMat.color.set(color).lerp(this.tint.set('#ffffff'), 0.25);
    this.marks.forEach((m, i) => {
      m.visible = i < cells.length;
      if (!m.visible) return;
      const { x, z } = this._at(cells[i]);
      m.position.set(x, TOP + 0.03, z);
    });
    this.wake(0.1);
  }

  /** ways: [{ cells, color }]: paw prints from square to square. */
  setWays(ways) {
    this.ways = ways;
    let n = 0;
    for (const { cells, color } of ways) {
      this.tint.set(color);
      for (let i = 1; i < cells.length && n < PAWS - 1; i++) {
        const a = this._at(cells[i - 1]);
        const b = this._at(cells[i]);
        const turn = Math.atan2(a.x - b.x, a.z - b.z);
        for (const k of [0.35, 0.8]) {
          const foot = (k > 0.5 ? 1 : -1) * 0.1;
          this.dummy.position.set(a.x + (b.x - a.x) * k + Math.cos(turn) * foot, TOP + 0.02 + (k > 0.5 ? 0.002 : 0), a.z + (b.z - a.z) * k - Math.sin(turn) * foot);
          this.dummy.rotation.set(0, turn, 0);
          this.dummy.scale.set(0.3, 1, 0.3);
          this.dummy.updateMatrix();
          this.paws.setMatrixAt(n, this.dummy.matrix);
          this.paws.setColorAt(n, this.tint);
          n += 1;
        }
      }
    }
    this.paws.count = n;
    this.paws.instanceMatrix.needsUpdate = true;
    this.paws.instanceColor.needsUpdate = true;
    this.wake(0.1);
  }

  /** The fence about to be placed. ghost: { id, ok } or null. */
  setGhost(ghost) {
    const was = this.ghost.visible;
    this.ghost.visible = Boolean(ghost);
    this.ghostTo = ghost ? this._placeOf(ghost.id) : null;
    if (!ghost) return this.wake(0.05);
    this.ghostMat.color.set(ghost.ok ? '#8dffba' : '#ff8d80');
    this.ghostMat.emissive.set(ghost.ok ? '#1c8f4e' : '#a51f14');
    this.ghostBeam.material.color.set(ghost.ok ? '#3dff96' : '#ff4a38');
    if (!was) {
      this.ghost.position.set(this.ghostTo.x, 0, this.ghostTo.z);
      this.ghost.rotation.y = this.ghostTo.turn;
    }
    this.ghostTo.turn = nearAngle(this.ghost.rotation.y, this.ghostTo.turn);
    if (Math.abs(this.ghostTo.turn - this.ghost.rotation.y) > Math.PI / 2 + 0.01) this.ghostTo.turn -= Math.sign(this.ghostTo.turn - this.ghost.rotation.y) * Math.PI;
    return this.wake(0.5);
  }

  /** Fences that can be broken now shiver; hot: the one the hammer is on. */
  setTargets(ids, hot = -1) {
    this.targets = ids ? { ids: new Set(ids), hot } : null;
    if (!ids) for (const f of this.fences.values()) f.group.rotation.x = 0;
    this.wake(0.1);
  }

  setActive(id) {
    this.active = id;
    if (id && this.colors?.[id]) this.halo.material.color.set(this.colors[id]);
    this.wake(0.2);
  }

  /** The winners jump, confetti rains; the others look at the floor. Null ends it. */
  celebrate(ids) {
    this.party = ids?.length ? { ids: new Set(ids), at: this.time, next: 0 } : null;
    if (!ids) for (const p of this.pawns.values()) p.body.rotation.x = 0;
    this.wake(ids?.length ? 6 : 0.3);
  }

  // ── Camera ────────────────────────────────────────────────────

  /** box: width, height and how much of each edge is covered by names and buttons, in CSS pixels. */
  resize(w, h, { left = 0, top = 0, right = 0, bottom = 0 } = {}) {
    if (w < 10 || h < 10) return;
    this.box = { w, h, left, top, right, bottom };
    this.renderer.setPixelRatio(Math.min(this.maxRatio, Math.sqrt(MAX_PIXELS / (w * h))));
    this.renderer.setSize(w, h, false);
    const sw = Math.max(60, w - left - right);
    const sh = Math.max(60, h - top - bottom);
    this.camera.aspect = sw / sh;
    this.camera.setViewOffset(sw, sh, -left, -top, w, h);
    this._aimCamera(true);
    this.wake(0.3);
  }

  setView({ side = this.side, top = this.top }) {
    if (side === this.side && top === this.top) return;
    this.side = side;
    this.top = top;
    this._aimCamera(false);
    this.wake(1.4);
  }

  /** Finds the distance from which the whole yard just fills the free part of the picture. */
  _aimCamera(atOnce) {
    const { aspect } = this.camera;
    const pitch = this.top ? 1.5 : aspect > 1.15 ? 1.0 : 1.12;
    const half = this.size / 2 + 0.66;
    const across = aspect < 1 ? this.size / 2 + 0.3 : half; // On a phone the squares matter more than the frame
    const tall = Math.tan((FOV * Math.PI) / 360);
    const points = [];
    for (const x of [-across, across]) for (const [z, y] of [[-half, 0], [half, -0.2], [-half + 0.5, 0.75]]) points.push([x, y, z]);
    let far = 24;
    let shift = 0;
    const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)];
    for (let i = 0; i < 24; i++) {
      let [lo, hi, wide] = [9, -9, 0];
      for (const [x, y, z] of points) {
        const dz = z - shift;
        const up = y * cos - dz * sin;
        const depth = far - (y * sin + dz * cos);
        const v = up / depth / tall;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
        wide = Math.max(wide, Math.abs(x) / depth / tall / aspect);
      }
      shift -= ((hi + lo) / 2) * far * tall * 0.9;
      far *= clamp(Math.max((hi - lo) / 2, wide) / 0.985, 0.6, 1.6);
    }
    const az = [0, -Math.PI / 2, Math.PI, Math.PI / 2][this.side];
    this.aim = { az: this.pose ? nearAngle(this.pose.az, az) : az, pitch, far, shift };
    if (atOnce || !this.pose || this.calm) this.pose = { ...this.aim };
    this._placeCamera();
  }

  _placeCamera() {
    const { az, pitch, far, shift } = this.pose;
    const [sa, ca] = [Math.sin(az), Math.cos(az)];
    const flat = Math.cos(pitch) * far;
    const at = [sa * shift, ca * shift];
    const jolt = this.shake > 0.01 ? Math.sin(this.time * 70) * this.shake * 0.05 : 0;
    this.camera.position.set(at[0] + sa * flat + jolt, Math.sin(pitch) * far + jolt, at[1] + ca * flat);
    this.camera.lookAt(at[0] + jolt, 0, at[1]);
    this.camera.updateMatrixWorld();
    // The sun stays at the left behind the viewer, so shadows never cover what I have to see
    this.sun.position.set(sa * 5 - ca * 7, 14, ca * 5 + sa * 7);
  }

  /** The place on the floor under a point of the picture: { row, col } with fractions, squares have their middle at .0 */
  pick(x, y) {
    const { w, h } = this.box;
    this.ray.setFromCamera(new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), this.camera);
    const hit = this.ray.ray.intersectPlane(this.floor, new Vector3());
    if (!hit) return null;
    const mid = (this.size - 1) / 2;
    return { col: hit.x + mid, row: hit.z + mid };
  }

  /** Where a square is in the picture, in CSS pixels. up: height above the floor. */
  project(cell, up = 0) {
    const { x, z } = this._at(cell);
    const v = new Vector3(x, TOP + up, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.box.w, y: ((1 - v.y) / 2) * this.box.h };
  }

  projectFence(id, up = 0) {
    const { x, z } = this._placeOf(id);
    const v = new Vector3(x, up, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.box.w, y: ((1 - v.y) / 2) * this.box.h };
  }

  // ── Movement ──────────────────────────────────────────────────

  _tween(seconds, run, done) {
    const tween = { t: 0, seconds, run, done };
    this.tweens.push(tween);
    this.wake(seconds + 0.3);
    return tween;
  }

  _bit(b) {
    this.bits[this.nextBit] = { gravity: 11, ...b, age: 0, rx: Math.random() * 6, ry: Math.random() * 6 };
    this.nextBit = (this.nextBit + 1) % PARTICLES;
  }

  _dust(x, z, turn) {
    if (this.calm) return;
    const along = [Math.cos(turn), -Math.sin(turn)];
    for (let i = 0; i < 16; i++) {
      const k = (i / 15 - 0.5) * 1.8;
      const s = i % 2 ? 1 : -1;
      const size = 0.05 + Math.random() * 0.06;
      this._bit({
        x: x + along[0] * k, y: TOP + 0.04, z: z + along[1] * k, vx: along[1] * s * (0.7 + Math.random()), vy: 0.7 + Math.random() * 0.9, vz: along[0] * s * (0.7 + Math.random()),
        sx: size, sy: size, sz: size, color: '#e9d7b4', life: 0.42 + Math.random() * 0.2, gravity: 4.5, spin: 4,
      });
    }
  }

  _puff(x, z, color, n = 14) {
    if (this.calm) return;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const size = 0.05 + Math.random() * 0.05;
      this._bit({ x: x + Math.cos(a) * 0.3, y: TOP + 0.05, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * 1.3, vy: 0.8 + Math.random(), vz: Math.sin(a) * 1.3, sx: size, sy: size, sz: size, color, life: 0.4, gravity: 5, spin: 3 });
    }
  }

  _step(dt) {
    this.time += dt;
    const { time } = this;
    this.awake = Math.max(0, this.awake - dt);
    const moving = this.tweens.length > 0;
    const run = this.tweens;
    this.tweens = [];
    for (const tween of run) {
      tween.t = Math.min(1, tween.t + dt / tween.seconds);
      tween.run(tween.t, tween);
      if (tween.t < 1) this.tweens.push(tween);
      else tween.done?.(tween);
    }
    if (moving) this.renderer.shadowMap.needsUpdate = true;

    if (this.pose) {
      const { pose, aim } = this;
      for (const key of ['az', 'pitch', 'far', 'shift']) pose[key] = Math.abs(aim[key] - pose[key]) < 0.0005 ? aim[key] : damp(pose[key], aim[key], 5.5, dt);
      this.shake = damp(this.shake, 0, 9, dt);
      this._placeCamera();
    }
    if (!this.yard) return;
    this.water.material.uniforms.time.value = this.calm ? 3 : time;

    for (const p of this.pawns.values()) {
      const won = this.party?.ids.has(p.id);
      const lost = this.party && !won;
      if (p.still) {
        const bob = this.calm ? 0 : p.id === this.active ? Math.abs(Math.sin(time * 4.2)) * 0.09 : 0;
        const cheer = won && !this.calm ? Math.abs(Math.sin((time - this.party.at) * 6.4)) * 0.55 : 0;
        p.body.position.y = damp(p.body.position.y, cheer || bob, 26, dt);
        const breath = this.calm ? 0 : Math.sin(time * 2.1 + p.phase) * 0.014;
        p.body.scale.set(1 - breath, 1 + breath, 1 - breath);
        p.body.rotation.x = damp(p.body.rotation.x, lost ? 0.36 : 0, 5, dt);
        const face = won ? this.pose.az : p.home;
        p.body.rotation.y = damp(p.body.rotation.y, nearAngle(p.body.rotation.y, face), won ? 5 : 2.2, dt);
      } else {
        p.body.position.y = damp(p.body.position.y, 0, 20, dt);
        p.body.rotation.y = damp(p.body.rotation.y, p.look, 22, dt);
      }
      p.ringMat.emissiveIntensity = p.id === this.active ? 0.5 + Math.sin(time * 5) * 0.22 : 0.28;
    }
    if (this.party) {
      this.awake = Math.max(this.awake, 0.2);
      this.renderer.shadowMap.needsUpdate = true;
      const age = time - this.party.at;
      if (!this.calm && age < 4.5 && age > this.party.next) {
        this.party.next = age + 0.09;
        for (let i = 0; i < 3; i++) {
          this._bit({
            x: (Math.random() - 0.5) * this.size, y: 3.6 + Math.random(), z: (Math.random() - 0.5) * this.size, vx: (Math.random() - 0.5) * 1.4, vy: 0.4, vz: (Math.random() - 0.5) * 1.4,
            sx: 0.11, sy: 0.012, sz: 0.17, color: ['#ff5f7e', '#ffd23f', '#3fd0ff', '#5fe08a', '#c58bff'][Math.floor(Math.random() * 5)], life: 2.4, gravity: 1.9, spin: 7,
          });
        }
      }
    }

    const active = this.pawns.get(this.active);
    this.halo.visible = Boolean(active) && !this.party;
    if (active) {
      this.halo.position.set(active.group.position.x, TOP + 0.015, active.group.position.z);
      const s = 1.75 + Math.sin(time * 4.2) * 0.12;
      this.halo.scale.set(s, 1, s);
    }
    this.marks.forEach((m, i) => {
      if (!m.visible) return;
      const s = this.marked[i] === this.hot ? 0.96 : 0.72 + Math.sin(time * 4.6 + i) * 0.03;
      m.scale.set(s, 1, s);
    });
    if (this.crown) {
      this.crown.rotation.y = time * 0.8;
      this.crown.position.y = 0.62 + Math.sin(time * 1.8) * 0.07;
      const taken = [...this.pawns.values()].some((p) => isGoal(this.view, p.id, p.cell));
      if (taken) this.crown.position.y += 0.75;
    }

    if (this.ghostTo) {
      const g = this.ghost;
      g.position.x = damp(g.position.x, this.ghostTo.x, 30, dt);
      g.position.z = damp(g.position.z, this.ghostTo.z, 30, dt);
      g.rotation.y = damp(g.rotation.y, this.ghostTo.turn, 24, dt);
      g.position.y = 0.05 + (this.calm ? 0 : Math.sin(time * 5) * 0.03);
      this.ghostMat.opacity = 0.74 + Math.sin(time * 5) * 0.1;
    }
    if (this.targets) {
      for (const f of this.fences.values()) f.group.rotation.x = this.targets.hot === f.id ? Math.sin(time * 34) * 0.12 : this.calm ? 0 : Math.sin(time * 5 + f.id) * 0.03;
    }

    this.glows?.forEach((g, i) => g.scale.setScalar(1.75 + (this.calm ? 0 : Math.sin(time * 2.3 + i * 2) * 0.12 + Math.sin(time * 7.1 + i) * 0.05)));
    if (!this.calm) {
      for (const f of this.flowers || []) f.position.y = -0.72 + Math.sin(time * 0.9 + f.userData.p) * 0.03;
      for (const s of this.flies) {
        const u = s.userData;
        s.position.set(Math.cos(u.a + time * u.w * 0.4) * u.r + Math.sin(time * 0.7 + u.p), u.y + Math.sin(time * 0.9 + u.p) * 0.3, Math.sin(u.a + time * u.w * 0.4) * u.r + Math.cos(time * 0.6 + u.p));
        s.scale.setScalar(0.1 + Math.max(0, Math.sin(time * 1.7 + u.p)) * 0.16);
      }
    }

    let any = false;
    this.bits.forEach((b, i) => {
      if (b.life <= 0) return;
      any = true;
      b.age += dt;
      if (b.age >= b.life) {
        b.life = 0;
        this.dummy.scale.setScalar(0);
      } else {
        b.vy -= b.gravity * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (b.y < TOP + 0.03 && Math.max(Math.abs(b.x), Math.abs(b.z)) < this.size / 2) {
          b.y = TOP + 0.03;
          b.vy *= -0.35;
          b.vx *= 0.6;
          b.vz *= 0.6;
        }
        const k = Math.min(1, (b.life - b.age) * 5);
        this.dummy.position.set(b.x, b.y, b.z);
        this.dummy.rotation.set(b.rx + b.age * b.spin, b.ry + b.age * b.spin * 0.7, 0);
        this.dummy.scale.set(b.sx * k, b.sy * k, b.sz * k);
        this.bitMesh.setColorAt(i, this.tint.set(b.color));
      }
      this.dummy.updateMatrix();
      this.bitMesh.setMatrixAt(i, this.dummy.matrix);
    });
    if (any) {
      this.bitMesh.instanceMatrix.needsUpdate = true;
      this.bitMesh.instanceColor.needsUpdate = true;
      this.awake = Math.max(this.awake, 0.1);
    }
  }

  dispose() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this._clearMatch();
    this.animals.dispose();
    this.paws.dispose();
    this.bitMesh.dispose();
    for (const x of this.kept) x.dispose();
    this.renderer.dispose();
  }
}
