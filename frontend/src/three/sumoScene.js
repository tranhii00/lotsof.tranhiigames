import {
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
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
  RingGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { ALL_SUMO_TILES, SUMO_TILES, TILE_GONE, TILE_SOLID, TILE_WARN, TILE_WORN, chargeOf } from '../../shared/sumoPhysics.js';
import { BALL, BEAM, ballAt, beamAt, bumpersOf, swirlAt, windAt } from '../../shared/sumoMaps.js';
import { SUMO_CONFIG } from '../../shared/protocol.js';
import { AnimalFactory } from './sumoAnimals.js';
import { ITEM_COLORS, SUMO_THEMES, SumoProps } from './sumoProps.js';

const GRAVITY = 26;
const WATER_Y = -7;
const TILE_HEIGHT = 0.7;
const SKY = '#143056';
const WORN_COLOR = new Color('#4f7fa8');
const COOL_HEAT = new Color('#4ade80');
const HOT_HEAT = new Color('#ff2d2d');
const WARM_HEAT = new Color('#fbbf24');
const BIG_SCALE = SUMO_CONFIG.BIG_RADIUS / SUMO_CONFIG.PLAYER_RADIUS;
const LEAN_ANGLE = 0.17; // How far the seesaw is seen to lean
const ITEM_DROP = 9;
const SLOW_S = 0.9;
const WARN_COLOR = new Color('#ff5a4f');
const MAX_PARTICLES = 180;
const RIPPLES = 6;
const MAX_PIXELS = 1_100_000; // Keeps integrated GPUs at 60 fps on high-DPI screens

const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));

/** Everything drawn in the Sumo arena. Knows nothing about networking: feed it states via update(). */
export class SumoScene {
  constructor(container, { lowPower = false, reducedMotion = false } = {}) {
    this.container = container;
    this.reducedMotion = reducedMotion;
    this.actors = new Map();
    this.ringCount = SUMO_CONFIG.RINGS;
    this.celebrating = null;
    this.shake = 0;
    this.time = 0;
    this.tmpColor = new Color();
    this.tmpVec = new Vector3();
    this.dummy = new Object3D();
    this.disposables = [];

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new Scene();
    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(SKY, 34, 78);
    this.camera = new PerspectiveCamera(36, 1, 0.5, 140);
    this.cameraBase = new Vector3();
    this.cameraTarget = new Vector3();
    this.lookTarget = new Vector3();
    this.animals = new AnimalFactory();
    this.props = new SumoProps();
    this.stage = new Group(); // Everything that stands on the ice: the seesaw leans it as a whole
    this.scene.add(this.stage);
    this.map = 'ice';
    this.things = []; // Beam, mushrooms and so on of this round
    this.items = new Map();
    this.shots = []; // Snowballs thrown by those who fell
    this.slow = 0;
    this.current = 0;

    this._buildLights();
    this._buildSea();
    this._buildTiles();
    this._buildParticles();
    this._buildRipples();
  }

  _track(resource) {
    this.disposables.push(resource);
    return resource;
  }

  _buildLights() {
    this.scene.add(new HemisphereLight('#dff1ff', '#2a4a78', 1.9));
    const sun = new DirectionalLight('#fff3dc', 2.3);
    sun.position.set(-9, 19, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(1024);
    Object.assign(sun.shadow.camera, { left: -10.5, right: 10.5, top: 10.5, bottom: -10.5, near: 4, far: 42 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.sun = sun;
  }

  _buildSea() {
    const water = new Mesh(
      this._track(new CircleGeometry(110, 48)),
      this._track(new MeshLambertMaterial({ color: '#17508a' }))
    );
    this.waterMat = water.material;
    water.rotation.x = -Math.PI / 2;
    water.position.y = WATER_Y;
    this.scene.add(water);

    // Icebergs on the horizon give the otherwise empty sea some depth
    const bergGeo = this._track(new ConeGeometry(1, 1, 5));
    const bergMat = this._track(
      new MeshLambertMaterial({ color: '#cfeaff', flatShading: true })
    );
    this.hillMat = bergMat;
    const spots = [
      [-21, -17, 5.5, 8], [-15.5, -25, 4, 5.5], [2, -31, 6.5, 9], [18, -24, 5, 8.5], [24, -13, 4, 5],
      [-25, 2, 3.5, 4.5], [25.5, 4, 3, 4], [11, -33, 4, 5.5], [-20, 13, 2.5, 3], [20, 14, 2.6, 3.2],
    ];
    spots.forEach(([x, z, r, h], i) => {
      const berg = new Mesh(bergGeo, bergMat);
      berg.position.set(x, WATER_Y + h * 0.42, z);
      berg.scale.set(r, h, r * 0.85);
      berg.rotation.y = i * 1.7;
      this.scene.add(berg);
    });
  }

  _buildTiles() {
    this.tiles = ALL_SUMO_TILES.map((t) => ({
      x: t.x,
      z: t.y,
      ring: t.ring,
      pick: (((t.q - t.r) % 3) + 3) % 3, // Which of the three tones of the arena
      tone: new Color(SUMO_THEMES.ice.tones[(((t.q - t.r) % 3) + 3) % 3]),
      turn: Math.atan2(t.y, t.x),
      state: TILE_SOLID,
      phase: t.id * 2.399,
      y: 0,
      vy: 0,
      introDelay: 0,
      hidden: false,
      settled: false, // Matrix already uploaded and nothing left to animate
    }));
    const geo = this._track(new CylinderGeometry(0.965, 0.86, TILE_HEIGHT, 6));
    const mat = this._track(new MeshLambertMaterial({ flatShading: true }));
    this.tileMesh = new InstancedMesh(geo, mat, this.tiles.length);
    this.tileMesh.receiveShadow = true; // Only players cast shadows: nothing below the ice shows them
    this.tileMesh.frustumCulled = false;
    this.stage.add(this.tileMesh);
    this.tiles.forEach((t, i) => this.tileMesh.setColorAt(i, t.tone));
  }

  _buildParticles() {
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({ life: 0 }));
    this.nextParticle = 0;
    this.particleMesh = new InstancedMesh(
      this._track(new IcosahedronGeometry(1, 0)),
      this._track(new MeshBasicMaterial()),
      MAX_PARTICLES
    );
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    const white = new Color('#ffffff');
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, white);
    }
  }

  _buildRipples() {
    const geo = this._track(new RingGeometry(0.82, 1, 40));
    this.ripples = Array.from({ length: RIPPLES }, () => {
      const mat = this._track(
        new MeshBasicMaterial({ color: '#d9f2ff', transparent: true, opacity: 0, depthWrite: false })
      );
      const mesh = new Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, age: 0, size: 1, life: 0.5 };
    });
    this.nextRipple = 0;
  }

  // ── Round setup ────────────────────────────────────────────────

  _setTheme(map) {
    if (map === this.map) return;
    this.map = map;
    const theme = SUMO_THEMES[map] || SUMO_THEMES.ice;
    this.scene.background.set(theme.sky);
    this.scene.fog.color.set(theme.sky);
    this.waterMat.color.set(theme.sea);
    this.hillMat.color.set(theme.hill);
    for (const t of this.tiles) t.tone.set(theme.tones[t.pick]);
  }

  /** What stands on this arena besides the people. */
  _buildThings(map, rings) {
    for (const { mesh } of this.things) this.stage.remove(mesh);
    this.things = [];
    const put = (kind, mesh, more = {}) => {
      this.stage.add(mesh);
      this.things.push({ kind, mesh, ...more });
      return mesh;
    };
    if (map === 'beam') {
      const beam = put('beam', this.props.mesh('beam'));
      beam.scale.x = (BEAM.REACH * rings) / SUMO_CONFIG.RINGS + BEAM.BACK;
      beam.position.y = 0.5;
      put('pole', this.props.mesh('pole')).position.y = 0.5;
    } else if (map === 'bumper') {
      for (const spot of bumpersOf(rings, ALL_SUMO_TILES)) {
        put('mushroom', this.props.mesh('mushroom'), { id: spot.id, bounce: 0 }).position.set(spot.x, 0, spot.y);
      }
    } else if (map === 'snowball') {
      put('ball', this.props.snow(BALL.RADIUS)).visible = false;
      const lane = put('lane', this.props.lane());
      lane.visible = false;
      lane.scale.x *= rings / SUMO_CONFIG.RINGS;
    }
  }

  /**
   * @param players [{ id, avatarId, color, alive, x, y, me }] me: draw the extra ring around this one
   * rules: of the round, or null. seats: whoever falls sits on a buoy and goes on throwing
   */
  resetRound(players, tileStates, { intro = false, rules = null } = {}) {
    this.celebrating = null;
    this.shake = 0;
    this.slow = 0;
    this.focus = null;
    this.stage.rotation.set(0, 0, 0);
    this.seats = Boolean(rules?.skills && rules.mode === 'last');
    this._setTheme(rules?.map || 'ice');
    for (const { mesh, spot } of this.items.values()) this.stage.remove(mesh, spot);
    this.items.clear();
    for (const { mesh, spot } of this.shots) this.scene.remove(mesh, spot);
    this.shots = [];
    this.showCrown(null);
    for (const actor of this.actors.values()) this._removeActor(actor);
    this.actors.clear();
    const tileCount = tileStates.length || SUMO_TILES.length;
    this._setRings(ALL_SUMO_TILES[tileCount - 1].ring); // Before the seats around the arena

    players.forEach((p, i) => {
      const root = new Group();
      const model = this.animals.build(p.avatarId, p.color);
      model.rotation.order = 'YXZ';
      root.add(model);

      const marker = new Mesh(
        new RingGeometry(0.72, 0.88, 40),
        new MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.9, depthWrite: false })
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.y = 0.025;
      if (p.me) {
        // With many people on the ice (or a whole team in my colour) I must find myself at a glance
        const mine = new Mesh(new RingGeometry(0.94, 1.06, 40), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false }));
        marker.add(mine);
      }
      let heat = null;
      if (rules?.skills) {
        heat = new Mesh(new RingGeometry(0.62, 0.7, 40), new MeshBasicMaterial({ color: COOL_HEAT, transparent: true, opacity: 0.95, depthWrite: false }));
        heat.position.z = 0.004;
        marker.add(heat);
      }
      this.stage.add(root, marker);

      this.actors.set(p.id, {
        root,
        model,
        marker,
        x: p.x,
        z: p.y,
        y: intro ? 7 + Math.min(i, 3 + (i % 3) * 0.4) * 1.2 : 0, // The tenth must also be down before the fight begins
        vy: 0,
        landed: !intro,
        alive: p.alive,
        gone: !p.alive,
        heading: Math.atan2(-p.x, -p.y),
        walk: 0,
        squash: 0,
        spin: 0,
        size: 1,
        heat,
        parts: {}, // Bubble, shield and so on, made when they are first needed
        seat: this._seatOf(i, players.length),
      });
      if (!p.alive && this.seats) this._sitDown(this.actors.get(p.id));
      if (p.alive || !this.seats) root.visible = p.alive;
      marker.visible = false;
    });

    this._buildThings(this.map, this.ringCount);
    this.tiles.forEach((t, i) => {
      t.state = i < tileCount ? Number(tileStates[i] ?? TILE_SOLID) : TILE_GONE; // The outermost ring is for many players only
      t.hidden = t.state === TILE_GONE;
      t.y = intro ? -4 : 0;
      t.vy = 0;
      t.introDelay = intro ? t.ring * 0.05 : 0;
      t.settled = false;
      this.tileMesh.setColorAt(i, t.tone);
    });
    this.tileMesh.instanceColor.needsUpdate = true;
  }

  /** A bigger arena needs the camera further away and shadows further out. */
  _setRings(rings) {
    if (rings === this.ringCount) return;
    this.ringCount = rings;
    const reach = 10.5 + (rings - SUMO_CONFIG.RINGS) * 1.9;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    this.sun.shadow.camera.updateProjectionMatrix();
    if (this.width) this._fitCamera();
  }

  _removeActor(actor) {
    this.stage.remove(actor.root, actor.marker);
    this.scene.remove(actor.root);
    for (const mesh of [actor.marker, ...actor.marker.children]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  /** Apply authoritative tile states. Returns how many tiles just started cracking. */
  setTiles(tileStates) {
    let cracked = 0;
    for (let i = 0; i < Math.min(this.tiles.length, tileStates.length); i++) {
      const next = Number(tileStates[i]);
      const t = this.tiles[i];
      if (next === t.state) continue;
      if (t.state === TILE_GONE) {
        // Mended ice grows back from below
        Object.assign(t, { hidden: false, y: -3, vy: 0 });
        this.puff(t.x, 0, t.z, { count: 4, color: '#e0f7ff', speed: 1.6, up: 3 });
      }
      if (next === TILE_WARN) cracked++;
      if (next === TILE_GONE) {
        this.puff(t.x, 0, t.z, { count: 3, color: '#e8f7ff', speed: 1.8, size: 0.14 });
      }
      t.state = next;
      t.settled = false;
      if (next === TILE_SOLID || next === TILE_WORN) {
        this.tileMesh.setColorAt(i, next === TILE_WORN ? this.tmpColor.copy(t.tone).lerp(WORN_COLOR, 0.38) : t.tone);
        this.tileMesh.instanceColor.needsUpdate = true;
      }
    }
    return cracked;
  }

  // ── Items, crown, snowballs ────────────────────────────────────

  /** list: [[id, kind, x, y, landsIn]] landsIn: seconds, negative once it lies there */
  setItems(list) {
    const now = new Set(list.map(([id]) => id));
    for (const [id, item] of this.items) {
      if (now.has(id)) continue;
      this.stage.remove(item.mesh, item.spot);
      this.items.delete(id);
    }
    for (const [id, kind, x, z, landsIn] of list) {
      if (this.items.has(id)) continue;
      const mesh = this.props.mesh(kind);
      const spot = this.props.glow('spot', this.props.ring);
      spot.rotation.x = -Math.PI / 2;
      spot.position.set(x, 0.03, z);
      mesh.position.set(x, ITEM_DROP, z);
      this.stage.add(mesh, spot);
      this.items.set(id, { mesh, spot, kind, left: landsIn, turn: id });
    }
  }

  takeItem(kind, x, z) {
    this.puff(x, 0.6, z, { count: 14, color: ITEM_COLORS[kind], speed: 3.4, up: 3.5, size: 0.13 });
    if (kind !== 'cracker') return;
    this.puff(x, 0.5, z, { count: 34, color: '#ffb020', speed: 8, up: 4.5, size: 0.2 });
    this.puff(x, 0.5, z, { count: 14, color: '#ff5a4f', speed: 5, up: 6, size: 0.17 });
    this.ripple(x, 0.08, z, SUMO_CONFIG.CRACKER_RADIUS, 0.45);
    if (!this.reducedMotion) this.shake = Math.max(this.shake, 0.5);
  }

  /** at: [holder or null, x, y], or null without a crown in this round */
  showCrown(at) {
    this.crownAt = at;
    if (!at) {
      if (this.crownMesh) this.crownMesh.visible = false;
      return;
    }
    if (!this.crownMesh) {
      this.crownMesh = this.props.mesh('crown');
      this.stage.add(this.crownMesh);
    }
    this.crownMesh.visible = true;
  }

  /** Beside the arena, left and right in turn, away from the corners where the thumbs are. */
  _seatOf(i, count) {
    const side = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2) / Math.max(1, Math.ceil(count / 2) - 1 || 1);
    const a = -0.75 + row * 0.95;
    const far = this.ringCount * 1.72 + 1.6;
    return { x: Math.cos(a) * far * side, z: Math.sin(a) * far };
  }

  _sitDown(actor) {
    const { root, model, seat } = actor;
    if (!actor.buoy) {
      actor.buoy = this.props.mesh('buoy');
      actor.buoy.position.y = 0.16;
      root.add(actor.buoy);
    }
    actor.buoy.visible = true;
    for (const part of Object.values(actor.parts)) part.visible = false;
    actor.sitting = true;
    this.stage.remove(root);
    this.scene.add(root); // The water does not lean with the arena
    root.position.set(seat.x, -1.1, seat.z);
    root.visible = true;
    model.scale.setScalar(1);
    model.rotation.set(0, Math.atan2(-seat.x, -seat.z), 0);
  }

  _standUp(actor) {
    actor.sitting = false;
    if (actor.buoy) actor.buoy.visible = false;
    actor.model.position.y = 0;
    actor.root.rotation.z = 0;
    this.scene.remove(actor.root);
    this.stage.add(actor.root);
  }

  throwSnow(by, x, z) {
    const actor = this.actors.get(by);
    const from = actor?.seat || { x: 0, z: 14 };
    const mesh = this.props.snow(0.34);
    const spot = this.props.glow('spot', this.props.ring);
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(x, 0.05, z);
    spot.scale.setScalar(SUMO_CONFIG.SNOW_RADIUS);
    this.scene.add(mesh, spot);
    this.shots.push({ mesh, spot, from, x, z, age: 0 });
    if (actor?.sitting) actor.squash = 0.7;
  }

  /** The point of the ice under a place on the screen, or null. */
  pick(px, py) {
    if (!this.width) return null;
    const v = this.tmpVec.set((px / this.width) * 2 - 1, 1 - (py / this.height) * 2, 0.5).unproject(this.camera);
    const { x, y, z } = this.camera.position;
    const k = y / (y - v.y);
    return k > 0 ? { x: x + (v.x - x) * k, y: z + (v.z - z) * k } : null;
  }

  /** The blow that decides the round: slower for a moment, and closer to the one who flies. */
  finish(id) {
    if (this.reducedMotion) return;
    this.slow = SLOW_S;
    this.focus = this.actors.get(id) || null;
    this.shake = Math.max(this.shake, 0.6);
  }

  // ── Effects ────────────────────────────────────────────────────

  puff(x, y, z, { count = 8, color = '#ffffff', speed = 3, up = 2, size = 0.12 }) {
    this.tmpColor.set(color);
    for (let n = 0; n < count; n++) {
      const i = this.nextParticle;
      this.nextParticle = (i + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      const life = 0.35 + Math.random() * 0.35;
      this.particles[i] = {
        x, y, z,
        vx: Math.cos(a) * v,
        vz: Math.sin(a) * v,
        vy: up * (0.5 + Math.random()),
        size: size * (0.6 + Math.random() * 0.8),
        life,
        maxLife: life,
      };
      this.particleMesh.setColorAt(i, this.tmpColor);
    }
    this.particleMesh.instanceColor.needsUpdate = true;
  }

  ripple(x, y, z, size, life = 0.5) {
    const r = this.ripples[this.nextRipple];
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
    Object.assign(r, { age: 0, size, life });
    r.mesh.position.set(x, y, z);
    r.mesh.visible = true;
  }

  bump(x, z, power, { ids = [], strong = false, parry = null, pop = null, thing = null } = {}) {
    const k = Math.min(1, power / 13);
    if (parry) {
      this.puff(x, 0.7, z, { count: 20, color: '#fde047', speed: 6, up: 3, size: 0.13 });
      this.ripple(x, 0.08, z, 2.6, 0.4);
    }
    if (pop) this.puff(x, 0.7, z, { count: 18, color: '#7dd3fc', speed: 4.5, up: 3, size: 0.12 });
    if (thing === 'bumper') {
      const near = this.things.filter((t) => t.kind === 'mushroom').sort((a, b) => Math.hypot(a.mesh.position.x - x, a.mesh.position.z - z) - Math.hypot(b.mesh.position.x - x, b.mesh.position.z - z))[0];
      if (near) near.bounce = 1;
    }
    this.puff(x, 0.55, z, { count: Math.round(5 + k * 14), speed: 2.5 + k * 5, up: 2 + k * 2.5, size: 0.1 + k * 0.07 });
    if (k > 0.45) this.ripple(x, 0.06, z, 1.6 + k * 1.6, 0.35);
    for (const id of ids) {
      const actor = this.actors.get(id);
      if (actor) actor.squash = Math.max(actor.squash, 0.35 + k * 0.65);
    }
    if (strong && !this.reducedMotion) this.shake = Math.max(this.shake, k * 0.55);
  }

  dashPuff(id) {
    const actor = this.actors.get(id);
    if (actor) this.puff(actor.x, 0.15, actor.z, { count: 9, speed: 2.6, up: 1.4, size: 0.12, color: '#eaf8ff' });
  }

  celebrate(ids) {
    this.celebrating = new Set(ids);
  }

  // ── Per-frame update ───────────────────────────────────────────

  /** @param states Map-like { id: { x, y, vx, vy, mx, my, dashT, alive, grounded } } */
  update(realDt, states, world = null) {
    let dt = realDt;
    if (this.slow > 0) {
      this.slow -= realDt;
      dt *= 0.32;
    }
    this.time += dt;
    this._updateTiles(dt);
    if (world) this._updateWorld(world, dt);
    for (const [id, actor] of this.actors) this._updateActor(id, actor, states[id], dt);
    this._updateItems(dt);
    this._updateShots(dt);
    this._updateParticles(dt);
    this._updateRipples(dt);

    this.camera.position.copy(this.cameraBase);
    this.look = damp(this.look || 0, this.slow > 0 && this.focus ? 1 : 0, 6, realDt);
    this.lookTarget.copy(this.cameraTarget);
    if (this.look > 0.01 && this.focus) {
      this.lookTarget.x += (this.focus.x - this.cameraTarget.x) * 0.45 * this.look;
      this.lookTarget.z += (this.focus.z - this.cameraTarget.z) * 0.45 * this.look;
      this.camera.position.lerp(this.lookTarget, 0.24 * this.look);
    }
    if (this.shake > 0.004) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = damp(this.shake, 0, 9, dt);
    }
    this.camera.lookAt(this.lookTarget);
    this.renderer.render(this.scene, this.camera);
  }

  _updateWorld(w, dt) {
    if (w.map === 'tilt') {
      this.stage.rotation.set(w.ty * LEAN_ANGLE, 0, -w.tx * LEAN_ANGLE);
    } else if (w.map === 'swirl') {
      // Light runs round the arena the way the current goes
      this.current += swirlAt(w) * dt * 2.6;
      this.tiles.forEach((t, i) => {
        if (t.state !== TILE_SOLID) return;
        const k = Math.max(0, Math.sin((t.turn - this.current) * 3)) ** 3 * Math.min(1, t.ring / 2);
        this.tileMesh.setColorAt(i, this.tmpColor.copy(t.tone).lerp(this.waterMat.color, 0.4 * k));
      });
      this.tileMesh.instanceColor.needsUpdate = true;
    }
    if (w.card === 'wind' && !this.celebrating && Math.random() < dt * 26) {
      const wind = windAt(w);
      const reach = this.ringCount * 1.7;
      this._spark((Math.random() - 0.5) * 2 * reach - wind.x * 1.2, 0.4 + Math.random() * 1.6, (Math.random() - 0.5) * 2 * reach - wind.y * 1.2, wind.x * 4.5, wind.y * 4.5);
    }
    const ball = w.map === 'snowball' ? ballAt(w) : null;
    for (const thing of this.things) {
      const { kind, mesh } = thing;
      if (kind === 'beam') mesh.rotation.y = -beamAt(w).angle;
      else if (kind === 'mushroom') {
        const tile = this.tiles[thing.id];
        mesh.visible = !tile.hidden;
        mesh.position.y = Math.min(0, tile.y);
        thing.bounce = damp(thing.bounce, 0, 7, dt);
        const wobble = Math.sin(this.time * 32) * thing.bounce * 0.25;
        mesh.scale.set(1 + thing.bounce * 0.25 + wobble, 1 - thing.bounce * 0.3 + wobble, 1 + thing.bounce * 0.25 + wobble);
      } else if (kind === 'ball') {
        mesh.visible = Boolean(ball?.rolling);
        if (!mesh.visible) continue;
        mesh.position.set(ball.x, BALL.RADIUS, ball.y);
        mesh.rotation.set(this.time * 6, Math.atan2(ball.dx, ball.dy), 0, 'YXZ');
        if (Math.random() < dt * 40) this.puff(ball.x, 0.2, ball.y, { count: 1, speed: 1.6, up: 1.6, size: 0.2 });
      } else if (kind === 'lane') {
        mesh.visible = Boolean(ball?.warn);
        if (!mesh.visible) continue;
        // Its middle: the point of the lane next to the centre
        const off = -ball.x * ball.dy + ball.y * ball.dx;
        mesh.position.set(-ball.dy * off, 0.035, ball.dx * off);
        mesh.rotation.z = -Math.atan2(ball.dy, ball.dx);
        mesh.material.opacity = 0.26 + 0.2 * Math.sin(this.time * 16);
      }
    }
  }

  /** One flake that flies straight. */
  _spark(x, y, z, vx, vz) {
    const i = this.nextParticle;
    this.nextParticle = (i + 1) % MAX_PARTICLES;
    this.particles[i] = { x, y, z, vx, vz, vy: 1.6, size: 0.1, life: 0.7, maxLife: 0.7 };
    this.particleMesh.setColorAt(i, this.tmpColor.set('#ffffff'));
    this.particleMesh.instanceColor.needsUpdate = true;
  }

  _updateItems(dt) {
    for (const item of this.items.values()) {
      item.left -= dt;
      const landed = item.left <= 0;
      const k = Math.max(0, item.left / (SUMO_CONFIG.ITEM_FALL_MS / 1000));
      item.mesh.position.y = landed ? 0.62 + Math.sin(this.time * 3 + item.turn) * 0.1 : 0.62 + ITEM_DROP * k;
      item.mesh.rotation.y = this.time * 1.8 + item.turn;
      item.mesh.scale.setScalar(1.15);
      item.spot.scale.setScalar(landed ? 0.62 : 0.62 + k * 0.8);
      if (landed && !item.landed) {
        item.landed = true;
        item.spot.material = this.props.glass.charge;
        this.puff(item.mesh.position.x, 0.1, item.mesh.position.z, { count: 6, speed: 2.2, up: 1.2 });
      }
    }
    if (!this.crownAt || !this.crownMesh) return;
    const [by, x, z] = this.crownAt;
    const holder = this.actors.get(by);
    if (holder) {
      this.crownMesh.position.set(holder.root.position.x, holder.root.position.y + 1.32 * holder.size, holder.root.position.z);
      this.crownMesh.scale.setScalar(holder.size);
    } else {
      this.crownMesh.position.set(x, 0.8 + Math.sin(this.time * 3) * 0.12, z);
      this.crownMesh.scale.setScalar(1.7);
    }
    this.crownMesh.rotation.y = this.time * 1.6;
  }

  _updateShots(dt) {
    const flight = SUMO_CONFIG.SNOW_FLIGHT_MS / 1000;
    for (const shot of this.shots) {
      shot.age += dt;
      const k = Math.min(1, shot.age / flight);
      shot.mesh.position.set(shot.from.x + (shot.x - shot.from.x) * k, 0.3 + Math.sin(k * Math.PI) * 5 - (1 - k) * 0.8, shot.from.z + (shot.z - shot.from.z) * k);
      if (k < 1) continue;
      this.scene.remove(shot.mesh, shot.spot);
      this.puff(shot.x, 0.3, shot.z, { count: 16, speed: 4, up: 3, size: 0.16 });
    }
    this.shots = this.shots.filter((shot) => shot.age < flight);
  }

  /** Bubble, shield, stars, charge and boots of one player: made once, shown when needed. */
  _part(actor, name, on) {
    let part = actor.parts[name];
    if (!part) {
      if (!on) return null;
      if (name === 'stars') part = this.props.stars();
      else if (name === 'charge' || name === 'boots') {
        part = this.props.glow(name, this.props.ring);
        part.rotation.x = -Math.PI / 2;
      } else part = this.props.glow(name);
      actor.root.add(part);
      actor.parts[name] = part;
    }
    part.visible = on;
    return part;
  }

  _updateParts(actor, state) {
    const on = actor.alive;
    const s = actor.size;
    const bubble = this._part(actor, 'bubble', on && (state.bub > 0 || state.safe > 0));
    if (bubble?.visible) {
      bubble.position.y = 0.62 * s;
      bubble.scale.setScalar((0.92 + Math.sin(this.time * 4) * 0.03) * s);
    }
    const shield = this._part(actor, 'shield', on && state.brT > 0);
    if (shield?.visible) {
      shield.position.y = 0.55 * s;
      shield.scale.setScalar((0.86 + 0.16 * (1 - state.brT / SUMO_CONFIG.BRACE_S)) * s);
    }
    const stars = this._part(actor, 'stars', on && state.stT > 0);
    if (stars?.visible) {
      stars.position.y = 1.5 * s;
      stars.rotation.y = this.time * 8;
    }
    const power = on ? chargeOf(state) || (state.spr ? 0.35 : 0) : 0;
    const charge = this._part(actor, 'charge', power > 0);
    if (charge?.visible) {
      charge.position.y = 0.05;
      charge.scale.setScalar((1.75 - 0.7 * power + (power >= 1 ? Math.sin(this.time * 28) * 0.07 : 0)) * s);
    }
    const boots = this._part(actor, 'boots', on && state.spk > 0);
    if (boots?.visible) {
      boots.position.y = 0.04;
      boots.scale.setScalar(0.6 * s);
    }
    if (actor.heat) {
      const heat = Math.min(1, (state.heat || 0) / 100);
      actor.heat.material.color.copy(heat < 0.5 ? COOL_HEAT : WARM_HEAT).lerp(heat < 0.5 ? WARM_HEAT : HOT_HEAT, (heat % 0.5) * 2 + (heat === 1 ? 1 : 0));
      actor.heat.scale.setScalar(1 + (heat > 0.75 ? Math.sin(this.time * 12) * 0.04 : 0));
    }
  }

  _updateTiles(dt) {
    const d = this.dummy;
    let moved = false;
    let colorsDirty = false;
    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      if (t.settled) continue;
      moved = true;
      let shakeX = 0;
      let shakeZ = 0;
      let tilt = 0;
      if (t.introDelay > 0) {
        t.introDelay -= dt;
      } else if (t.state !== TILE_GONE) {
        t.y = damp(t.y, 0, 13, dt);
        if (Math.abs(t.y) < 0.001) t.y = 0;
        t.settled = t.y === 0 && t.state === TILE_SOLID;
      } else if (t.hidden) {
        t.settled = true;
      } else {
        t.vy -= GRAVITY * dt;
        t.y += t.vy * dt;
        tilt = Math.min(0.8, -t.y * 0.12);
        if (t.y < WATER_Y - 1) {
          t.hidden = true;
          this.ripple(t.x, WATER_Y + 0.05, t.z, 2.2, 0.6);
        }
      }
      if (t.state === TILE_WARN) {
        shakeX = Math.sin(this.time * 55 + t.phase) * 0.045;
        shakeZ = Math.cos(this.time * 47 + t.phase) * 0.045;
        const pulse = 0.5 + 0.38 * Math.sin(this.time * 15);
        this.tileMesh.setColorAt(i, this.tmpColor.copy(t.tone).lerp(WARN_COLOR, pulse));
        colorsDirty = true;
      }
      d.position.set(t.x + shakeX, t.y - TILE_HEIGHT / 2, t.z + shakeZ);
      d.rotation.set(Math.sin(t.phase) * tilt, 0, Math.cos(t.phase) * tilt);
      d.scale.setScalar(t.hidden ? 0 : 1);
      d.updateMatrix();
      this.tileMesh.setMatrixAt(i, d.matrix);
    }
    if (moved) this.tileMesh.instanceMatrix.needsUpdate = true;
    if (colorsDirty) this.tileMesh.instanceColor.needsUpdate = true;
  }

  _updateActor(id, actor, state, dt) {
    if (actor.gone) {
      if (state?.alive) {
        // Back in the round: down from the sky again
        if (actor.sitting) this._standUp(actor);
        Object.assign(actor, { gone: false, alive: true, landed: false, x: state.x, z: state.y, y: 6, vy: 0, spin: 0, squash: 0 });
        actor.root.visible = true;
      } else {
        if (!actor.sitting) return;
        actor.root.visible = !state?.out; // Gave up or left
        actor.squash = damp(actor.squash, 0, 8, dt);
        actor.root.position.y = -1.1 + Math.sin(this.time * 1.7 + actor.seat.x) * 0.1;
        actor.model.position.y = Math.abs(Math.sin(this.time * 20)) * actor.squash * 0.4;
        actor.root.rotation.z = Math.sin(this.time * 1.3 + actor.seat.z) * 0.06;
        return;
      }
    }
    const { model } = actor;

    if (state?.alive) {
      actor.x = state.x;
      actor.z = state.y;
      actor.vx = state.vx;
      actor.vz = state.vy;
    } else {
      // Eliminated: the server no longer moves this player, so finish the fall locally
      if (actor.alive) {
        actor.alive = false;
        actor.vx = state?.vx ?? actor.vx ?? 0;
        actor.vz = state?.vy ?? actor.vz ?? 0;
        actor.marker.visible = false;
      }
      actor.x += actor.vx * dt;
      actor.z += actor.vz * dt;
      actor.spin += dt * 7;
    }

    const airborne = !actor.alive || !state.grounded || actor.y > 0;
    if (airborne) {
      actor.vy -= GRAVITY * dt;
      actor.y += actor.vy * dt;
      if (actor.alive && state.grounded && actor.y <= 0) {
        if (!actor.landed) {
          actor.landed = true;
          actor.squash = 0.9;
          this.puff(actor.x, 0.1, actor.z, { count: 8, speed: 2.4, up: 1.2 });
        }
        actor.y = 0;
        actor.vy = 0;
      }
      if (actor.y < WATER_Y) {
        actor.gone = true;
        actor.root.visible = false;
        for (const part of Object.values(actor.parts)) part.visible = false;
        this.ripple(actor.x, WATER_Y + 0.06, actor.z, 4.5, 0.9);
        this.puff(actor.x, WATER_Y, actor.z, { count: 26, speed: 3.6, up: 7.5, size: 0.2, color: '#bfe6ff' });
        if (this.seats && !state?.out) this._sitDown(actor);
        return;
      }
    } else if (actor.y < 0) {
      // Prediction thought we slipped off but the server says we are still on the ice
      actor.y = damp(actor.y, 0, 20, dt);
      actor.vy = 0;
    }

    const speed = Math.hypot(actor.vx || 0, actor.vz || 0);
    const inputLen = Math.hypot(state?.mx || 0, state?.my || 0);
    if (actor.alive && inputLen > 0.15) {
      const target = Math.atan2(state.mx, state.my);
      const diff = Math.atan2(Math.sin(target - actor.heading), Math.cos(target - actor.heading));
      actor.heading += diff * (1 - Math.exp(-14 * dt));
    }

    const run = Math.min(1, speed / 7);
    const dashing = actor.alive && state.dashT > 0;
    actor.walk += speed * dt * 2.6;
    actor.squash = damp(actor.squash, 0, 8, dt);
    const wobble = Math.sin(this.time * 30) * actor.squash * 0.22;
    const stretch = dashing ? 0.2 + 0.12 * Math.min(1, state.dk || 0) : 0;
    const low = actor.alive ? (state.brT > 0 ? 0.2 : chargeOf(state) * 0.2) : 0; // Crouched
    actor.size = damp(actor.size, actor.alive && state.big > 0 ? BIG_SCALE : 1, 9, dt);
    const s = actor.size;
    if (state) this._updateParts(actor, state);

    let hop = Math.abs(Math.sin(actor.walk)) * 0.09 * run;
    let twist = 0;
    if (this.celebrating?.has(id)) {
      hop = Math.abs(Math.sin(this.time * 6)) * 0.75;
      twist = this.time * 5;
    }
    if (actor.alive && state.stT > 0) twist = Math.sin(this.time * 14) * 0.5;
    const buzz = actor.alive && chargeOf(state) >= 1 ? Math.sin(this.time * 70) * 0.035 : 0;
    actor.root.position.set(actor.x + buzz, actor.y + hop, actor.z);
    model.rotation.set(
      inputLen * run * (dashing ? 0.5 : 0.2) + actor.spin,
      actor.heading + twist,
      Math.sin(actor.walk) * 0.13 * run
    );
    model.scale.set((1 + wobble - stretch * 0.4 + low * 0.8) * s, (1 - wobble - stretch * 0.5 - low) * s, (1 + wobble * 0.5 + stretch + low * 0.5) * s);

    if (dashing && Math.random() < dt * 60) {
      this.puff(actor.x, 0.12, actor.z, { count: 1, speed: 0.8, up: 0.9, size: 0.13, color: '#eaf8ff' });
    }

    actor.marker.visible = actor.alive && state.grounded && actor.landed;
    actor.marker.position.x = actor.x;
    actor.marker.position.z = actor.z;
    actor.marker.scale.setScalar(s);
  }

  _updateParticles(dt) {
    const d = this.dummy;
    d.rotation.set(0, 0, 0);
    let moved = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      moved = true;
      p.life -= dt;
      p.vy -= 11 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      d.position.set(p.x, p.y, p.z);
      d.scale.setScalar(p.life > 0 ? p.size * (p.life / p.maxLife) : 0);
      d.updateMatrix();
      this.particleMesh.setMatrixAt(i, d.matrix);
    }
    if (moved) this.particleMesh.instanceMatrix.needsUpdate = true;
  }

  _updateRipples(dt) {
    for (const r of this.ripples) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(0.3 + r.size * (1 - (1 - k) ** 2));
      r.mesh.material.opacity = 0.85 * (1 - k);
    }
  }

  /** Screen position (CSS px) above a player's head, foot: just below the feet. Null when they are out of the game. */
  getTagPosition(id) {
    const actor = this.actors.get(id);
    if (!actor || !actor.alive || actor.y < -0.5) return null;
    const v = this.tmpVec.set(actor.x, actor.y + (this.crownAt?.[0] === id ? 2.1 : 1.62) * actor.size, actor.z).applyMatrix4(this.stage.matrixWorld).project(this.camera);
    const [x, y] = [((v.x + 1) / 2) * this.width, ((1 - v.y) / 2) * this.height];
    v.set(actor.x, actor.y, actor.z + 0.95 * actor.size).applyMatrix4(this.stage.matrixWorld).project(this.camera);
    return { x, y, foot: ((1 - v.y) / 2) * this.height };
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
    this._fitCamera();
  }

  /** Move the camera as close as possible while the whole arena stays in frame at any aspect ratio. */
  _fitCamera() {
    const elevation = (this.camera.aspect < 1.1 ? 60 : 50) * (Math.PI / 180);
    const rim = [];
    for (const { x, y, ring } of ALL_SUMO_TILES) {
      if (ring !== this.ringCount) continue; // Only the outline matters
      const len = Math.hypot(x, y);
      const k = (len + 1.1) / len;
      rim.push([x * k, 0, y * k]);
      if (y < 0) rim.push([x, 1.9, y]); // Head and name tag of someone at the far edge
    }

    const place = (dist, targetZ) => {
      this.cameraTarget.set(0, 0, targetZ);
      this.cameraBase.set(0, Math.sin(elevation) * dist, targetZ + Math.cos(elevation) * dist);
      this.camera.position.copy(this.cameraBase);
      this.camera.lookAt(this.cameraTarget);
      this.camera.updateMatrixWorld();
      let maxX = 0;
      let minY = 1e9;
      let maxY = -1e9;
      for (const [x, y, z] of rim) {
        this.tmpVec.set(x, y, z).project(this.camera);
        maxX = Math.max(maxX, Math.abs(this.tmpVec.x));
        minY = Math.min(minY, this.tmpVec.y);
        maxY = Math.max(maxY, this.tmpVec.y);
      }
      return { maxX, minY, maxY };
    };

    let lo = 16;
    let hi = 90;
    let targetZ = 0;
    const placeCentered = (dist) => {
      let box = place(dist, targetZ);
      for (let i = 0; i < 6; i++) {
        targetZ -= (box.maxY + box.minY) * dist * 0.18;
        box = place(dist, targetZ);
      }
      return box;
    };
    for (let i = 0; i < 14; i++) {
      const dist = (lo + hi) / 2;
      const box = placeCentered(dist);
      if (box.maxX <= 0.97 && box.maxY - box.minY <= 1.9) hi = dist;
      else lo = dist;
    }
    placeCentered(hi);
    // The haze begins behind the arena, however far away the camera had to go
    this.scene.fog.near = Math.max(34, hi + this.ringCount * 1.8);
    this.scene.fog.far = this.scene.fog.near + 44;
  }

  dispose() {
    for (const actor of this.actors.values()) this._removeActor(actor);
    this.actors.clear();
    this.animals.dispose();
    this.props.dispose();
    this.tileMesh.dispose();
    this.particleMesh.dispose();
    this.sun.dispose();
    for (const r of this.disposables) r.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
