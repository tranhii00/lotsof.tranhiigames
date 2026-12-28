// Computer archers. They aim like people do: roughly at first, then closer with every miss.
import { HAND_BOW, HEAD, HIP, KEY_JUMP, KEY_LEFT, KEY_RIGHT, NECK, STEP_S, TUNE, arrowSpeed, maxPull, setInput, shoot } from './archerRules.js';

/** The flatter angle that carries an arrow from (0, 0) to (dx, dy), or null when it is out of reach. */
export function aimAngle(dx, dy, speed, wind = 0) {
  let a = null;
  let x = dx;
  for (let i = 0; i < 4; i++) {
    const g = TUNE.GRAVITY;
    const v2 = speed * speed;
    const ax = Math.abs(x) || 1e-3;
    const root = v2 * v2 - g * (g * ax * ax + 2 * dy * v2);
    if (root < 0) return null;
    const up = Math.atan((v2 - Math.sqrt(root)) / (g * ax));
    a = x >= 0 ? up : Math.PI - up;
    if (!wind) return a;
    const time = ax / (speed * Math.cos(up));
    x = dx - (wind * time * time) / 2; // Aim off by as much as the wind will carry it
  }
  return a;
}

const spread = (rng) => (rng() + rng() + rng() - 1.5) / 0.87; // About a normal distribution with deviation 0.57

function chooseTarget(state, p) {
  const foes = state.puppets.filter((o) => o.team !== p.team && o.state !== 'dead' && o.state !== 'swim');
  if (!foes.length) return null;
  const near = (o) => Math.abs(o.p[HIP * 2] - p.p[HIP * 2]) + (o.hp / o.maxHp) * 2;
  if (state.rng() < 0.25) return foes[Math.floor(state.rng() * foes.length)];
  return foes.reduce((best, o) => (near(o) < near(best) ? o : best));
}

/** Runs one step for one computer player. Call before stepArchers. */
export function playBot(state, p) {
  const m = p.memo;
  const skill = p.skill || { err: 0.05, react: 1 };
  if (state.phase === 'fight' && p.state === 'down') {
    // Lies there for a moment, then gets up like a person who has found the key
    m.rise = (m.rise ?? 0.5 + state.rng() * 0.8 * Math.min(1.6, 0.4 + skill.react)) - STEP_S;
    setInput(state, p.id, { d: false, k: m.rise <= 0 ? KEY_JUMP : 0 });
    m.wait = Math.max(m.wait ?? 0, 0.3 + state.rng() * 0.3);
    m.plan = null;
    return;
  }
  m.rise = undefined;
  if (state.phase !== 'fight' || p.state !== 'up' || p.frozen > 0) {
    if (p.drawing) setInput(state, p.id, { d: false, k: 0 });
    m.wait = Math.max(m.wait ?? 0, 0.35 + state.rng() * 0.5);
    m.plan = null;
    return;
  }

  // Shuffles about, hops out of the way of what it sees coming
  m.think = (m.think ?? 0) - STEP_S;
  let keys = p.keys & (KEY_LEFT | KEY_RIGHT);
  if (m.think <= 0) {
    m.think = 0.5 + state.rng() * 1.2;
    const r = state.rng();
    keys = r < 0.22 ? KEY_LEFT : r < 0.44 ? KEY_RIGHT : 0;
    if (Math.abs(p.ox) > 0.45) keys = p.ox > 0 ? KEY_LEFT : KEY_RIGHT;
    const threat = state.arrows.some((a) => a.team !== p.team && Math.abs(a.x - p.p[HIP * 2]) < 5 && (p.p[HIP * 2] - a.x) * a.vx > 0);
    if (threat && state.rng() < 0.35) keys |= KEY_JUMP;
  }

  m.wait = (m.wait ?? skill.react * (0.6 + state.rng() * 0.8)) - STEP_S;
  if (!m.plan) {
    if (m.wait > 0) {
      setInput(state, p.id, { k: keys, d: false });
      return;
    }
    const target = chooseTarget(state, p);
    if (!target) return;
    if (m.target !== target.id) {
      m.target = target.id;
      m.learned = 1.5;
    }
    const special = p.rage >= 100 && state.rng() < 0.8;
    const pull = 0.78 + state.rng() * 0.22;
    m.plan = { target: target.id, pull, special, hold: 0.05 + state.rng() * 0.3, miss: spread(state.rng) * skill.err * m.learned, high: state.rng() < 0.3 };
    m.learned = Math.max(0.75, m.learned * 0.85);
  }

  const plan = m.plan;
  const target = state.puppets.find((o) => o.id === plan.target);
  if (!target || target.state === 'dead' || target.state === 'swim') {
    m.plan = null;
    m.wait = 0.2;
    return;
  }
  const speed = arrowSpeed(Math.min(plan.pull, maxPull(p)), plan.special ? p.special : 0);
  const at = plan.high ? HEAD : NECK;
  const sx = p.p[HAND_BOW * 2];
  const sy = p.p[HAND_BOW * 2 + 1];
  let tx = target.p[at * 2];
  let ty = target.p[at * 2 + 1] - (plan.high ? 0 : 0.2);
  // Leads a target that is being carried along
  const floor = state.floors[target.perch];
  const old = state.lastFloors?.[target.perch] || floor;
  const flight = Math.abs(tx - sx) / (speed * 0.95);
  tx += clampLead((floor.x - old.x) / STEP_S) * flight;
  ty += clampLead((floor.y - old.y) / STEP_S) * flight;
  const angle = aimAngle(tx - sx, ty - sy, speed, state.wind) ?? (tx > sx ? 0.75 : Math.PI - 0.75);
  const aim = angle + plan.miss;
  setInput(state, p.id, { k: keys, a: aim, p: plan.pull, d: true, x: plan.special });
  if (p.pull >= Math.min(plan.pull, maxPull(p)) - 0.01) plan.hold -= STEP_S;
  if (plan.hold <= 0 && p.nock <= 0) {
    shoot(state, p.id, aim, 1);
    m.plan = null;
    m.wait = skill.react * (0.7 + state.rng() * 0.6);
  }
}

const clampLead = (v) => Math.max(-3, Math.min(3, v));
