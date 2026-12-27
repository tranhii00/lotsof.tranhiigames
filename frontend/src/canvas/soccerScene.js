import { SOCCER_CONFIG as C, TEAM_COLORS } from '../../shared/protocol.js';
import { SOCCER_SKILLS, attackDir, goalHeight, goalLine, sizeOf } from '../../shared/soccerRules.js';
import { TEAMS } from '../../shared/teams.js';
import {
  THEMES,
  U,
  WORLD_H,
  WORLD_W,
  buildBall,
  buildStadium,
  drawFootballer,
  drawGoalBack,
  drawGoalFront,
  drawIceBlock,
  drawWall,
  px,
  py,
} from './soccerArt';
import { makeCanvas } from './bombArt';

const TAU = Math.PI * 2;
const MAX_PARTICLES = 320;
const CONFETTI = ['#ffd84a', '#ffffff', '#7ee787', '#c084fc'];
const rand = (a, b) => a + Math.random() * (b - a);

/** Draws the match on one canvas. Knows nothing about React or the network. */
export class SoccerScene {
  constructor(canvas, { reducedMotion = false, lowPower = false } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    if (!this.g) throw new Error('Canvas 2D is not available');
    this.reducedMotion = reducedMotion;
    this.maxDpr = lowPower ? 1.75 : 2;
    this.scale = 1;
    this.cssScale = 1;
    this.time = 0;
    this.themeId = 0;
    this.looks = {};
    this.puffs = {};
    this.tags = {};
    this._clear();
  }

  _clear() {
    this.particles = [];
    this.trail = [];
    this.rings = [];
    this.bolts = [];
    this.anim = {};
    this.shake = 0;
    this.flash = 0;
    this.spin = 0;
    this.cheer = 0;
    this.happyTeam = null;
    this.ripple = { A: 0, B: 0 };
    this.wallShake = { A: 0, B: 0 };
    this.lastPhase = null;
  }

  resize(cssW, cssH) {
    if (!cssW || !cssH) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.scale = this.canvas.width / WORLD_W;
    this.cssScale = cssW / WORLD_W;
    this._buildArt();
  }

  _buildArt() {
    this.stadium = buildStadium(THEMES[this.themeId], this.scale);
    this.ball = buildBall(this.scale);
  }

  /** roster: [{ id, team, avatar }] */
  resetMatch({ roster, theme }) {
    this._clear();
    this.looks = Object.fromEntries(roster.map((r, i) => [r.id, { ...r, number: i + 1 }]));
    if (theme % THEMES.length !== this.themeId || !this.stadium) {
      this.themeId = theme % THEMES.length;
      this._buildArt();
    }
  }

  // ── Effects ────────────────────────────────────────────────────

  _addShake(amount) {
    if (!this.reducedMotion) this.shake = Math.min(14, Math.max(this.shake, amount));
  }

  _spawn(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ vx: 0, vy: 0, g: 0, drag: 0, rot: 0, vr: 0, age: 0, ...p });
  }

  /** Soft round blob, cached per color. */
  _puff(color) {
    if (!this.puffs[color]) {
      const canvas = makeCanvas(64, 64);
      const g = canvas.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0.9)');
      grad.addColorStop(0.4, 'rgba(0, 0, 0, 0.6)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = color;
      g.fillRect(0, 0, 64, 64);
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      this.puffs[color] = canvas;
    }
    return this.puffs[color];
  }

  _dust(x, n, color = 'rgba(214, 240, 190, 0.55)') {
    for (let i = 0; i < n; i++) {
      this._spawn({
        kind: 'puff', color, x: px(x) + rand(-12, 12), y: py(0) + rand(-2, 4),
        vx: rand(-60, 60), vy: rand(-46, -8), drag: 3, life: rand(0.25, 0.5), size: rand(9, 17),
      });
    }
  }

  _sparks(x, y, n, color, speed = 240) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = rand(0.3, 1) * speed;
      this._spawn({
        kind: 'spark', color, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 380, drag: 1.5, life: rand(0.25, 0.55), size: rand(2, 3.6),
      });
    }
  }

  _ring(x, y, color, size = 60, life = 0.35) {
    this.rings.push({ x, y, color, size, life, age: 0 });
  }

  /** Show something that happened. view is what is on screen right now. */
  play(evt, view) {
    const p = view.players[evt.id];
    const bx = px(view.ball.x);
    const by = py(view.ball.y);
    if (evt.type === 'jump' && p) this._dust(p.x, 4);
    else if (evt.type === 'bounce') this._dust(view.ball.x, Math.min(5, Math.round(evt.power / 2)));
    else if (evt.type === 'swing' && p) this._animOf(evt.id).kick = 0.001;
    else if (evt.type === 'kick') {
      this._ring(bx, by, '#ffffff', 34, 0.22);
      this._sparks(bx, by, 6, '#fff7c2', 190);
      if (evt.power > 16) this._addShake(3);
    } else if (evt.type === 'header' && evt.power > 6) this._ring(bx, by, 'rgba(255, 255, 255, 0.8)', 26, 0.18);
    else if (evt.type === 'duel') {
      this._ring(bx, by, '#ffd84a', 60, 0.3);
      this._sparks(bx, by, 16, '#ffd84a');
      this._addShake(4);
    } else if (evt.type === 'fire') {
      this._ring(bx, by, '#ff7a33', 85, 0.35);
      this._sparks(bx, by, 24, '#ffb02e', 340);
      this._addShake(7);
    } else if (evt.type === 'blast') {
      const x = px(evt.x);
      const y = py(evt.y);
      this._ring(x, y, '#ff7a33', 110, 0.4);
      this._sparks(x, y, 34, '#ffb02e', 420);
      this._addShake(10);
    } else if (evt.type === 'post') {
      this._sparks(px(evt.x), py(evt.y), 10, '#ffffff', 200);
      if (evt.power > 9) this._addShake(4);
    } else if (evt.type === 'wall') {
      this.wallShake[evt.team] = 1;
      this._sparks(px(goalLine(evt.team) + attackDir(evt.team) * 0.4), py(evt.y), 14, '#e0a15e', 230);
    } else if (evt.type === 'skill' && p) {
      const { color } = SOCCER_SKILLS[evt.skill];
      this._ring(px(p.x), py(p.y + 0.9), color, 95, 0.45);
      this._sparks(px(p.x), py(p.y + 0.9), 18, color, 260);
      if (evt.skill === 'blink' && evt.from) {
        this.bolts.push({ x1: px(evt.from[0]), y1: py(evt.from[1] + 0.9), x2: px(p.x), y2: py(p.y + 0.9), age: 0 });
      }
      if (evt.skill === 'ice' && view.players[evt.target]) {
        const t = view.players[evt.target];
        this.bolts.push({ x1: px(p.x), y1: py(p.y + 1), x2: px(t.x), y2: py(t.y + 0.9), age: 0, color });
        this._ring(px(t.x), py(t.y + 0.9), color, 70, 0.4);
      }
      if (evt.skill === 'giant' || evt.skill === 'wall') this._addShake(5);
    } else if (evt.type === 'goal') {
      const side = evt.team === 'A' ? 'B' : 'A';
      this.ripple[side] = 1;
      this.cheer = 2.6;
      this.happyTeam = evt.team;
      this.flash = 1;
      this._addShake(11);
      const x = px(goalLine(side));
      const colors = [...CONFETTI, TEAM_COLORS[evt.team], TEAM_COLORS[evt.team]];
      for (let i = 0; i < 95; i++) {
        this._spawn({
          kind: 'paper', color: colors[i % colors.length], x: x + rand(-30, 30), y: py(rand(0.5, 3)),
          vx: rand(40, 430) * attackDir(side) + rand(-90, 40), vy: rand(-560, -120), g: 520, drag: 1.3,
          rot: Math.random() * TAU, vr: rand(-9, 9), life: rand(1.3, 2.6), size: rand(5, 9),
        });
      }
    }
  }

  celebrate(team) {
    this.happyTeam = team;
    this.cheer = 60;
  }

  _animOf(id) {
    return (this.anim[id] ??= { run: Math.random() * 6, kick: 0, size: 1, squash: 0, air: false, blinkAt: this.time + rand(1, 4) });
  }

  // ── Frame ──────────────────────────────────────────────────────

  update(dt, view, myId) {
    this.time += dt;
    if (!view || !this.stadium) return;
    const { g } = this;
    if (view.phase === 'ready' && this.lastPhase === 'goal') {
      this.happyTeam = null;
      this.cheer = 0;
      this.trail = [];
    }
    this.lastPhase = view.phase;
    this.shake *= Math.exp(-7 * dt);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.cheer = Math.max(0, this.cheer - dt);
    for (const t of TEAMS) {
      this.ripple[t] *= Math.exp(-2.4 * dt);
      this.wallShake[t] *= Math.exp(-9 * dt);
    }

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.stadium.back, 0, 0);
    this.stadium.crowd.forEach((img, i) => {
      const hop = this.cheer > 0 && !this.reducedMotion ? Math.abs(Math.sin(this.time * 9 + i * 1.6)) * 9 : Math.sin(this.time * 1.6 + i * 3) * 1.2;
      g.drawImage(img, 0, -hop * this.scale);
    });
    g.drawImage(this.stadium.front, 0, 0);

    const sx = this.shake > 0.3 ? rand(-1, 1) * this.shake * 0.6 : 0;
    const sy = this.shake > 0.3 ? rand(-1, 1) * this.shake * 0.6 : 0;
    g.setTransform(this.scale, 0, 0, this.scale, sx * this.scale, sy * this.scale);

    const h = goalHeight(view);
    for (const t of TEAMS) drawGoalBack(g, t, h, this.ripple[t], this.time);
    this._shadows(view);
    for (const t of TEAMS) {
      if (view.walls[t] > 0) drawWall(g, t, view.walls[t] / C.WALL_S, Math.sin(this.time * 70) * this.wallShake[t] * 5);
    }
    // My own player is drawn last so I never lose sight of it
    const list = Object.values(view.players).sort((a, b) => (a.id === myId) - (b.id === myId));
    for (const p of list) this._player(p, view, dt, p.id === myId);
    this._ball(view, dt);
    for (const t of TEAMS) drawGoalFront(g, t, h, view.golden);
    this._effects(dt);

    if (this.flash > 0 && !this.reducedMotion) {
      g.fillStyle = `rgba(255, 255, 255, ${this.flash * 0.35})`;
      g.fillRect(-20, -20, WORLD_W + 40, WORLD_H + 40);
    }
  }

  _shadows(view) {
    const { g } = this;
    g.fillStyle = 'rgba(8, 30, 20, 0.28)';
    for (const p of Object.values(view.players)) {
      const k = Math.max(0.35, 1 - p.y / 5) * sizeOf(p);
      g.beginPath();
      g.ellipse(px(p.x), py(0) + 4, 29 * k, 7 * k, 0, 0, TAU);
      g.fill();
    }
    const k = Math.max(0.35, 1 - view.ball.y / 9);
    g.beginPath();
    g.ellipse(px(view.ball.x), py(0) + 4, 17 * k, 5 * k, 0, 0, TAU);
    g.fill();
  }

  _player(p, view, dt, isMe) {
    const { g, time } = this;
    const look = this.looks[p.id];
    if (!look) return;
    const a = this._animOf(p.id);
    const dir = attackDir(p.team);
    const air = p.y > 0.05;
    const moving = Math.abs(p.vx) > 0.6 && !air;
    if (moving) a.run += p.vx * dir * dt * 3.1;
    if (a.air && !air) {
      a.squash = 1;
      this._dust(p.x, 3);
    }
    a.air = air;
    a.squash *= Math.exp(-11 * dt);
    a.size += (sizeOf(p) - a.size) * Math.min(1, dt * 9);
    // The server's leg timer also shows swings I did not see start
    if (p.kickT > 0 && a.kick === 0) a.kick = 0.001;
    if (a.kick > 0) a.kick = a.kick + dt / 0.26 >= 1 && p.kickT <= 0 ? 0 : Math.min(1, a.kick + dt / 0.26);
    if (time > a.blinkAt + 0.13) a.blinkAt = time + rand(1.5, 5);

    const x = px(p.x);
    const y = py(p.y);
    const cheer = this.cheer > 0 && this.happyTeam === p.team && view.phase !== 'play';
    const sad = this.cheer > 0 && this.happyTeam && this.happyTeam !== p.team && view.phase !== 'play';
    const frozen = p.frozen > 0;
    const hop = cheer && !air ? Math.abs(Math.sin(time * 8 + x)) * 13 : 0;

    if (p.charged > 0 || p.giant > 0 || p.magnet > 0) this._aura(p, x, y, a.size);

    g.save();
    g.translate(x, y - hop);
    g.scale(a.size, a.size);
    drawFootballer(g, look.avatar, TEAM_COLORS[p.team], look.number, dir, {
      run: p.stun > 0 || cheer ? time * 9 : a.run,
      moving: moving && !frozen,
      air: air || hop > 3,
      kick: a.kick,
      blink: time > a.blinkAt || sad,
      scared: frozen || p.stun > 0 || (view.ball.fire > 0 && view.ball.fireTeam !== p.team),
      cheer,
      dizzy: p.stun > 0,
      tilt: p.stun > 0 ? -dir * 0.35 : Math.max(-0.16, Math.min(0.16, p.vx * 0.02)),
      squash: a.squash + (frozen ? 0 : Math.sin(time * 3 + x) * 0.08),
      hot: p.charged > 0,
    });
    if (frozen) drawIceBlock(g, 84, 100, p.frozen);
    if (p.stun > 0) {
      g.font = '15px system-ui, sans-serif';
      g.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        const t = time * 5 + (i * TAU) / 3;
        g.fillText('⭐', Math.cos(t) * 26, -98 + Math.sin(t) * 7);
      }
    }
    g.restore();

    // Charge bar over the head: everyone can see a skill coming
    const topY = Math.max(20, y - hop - 112 * a.size);
    const w = 46;
    const full = p.energy >= 100;
    g.fillStyle = 'rgba(8, 11, 20, 0.6)';
    g.fillRect(x - w / 2 - 1.5, topY - 1.5, w + 3, 8);
    g.fillStyle = full ? (Math.sin(time * 12) > 0 ? '#ffffff' : SOCCER_SKILLS[p.skill].color) : SOCCER_SKILLS[p.skill].color;
    g.fillRect(x - w / 2, topY, (w * p.energy) / 100, 5);
    this.tags[p.id] = { x: x * this.cssScale, y: (topY - 4) * this.cssScale };

    if (isMe) {
      const bounce = Math.sin(time * 5) * 3;
      const ay = Math.max(16, topY - 31 + bounce);
      g.beginPath();
      g.moveTo(x - 9, ay - 9);
      g.lineTo(x + 9, ay - 9);
      g.lineTo(x, ay + 3);
      g.closePath();
      g.fillStyle = '#ffe066';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#2a2140';
      g.stroke();
      this.tags[p.id].y = (topY - 4) * this.cssScale;
    }
  }

  _aura(p, x, y, size) {
    const { g, time } = this;
    const color = p.charged > 0 ? '#ff7a33' : p.magnet > 0 ? '#ff6b8b' : '#b58cff';
    g.save();
    g.globalAlpha = 0.34 + Math.sin(time * 10) * 0.08;
    const r = 78 * size;
    g.drawImage(this._puff(color), x - r, y - 45 * size - r, r * 2, r * 2);
    g.restore();
    if (p.charged > 0 && Math.random() < 0.5) {
      this._spawn({
        kind: 'glow', color: Math.random() < 0.5 ? '#ff7a33' : '#ffd84a', x: x + rand(-24, 24), y: y - rand(0, 40),
        vy: rand(-120, -50), life: rand(0.25, 0.45), size: rand(8, 14),
      });
    }
  }

  _ball(view, dt) {
    const { g, time } = this;
    const { ball } = view;
    const x = px(ball.x);
    const y = py(ball.y);
    const fire = ball.fire > 0;
    const speed = Math.hypot(ball.vx, ball.vy);
    if (view.phase !== 'ready') this.spin += ((ball.vx * dt) / C.BALL_R) * 0.8;

    // Magnet field between the ball and whoever pulls it
    for (const p of Object.values(view.players)) {
      if (p.magnet <= 0) continue;
      const tx = px(p.x);
      const ty = py(p.y + 0.8);
      if (Math.hypot(tx - x, ty - y) > C.MAGNET_RANGE * U) continue;
      g.strokeStyle = 'rgba(255, 107, 139, 0.75)';
      g.lineWidth = 3;
      g.setLineDash([9, 11]);
      g.lineDashOffset = -time * 90;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo((x + tx) / 2, Math.min(y, ty) - 34, tx, ty);
      g.stroke();
      g.setLineDash([]);
    }

    const last = this.trail.at(-1);
    if (last && Math.hypot(last.x - x, last.y - y) > 140) this.trail = [];
    this.trail.push({ x, y, t: time });
    while (this.trail.length && time - this.trail[0].t > (fire ? 0.3 : 0.16)) this.trail.shift();
    if ((speed > 9 || fire) && this.trail.length > 2) {
      const r = C.BALL_R * U;
      g.lineCap = 'round';
      for (let i = 1; i < this.trail.length; i++) {
        const k = i / this.trail.length;
        g.strokeStyle = fire ? `rgba(255, ${Math.round(90 + 120 * k)}, 40, ${0.55 * k})` : `rgba(255, 255, 255, ${0.34 * k})`;
        g.lineWidth = r * 2 * k * (fire ? 1.15 : 0.85);
        g.beginPath();
        g.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
        g.lineTo(this.trail[i].x, this.trail[i].y);
        g.stroke();
      }
    }
    if (fire) {
      g.save();
      g.globalAlpha = 0.75;
      g.drawImage(this._puff('#ff7a33'), x - 42, y - 42, 84, 84);
      g.restore();
      for (let i = 0; i < 2; i++) {
        this._spawn({
          kind: 'glow', color: Math.random() < 0.5 ? '#ff7a33' : '#ffd84a', x: x + rand(-10, 10), y: y + rand(-10, 10),
          vx: -ball.vx * 6, vy: rand(-60, 20), life: rand(0.2, 0.45), size: rand(9, 18),
        });
      }
    }

    g.save();
    g.translate(x, y);
    g.rotate(this.spin);
    const s = this.ball.size;
    g.drawImage(this.ball.canvas, -s / 2, -s / 2, s, s);
    g.restore();
    g.fillStyle = 'rgba(255, 255, 255, 0.5)';
    g.beginPath();
    g.ellipse(x - 5, y - 7, 4, 2.6, -0.6, 0, TAU);
    g.fill();
  }

  _effects(dt) {
    const { g } = this;
    this.particles = this.particles.filter((p) => (p.age += dt) < p.life);
    for (const p of this.particles) {
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const k = 1 - p.age / p.life;
      if (p.kind === 'puff' || p.kind === 'glow') {
        g.globalAlpha = k * 0.8;
        const s = p.size * (p.kind === 'puff' ? 2 - k : 0.6 + k * 0.8);
        g.drawImage(this._puff(p.color), p.x - s, p.y - s, s * 2, s * 2);
      } else if (p.kind === 'paper') {
        if (p.y > py(0) + 6) {
          p.y = py(0) + 6;
          p.vx = 0;
          p.vr = 0;
        }
        g.globalAlpha = Math.min(1, k * 3);
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.scale(1, Math.abs(Math.cos(p.age * 7 + p.size)) * 0.8 + 0.2);
        g.fillStyle = p.color;
        g.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        g.restore();
      } else {
        g.globalAlpha = k;
        g.strokeStyle = p.color;
        g.lineWidth = p.size;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        g.stroke();
      }
    }
    this.rings = this.rings.filter((r) => (r.age += dt) < r.life);
    for (const r of this.rings) {
      const k = r.age / r.life;
      g.globalAlpha = 1 - k;
      g.strokeStyle = r.color;
      g.lineWidth = 7 * (1 - k) + 1;
      g.beginPath();
      g.arc(r.x, r.y, r.size * (0.25 + 0.75 * k), 0, TAU);
      g.stroke();
    }
    this.bolts = this.bolts.filter((b) => (b.age += dt) < 0.28);
    for (const b of this.bolts) {
      g.globalAlpha = 1 - b.age / 0.28;
      for (const [w, color] of [[9, b.color || '#ffe066'], [3.5, '#ffffff']]) {
        g.lineWidth = w;
        g.strokeStyle = color;
        g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        const n = 7;
        for (let i = 1; i < n; i++) {
          const j = Math.sin(i * 12.9 + b.x1) * 17;
          g.lineTo(b.x1 + ((b.x2 - b.x1) * i) / n + j * 0.4, b.y1 + ((b.y2 - b.y1) * i) / n + j);
        }
        g.lineTo(b.x2, b.y2);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }

  /** Where the name of a player belongs, in CSS pixels. */
  getTagPosition(id) {
    return this.tags[id] || null;
  }
}
