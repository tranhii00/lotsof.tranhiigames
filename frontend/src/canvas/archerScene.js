// Puts a moment of the archery game on the canvas and adds everything that is only for the eye:
// chips of wood, splashes, smoke, trails, stuck arrows, numbers, camera shake.
import { ARENA, ARROWS, FOES, GIFTS, PERCHES } from '../../shared/archerData.js';
import { BONES, HAND_BOW, HEAD, HIP, NECK, TUNE, arrowSpeed, perchAt, poseOf } from '../../shared/archerRules.js';
import { THEMES, U, WATER_Y, WORLD_H, WORLD_W, buildBackdrop, drawArrow, drawBubble, drawGift, drawPerch, drawPuppet, drawWater, glow, px, py } from './archerArt';
import { roundRect } from './bombArt';

const TAU = Math.PI * 2;
const MAX_BITS = 240;
const FOE_ROBES = ['#a98f63', '#8f9c5a', '#c2473f', '#6d7f4b', '#6a4fa3', '#3f6f5c', '#a92f2a', '#2f8a54', '#5c7a35', '#235f8c'];
const CHIPS = ['#e2b98a', '#c98d54', '#8a5a36', '#f7ecd6'];
const rand = (a, b) => a + Math.random() * (b - a);

export class ArcherScene {
  constructor(canvas, { lowPower = false, reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.lowPower = lowPower;
    this.still = reducedMotion;
    this.scale = 1;
    this.setup = null;
    this.colors = {};
    this.bits = [];
    this.texts = [];
    this.trails = new Map();
    this.stuck = new Map(); // puppet id -> arrows in its body
    this.planks = []; // Arrows in the perches
    this.flinch = {};
    this.shown = {}; // HP bars follow slowly
    this.shake = 0;
    this.zoom = { k: 0, x: WORLD_W / 2, y: WORLD_H / 2 };
    this.time = 0;
    this.petals = Array.from({ length: lowPower ? 12 : 26 }, () => ({ x: rand(0, WORLD_W), y: rand(0, WATER_Y), s: rand(2, 4.6), a: rand(0, 6), v: rand(9, 22) }));
  }

  resize(w, h) {
    const dpr = Math.min(this.lowPower ? 1.75 : 2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.scale = this.canvas.width / WORLD_W;
    this.css = w / WORLD_W;
    this.back = null;
  }

  setSetup(setup, colors) {
    const sameMap = this.setup?.map === setup.map;
    this.setup = setup;
    this.colors = colors;
    if (!sameMap) this.back = null;
    this.stuck.clear();
    this.planks = [];
    this.trails.clear();
    this.shown = {};
  }

  robe(who) {
    return this.colors[who.id] || FOE_ROBES[FOES[who.foe]?.look ?? 0];
  }

  // ── Effects ───────────────────────────────────────────────────

  bit(b) {
    if (this.bits.length >= MAX_BITS) this.bits.shift();
    this.bits.push({ life: 1, age: 0, vx: 0, vy: 0, g: 0, r: 3, spin: 0, a: 0, ...b });
  }

  say(x, y, text, color, size = 17, life = 0.9) {
    if (this.texts.length > 14) this.texts.shift();
    this.texts.push({ x: Math.max(60, Math.min(WORLD_W - 60, x)), y: Math.max(26, y), text, color, size, life, age: 0 });
  }

  chips(x, y, n, dir = 0) {
    for (let i = 0; i < n; i++) this.bit({ kind: 'chip', x, y, vx: rand(-110, 110) + dir * 90, vy: rand(-230, -30), g: 620, r: rand(2.5, 6), a: rand(0, 6), spin: rand(-12, 12), color: CHIPS[i % 4], life: rand(0.5, 1) });
  }

  smoke(x, y, n, color, r = 26) {
    for (let i = 0; i < n; i++) this.bit({ kind: 'smoke', x: x + rand(-12, 12), y: y + rand(-12, 12), vx: rand(-60, 60), vy: rand(-90, 10), r: rand(r * 0.6, r), color, life: rand(0.5, 1.1) });
  }

  sparks(x, y, n, colors, speed = 300) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const v = rand(speed * 0.3, speed);
      this.bit({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 260, r: rand(1.6, 3.4), color: colors[i % colors.length], life: rand(0.35, 0.8) });
    }
  }

  splash(x, big) {
    for (let i = 0; i < (big ? 26 : 7); i++) this.bit({ kind: 'drop', x: x + rand(-14, 14), y: WATER_Y, vx: rand(-120, 120) * (big ? 1 : 0.5), vy: rand(-380, -110) * (big ? 1 : 0.5), g: 760, r: rand(2, big ? 5.5 : 3), color: THEMES[this.setup.map].foam, life: 1 });
    for (let i = 0; i < (big ? 3 : 1); i++) this.bit({ kind: 'ring', x, y: WATER_Y + 5, r: big ? 26 + i * 22 : 14, life: 0.8 + i * 0.2, color: THEMES[this.setup.map].foam });
  }

  kick(amount) {
    if (!this.still) this.shake = Math.min(12, Math.max(this.shake, amount));
  }

  who(id) {
    return this.setup?.roster.findIndex((r) => r.id === id) ?? -1;
  }

  play(e, view, meId) {
    if (!this.setup || !view) return;
    const index = e.id !== undefined ? this.who(e.id) : -1;
    const p = view.puppets[index];
    const at = (i) => [px(p.p[i * 2]), py(p.p[i * 2 + 1])];
    if (e.k === 'hit' && p) {
      const x = px(e.x);
      const y = py(e.y);
      const list = this.stuck.get(e.id) || [];
      list.push({ bone: e.bone, u: e.u, rel: e.rel, type: e.type });
      this.stuck.set(e.id, list.slice(-7));
      this.flinch[e.id] = 0.35;
      this.chips(x, y, this.lowPower ? 6 : 11, e.zone === 'head' ? 1 : 0.4);
      const mine = e.by === meId || e.id === meId;
      if (e.dmg > 0) this.say(x, y - 14, `-${e.dmg}`, e.zone === 'head' ? '#ffdf5a' : e.id === meId ? '#ff9a9a' : '#ffffff', e.zone === 'head' ? 26 : mine ? 20 : 15);
      if (e.zone === 'head') {
        const [hx, hy] = at(HEAD);
        this.say(hx, hy - 42, 'Trúng đầu!', '#ffdf5a', 17, 1.1);
        this.kick(5);
      } else {
        this.kick(mine ? 2.5 : 1);
        if (e.zone !== 'body' && e.dmg > 0) this.say(x, y + 12, e.zone === 'arm' ? 'Rũ tay!' : 'Sụm chân!', '#ffd0a0', mine ? 15 : 12, 0.9);
      }
      if (e.type === 3) this.sparks(x, y, 14, ['#d8f6ff', '#8be4ff', '#ffffff'], 220);
      if (e.type === 6) for (let i = 0; i < 16; i++) this.bit({ kind: 'smoke', x: x + rand(-26, 26), y: y + rand(-10, 60), vx: rand(-40, 40), vy: rand(-320, -120), r: rand(10, 22), color: '210, 198, 255', life: rand(0.5, 1) });
    } else if (e.k === 'hurt' && p) {
      const [x, y] = at(NECK);
      this.say(x, y - 24, `-${e.dmg}`, e.by === null ? '#9fe6ff' : '#ffb35a', 19);
      this.flinch[e.id] = 0.35;
    } else if (e.k === 'blast') {
      const x = px(e.x);
      const y = py(e.y);
      this.smoke(x, y, this.lowPower ? 8 : 14, '255, 236, 214', 40);
      this.sparks(x, y, this.lowPower ? 16 : 34, ['#ff5a3c', '#ffd84a', '#ffffff', '#ff9d3c'], 520);
      this.bit({ kind: 'flash', x, y, r: e.r * U * 1.3, life: 0.28, color: 'rgba(255, 220, 140, 0.9)' });
      this.kick(9);
    } else if (e.k === 'splash') {
      this.splash(px(e.x), true);
      this.kick(4);
      if (p && p.state !== 'dead') this.say(px(e.x), WATER_Y - 40, 'Tõm!', '#d8f7ff', 22, 1.1);
    } else if (e.k === 'plop') this.splash(px(e.x), false);
    else if (e.k === 'back' && p) this.smoke(...at(HIP), 6, '225, 248, 255', 18);
    else if (e.k === 'stick') {
      this.planks.push({ perch: e.perch, lx: e.lx, ly: e.ly, a: e.a, type: e.type });
      if (this.planks.length > 18) this.planks.shift();
      this.chips(px(e.x), py(e.y), 4);
    } else if (e.k === 'clash') {
      const x = px(e.x);
      const y = py(e.y);
      this.sparks(x, y, 22, ['#fff6cf', '#ffd84a', '#ffffff'], 380);
      this.bit({ kind: 'flash', x, y, r: 70, life: 0.22, color: 'rgba(255, 250, 220, 0.95)' });
      this.say(x, y - 22, e.by.includes(meId) ? 'Chém tên! +Nộ' : 'Chém tên!', '#fff2b0', 20, 1.2);
    } else if (e.k === 'gift') {
      const info = GIFTS[e.gift];
      this.sparks(px(e.x), py(e.y), 18, [info.color, '#fff3b8'], 260);
      this.say(px(e.x), py(e.y) - 30, `${info.icon} ${info.name}`, '#ffffff', 18, 1.3);
    } else if (e.k === 'ward' && p) {
      const [x, y] = at(NECK);
      this.sparks(x, y + 10, 20, ['#d8f6ff', '#7fd4ff', '#ffffff'], 300);
      this.say(x, y - 34, 'Khiên đỡ!', '#bfeaff', 18);
    } else if (e.k === 'death' && p) {
      const [x, y] = at(HIP);
      this.chips(x, y, this.lowPower ? 12 : 24);
      this.kick(7);
      if (!this.still) this.zoom = { k: 1, x, y };
    } else if (e.k === 'up' && p) {
      const [x, y] = at(HIP);
      for (let i = 0; i < 5; i++) this.bit({ kind: 'smoke', x: x + rand(-18, 18), y: y + 14, vx: rand(-50, 50), vy: rand(-26, -4), r: rand(5, 10), color: '255, 250, 235', life: 0.4 });
    } else if ((e.k === 'jump' || e.k === 'land') && p) {
      const [x, y] = [at(HIP)[0], py(this.floor(view, view.puppets[index].perch).y)];
      for (let i = 0; i < 4; i++) this.bit({ kind: 'smoke', x: x + rand(-14, 14), y, vx: rand(-50, 50), vy: rand(-26, -4), r: rand(5, 10), color: '255, 250, 235', life: 0.4 });
    }
  }

  floor(view, index) {
    const perch = this.setup.perches[index];
    return { ...perchAt(perch, view.time, view.flood), kind: perch.kind };
  }

  // ── Drawing ───────────────────────────────────────────────────

  /** local: { aim, power, drawing, hide } of the person at this screen, ahead of the server. */
  update(dt, view, meId, local) {
    const { g } = this;
    this.time += dt;
    if (!view || !this.setup) return;
    if (!this.back) this.back = buildBackdrop(this.setup.map, this.scale);
    const wind = this.setup.wind;
    this.shake = Math.max(0, this.shake - dt * 26);
    this.zoom.k = Math.max(0, this.zoom.k - dt * 1.5);

    const s = this.scale;
    const z = 1 + 0.07 * Math.sin(Math.min(1, this.zoom.k) * Math.PI * 0.5);
    const ox = this.shake ? Math.sin(this.time * 71) * this.shake * 0.6 : 0;
    const oy = this.shake ? Math.cos(this.time * 83) * this.shake * 0.6 : 0;
    g.setTransform(s * z, 0, 0, s * z, (this.zoom.x * (1 - z) + ox) * s, (this.zoom.y * (1 - z) + oy) * s);
    // While it shakes, a second copy underneath fills the strip that opens at the edge
    if (ox || oy) g.drawImage(this.back, ox > 0 ? -8 : 8, oy > 0 ? -8 : 8, WORLD_W, WORLD_H);
    g.drawImage(this.back, 0, 0, WORLD_W, WORLD_H);

    this._petals(dt, wind);
    for (const l of view.lanterns) drawGift(g, px(l.x), py(l.y), l.gift, this.time);

    const floors = this.setup.perches.map((_, i) => this.floor(view, i));
    this.setup.perches.forEach((perch, i) => drawPerch(g, perch, floors[i], PERCHES[perch.kind].w, PERCHES[perch.kind].h, view.time));
    for (const a of this.planks) {
      const f = floors[a.perch];
      if (!f) continue;
      g.save();
      g.translate(px(f.x), py(f.y));
      g.rotate(-f.a);
      g.translate(a.lx * U, -a.ly * U);
      g.rotate(-a.a);
      drawArrow(g, a.type, 34);
      g.restore();
    }

    const shownPuppets = view.puppets.map((p, i) => ({ p: this.setup.roster[i].id === meId && local ? this._mine(p, this.setup.roster[i], local) : p, who: this.setup.roster[i] }));
    // The dead lie behind, and one's own puppet is always on top
    shownPuppets.sort((a, b) => (b.p.state === 'dead') - (a.p.state === 'dead') || (a.who.id === meId) - (b.who.id === meId));
    for (const { p, who } of shownPuppets) {
      if (p.state === 'swim' || (p.state === 'dead' && p.p[HIP * 2 + 1] < -2)) continue;
      this.flinch[who.id] = Math.max(0, (this.flinch[who.id] || 0) - dt);
      const blinkAt = (this.time + who.id.length * 1.7 + who.id.charCodeAt(0)) % 3.7;
      if (p.safe) g.globalAlpha = 0.6 + Math.sin(this.time * 22) * 0.3;
      drawPuppet(g, p, who, this.robe(who), { time: this.time, blink: blinkAt < 0.12, flinch: this.flinch[who.id], look: FOES[who.foe]?.look ?? 0, stuck: this.stuck.get(who.id), bones: BONES });
      g.globalAlpha = 1;
      if (p.haste > 0 && Math.random() < 0.4) this.bit({ kind: 'spark', x: px(p.p[HIP * 2]) + rand(-16, 16), y: py(p.p[HIP * 2 + 1]) + rand(-40, 20), vy: -60, r: 2, color: '#ffe25a', life: 0.4 });
      if (p.shield && p.state !== 'dead') drawBubble(g, (px(p.p[NECK * 2]) + px(p.p[HIP * 2])) / 2, (py(p.p[NECK * 2 + 1]) + py(p.p[HIP * 2 + 1])) / 2, 58 * who.size, this.time);
    }
    this._arrows(view, dt);
    drawWater(g, this.setup.map, view.time);
    this._bits(dt);
    this.plates = []; // Mine comes first and keeps the best place
    const heads = [...shownPuppets].sort((a, b) => (b.who.id === meId) - (a.who.id === meId));
    for (const { p, who } of heads) if (p.state !== 'dead') this._plate(p, who, meId, dt);
    if (local?.drawing) this._guide(view, meId, local, wind);
    this._texts(dt);
  }

  /** My own bow follows my hand at once, without waiting for the server. */
  _mine(p, who, local) {
    // Lying about, the arms only follow while they draw the bow
    if ((p.state !== 'up' && !(p.state === 'down' && p.pull > 0.04)) || p.frozen > 0 || p.dizzy || p.sore & 3 || local.aim === null) return p;
    const pull = local.hide > 0 ? 0 : p.pull;
    const pose = poseOf({ aim: local.aim, pull, size: who.size });
    const points = [...p.p];
    for (const i of [3, 4, 5, 6]) {
      points[i * 2] = p.p[NECK * 2] + pose[i * 2] - pose[NECK * 2];
      points[i * 2 + 1] = p.p[NECK * 2 + 1] + pose[i * 2 + 1] - pose[NECK * 2 + 1];
    }
    return { ...p, aim: local.aim, pull, p: points };
  }

  _guide(view, meId, local, wind) {
    const p = view.puppets[this.who(meId)];
    if (!p || (p.state !== 'up' && p.state !== 'down') || local.hide > 0 || p.pull < 0.12) return;
    const mine = this._mine(p, this.setup.roster[this.who(meId)], local);
    const type = p.armed ? this.setup.roster[this.who(meId)].special : 0;
    const speed = arrowSpeed(p.pull, type);
    let x = mine.p[HAND_BOW * 2];
    let y = mine.p[HAND_BOW * 2 + 1];
    let vx = Math.cos(local.aim) * speed;
    let vy = Math.sin(local.aim) * speed;
    const { g } = this;
    const dt = 0.042;
    const fall = TUNE.GRAVITY * (ARROWS[type].homing ? 0.55 : 1);
    for (let i = 1; i <= 13; i++) {
      vy -= fall * dt;
      vx += wind * dt;
      x += vx * dt;
      y += vy * dt;
      if (i < 2) continue;
      g.globalAlpha = 1 - i / 14;
      g.fillStyle = type ? ARROWS[type].color : '#ffffff';
      g.beginPath();
      g.arc(px(x), py(y), 4.4 - i * 0.18, 0, TAU);
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = 'rgba(30, 15, 35, 0.7)';
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  _arrows(view, dt) {
    const { g } = this;
    const alive = new Set();
    for (const a of view.arrows) {
      alive.add(a.id);
      const x = px(a.x);
      const y = py(a.y);
      const trail = this.trails.get(a.id) || [];
      trail.push([x, y]);
      if (trail.length > 13) trail.shift();
      this.trails.set(a.id, trail);
      const color = a.type ? ARROWS[a.type].color : '#ffffff';
      g.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        g.globalAlpha = (i / trail.length) * 0.5;
        g.lineWidth = 1 + (i / trail.length) * (a.type ? 6 : 3.4);
        g.strokeStyle = color;
        g.beginPath();
        g.moveTo(...trail[i - 1]);
        g.lineTo(...trail[i]);
        g.stroke();
      }
      g.globalAlpha = 1;
      if (y < 6) {
        // Above the picture: a marker shows where it will come down
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(x, 6);
        g.lineTo(x - 7, 18);
        g.lineTo(x + 7, 18);
        g.fill();
        continue;
      }
      if (a.type === 1 && Math.random() < dt * 60) this.bit({ kind: 'spark', x, y, vx: rand(-40, 40), vy: rand(-40, 40), r: 2.4, color: '#ffd84a', life: 0.35 });
      if (a.type) glow(g, x, y, 30, 'rgba(255, 220, 150, 0.35)');
      g.save();
      g.translate(x, y);
      g.rotate(-a.a);
      drawArrow(g, a.type);
      g.restore();
    }
    for (const id of this.trails.keys()) if (!alive.has(id)) this.trails.delete(id);
  }

  _petals(dt, wind) {
    const { g } = this;
    const colors = THEMES[this.setup.map].petal;
    this.petals.forEach((p, i) => {
      if (!this.still) {
        p.a += dt * 1.6;
        p.x += (wind * 34 + Math.sin(p.a) * 16 + 7) * dt;
        p.y += p.v * dt;
      }
      if (p.y > WATER_Y) p.y = -8;
      if (p.x > WORLD_W + 10) p.x = -8;
      if (p.x < -10) p.x = WORLD_W + 8;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a);
      g.globalAlpha = 0.75;
      g.fillStyle = colors[i % 2];
      g.beginPath();
      g.ellipse(0, 0, p.s, p.s * 0.55, 0, 0, TAU);
      g.fill();
      g.restore();
    });
  }

  _bits(dt) {
    const { g } = this;
    this.bits = this.bits.filter((b) => {
      b.age += dt;
      if (b.age >= b.life) return false;
      b.vy += b.g * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.a += b.spin * dt;
      if (b.kind === 'drop' && b.y > WATER_Y + 6) return false;
      const left = 1 - b.age / b.life;
      if (b.kind === 'smoke') {
        const r = b.r * (1.6 - left * 0.8);
        const l = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
        l.addColorStop(0, `rgba(${b.color}, ${0.5 * left})`);
        l.addColorStop(1, `rgba(${b.color}, 0)`);
        g.fillStyle = l;
        g.fillRect(b.x - r, b.y - r, r * 2, r * 2);
      } else if (b.kind === 'flash') {
        g.globalAlpha = left;
        glow(g, b.x, b.y, b.r * (1.3 - left * 0.3), b.color);
      } else if (b.kind === 'ring') {
        g.globalAlpha = left * 0.8;
        g.lineWidth = 2.4;
        g.strokeStyle = b.color;
        g.beginPath();
        g.ellipse(b.x, b.y, b.r * (1.8 - left), b.r * (1.8 - left) * 0.24, 0, 0, TAU);
        g.stroke();
      } else if (b.kind === 'chip') {
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.a);
        g.globalAlpha = Math.min(1, left * 2.5);
        g.fillStyle = b.color;
        g.fillRect(-b.r, -b.r * 0.35, b.r * 2, b.r * 0.7);
        g.restore();
      } else {
        g.globalAlpha = Math.min(1, left * 1.8);
        g.fillStyle = b.color;
        g.beginPath();
        g.arc(b.x, b.y, b.r * (b.kind === 'spark' ? left : 1), 0, TAU);
        g.fill();
      }
      g.globalAlpha = 1;
      return true;
    });
  }

  /** Name and bars over a head. */
  _plate(p, who, meId, dt) {
    const { g } = this;
    const me = who.id === meId;
    // Small screens get bigger letters, measured in real pixels
    const k = Math.max(1, 0.78 / this.css);
    const boss = Boolean(FOES[who.foe]?.boss);
    const w = (boss ? 92 : 58) * k;
    const top = Math.max(...[HEAD, NECK, HIP].map((i) => p.p[i * 2 + 1])) + 0.42 * who.size;
    const swim = p.state === 'swim';
    let y = Math.max(24 * k, swim ? WATER_Y - 14 : py(top) - 10);
    const h = 7 * k;
    g.font = `800 ${11.5 * k}px system-ui, sans-serif`;
    const name = me ? 'Bạn' : !who.foe && who.name.length > 13 ? `${who.name.slice(0, 12)}…` : who.name;
    // Two heads close together: one plate goes above the other
    const half = Math.max(w, g.measureText(name).width) / 2 + 3;
    const x = Math.max(half + 3, Math.min(WORLD_W - half - 3, px(p.p[HIP * 2]))); // The whole name stays in the picture
    const tall = (me ? 26 : 22) * k;
    for (let i = 0; i < 4; i++) {
      const other = this.plates.find((o) => Math.abs(o.x - x) < o.half + half && Math.abs(o.y - y) < Math.max(o.tall, tall));
      if (!other) break;
      const above = other.y - other.tall;
      y = above > 14 * k ? above : other.y + tall;
    }
    this.plates.push({ x, y, half, tall });
    const share = Math.max(0, p.hp / p.maxHp);
    this.shown[who.id] = Math.max(share, (this.shown[who.id] ?? share) - dt * 0.55);
    g.fillStyle = 'rgba(24, 12, 30, 0.78)';
    g.beginPath();
    roundRect(g, x - w / 2 - 2, y - 2, w + 4, h + 4 + (me ? 4 * k : 0), 4);
    g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(x - w / 2, y, w * Math.min(1, this.shown[who.id]), h);
    g.fillStyle = share > 0.5 ? '#5fd48a' : share > 0.25 ? '#ffc24a' : '#ff5a5a';
    g.fillRect(x - w / 2, y, w * share, h);
    if (me) {
      g.fillStyle = p.stamina < 25 ? '#ff9d3c' : '#6cc7ff';
      g.fillRect(x - w / 2, y + h + 1.4 * k, w * (p.stamina / 100), 2.6 * k);
    }
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.lineWidth = 3.4 * k;
    g.strokeStyle = 'rgba(24, 12, 30, 0.85)';
    g.strokeText(name, x, y - 7.5 * k);
    g.fillStyle = me ? '#ffe89a' : '#ffffff';
    g.fillText(name, x, y - 7.5 * k);
  }

  _texts(dt) {
    const { g } = this;
    const k = Math.max(1, 0.72 / this.css);
    this.texts = this.texts.filter((t) => {
      t.age += dt;
      if (t.age >= t.life) return false;
      const grow = Math.min(1, t.age * 9);
      const left = 1 - t.age / t.life;
      g.globalAlpha = Math.min(1, left * 2.4);
      g.font = `900 ${t.size * k * (0.6 + 0.4 * grow)}px system-ui, "Segoe UI Emoji", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 4.5 * k;
      g.strokeStyle = 'rgba(30, 14, 36, 0.88)';
      const y = t.y - t.age * 34;
      g.strokeText(t.text, t.x, y);
      g.fillStyle = t.color;
      g.fillText(t.text, t.x, y);
      g.globalAlpha = 1;
      return true;
    });
  }
}

export const ARENA_RATIO = ARENA.W / ARENA.H;
