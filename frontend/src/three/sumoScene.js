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
import { ALL_SUMO_TILES, SUMO_TILES, TILE_GONE, TILE_SOLID, TILE_WARN } from '../../shared/sumoPhysics.js';
import { SUMO_CONFIG } from '../../shared/protocol.js';
import { AnimalFactory } from './sumoAnimals.js';

const GRAVITY = 26;
const WATER_Y = -7;
const TILE_HEIGHT = 0.7;
const SKY = '#143056';
const ICE_TONES = ['#e8f7ff', '#c9ebfd', '#aedff8'].map((c) => new Color(c));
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
    this.animals = new AnimalFactory();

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
    water.rotation.x = -Math.PI / 2;
    water.position.y = WATER_Y;
    this.scene.add(water);

    // Icebergs on the horizon give the otherwise empty sea some depth
    const bergGeo = this._track(new ConeGeometry(1, 1, 5));
    const bergMat = this._track(
      new MeshLambertMaterial({ color: '#cfeaff', flatShading: true })
    );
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
      tone: ICE_TONES[(((t.q - t.r) % 3) + 3) % 3],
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
    this.scene.add(this.tileMesh);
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

  /** @param players [{ id, avatarId, color, alive, x, y, me }] me: draw the extra ring around this one */
  resetRound(players, tileStates, { intro = false } = {}) {
    this.celebrating = null;
    this.shake = 0;
    for (const actor of this.actors.values()) this._removeActor(actor);
    this.actors.clear();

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
      this.scene.add(root, marker);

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
      });
      root.visible = p.alive;
      marker.visible = false;
    });

    const tileCount = tileStates.length || SUMO_TILES.length;
    this._setRings(ALL_SUMO_TILES[tileCount - 1].ring);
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
    const reach = rings > SUMO_CONFIG.RINGS ? 12.4 : 10.5;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    this.sun.shadow.camera.updateProjectionMatrix();
    if (this.width) this._fitCamera();
  }

  _removeActor(actor) {
    this.scene.remove(actor.root, actor.marker);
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
      if (next === TILE_WARN) cracked++;
      if (next === TILE_GONE) {
        this.puff(t.x, 0, t.z, { count: 3, color: '#e8f7ff', speed: 1.8, size: 0.14 });
      }
      t.state = next;
      t.settled = false;
    }
    return cracked;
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

  bump(x, z, power, { ids = [], strong = false } = {}) {
    const k = Math.min(1, power / 16);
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
  update(dt, states) {
    this.time += dt;
    this._updateTiles(dt);
    for (const [id, actor] of this.actors) this._updateActor(id, actor, states[id], dt);
    this._updateParticles(dt);
    this._updateRipples(dt);

    this.camera.position.copy(this.cameraBase);
    if (this.shake > 0.004) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = damp(this.shake, 0, 9, dt);
    }
    this.camera.lookAt(this.cameraTarget);
    this.renderer.render(this.scene, this.camera);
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
    if (actor.gone) return;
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
        this.ripple(actor.x, WATER_Y + 0.06, actor.z, 4.5, 0.9);
        this.puff(actor.x, WATER_Y, actor.z, { count: 26, speed: 3.6, up: 7.5, size: 0.2, color: '#bfe6ff' });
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
    const stretch = dashing ? 0.2 : 0;

    let hop = Math.abs(Math.sin(actor.walk)) * 0.09 * run;
    let twist = 0;
    if (this.celebrating?.has(id)) {
      hop = Math.abs(Math.sin(this.time * 6)) * 0.75;
      twist = this.time * 5;
    }
    actor.root.position.set(actor.x, actor.y + hop, actor.z);
    model.rotation.set(
      inputLen * run * (dashing ? 0.5 : 0.2) + actor.spin,
      actor.heading + twist,
      Math.sin(actor.walk) * 0.13 * run
    );
    model.scale.set(1 + wobble - stretch * 0.4, 1 - wobble - stretch * 0.5, 1 + wobble * 0.5 + stretch);

    if (dashing && Math.random() < dt * 60) {
      this.puff(actor.x, 0.12, actor.z, { count: 1, speed: 0.8, up: 0.9, size: 0.13, color: '#eaf8ff' });
    }

    actor.marker.visible = actor.alive && state.grounded && actor.landed;
    actor.marker.position.x = actor.x;
    actor.marker.position.z = actor.z;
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

  /** Screen position (CSS px) above a player's head, or null when they are out of the game. */
  getTagPosition(id) {
    const actor = this.actors.get(id);
    if (!actor || !actor.alive || actor.y < -0.5) return null;
    const v = this.tmpVec.set(actor.x, actor.y + 1.62, actor.z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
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
  }

  dispose() {
    for (const actor of this.actors.values()) this._removeActor(actor);
    this.actors.clear();
    this.animals.dispose();
    this.tileMesh.dispose();
    this.particleMesh.dispose();
    this.sun.dispose();
    for (const r of this.disposables) r.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
