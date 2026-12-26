// Billiards physics shared by the Durable Object (authority) and the browser (playback, aiming guide).
//
// Units are SI: metres, seconds, radians. The origin is the middle of the cloth, x runs along the table,
// y across it and z up. Constants follow Dr. Dave Alciatore's published pool measurements.
//
// Every browser has to reach exactly the same result as the server, because a shot travels as an aim and a
// power, never as a stream of positions. So this file only uses + - * / and Math.sqrt, which IEEE 754 rounds
// identically everywhere. Do NOT add Math.sin, cos, atan2, exp, pow or hypot here.

const G = 9.81;
export const STEP_S = 0.002;
const MAX_SHOT_S = 45;
const MAX_HITS_PER_STEP = 400;
const STILL = 1e-9;

// Balls squeeze each other for about 0.2 ms. In a tight rack that is far longer than the gaps need to close,
// so all the balls push at once; hitting them one after the other would send only the corner balls flying.
const SQUEEZE_STEP_S = 0.000004;
const SQUEEZE_MAX_STEPS = 1500;
const STIFFNESS = 0.94e10; // Hertz contact, per ball mass
const SQUEEZE_LOSS = 2100; // Tuned to the same bounce as a single hit
const SQUEEZE_REACH_S = 0.00015; // A neighbour joins in when the hit closes its gap within this time

export const SPIN_LIMIT = 0.5; // The tip slips off (miscue) when it hits further out than this share of the radius

const SIN_CORNER = 0.6156614753256583; // sin/cos 38°: corner facings are cut at 142°
const COS_CORNER = 0.788010753606722;
const SIN_SIDE = 0.9702957262759965; // sin/cos 76°: side facings are cut at 104°
const COS_SIDE = 0.2419218955996677;
const DIAG = 0.7071067811865476;

function segment(ax, ay, bx, by, nx, ny, nose) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.sqrt(dx * dx + dy * dy);
  return { ax, ay, bx, by, nx, ny, tx: dx / len, ty: dy / len, len, nose };
}

function buildPoolTable() {
  const halfL = 1.12; // 8-foot table: on a phone every ball is 13% bigger than on a 9-foot one
  const halfW = 0.56;
  const cornerMouth = 0.121;
  const sideMouth = 0.136;
  const c = cornerMouth * DIAG; // Distance from the corner to each cushion end
  const s = sideMouth / 2;
  const cornerFacing = 0.052;
  const sideFacing = 0.036;
  const cornerHoleR = 0.058;
  const sideHoleR = 0.056;
  const cornerDepth = 0.03 + cornerHoleR; // From the mouth line to the middle of the hole
  const sideDepth = 0.006 + sideHoleR;

  const segments = [];
  const points = [];
  const pockets = [];
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      // Long cushion from the side pocket to the corner
      const y = sy * halfW;
      const x0 = sx * s;
      const x1 = sx * (halfL - c);
      segments.push(segment(x0, y, x1, y, 0, -sy, true));
      // Short cushion half: joined below, so only its pocket end matters here
      const yc = sy * (halfW - c);
      const xc = sx * halfL;
      // Corner facings, one on each side of the mouth
      const fx1 = x1 + sx * COS_CORNER * cornerFacing;
      const fy1 = y + sy * SIN_CORNER * cornerFacing;
      segments.push(segment(x1, y, fx1, fy1, sx * SIN_CORNER, -sy * COS_CORNER, false));
      const fx2 = xc + sx * SIN_CORNER * cornerFacing;
      const fy2 = yc + sy * COS_CORNER * cornerFacing;
      segments.push(segment(xc, yc, fx2, fy2, -sx * COS_CORNER, sy * SIN_CORNER, false));
      points.push({ x: x1, y }, { x: xc, y: yc });
      pockets.push({
        x: sx * (halfL - c / 2 + DIAG * cornerDepth),
        y: sy * (halfW - c / 2 + DIAG * cornerDepth),
        r: cornerHoleR,
        corner: true,
      });
      // Side pocket facing
      const gx = x0 - sx * COS_SIDE * sideFacing;
      const gy = y + sy * SIN_SIDE * sideFacing;
      segments.push(segment(x0, y, gx, gy, -sx * SIN_SIDE, -sy * COS_SIDE, false));
      points.push({ x: x0, y });
    }
    pockets.push({ x: 0, y: sy * (halfW + sideDepth), r: sideHoleR, corner: false });
  }
  for (const sx of [-1, 1]) {
    segments.push(segment(sx * halfL, -(halfW - c), sx * halfL, halfW - c, -sx, 0, true));
  }
  return {
    id: 'pool',
    halfL,
    halfW,
    R: 0.028575,
    maxSpeed: 9,
    slide: 0.2,
    roll: 0.013,
    spinDrag: 10,
    ballBounce: 0.95,
    cushionBounce: 0.94,
    cushionFade: 0.015, // Rubber returns a smaller share of harder hits
    cushionGrip: 0.17,
    noseSin: 0.27, // The cushion nose is 63.5% of a ball high, so it touches above the ball's centre
    noseCos: 0.9628603221651624,
    footX: halfL / 2,
    headX: -halfL / 2,
    segments,
    points,
    pockets,
    cornerCut: c,
    sideCut: s,
  };
}

function buildCaromTable() {
  const halfL = 1.42; // Match table, 2.84 x 1.42 m
  const halfW = 0.71;
  return {
    id: 'carom',
    halfL,
    halfW,
    R: 0.03075,
    maxSpeed: 8.5,
    slide: 0.18,
    roll: 0.0085, // Heated cloth is faster
    spinDrag: 8,
    ballBounce: 0.95,
    cushionBounce: 0.98, // With these three the "corner five" diamond system works: 50 - 30 = 20
    cushionFade: 0.012,
    cushionGrip: 0.17,
    noseSin: 0.203, // 37 mm cushion against a 61.5 mm ball
    noseCos: 0.9791787375141157,
    footX: halfL / 2,
    headX: -halfL / 2,
    segments: [
      segment(-halfL, -halfW, halfL, -halfW, 0, 1, true),
      segment(-halfL, halfW, halfL, halfW, 0, -1, true),
      segment(-halfL, -halfW, -halfL, halfW, 1, 0, true),
      segment(halfL, -halfW, halfL, halfW, -1, 0, true),
    ],
    points: [],
    pockets: [],
    cornerCut: 0,
    sideCut: 0,
  };
}

export const POOL_TABLE = buildPoolTable();
export const CAROM_TABLE = buildCaromTable();
export const tableOf = (mode) => (mode === 'carom' ? CAROM_TABLE : POOL_TABLE);

/** Power 0..1 to cue speed: the first half of the slider covers the delicate shots. */
export function powerToSpeed(table, power) {
  return table.maxSpeed * power * (0.32 + 0.68 * power);
}

// ── Shots as whole numbers ──────────────────────────────────────
// JSON keeps these exactly, so the shooter, the server and everybody watching strike the same ball.
export const AIM_UNIT = 1_000_000;
export const SPIN_UNIT = 1000;
export const POWER_UNIT = 1000;
export const PLACE_UNIT = 100_000;

export function packShot({ dx, dy, power, sx = 0, sy = 0 }) {
  return {
    a: Math.round(dx * AIM_UNIT),
    b: Math.round(dy * AIM_UNIT),
    p: Math.max(1, Math.min(POWER_UNIT, Math.round(power * POWER_UNIT))),
    s: Math.round(sx * SPIN_UNIT),
    t: Math.round(sy * SPIN_UNIT),
  };
}

function setRolling(b, R) {
  b.wy = b.vx / R;
  b.wx = -b.vy / R;
}

export class PoolSim {
  /** @param balls [{ id, x, y }] every ball on the cloth; ids are numbers, 0 is always a cue ball */
  constructor(table, balls) {
    this.table = table;
    this.balls = balls.map((b) => ({
      id: b.id, x: b.x, y: b.y, vx: 0, vy: 0, wx: 0, wy: 0, wz: 0, on: true, moving: false,
    }));
    this.time = 0;
    this.events = [];
    this.done = true;
  }

  ball(id) {
    return this.balls.find((b) => b.id === id && b.on);
  }

  /** @param shot whole numbers from packShot @param cueId the ball being struck */
  strike(shot, cueId = 0) {
    const { table } = this;
    const { R } = table;
    const b = this.ball(cueId);
    const len = Math.sqrt(shot.a * shot.a + shot.b * shot.b);
    const dx = shot.a / len;
    const dy = shot.b / len;
    let side = (shot.s / SPIN_UNIT) * SPIN_LIMIT;
    let top = (shot.t / SPIN_UNIT) * SPIN_LIMIT;
    // Hitting off-centre spends part of the cue's energy on spin (0.31 = ball mass / cue mass)
    const speed = powerToSpeed(table, shot.p / POWER_UNIT) / (1 + (2.5 * (side * side + top * top)) / 1.31);
    side = (2.5 * speed * side) / R;
    top = (2.5 * speed * top) / R;
    b.vx = dx * speed;
    b.vy = dy * speed;
    b.wx = -dy * top;
    b.wy = dx * top;
    b.wz = side;
    b.moving = true;
    this.done = false;
    this.events.push({ t: this.time, type: 'strike', a: cueId, v: speed });
  }

  // ── Free movement on the cloth, exact for any duration ─────────

  _advance(b, dt) {
    const { R, slide, roll, spinDrag } = this.table;
    let t = dt;
    const ux = b.vx - R * b.wy; // Velocity of the point touching the cloth
    const uy = b.vy + R * b.wx;
    const slip = Math.sqrt(ux * ux + uy * uy);
    if (slip > 1e-7) {
      const f = slide * G;
      const grip = (2 * slip) / (7 * f); // Sliding ends after this long
      const h = t < grip ? t : grip;
      const ax = (-f * ux) / slip;
      const ay = (-f * uy) / slip;
      b.x += b.vx * h + 0.5 * ax * h * h;
      b.y += b.vy * h + 0.5 * ay * h * h;
      b.vx += ax * h;
      b.vy += ay * h;
      if (h === grip) {
        setRolling(b, R);
      } else {
        const k = (2.5 / R) * h;
        b.wx += ay * k;
        b.wy -= ax * k;
      }
      t -= h;
    }
    if (t > 0) {
      const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (v > STILL) {
        const f = roll * G;
        const stop = v / f;
        const h = t < stop ? t : stop;
        const mean = 1 - (0.5 * f * h) / v;
        b.x += b.vx * h * mean;
        b.y += b.vy * h * mean;
        const left = h === stop ? 0 : (v - f * h) / v;
        b.vx *= left;
        b.vy *= left;
        setRolling(b, R);
      } else {
        b.vx = 0;
        b.vy = 0;
        b.wx = 0;
        b.wy = 0;
      }
    }
    const drag = spinDrag * dt;
    if (b.wz > drag) b.wz -= drag;
    else if (b.wz < -drag) b.wz += drag;
    else b.wz = 0;
    if (b.vx === 0 && b.vy === 0 && b.wx === 0 && b.wy === 0 && b.wz === 0) b.moving = false;
  }

  // ── Contacts ───────────────────────────────────────────────────

  _hitBalls(a, b) {
    const { R, ballBounce } = this.table;
    let nx = b.x - a.x;
    let ny = b.y - a.y;
    const d = Math.sqrt(nx * nx + ny * ny);
    nx /= d;
    ny /= d;
    const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    const group = this._touching(a, b, closing * SQUEEZE_REACH_S + 0.00001);
    if (group.length > 2) {
      this._squeeze(group, a, b);
      return;
    }
    const jn = ((1 + ballBounce) / 2) * closing; // Impulses are per unit of mass: both balls weigh the same
    this._rub(a, b, nx, ny, jn);
    a.vx -= jn * nx;
    a.vy -= jn * ny;
    b.vx += jn * nx;
    b.vy += jn * ny;
    a.moving = true;
    b.moving = true;
    this.events.push({ t: this.now, type: 'hit', a: a.id, b: b.id, v: closing });
  }

  /** Friction between two balls: "throw" bends the object ball's path and passes some spin on. */
  _rub(a, b, nx, ny, jn) {
    const { R } = this.table;
    const wx = a.wx + b.wx;
    const wy = a.wy + b.wy;
    const wz = a.wz + b.wz;
    const along = (a.vx - b.vx) * -ny + (a.vy - b.vy) * nx + R * wz; // Sideways slip at the contact point
    const up = R * (wx * ny - wy * nx);
    const slip = Math.sqrt(along * along + up * up);
    if (slip < 1e-9) return;
    const x = 1.088 * slip;
    const grip = 0.01 + 0.108 / (1 + x + 0.5 * x * x + (x * x * x) / 6); // Alciatore's fit, exp() written out
    let j = grip * jn;
    if (j > slip / 7) j = slip / 7; // Enough to stop the slipping
    const jt = (j * along) / slip;
    const jz = (j * up) / slip;
    a.vx += jt * ny;
    a.vy -= jt * nx;
    b.vx -= jt * ny;
    b.vy += jt * nx;
    // The torque (R n) x J is the same for both balls
    const k = 2.5 / R;
    const tx = k * ny * jz;
    const ty = -k * nx * jz;
    const tz = k * jt;
    a.wx -= tx;
    a.wy -= ty;
    a.wz -= tz;
    b.wx -= tx;
    b.wy -= ty;
    b.wz -= tz;
  }

  /** The two colliding balls plus everything that is (almost) in contact with them, directly or in a chain. */
  _touching(a, b, gap) {
    const min = 2 * this.table.R + gap;
    const group = [a, b];
    for (let g = 0; g < group.length; g++) {
      for (let i = 0; i < this.balls.length; i++) {
        const c = this.balls[i];
        if (!c.on || group.includes(c)) continue;
        const dx = c.x - group[g].x;
        const dy = c.y - group[g].y;
        if (dx * dx + dy * dy < min * min) group.push(c);
      }
    }
    return group;
  }

  /** Several balls in contact: integrate the contact forces until everything has sprung apart. */
  _squeeze(group, a, b) {
    const size = 2 * this.table.R;
    const near = size + 0.004;
    const pairs = [];
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const p = group[i];
        const q = group[j];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (dx * dx + dy * dy < near * near) pairs.push({ p, q, j: 0, at: -1, nx: 0, ny: 0 });
      }
    }
    const start = group.map((c) => ({ x: c.x, y: c.y }));
    let quiet = 0;
    for (let n = 0; n < SQUEEZE_MAX_STEPS && quiet < 12; n++) {
      let pressed = false;
      for (let i = 0; i < pairs.length; i++) {
        const c = pairs[i];
        const dx = c.q.x - c.p.x;
        const dy = c.q.y - c.p.y;
        const d2 = dx * dx + dy * dy;
        c.f = 0;
        if (d2 >= size * size) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const depth = size - d;
        const speed = (c.p.vx - c.q.vx) * nx + (c.p.vy - c.q.vy) * ny;
        const root = Math.sqrt(depth);
        const f = STIFFNESS * depth * root + SQUEEZE_LOSS * Math.sqrt(root) * speed;
        if (f <= 0) continue;
        pressed = true;
        c.f = f * SQUEEZE_STEP_S;
        c.nx = nx;
        c.ny = ny;
        if (c.at < 0) c.at = n;
      }
      for (let i = 0; i < pairs.length; i++) {
        const c = pairs[i];
        if (c.f === 0) continue;
        c.j += c.f;
        c.p.vx -= c.f * c.nx;
        c.p.vy -= c.f * c.ny;
        c.q.vx += c.f * c.nx;
        c.q.vy += c.f * c.ny;
      }
      for (let i = 0; i < group.length; i++) {
        group[i].x += group[i].vx * SQUEEZE_STEP_S;
        group[i].y += group[i].vy * SQUEEZE_STEP_S;
      }
      quiet = pressed ? 0 : quiet + 1;
    }
    // It all happened within a millisecond: keep the speeds, put the balls back where they touched
    group.forEach((c, i) => {
      c.x = start[i].x;
      c.y = start[i].y;
    });
    const hits = pairs.filter((c) => c.j > 1e-6);
    const isFirst = (c) => (c.p === a && c.q === b) || (c.p === b && c.q === a);
    hits.sort((c, e) => isFirst(e) - isFirst(c) || c.at - e.at);
    for (const c of hits) {
      const dx = c.q.x - c.p.x;
      const dy = c.q.y - c.p.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      this._rub(c.p, c.q, dx / d, dy / d, c.j);
      c.p.moving = true;
      c.q.moving = true;
      const [p, q] = c.q === a ? [c.q, c.p] : [c.p, c.q];
      this.events.push({ t: this.now, type: 'hit', a: p.id, b: q.id, v: c.j });
    }
  }

  /** Cushion with inward normal (nx, ny). The nose touches above the centre, which presses the ball down. */
  _hitCushion(b, nx, ny) {
    const { R, cushionBounce, cushionFade, cushionGrip, noseSin, noseCos } = this.table;
    const vn = -(b.vx * nx + b.vy * ny); // Speed into the cushion
    let e = cushionBounce - cushionFade * vn;
    if (e < 0.5) e = 0.5;
    // Contact point seen from the ball's centre, in units of R
    const cx = -nx * noseCos;
    const cy = -ny * noseCos;
    const cz = noseSin;
    const pn = (1 + e) * vn * noseCos;
    // Slip at the contact point = v + w x (R c), minus its part along the contact normal
    let sx = b.vx + R * (b.wy * cz - b.wz * cy);
    let sy = b.vy + R * (b.wz * cx - b.wx * cz);
    let sz = R * (b.wx * cy - b.wy * cx);
    const sn = sx * cx + sy * cy + sz * cz;
    sx -= sn * cx;
    sy -= sn * cy;
    sz -= sn * cz;
    const slip = Math.sqrt(sx * sx + sy * sy + sz * sz);
    let fx = 0;
    let fy = 0;
    let fz = 0;
    if (slip > 1e-9) {
      let j = cushionGrip * pn;
      const stick = (2 / 7) * slip;
      if (j > stick) j = stick;
      fx = (-j * sx) / slip;
      fy = (-j * sy) / slip;
      fz = (-j * sz) / slip;
    }
    b.vx += -pn * cx + fx;
    b.vy += -pn * cy + fy;
    const k = 2.5 / R;
    b.wx += k * (cy * fz - cz * fy);
    b.wy += k * (cz * fx - cx * fz);
    b.wz += k * (cx * fy - cy * fx);
    // Friction can only reduce the rebound, never push the ball back into the rubber
    const out = b.vx * nx + b.vy * ny;
    if (out < 0) {
      b.vx -= out * nx;
      b.vy -= out * ny;
    }
    b.moving = true;
    return vn;
  }

  /** One fixed step. Returns false once every ball has come to rest. */
  step() {
    if (this.done) return false;
    const { table, balls } = this;
    const { R, segments, points, pockets, halfL, halfW } = table;
    const reach = 4 * R * R;
    let left = STEP_S;

    for (let guard = 0; guard < MAX_HITS_PER_STEP && left > 0; guard++) {
      let when = left;
      let first = null;
      let second = null; // Another ball, or null for a cushion
      let hx = 0;
      let hy = 0;
      let nose = true;

      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (!a.on) continue;
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          if (!b.on || (!a.moving && !b.moving)) continue;
          const px = b.x - a.x;
          const py = b.y - a.y;
          const vx = b.vx - a.vx;
          const vy = b.vy - a.vy;
          const pv = px * vx + py * vy;
          if (pv >= 0) continue; // Moving apart
          const gap = px * px + py * py - reach;
          if (gap <= 0) {
            when = 0;
            first = a;
            second = b;
            continue;
          }
          const vv = vx * vx + vy * vy;
          const disc = pv * pv - vv * gap;
          if (disc < 0) continue;
          const t = gap / (-pv + Math.sqrt(disc));
          if (t < when) {
            when = t;
            first = a;
            second = b;
          }
        }
        if (!a.moving) continue;

        const far = Math.sqrt(a.vx * a.vx + a.vy * a.vy) * left + R;
        const ax = a.x < 0 ? -a.x : a.x;
        const ay = a.y < 0 ? -a.y : a.y;
        if (ax + far < halfL && ay + far < halfW) continue;
        for (let s = 0; s < segments.length; s++) {
          const g = segments[s];
          const vn = a.vx * g.nx + a.vy * g.ny;
          if (vn >= 0) continue;
          const d = (a.x - g.ax) * g.nx + (a.y - g.ay) * g.ny - R;
          if (d < -R) continue; // On the other side of this cushion
          const t = d <= 0 ? 0 : d / -vn;
          if (t >= when) continue;
          const along = (a.x + a.vx * t - g.ax) * g.tx + (a.y + a.vy * t - g.ay) * g.ty;
          if (along < 0 || along > g.len) continue;
          when = t;
          first = a;
          second = null;
          hx = g.nx;
          hy = g.ny;
          nose = g.nose;
        }
        for (let s = 0; s < points.length; s++) {
          const px = points[s].x - a.x;
          const py = points[s].y - a.y;
          const pv = px * a.vx + py * a.vy;
          if (pv <= 0) continue;
          const gap = px * px + py * py - R * R;
          let t = 0;
          if (gap > 0) {
            const disc = pv * pv - (a.vx * a.vx + a.vy * a.vy) * gap;
            if (disc < 0) continue;
            t = gap / (pv + Math.sqrt(disc));
          }
          if (t >= when) continue;
          when = t;
          first = a;
          second = null;
          const qx = a.x + a.vx * t - points[s].x;
          const qy = a.y + a.vy * t - points[s].y;
          const q = Math.sqrt(qx * qx + qy * qy);
          hx = qx / q;
          hy = qy / q;
          nose = false;
        }
      }

      if (when > 0) {
        for (let i = 0; i < balls.length; i++) if (balls[i].on && balls[i].moving) this._advance(balls[i], when);
        left -= when;
      }
      const t = this.time + (STEP_S - left);
      this.now = t;
      if (first && second) {
        this._hitBalls(first, second);
      } else if (first) {
        const v = this._hitCushion(first, hx, hy);
        this.events.push({ t, type: 'cushion', a: first.id, v, nose });
      }
      if (!first) left = 0;

      for (let p = 0; p < pockets.length; p++) {
        const k = pockets[p];
        for (let i = 0; i < balls.length; i++) {
          const b = balls[i];
          if (!b.on || !b.moving) continue;
          const px = b.x - k.x;
          const py = b.y - k.y;
          if (px * px + py * py >= k.r * k.r) continue;
          b.on = false;
          b.moving = false;
          this.events.push({ t, type: 'pocket', a: b.id, pocket: p, v: Math.sqrt(b.vx * b.vx + b.vy * b.vy) });
        }
      }
    }

    this.time += STEP_S;
    let moving = false;
    for (let i = 0; i < balls.length; i++) if (balls[i].on && balls[i].moving) moving = true;
    if (!moving || this.time >= MAX_SHOT_S) {
      for (const b of balls) Object.assign(b, { vx: 0, vy: 0, wx: 0, wy: 0, wz: 0, moving: false });
      this.done = true;
    }
    return !this.done;
  }

  run() {
    while (this.step());
    return this;
  }

  /** Balls still on the cloth, in the form the constructor takes. */
  layout() {
    return this.balls.filter((b) => b.on).map(({ id, x, y }) => ({ id, x, y }));
  }
}

// ── Placing balls ───────────────────────────────────────────────

/** Can a ball lie here? @param zone 'kitchen' limits it to the space behind the head string */
export function isFreeSpot(table, balls, x, y, { zone = null, ignore = 0, gap = 0.0002 } = {}) {
  const { R, halfL, halfW } = table;
  if (x < -halfL + R || x > halfL - R || y < -halfW + R || y > halfW - R) return false;
  if (zone === 'kitchen' && x > table.headX) return false;
  const min = 2 * R + gap;
  return balls.every((b) => b.id === ignore || (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) >= min * min);
}

/** Closest free place for the cue ball, searched in growing rings. */
export function nearestFreeSpot(table, balls, x, y, options = {}) {
  const { R, halfL, halfW } = table;
  const maxX = options.zone === 'kitchen' ? table.headX : halfL - R;
  const cx = Math.min(maxX, Math.max(-halfL + R, x));
  const cy = Math.min(halfW - R, Math.max(-halfW + R, y));
  if (isFreeSpot(table, balls, cx, cy, options)) return { x: cx, y: cy };
  let best = null;
  let bestD = Infinity;
  for (let ring = 1; ring <= 60 && !best; ring++) {
    const r = ring * R * 0.35;
    // Points on a square outline: no trigonometry needed
    for (let i = -4; i <= 4; i++) {
      for (const [ox, oy] of [[i / 4, -1], [i / 4, 1], [-1, i / 4], [1, i / 4]]) {
        const px = cx + ox * r;
        const py = cy + oy * r;
        if (!isFreeSpot(table, balls, px, py, options)) continue;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        if (d < bestD) {
          bestD = d;
          best = { x: px, y: py };
        }
      }
    }
  }
  return best || { x: table.headX, y: 0 };
}

/** Puts a ball back on the foot spot, or as close as possible on the line behind it. */
export function spotBall(table, balls, id) {
  const { R, halfL, footX } = table;
  for (let x = footX; x <= halfL - R; x += 0.002) {
    if (isFreeSpot(table, balls, x, 0, { ignore: id })) return { id, x, y: 0 };
  }
  for (let x = footX; x >= -halfL + R; x -= 0.002) {
    if (isFreeSpot(table, balls, x, 0, { ignore: id })) return { id, x, y: 0 };
  }
  return { id, ...nearestFreeSpot(table, balls, footX, 0, { ignore: id }) };
}
