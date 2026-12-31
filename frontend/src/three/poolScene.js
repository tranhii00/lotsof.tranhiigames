import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CAROM_TABLE, POOL_TABLE, SPIN_LIMIT } from '../../shared/poolPhysics.js';
import { ballTexture, blobTexture, buildEnvironment } from './poolArt.js';
import { cueCamera, cueLine } from './poolCamera.js';
import { RAIL_W, buildTable, railTop } from './poolTable.js';

const TOP_FOV = 22;
const VIEW_FOV = 40;
const DROP_S = 0.45;
const PITCH = 0.36; // Of the view along the cue
const CUE_LENGTH = 1.42;
const GUIDE_FLOATS = 6 * 3 * 900; // Room for 900 quads
const UP_Z = new Vector3(0, 0, 1);

const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/**
 * The billiard table in 3D. Everything is given in table coordinates (metres, x along, y across, z up);
 * the board group turns them into three.js space. Draws only when something changed.
 */
export class PoolScene {
  constructor(container, { mode, lowPower = false, reducedMotion = false }) {
    this.container = container;
    this.lowPower = lowPower;
    this.reducedMotion = reducedMotion;
    this.disposables = [];
    this.dirty = true;
    this.view = 'top'; // See setView
    this.aim = { x: 0, y: 0, dx: 1, dy: 0 };
    this.pitch = PITCH;
    this.slope = 0; // Of the cue, see setCue
    this.yaw = 0;
    this.balls = new Map(); // id -> { mesh, blob, drop }
    this.size = { w: 1, h: 1 };

    const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(renderer.domElement);

    this.scene = new Scene();
    this.warm = false;
    this._lightRoom();
    // Phones drop the graphics memory of pages in the background; three.js restores everything but the painted room
    this.onRestored = () => {
      this._lightRoom();
      this.dirty = true;
    };
    renderer.domElement.addEventListener('webglcontextrestored', this.onRestored);
    this.scene.environmentIntensity = 0.55;
    this.board = new Group();
    this.board.rotation.x = -Math.PI / 2;
    this.scene.add(this.board);
    this.board.updateMatrixWorld();

    this.scene.add(new HemisphereLight('#fff8ea', '#3a4a5e', 0.85));
    const lamp = new DirectionalLight('#fff3dc', 2.35);
    lamp.position.set(-0.55, 3, -0.7);
    lamp.castShadow = true;
    lamp.shadow.mapSize.setScalar(lowPower ? 1024 : 2048);
    Object.assign(lamp.shadow.camera, { left: -1.75, right: 1.75, top: 1.1, bottom: -1.1, near: 1, far: 5 });
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.004;
    lamp.shadow.radius = 3;
    this.lamp = lamp;
    this.scene.add(lamp);

    this.camera = new PerspectiveCamera(TOP_FOV, 1, 0.03, 30);
    this.goal = { pos: new Vector3(), quat: new Quaternion(), fov: TOP_FOV };
    this.placed = false; // The first frame jumps straight to its place
    this.raycaster = new Raycaster();
    this.plane = new Plane(new Vector3(0, 1, 0), 0);
    this.tmp = { v: new Vector3(), w: new Vector3(), q: new Quaternion(), m: new Matrix4(), n: new Vector2() };

    this._setMode(mode);
    this._buildCue();
    this._buildGuide();
  }

  _lightRoom() {
    this.environment = buildEnvironment(this.renderer);
    this.scene.environment = this.environment.texture;
  }

  _track(resource) {
    this.disposables.push(resource);
    return resource;
  }

  _setMode(mode) {
    this.mode = mode;
    this.table = mode === 'carom' ? CAROM_TABLE : POOL_TABLE;
    const furniture = buildTable(this.table, (r) => this._track(r));
    this.floor = furniture.userData.floor;
    this.board.add(furniture);
    this.ballGeo = this._track(new SphereGeometry(this.table.R, this.lowPower ? 28 : 40, this.lowPower ? 18 : 26));
    this.blobGeo = this._track(new PlaneGeometry(this.table.R * 3.1, this.table.R * 3.1));
    this.blobMat = this._track(new MeshBasicMaterial({ map: this._track(blobTexture()), transparent: true, depthWrite: false }));
  }

  _buildCue() {
    const cue = new Group();
    const stick = new Group();
    const part = (from, to, r0, r1, color, roughness = 0.35, metalness = 0) => {
      const geo = this._track(new CylinderGeometry(r0, r1, to - from, 16));
      geo.rotateZ(-Math.PI / 2); // Along x, r0 end towards the tip
      const mesh = new Mesh(geo, this._track(new MeshStandardMaterial({ color, roughness, metalness })));
      mesh.position.x = -(from + to) / 2;
      mesh.castShadow = true;
      stick.add(mesh);
    };
    part(0, 0.009, 0.0056, 0.0062, '#2f6fb3', 0.95); // Chalked tip
    part(0.009, 0.034, 0.0062, 0.0064, '#f4f0e4');
    part(0.034, 0.74, 0.0064, 0.0096, '#dcb06c', 0.3);
    part(0.74, 0.765, 0.0097, 0.0099, '#d9d9de', 0.25, 0.9);
    part(0.765, 0.96, 0.0099, 0.0117, '#3a1208', 0.25);
    part(0.96, 1.22, 0.0118, 0.0134, '#1b1d24', 0.8); // Linen wrap
    part(1.22, 1.39, 0.0134, 0.0144, '#7c1d12', 0.22);
    part(1.39, CUE_LENGTH, 0.0145, 0.014, '#101114', 0.7);
    cue.add(stick);
    cue.visible = false;
    this.cue = cue;
    this.board.add(cue);
  }

  _buildGuide() {
    const geo = this._track(new BufferGeometry());
    this.guidePos = new Float32BufferAttribute(new Float32Array(GUIDE_FLOATS), 3).setUsage(DynamicDrawUsage);
    this.guideCol = new Float32BufferAttribute(new Float32Array((GUIDE_FLOATS / 3) * 4), 4).setUsage(DynamicDrawUsage);
    geo.setAttribute('position', this.guidePos);
    geo.setAttribute('color', this.guideCol);
    geo.setDrawRange(0, 0);
    this.guide = new Mesh(geo, this._track(new MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
    })));
    this.guide.frustumCulled = false;
    this.guide.renderOrder = 2;
    this.board.add(this.guide);
    this.guideAt = 0;
    this.paint = new Color();
  }

  // ── Balls ──────────────────────────────────────────────────────

  _ball(id) {
    let b = this.balls.get(id);
    if (b) return b;
    const mat = this._track(new MeshStandardMaterial({
      map: this._track(ballTexture(id, this.mode)), roughness: 0.11, envMapIntensity: 1.25,
    }));
    const mesh = new Mesh(this.ballGeo, mat);
    mesh.castShadow = true;
    const blob = new Mesh(this.blobGeo, this.blobMat);
    blob.renderOrder = 1;
    this.board.add(mesh, blob);
    b = { mesh, blob, drop: null, shown: false };
    this.balls.set(id, b);
    this._faceUp(b, id);
    return b;
  }

  /** Turns the printed number to the ceiling and upright on screen, not too neatly. */
  _faceUp(b, id) {
    const { q, v } = this.tmp;
    b.mesh.quaternion.setFromAxisAngle(v.set(1, 0, 0), 0.12 + ((id * 7) % 5) * 0.05);
    q.setFromAxisAngle(UP_Z, ((id * 37) % 11) * 0.09 - 0.45 - (this.portrait ? Math.PI / 2 : 0));
    b.mesh.quaternion.premultiply(q);
  }

  /** Puts exactly these balls on the cloth. @param fresh also turns their numbers up again */
  setBalls(list, { fresh = false } = {}) {
    const keep = new Set(list.map((b) => b.id));
    for (const [id, b] of this.balls) {
      if (!keep.has(id) && !b.drop) this._show(b, false);
    }
    for (const { id, x, y } of list) {
      const b = this._ball(id);
      if (fresh || !b.shown) this._faceUp(b, id);
      b.drop = null;
      this._show(b, true);
      this._move(b, x, y);
    }
    this.dirty = true;
    if (!this.warm) {
      // Also prepares what is still hidden (cue, guide); otherwise their first appearance stalls the game
      this.warm = true;
      this.renderer.compile(this.scene, this.camera);
    }
  }

  _show(b, on) {
    b.shown = on;
    b.mesh.visible = on;
    b.blob.visible = on;
  }

  _move(b, x, y, z = this.table.R) {
    b.mesh.position.set(x, y, z);
    b.blob.position.set(x, y, 0.0011);
  }

  moveBall(id, x, y, lift = 0) {
    this._move(this._ball(id), x, y, this.table.R + lift);
    this.dirty = true;
  }

  /** Copies positions out of a running simulation. */
  follow(sim) {
    for (const s of sim.balls) if (s.on) this._move(this._ball(s.id), s.x, s.y);
    this.dirty = true;
  }

  /** Rolls the pictures on the balls by the simulated spin. */
  spin(sim, dt) {
    const { q, v } = this.tmp;
    for (const s of sim.balls) {
      if (!s.on || !s.moving) continue;
      const w = Math.sqrt(s.wx * s.wx + s.wy * s.wy + s.wz * s.wz);
      if (w < 0.01) continue;
      q.setFromAxisAngle(v.set(s.wx / w, s.wy / w, s.wz / w), w * dt);
      this._ball(s.id).mesh.quaternion.premultiply(q).normalize();
    }
  }

  /** A ball falls into a pocket. */
  drop(id, sim, pocketIndex) {
    const b = this._ball(id);
    const s = sim.balls.find((k) => k.id === id);
    const k = this.table.pockets[pocketIndex];
    b.blob.visible = false;
    b.drop = { t: 0, x: s.x, y: s.y, vx: s.vx * 0.5, vy: s.vy * 0.5, k };
    this.dirty = true;
  }

  _runDrops(dt) {
    for (const b of this.balls.values()) {
      const d = b.drop;
      if (!d) continue;
      d.t += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      // The back of the pocket holds the ball
      const ox = d.x - d.k.x;
      const oy = d.y - d.k.y;
      const far = Math.hypot(ox, oy);
      const max = d.k.r - this.table.R * 0.95;
      if (far > max) {
        const pull = Math.min(1, dt * 26);
        d.x -= (ox / far) * (far - max) * pull;
        d.y -= (oy / far) * (far - max) * pull;
        d.vx *= 0.8;
        d.vy *= 0.8;
      }
      b.mesh.position.set(d.x, d.y, this.table.R - 3.2 * d.t * d.t - 0.05 * d.t);
      if (d.t > DROP_S) {
        b.drop = null;
        this._show(b, false);
      }
      this.dirty = true;
    }
  }

  // ── Cue stick ──────────────────────────────────────────────────

  /** @param gap distance between tip and ball in metres @param spin [s, t] as in the shot */
  setCue({ x, y, dx, dy, gap = 0.015, spin = [0, 0], opacity = 1 }) {
    const { R, halfL, halfW } = this.table;
    const reachS = spin[0] * SPIN_LIMIT * R;
    const reachT = spin[1] * SPIN_LIMIT * R;
    const balls = [...this.balls.values()].filter((b) => b.shown && !b.drop).map((b) => b.mesh.position);
    const tip = cueLine({ x, y, dx, dy, reachS, reachT, R, halfL, halfW, top: railTop(this.table), length: CUE_LENGTH, balls });
    this.slope = tip.slope;
    const lift = Math.atan(tip.slope);
    const slide = gap * Math.cos(lift);
    const { q } = this.tmp;
    this.cue.position.set(tip.x - dx * slide, tip.y - dy * slide, Math.max(0.009, tip.z + slide * tip.slope));
    this.cue.quaternion.setFromAxisAngle(UP_Z, Math.atan2(dy, dx));
    q.setFromAxisAngle(this.tmp.v.set(0, 1, 0), lift);
    this.cue.quaternion.multiply(q);
    this.cue.visible = opacity > 0;
    this.dirty = true;
  }

  hideCue() {
    if (this.cue.visible) this.dirty = true;
    this.cue.visible = false;
  }

  // ── Lines on the cloth ─────────────────────────────────────────

  beginGuide() {
    this.guideAt = 0;
  }

  _corner(x, y, alpha) {
    const i = this.guideAt;
    if ((i + 1) * 3 > GUIDE_FLOATS) return;
    this.guidePos.setXYZ(i, x, y, 0.0024);
    this.guideCol.setXYZW(i, this.paint.r, this.paint.g, this.paint.b, alpha);
    this.guideAt += 1;
  }

  /** @param fade opacity left at the far end of the line */
  line(points, width, color, alpha, fade = 1) {
    this.paint.set(color);
    let total = 0;
    for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    let done = 0;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-6) continue;
      const nx = (-(by - ay) / len) * (width / 2);
      const ny = ((bx - ax) / len) * (width / 2);
      const a0 = alpha * (1 - (1 - fade) * (done / total));
      done += len;
      const a1 = alpha * (1 - (1 - fade) * (done / total));
      this._corner(ax + nx, ay + ny, a0);
      this._corner(ax - nx, ay - ny, a0);
      this._corner(bx - nx, by - ny, a1);
      this._corner(ax + nx, ay + ny, a0);
      this._corner(bx - nx, by - ny, a1);
      this._corner(bx + nx, by + ny, a1);
    }
  }

  ring(x, y, r, width, color, alpha) {
    const points = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      points.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
    this.line(points, width, color, alpha);
  }

  area(x0, y0, x1, y1, color, alpha) {
    this.paint.set(color);
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) this._corner(x, y, alpha);
  }

  endGuide() {
    this.guide.geometry.setDrawRange(0, this.guideAt);
    this.guidePos.needsUpdate = true;
    this.guideCol.needsUpdate = true;
    this.dirty = true;
  }

  // ── Camera ─────────────────────────────────────────────────────

  get portrait() {
    return this.size.h > this.size.w;
  }

  /** @param view 'top' flat, 'cue' behind the cue ball, 'room' whole table along the shot, 'side' whole table, same left and right as 'top' */
  setView(view, { jump = false } = {}) {
    if (this.view !== view) this.dirty = true;
    this.view = view;
    if (jump) this.placed = false;
    this._aimCamera();
  }

  /** Where the player looks from in the 'cue' view. */
  setAim(x, y, dx, dy) {
    this.aim = { x, y, dx, dy };
    this.yaw = Math.atan2(dy, dx);
    this._aimCamera();
  }

  /** Back to the usual height of the eye. */
  level() {
    this.pitch = PITCH;
    this._aimCamera();
  }

  tilt(delta) {
    this.pitch = Math.max(0.16, Math.min(1.15, this.pitch + delta));
    this._aimCamera();
  }

  _look(px, py, pz, tx, ty, tz, ux, uy, uz, fov) {
    // Table to world: (x, y, z) -> (x, z, -y)
    const { m, v, w } = this.tmp;
    this.goal.pos.set(px, pz, -py);
    m.lookAt(this.goal.pos, v.set(tx, tz, -ty), w.set(ux, uz, -uy));
    this.goal.quat.setFromRotationMatrix(m);
    this.goal.fov = fov;
  }

  _aimCamera() {
    const { table, size } = this;
    const aspect = size.w / size.h;
    const hx = table.halfL + RAIL_W[table.id] + 0.012;
    const hy = table.halfW + RAIL_W[table.id] + 0.012;
    this.floor.visible = this.view !== 'top';
    if (this.view === 'top') {
      const t = Math.tan((TOP_FOV * Math.PI) / 360);
      const [w, h] = this.portrait ? [hy, hx] : [hx, hy];
      const height = Math.max(h / t, w / (t * aspect)) + railTop(table);
      // Upright phones: the head of the table, where the break is played, sits at the bottom
      if (this.portrait) this._look(0, 0, height, 0, 0, 0, 1, 0, 0, TOP_FOV);
      else this._look(0, 0, height, 0, 0, 0, 0, 1, 0, TOP_FOV);
      return;
    }
    if (this.view === 'cue') {
      const fov = this.portrait ? 54 : VIEW_FOV;
      const { pos, look } = cueCamera({ ...this.aim, pitch: this.pitch, portrait: this.portrait, aspect, fov, hx, hy, ballR: table.R, slope: this.slope });
      this._look(pos.x, pos.y, pos.z, look.x, look.y, look.z, 0, 0, 1, fov);
      return;
    }
    // Far enough to see every corner of the table
    const fov = this.portrait ? 50 : 34;
    const t = Math.tan((fov * Math.PI) / 360);
    const lift = this.portrait ? 1.16 : this.view === 'side' ? 0.92 : 0.6;
    const yaw = this.view === 'room' ? this.yaw : this.portrait ? 0 : Math.PI / 2;
    const cx = Math.cos(yaw);
    const cy = Math.sin(yaw);
    const cl = Math.cos(lift);
    const sl = Math.sin(lift);
    let far = 1;
    for (const sx of [-hx, hx]) {
      for (const sy of [-hy, hy]) {
        const fwd = sx * cx + sy * cy; // Along the view on the floor
        const side = sx * -cy + sy * cx;
        const depth = fwd * cl; // Added to the distance
        const up = fwd * sl;
        far = Math.max(far, Math.abs(side) / (t * aspect) - depth, Math.abs(up) / t - depth);
      }
    }
    far *= 1.06;
    // The near half looks bigger than the far one: upright, look a little nearer so the table is in the middle
    const long = Math.abs(hx * cx) + Math.abs(hy * cy);
    const nearer = this.portrait ? (long * long * cl) / far : 0;
    this._look(-cx * cl * far, -cy * cl * far, sl * far - 0.05, -cx * nearer, -cy * nearer, -0.05, 0, 0, 1, fov);
  }

  resize(width, height) {
    this.size = { w: Math.max(1, width), h: Math.max(1, height) };
    const maxPixels = this.lowPower ? 1_300_000 : 2_300_000;
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(maxPixels / (this.size.w * this.size.h)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.size.w, this.size.h);
    this.placed = false;
    this._aimCamera();
    this.dirty = true;
  }

  // ── Between screen and table ───────────────────────────────────

  /** Table point under the pointer, at the height of the balls' centres. */
  pick(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const { n, v } = this.tmp;
    n.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(n, this.camera);
    this.plane.constant = -this.table.R;
    const hit = this.raycaster.ray.intersectPlane(this.plane, v);
    return hit ? { x: hit.x, y: -hit.z } : null;
  }

  /** Pixel position inside the container of a table point. */
  project(x, y, z = this.table.R) {
    const v = this.tmp.v.set(x, z, -y).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  /** Call every animation frame. Returns true when a picture was drawn. */
  frame(dt) {
    this._runDrops(dt);
    const { camera, goal } = this;
    const moved = camera.position.distanceToSquared(goal.pos) > 1e-9 || Math.abs(camera.quaternion.dot(goal.quat)) < 0.9999999 || Math.abs(camera.fov - goal.fov) > 0.01;
    if (!this.placed || moved) {
      const k = !this.placed || this.reducedMotion ? 1 : damp(this.view === 'cue' ? 9 : 4.5, dt);
      camera.position.lerp(goal.pos, k);
      camera.quaternion.slerp(goal.quat, k);
      camera.fov += (goal.fov - camera.fov) * k;
      camera.aspect = this.size.w / this.size.h;
      camera.updateProjectionMatrix();
      this.placed = true;
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.dirty = false;
    this.renderer.render(this.scene, camera);
    return true;
  }

  dispose() {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onRestored);
    this.lamp.dispose();
    this.environment.dispose();
    for (const r of this.disposables) r.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
