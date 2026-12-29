import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Matrix4,
  Scene,
  ShapeGeometry,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BELT_L, BELT_R, BOOST, CRACKED, CRATE, EMPTY, ICE, ROW, SPRING, TUNE, crossSection } from '../../shared/tunnelRules.js';
import { AnimalFactory } from './sumoAnimals.js';
import * as art from './tunnelArt.js';

const BEHIND = 5; // Rows kept behind the runner
const AHEAD = 48;
const ROWS = BEHIND + AHEAD;
const MAX_COLS = 24;
const MAX_CRATES = 300;
const MAX_BITS = 170;
const FLOATERS = 46;
const MAX_PIXELS = 1_250_000;
const BEND = 0.0021;
const CLEAR_VIEW = 1.5; // Nobody else so close to the line from the camera to my runner

const damp = (now, to, rate, dt) => now + (to - now) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);

const TILE_OF = { [CRACKED]: art.TILE_CRACKED, [BOOST]: art.TILE_BOOST, [SPRING]: art.TILE_SPRING, [ICE]: art.TILE_ICE, [BELT_L]: art.TILE_BELT_L, [BELT_R]: art.TILE_BELT_R };

/** The race inside the lantern. Give it the source of the race every frame; it knows nothing about rules or networks. */
export class TunnelScene {
  constructor(container, { lowPower = false, reducedMotion = false } = {}) {
    this.container = container;
    this.still = reducedMotion;
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2);
    container.appendChild(this.renderer.domElement);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(66, 1, 0.1, 400);
    this.time = 0;
    this.shake = 0;
    this.roll = 0;
    this.cam = { a: 0, b: 0, s: 0, zoom: 0 };
    this.focus = null;
    this.actors = new Map();
    this.disposables = [];
    this.uniforms = { uBend: { value: new Vector2() }, uFrom: { value: 0 }, uTime: { value: 0 } };
    this.animals = new AnimalFactory();
    this._bend(this.animals.material);
    this.dummy = new Object3D();
    this.v = new Vector3();
    this.m = new Matrix4();
    this.q = new Quaternion();

    this.scene.fog = new Fog('#000000', 34, 98);
    this.light = new HemisphereLight('#fff4e2', '#8a5a86', 3);
    this.scene.add(this.light);
    this.glowMap = this._track(art.paintGlow());
    this._buildPanels();
    this._buildRibs();
    this._buildCrates();
    this._buildGifts();
    this._buildSky();
    this._buildBits();
    this.setLook(0);
  }

  _track(x) {
    this.disposables.push(x);
    return x;
  }

  /** Far things bend away sideways, so the straight tunnel of the rules winds through the sky. */
  _bend(material, extra = null) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec2 uBend;\nuniform float uFrom;\nuniform float uTime;\n${extra?.head || ''}`)
        .replace(
          '#include <project_vertex>',
          `vec4 mvPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          vec4 bent = modelMatrix * mvPosition;
          float far = max(0.0, uFrom - bent.z);
          bent.xy += uBend * far * far;
          mvPosition = viewMatrix * bent;
          gl_Position = projectionMatrix * mvPosition;`
        );
      if (extra?.vertex) shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', extra.vertex);
      if (extra?.fragment) shader.fragmentShader = extra.fragment(shader.fragmentShader);
    };
    material.customProgramCacheKey = () => (extra ? extra.key : 'bend');
    return material;
  }

  _bentPoint(x, y, z) {
    const far = Math.max(0, this.uniforms.uFrom.value - z);
    const b = this.uniforms.uBend.value;
    return this.v.set(x + b.x * far * far, y + b.y * far * far, z);
  }

  _buildPanels() {
    const box = this._track(new BoxGeometry(1, 1, 1));
    // Only the inside carries the picture; the edges are darker paper
    const shade = new Float32Array(24 * 3);
    for (let i = 0; i < 24; i++) shade.fill(i >= 8 && i < 12 ? 1 : i >= 12 && i < 16 ? 0.5 : 0.62, i * 3, i * 3 + 3);
    box.setAttribute('color', new BufferAttribute(shade, 3));
    const count = ROWS * MAX_COLS;
    this.tileAt = new InstancedBufferAttribute(new Float32Array(count), 1);
    box.setAttribute('tile', this.tileAt);
    const material = this._bend(new MeshBasicMaterial({ map: this._track(art.paintPanels()), vertexColors: true }), {
      key: 'panel',
      head: 'attribute float tile;\nvarying float vWave;',
      vertex: `#include <uv_vertex>
        vec2 spot = vec2(mod(tile, ${art.ATLAS}.0), floor(tile / ${art.ATLAS}.0));
        vMapUv = (vec2(spot.x, ${art.ATLAS - 1}.0 - spot.y) + uv * 0.984 + 0.008) / ${art.ATLAS}.0;
        vWave = 0.9 + 0.13 * sin((instanceMatrix[3].z) * 0.21 + uTime * 2.6);`,
      fragment: (code) => code.replace('#include <common>', '#include <common>\nvarying float vWave;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vWave;'),
    });
    this.panels = new InstancedMesh(box, this._track(material), count);
    this.panels.frustumCulled = false;
    this.panels.setColorAt(0, new Color('#fff'));
    this.scene.add(this.panels);
  }

  /** Bamboo along every corner, and a golden hoop where a section begins. */
  _buildRibs() {
    const rib = this._track(new CylinderGeometry(0.085, 0.085, 1, 6).rotateX(Math.PI / 2));
    this.ribMaterial = this._track(this._bend(new MeshBasicMaterial({ color: '#ffffff' })));
    this.ribs = new InstancedMesh(rib, this.ribMaterial, ROWS * 8);
    this.hoops = new InstancedMesh(this._track(new CylinderGeometry(0.16, 0.16, 1, 8).rotateZ(Math.PI / 2)), this._track(this._bend(new MeshBasicMaterial({ color: '#ffd76a' }))), 64);
    for (const mesh of [this.ribs, this.hoops]) {
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
  }

  _buildCrates() {
    this.crates = new InstancedMesh(this._track(new BoxGeometry(1, 0.86, 1.3)), this._track(this._bend(new MeshBasicMaterial({ map: this._track(art.paintCrate()) }))), MAX_CRATES);
    this.crates.frustumCulled = false;
    this.scene.add(this.crates);
  }

  _lanternGeometry() {
    const parts = [
      [new SphereGeometry(0.42, 12, 9).scale(1, 0.86, 1), '#ffffff'],
      [new CylinderGeometry(0.2, 0.2, 0.12, 10).translate(0, 0.38, 0), '#7a3b1d'],
      [new CylinderGeometry(0.2, 0.2, 0.12, 10).translate(0, -0.38, 0), '#7a3b1d'],
      [new CylinderGeometry(0.03, 0.07, 0.3, 6).translate(0, -0.58, 0), '#ffd76a'],
    ].map(([geo, color]) => {
      const c = new Color(color);
      const n = geo.attributes.position.count;
      const rgb = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        // Lighter in the middle, as if a candle burned inside
        const k = color === '#ffffff' ? 1.05 - Math.abs(geo.attributes.position.getY(i)) * 0.9 : 1;
        rgb.set([c.r * k, c.g * k, c.b * k], i * 3);
      }
      return geo.setAttribute('color', new BufferAttribute(rgb, 3));
    });
    const whole = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    return this._track(whole);
  }

  _buildGifts() {
    this.lantern = this._lanternGeometry();
    this.gifts = new Map(); // row -> group
    this.giftMaterial = this._track(this._bend(new MeshBasicMaterial({ vertexColors: true, color: '#ffe08a' })));
    this.giftGlow = this._track(new SpriteMaterial({ map: this.glowMap, color: '#ffd76a', blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.75, fog: false }));
  }

  _buildSky() {
    this.skyMaterial = this._track(new MeshBasicMaterial({ side: BackSide, fog: false, depthWrite: false }));
    this.sky = new Mesh(this._track(new SphereGeometry(200, 32, 20)), this.skyMaterial);
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this.floatMaterial = this._track(new MeshBasicMaterial({ vertexColors: true, fog: false }));
    this.floats = new InstancedMesh(this._lanternGeometry(), this.floatMaterial, FLOATERS);
    this.floats.frustumCulled = false;
    this.scene.add(this.floats);
    this.floating = Array.from({ length: FLOATERS }, (_, i) => ({ a: (i * 2.399) % (Math.PI * 2), r: rand(9, 38), z: (i / FLOATERS) * 150, size: rand(1, 3.4), phase: rand(0, 9) }));
  }

  _buildBits() {
    this.bits = Array.from({ length: MAX_BITS }, () => ({ life: 0, age: 1 }));
    this.nextBit = 0;
    this.bitMesh = new InstancedMesh(this._track(new IcosahedronGeometry(1, 0)), this._track(this._bend(new MeshBasicMaterial())), MAX_BITS);
    this.bitMesh.frustumCulled = false;
    this.bitMesh.setColorAt(0, new Color('#fff'));
    this.scene.add(this.bitMesh);
  }

  setLook(i) {
    const look = art.LOOKS[i % art.LOOKS.length];
    if (this.look === look) return;
    this.look = look;
    this.skyMaterial.map?.dispose();
    this.skyMaterial.map = art.paintSky(look);
    this.skyMaterial.needsUpdate = true;
    this.scene.fog.color.set(look.sky[1]);
    this.scene.background = this.scene.fog.color;
    this.tones = look.paper.map((c) => new Color(c));
    this.white = new Color('#ffffff');
    this.dark = new Color('#6d6470');
    this.ribMaterial.color.set(look.rib);
    this.floatMaterial.color.set(look.glow);
  }

  /** people: [{ id, avatar, color }]. */
  setRace(source, people, look) {
    this.source = source;
    this.setLook(look);
    this.crumble = new Map();
    for (const actor of this.actors.values()) this._drop(actor);
    this.actors.clear();
    for (const g of this.gifts.values()) this.scene.remove(g);
    this.gifts.clear();
    for (const p of people) this.actors.set(p.id, this._makeActor(p));
    const me = source.runner() || source.race.runners[0];
    this.roll = me.f * source.course.turn;
    this.cam = { a: 0, b: -source.course.R + 2.5, s: me.s, zoom: 1 };
    this.finish = [];
  }

  /** Prepares every material before the race starts, so nothing stutters later. */
  warm() {
    this.renderer.compile(this.scene, this.camera);
  }

  _makeActor({ id, avatar, color }) {
    const root = new Group();
    const body = new Group();
    const model = this.animals.build(avatar, color);
    model.castShadow = false;
    model.rotation.y = Math.PI; // Runs away from the camera
    model.position.y = 0.16;
    body.add(model);
    const own = [];
    const mat = (m) => {
      own.push(m);
      return this._bend(m);
    };
    const shoeGeo = (this.shoeGeo ??= this._track(new SphereGeometry(1, 10, 8).scale(0.2, 0.14, 0.31)));
    const shoeMat = mat(new MeshLambertMaterial({ color }));
    const feet = [-0.24, 0.24].map((x) => {
      const foot = new Mesh(shoeGeo, shoeMat);
      foot.position.set(x, 0.13, 0);
      root.add(foot);
      return foot;
    });
    root.add(body);
    root.scale.setScalar(0.68);

    const shadow = new Mesh((this.shadowGeo ??= this._track(new CircleGeometry(0.5, 20).rotateX(-Math.PI / 2))), mat(new MeshBasicMaterial({ color: '#1a0a1e', transparent: true, opacity: 0.4, depthWrite: false })));
    const bubble = new Mesh((this.bubbleGeo ??= this._track(new SphereGeometry(1.15, 18, 14))), mat(new MeshBasicMaterial({ color: '#ff9ed2', transparent: true, opacity: 0.3, depthWrite: false, blending: AdditiveBlending })));
    bubble.position.y = 0.75;
    const wingGeo = (this.wingGeo ??= this._track(new ShapeGeometry(new Shape().moveTo(0, 0).quadraticCurveTo(0.5, 0.9, 1.35, 0.72).quadraticCurveTo(1.2, 0.1, 0, -0.12))));
    const wingMat = mat(new MeshBasicMaterial({ color: '#c9f6ff', transparent: true, opacity: 0.72, side: DoubleSide, depthWrite: false }));
    const wings = [1, -1].map((side) => {
      const wing = new Mesh(wingGeo, wingMat);
      wing.scale.x = side;
      wing.position.set(side * 0.18, 0.85, 0.5);
      root.add(wing);
      return wing;
    });
    const halo = new Mesh((this.haloGeo ??= this._track(new TorusGeometry(0.42, 0.05, 6, 20).rotateX(Math.PI / 2))), mat(new MeshBasicMaterial({ color: '#ffe25a' })));
    halo.position.y = 1.75;
    root.add(bubble, halo);
    this.scene.add(root, shadow);
    return { id, color: new Color(color), root, body, feet, shadow, bubble, wings, halo, own, up: null, phase: rand(0, 6), squash: 0, tag: null, air: 0, lean: 0 };
  }

  _drop(actor) {
    this.scene.remove(actor.root, actor.shadow);
    for (const m of actor.own) m.dispose();
  }

  resize(width, height) {
    const ratio = Math.min(this.maxRatio, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.size = [width, height];
    this.camera.aspect = width / height;
    // Upright phones see as much to the sides as wide ones
    this.baseFov = this.camera.aspect >= 1.2 ? 66 : Math.min(98, (Math.atan(Math.tan((66 * Math.PI) / 360) * (1.2 / this.camera.aspect)) * 360) / Math.PI);
    this.camera.updateProjectionMatrix();
  }

  bit(o) {
    const b = this.bits[this.nextBit];
    this.nextBit = (this.nextBit + 1) % MAX_BITS;
    Object.assign(b, { age: 0, life: 0.6, vx: 0, vy: 0, vz: 0, size: 0.1, color: '#ffffff' }, o);
  }

  burst(actor, n, color, speed = 3) {
    if (!actor?.last) return;
    const [x, y, z] = actor.last;
    for (let i = 0; i < n; i++) this.bit({ x, y, z: z + rand(-0.3, 0.3), vx: rand(-speed, speed), vy: rand(-speed, speed), vz: rand(-speed, speed) - (actor.vs || 0) * 0.6, size: rand(0.05, 0.13), color: Array.isArray(color) ? color[i % color.length] : color, life: rand(0.35, 0.8) });
  }

  play(e) {
    const actor = this.actors.get(e.id);
    if (!actor) return;
    if (e.k === 'land') {
      actor.squash = Math.min(0.4, 0.05 * (e.v || 3));
      if (e.v > 4) this.burst(actor, 5, this.look.rib, 1.6);
    } else if (e.k === 'jump' || e.k === 'flap') actor.squash = -0.25;
    else if (e.k === 'spring' || e.k === 'flip') this.burst(actor, 14, ['#ffd76a', '#ff6b7d'], 4);
    else if (e.k === 'boost') this.burst(actor, 8, ['#fff27a', '#ff9a1f'], 2.4);
    else if (e.k === 'crate' || e.k === 'zap') {
      this.burst(actor, 12, e.k === 'zap' ? ['#fff27a', '#ffffff'] : ['#c47a3f', '#ffd76a'], 4);
      if (actor.me) this.shake = 0.35;
    } else if (e.k === 'saved') this.burst(actor, 18, ['#ff9ed2', '#ffffff'], 4);
    else if (e.k === 'gift') this.burst(actor, 10, ['#ffd76a', '#ffffff'], 3);
    else if (e.k === 'done') {
      for (let i = 0; i < 40; i++) this.burst(actor, 1, ['#ff6b7d', '#ffd76a', '#6be0ff', '#9dffb0'][i % 4], 6);
    }
  }

  // ── Every frame ────────────────────────────────────────────────
  update(dt, focusId) {
    this.time += dt;
    const { source } = this;
    if (!source?.race || !this.size) return;
    const { course } = source;
    const list = source.actors();
    const lead = list.find((a) => a.id === focusId) || list[0];
    this._moveCamera(dt, lead, course);
    this.uniforms.uTime.value = this.time;
    const s = this.cam.s;
    // The tunnel swings slowly from one side to the other
    this.uniforms.uBend.value.set(Math.sin(s * 0.0127 + 0.6) * BEND, (Math.sin(s * 0.0093) + 0.25) * BEND * 0.8);
    this.uniforms.uFrom.value = -(s + 5);
    this._drawPanels(course, source.world, lead.r);
    this._drawGifts(course, source.runner(lead.id));
    for (const a of list) {
      this._drawActor(dt, a, course);
      if (list.length > 4) this._clearView(a, lead);
    }
    this._drawSky(dt);
    this._drawBits(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _moveCamera(dt, { r, pos }, course) {
    const { turn, R, W } = course;
    const goal = r.f * turn;
    const diff = Math.atan2(Math.sin(goal - this.roll), Math.cos(goal - this.roll));
    this.roll += diff * (1 - Math.exp(-(this.still ? 14 : 8.5) * dt));
    // My place as seen from the wall the camera is turned to
    const co = Math.cos(this.roll);
    const si = Math.sin(this.roll);
    const right = pos[0] * co + pos[1] * si;
    const up = Math.max(-R - 1, -pos[0] * si + pos[1] * co);
    const c = this.cam;
    c.a = damp(c.a, Math.max(-W * 0.4, Math.min(W * 0.4, right * 0.72)), 9, dt);
    c.b = damp(c.b, -R + 2.35 + Math.min(R * 0.9, (up + R) * 0.55), 7, dt);
    c.s = Math.abs(-pos[2] - c.s) > 14 ? -pos[2] : damp(c.s, -pos[2], 16, dt);
    c.zoom = damp(c.zoom, r.boost > 0 && !this.still ? 1 : 0, 4, dt);
    this.shake = Math.max(0, this.shake - dt);
    const jolt = this.still ? 0 : this.shake * 0.5;
    const place = (a, b, z) => this.v.set(a * co - b * si, a * si + b * co, z).clone();
    const eye = place(c.a + rand(-jolt, jolt), c.b + rand(-jolt, jolt), -c.s + 4.9);
    const at = place(c.a * 0.75 + right * 0.12, c.b - 1.05, -c.s - 7);
    this.camera.position.copy(eye);
    this.camera.up.set(-si, co, 0);
    this.camera.lookAt(at);
    const fov = this.baseFov + c.zoom * 9;
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.light.position.set(-si, co, 0.4);
  }

  _drawPanels(course, world, me) {
    const { sides, lanes, lane, cols, R, W, cos, sin } = course;
    const first = Math.floor(me.s / ROW) - BEHIND;
    const m = this.panels.instanceMatrix.array;
    const colors = this.panels.instanceColor.array;
    const tiles = this.tileAt.array;
    let n = 0;
    let crates = 0;
    let ribs = 0;
    const now = me.tick;
    const from = -this.cam.s;
    for (let k = 0; k < ROWS; k++) {
      const row = first + k;
      const z = -(row + 0.5) * ROW;
      // Far panels fly in and close up with the rest
      const d = Math.max(0, from - z - 58) / 40;
      const open = d * d * 9;
      const line = course.row(row);
      const ring = course.starts.includes(row) || course.starts.includes(row - 1);
      for (let col = 0; col < cols; col++) {
        const type = line[col];
        if (type === EMPTY) continue;
        const f = Math.floor(col / lanes);
        const co = cos[f];
        const si = sin[f];
        const a = (col % lanes + 0.5) * lane - W / 2;
        let out = 0.09 + open;
        let shrink = 0.965;
        let wobble = 0;
        if (type === CRACKED) {
          const t = world.cracks.get(row * cols + col);
          if (t !== undefined && now >= t && now < t + world.crackBack) {
            const age = now - t;
            if (age < TUNE.CRACK_DELAY) wobble = Math.sin(age * 2.2) * 0.07;
            else {
              const fall = (age - TUNE.CRACK_DELAY) / 60;
              if (fall > 1.1) continue;
              out += fall * fall * 14 + fall * 2;
              shrink *= 1 - fall * 0.7;
            }
          }
        }
        const b = -R - out + wobble;
        const i = n * 16;
        const w = lane * shrink;
        m[i] = co * w; m[i + 1] = si * w; m[i + 2] = 0; m[i + 3] = 0;
        m[i + 4] = -si * 0.18; m[i + 5] = co * 0.18; m[i + 6] = 0; m[i + 7] = 0;
        m[i + 8] = 0; m[i + 9] = 0; m[i + 10] = ROW * shrink; m[i + 11] = 0;
        m[i + 12] = a * co - b * si; m[i + 13] = a * si + b * co; m[i + 14] = z; m[i + 15] = 1;
        let tint = this.white;
        const special = TILE_OF[type];
        if (row >= course.end && row < course.end + 2) tiles[n] = art.TILE_FINISH;
        else if (special !== undefined) tiles[n] = special;
        else if (ring) tiles[n] = art.TILE_RING;
        else {
          const h = (row * 73 + col * 151) % 23;
          tiles[n] = h === 3 ? art.TILE_FISH : h === 11 ? art.TILE_LOTUS : art.TILE_PLAIN;
          tint = this.tones[(row + col) & 1];
        }
        colors[n * 3] = tint.r;
        colors[n * 3 + 1] = tint.g;
        colors[n * 3 + 2] = tint.b;
        n++;
        if (type === CRATE && crates < MAX_CRATES) {
          const h = -R + 0.43 - open;
          this.dummy.position.set(a * co - h * si, a * si + h * co, z);
          this.dummy.rotation.set(0, 0, f * course.turn);
          this.dummy.scale.set(lane * 0.82, 1, 1);
          this.dummy.updateMatrix();
          this.crates.setMatrixAt(crates++, this.dummy.matrix);
        }
      }
      const out = R / Math.cos(course.turn / 2) + 0.1 + open;
      for (let f = 0; f < sides; f++) {
        const angle = (f + 0.5) * course.turn - Math.PI / 2;
        this.dummy.position.set(Math.cos(angle) * out, Math.sin(angle) * out, z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, ROW);
        this.dummy.updateMatrix();
        this.ribs.setMatrixAt(ribs++, this.dummy.matrix);
      }
    }
    this.panels.count = n;
    this.crates.count = crates;
    this.ribs.count = ribs;
    let hoops = 0;
    for (const row of [...course.starts, course.end]) {
      if (row < first || row > first + ROWS || row === 0) continue;
      for (let f = 0; f < sides && hoops < 64; f++) {
        const h = -R - 0.16;
        this.dummy.position.set(-h * sin[f], h * cos[f], -row * ROW);
        this.dummy.rotation.set(0, 0, f * course.turn);
        this.dummy.scale.set(W + 0.4, 1, 1);
        this.dummy.updateMatrix();
        this.hoops.setMatrixAt(hoops++, this.dummy.matrix);
      }
    }
    this.hoops.count = hoops;
    for (const mesh of [this.panels, this.crates, this.ribs, this.hoops]) mesh.instanceMatrix.needsUpdate = true;
    this.panels.instanceColor.needsUpdate = true;
    this.tileAt.needsUpdate = true;
  }

  _drawGifts(course, me) {
    const here = Math.floor(me.s / ROW);
    for (const [row, col] of course.gifts) {
      const near = row > here - 4 && row < here + 44 && row > me.giftRow;
      let g = this.gifts.get(row);
      if (!near) {
        if (g) {
          this.scene.remove(g);
          this.gifts.delete(row);
        }
        continue;
      }
      if (!g) {
        g = new Group();
        g.add(new Mesh(this.lantern, this.giftMaterial), new Sprite(this.giftGlow));
        g.children[1].scale.setScalar(2.6);
        this.gifts.set(row, g);
        this.scene.add(g);
      }
      const f = Math.floor(col / course.lanes);
      const [x, y] = crossSection(course, f, (col % course.lanes + 0.5) * course.lane, 0.85 + Math.sin(this.time * 3 + row) * 0.12);
      const z = -(row + 0.5) * ROW;
      // The lantern bends in its shader, the glow does not know about it
      g.position.set(x, y, z);
      g.rotation.z = f * course.turn;
      const p = this._bentPoint(x, y, z);
      const dx = p.x - x;
      const dy = p.y - y;
      const co = Math.cos(-g.rotation.z);
      const si = Math.sin(-g.rotation.z);
      g.children[1].position.set(dx * co - dy * si, dx * si + dy * co, 0);
      g.children[0].rotation.y = this.time * 1.8;
    }
  }

  _drawActor(dt, { id, me, r, pos }, course) {
    const actor = this.actors.get(id);
    if (!actor) return;
    actor.me = me;
    const gone = r.state === 'out' || this.source.race.gone?.[id];
    actor.root.visible = !gone;
    actor.shadow.visible = !gone && r.state !== 'lost';
    if (gone) {
      actor.tag = null;
      return;
    }
    actor.last = pos;
    actor.vs = r.vs;
    const goal = r.f * course.turn;
    actor.up = actor.up === null ? goal : actor.up + Math.atan2(Math.sin(goal - actor.up), Math.cos(goal - actor.up)) * (1 - Math.exp(-11 * dt));
    const { root, body } = actor;
    root.position.set(...pos);
    root.rotation.set(0, 0, actor.up);
    // Coming back after a fall: blinks for a moment
    root.visible = !(r.immune > 0 && r.stun <= 0 && Math.floor(r.immune / 5) % 2 && r.state === 'run');

    const running = r.state !== 'lost' && r.ground;
    actor.phase += dt * r.vs * 1.55;
    const beat = Math.sin(actor.phase);
    actor.squash = damp(actor.squash, 0, 9, dt);
    actor.lean = damp(actor.lean, r.vx, 12, dt);
    body.position.y = running ? Math.abs(beat) * 0.1 : 0.06;
    body.scale.set(1 + actor.squash * 0.5, 1 - actor.squash, 1 + actor.squash * 0.5);
    body.rotation.set(r.state === 'lost' ? this.time * 7 : -0.16 - Math.min(0.14, r.vs * 0.008), -actor.lean * 0.06, -actor.lean * 0.05 + (running ? beat * 0.07 : 0));
    if (r.stun > 0) body.rotation.z += Math.sin(this.time * 22) * 0.18;
    actor.feet.forEach((foot, i) => {
      const a = actor.phase + i * Math.PI;
      if (running) foot.position.set(i ? 0.24 : -0.24, 0.13 + Math.max(0, Math.sin(a)) * 0.26, Math.cos(a) * 0.38);
      else foot.position.set(i ? 0.26 : -0.26, 0.2, i ? 0.28 : -0.22);
    });
    actor.bubble.visible = r.shield > 0;
    actor.bubble.scale.setScalar(1 + Math.sin(this.time * 4) * 0.03);
    const flap = r.wings > 0 && (r.wings > 90 || Math.floor(r.wings / 7) % 2);
    actor.wings.forEach((w, i) => {
      w.visible = Boolean(flap);
      w.rotation.y = (i ? -1 : 1) * (0.5 + Math.sin(this.time * (r.ground ? 9 : 26)) * 0.45);
    });
    actor.halo.visible = r.stun > 0;
    actor.halo.rotation.y += dt * 9;
    actor.halo.rotation.x = 0.3;

    const [sx, sy] = crossSection(course, r.f, r.x, 0.02);
    actor.shadow.position.set(sx, sy, pos[2]);
    actor.shadow.rotation.set(0, 0, goal);
    actor.shadow.scale.setScalar(Math.max(0.35, 1 - Math.max(0, r.h) * 0.16));
    if (r.boost > 0 && r.state === 'run' && Math.random() < dt * 70) this.bit({ x: pos[0] + rand(-0.2, 0.2), y: pos[1] + rand(-0.2, 0.2), z: pos[2] + 0.5, vz: 3, size: rand(0.06, 0.16), color: Math.random() < 0.5 ? '#ffe25a' : '#ff8a3c', life: 0.45 });

    // Where the name goes on the page
    const co = Math.cos(actor.up);
    const si = Math.sin(actor.up);
    const p = this._bentPoint(pos[0] - si * 1.5, pos[1] + co * 1.5, pos[2]);
    const far = this.camera.position.z - p.z;
    p.project(this.camera);
    actor.tag = p.z < 1 && far > 1 && far < 75 ? { x: ((p.x + 1) / 2) * this.size[0], y: ((1 - p.y) / 2) * this.size[1], far } : null;
  }

  /** In a crowd somebody is often between the camera and my runner: those are left out, people beside me or on other walls stay. */
  _clearView(a, lead) {
    const actor = this.actors.get(a.id);
    const behind = a.pos[2] - lead.pos[2];
    if (!actor || a === lead || behind < 0.9 || behind > 6) return;
    const eye = this.camera.position;
    const [ax, ay, az] = this._heart(a);
    const [lx, ly, lz] = this._heart(lead);
    const dx = lx - eye.x;
    const dy = ly - eye.y;
    const dz = lz - eye.z;
    const px = ax - eye.x;
    const py = ay - eye.y;
    const pz = az - eye.z;
    const k = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1)));
    if (Math.hypot(px - dx * k, py - dy * k, pz - dz * k) > CLEAR_VIEW) return;
    actor.root.visible = false;
    actor.shadow.visible = false;
    actor.tag = null;
  }

  /** The middle of a runner's body, above the feet. */
  _heart({ id, pos }) {
    const up = this.actors.get(id)?.up || 0;
    return [pos[0] - Math.sin(up) * 0.8, pos[1] + Math.cos(up) * 0.8, pos[2]];
  }

  tagOf(id) {
    return this.actors.get(id)?.tag || null;
  }

  _drawSky(dt) {
    this.sky.position.copy(this.camera.position);
    this.floating.forEach((o, i) => {
      const z = this.camera.position.z - 10 - ((((o.z - this.cam.s * 0.55) % 150) + 150) % 150);
      const r = o.r + 7;
      this.dummy.position.set(Math.cos(o.a) * r, Math.sin(o.a) * r + Math.sin(this.time * 0.6 + o.phase) * 0.8, z);
      this.dummy.rotation.set(0, this.time * 0.4 + o.phase, Math.sin(this.time * 0.8 + o.phase) * 0.1);
      this.dummy.scale.setScalar(o.size);
      this.dummy.updateMatrix();
      this.floats.setMatrixAt(i, this.dummy.matrix);
    });
    this.floats.instanceMatrix.needsUpdate = true;
    if (!this.still) this.sky.rotation.y += dt * 0.004;
  }

  _drawBits(dt) {
    const color = (this.bitColor ??= new Color());
    let n = 0;
    for (const b of this.bits) {
      b.age += dt;
      if (b.age >= b.life) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(b.age * 5, b.age * 7, 0);
      this.dummy.scale.setScalar(b.size * (1 - b.age / b.life));
      this.dummy.updateMatrix();
      this.bitMesh.setMatrixAt(n, this.dummy.matrix);
      this.bitMesh.setColorAt(n++, color.set(b.color));
    }
    this.bitMesh.count = n;
    this.bitMesh.instanceMatrix.needsUpdate = true;
    this.bitMesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const actor of this.actors.values()) this._drop(actor);
    this.skyMaterial.map?.dispose();
    this.animals.dispose();
    for (const x of this.disposables) x.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
