// Football physics and rules. The server runs them for real and the page runs the same code ahead of the
// server, so everything here must depend only on the state: no clock, no randomness.
// World: x grows to the right, y grows upwards, y = 0 is the grass. Team A attacks to the right.
import { SOCCER_CONFIG as C } from './protocol.js';

export const KEY_LEFT = 1;
export const KEY_RIGHT = 2;
export const KEY_JUMP = 4;
export const KEY_KICK = 8;
export const KEY_SKILL = 16;
export const ALL_KEYS = 31;

export const TEAMS = ['A', 'B'];
export const otherTeam = (team) => (team === 'A' ? 'B' : 'A');
export const attackDir = (team) => (team === 'A' ? 1 : -1);
/** x of the line the given team defends. */
export const goalLine = (team) => (team === 'A' ? C.GOAL_DEPTH : C.WIDTH - C.GOAL_DEPTH);

export const SOCCER_SKILLS = {
  fire: { name: 'Sút Lửa', icon: '🔥', color: '#ff7a33', hint: 'Cú sút kế tiếp bay thẳng về gôn, húc văng người cản.' },
  ice: { name: 'Đóng Băng', icon: '❄️', color: '#6fd6ff', hint: 'Đóng băng đối thủ gần nhất trong 2 giây.' },
  giant: { name: 'Khổng Lồ', icon: '🦣', color: '#b58cff', hint: 'To gấp rưỡi và sút mạnh hơn trong 7 giây.' },
  blink: { name: 'Dịch Chuyển', icon: '⚡', color: '#ffe066', hint: 'Hiện ra ngay sau quả bóng, sẵn sàng sút.' },
  magnet: { name: 'Nam Châm', icon: '🧲', color: '#ff6b8b', hint: 'Hút bóng về chân mình trong 3,5 giây.' },
  wall: { name: 'Tường Chắn', icon: '🧱', color: '#e0a15e', hint: 'Dựng tường che gôn nhà 4 giây, trúng bóng thì mau vỡ.' },
};
export const SKILL_IDS = Object.keys(SOCCER_SKILLS);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ── Teams and skills chosen before the match ────────────────────

/** Complete and repair the picks so both teams have somebody. ids are in seat order. */
export function normalizePicks(ids, picks = {}) {
  const out = {};
  const count = { A: 0, B: 0 };
  const cap = ids.length <= 2 ? 1 : 2;
  for (const id of ids) {
    const team = picks[id]?.team;
    if (TEAMS.includes(team) && count[team] < cap) {
      out[id] = { team };
      count[team] += 1;
    }
  }
  ids.forEach((id, idx) => {
    if (!out[id]) {
      const team = count.A <= count.B ? 'A' : 'B';
      out[id] = { team };
      count[team] += 1;
    }
    out[id].skill = SKILL_IDS.includes(picks[id]?.skill) ? picks[id].skill : SKILL_IDS[idx % SKILL_IDS.length];
  });
  return out;
}

/** Move a player to the other team, trading places with somebody when that team is full. */
export function switchTeam(ids, picks, id) {
  const next = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, { ...v }]));
  if (!next[id]) return next;
  const from = next[id].team;
  const to = otherTeam(from);
  const mates = ids.filter((o) => next[o]?.team === from);
  const rivals = ids.filter((o) => next[o]?.team === to);
  next[id].team = to;
  if (rivals.length >= 2 || mates.length === 1) {
    if (rivals.length > 0) next[rivals.at(-1)].team = from;
  }
  return next;
}

/** 'auto' adds a computer player only when the number of people is odd. */
export const usesBots = (bots, playerCount) =>
  playerCount < 4 && (bots === 'on' || (bots !== 'off' && playerCount % 2 === 1));

// ── State ───────────────────────────────────────────────────────

/** roster: [{ id, team, skill, bot }] */
export function createSoccerState(roster, { scores = { A: 0, B: 0 }, clock = C.MATCH_S, golden = false } = {}) {
  const size = { A: 0, B: 0 };
  for (const r of roster) size[r.team] += 1;
  const players = {};
  for (const r of roster) {
    players[r.id] = {
      id: r.id,
      team: r.team,
      skill: r.skill,
      bot: Boolean(r.bot),
      // Someone who faces two opponents alone runs a bit faster and charges sooner
      solo: size[r.team] < size[otherTeam(r.team)],
      held: 0,
      press: 0,
      energy: C.ENERGY_START,
    };
  }
  const state = {
    tick: 0,
    phase: 'ready', // 'ready' | 'play' | 'goal' | 'over'
    phaseT: C.FIRST_READY_S,
    clock,
    golden,
    scores: { ...scores },
    walls: { A: 0, B: 0 },
    touch: [null, null], // Last two different players who played the ball
    touchTick: [0, 0],
    ball: null,
    players,
  };
  resetPositions(state);
  return state;
}

function resetPositions(state) {
  const seat = { A: 0, B: 0 };
  for (const p of Object.values(state.players)) {
    const spot = C.SPAWN_X[seat[p.team]++] ?? C.SPAWN_X[0];
    Object.assign(p, {
      x: p.team === 'A' ? spot : C.WIDTH - spot,
      y: 0,
      vx: 0,
      vy: 0,
      kickT: 0, // Leg is swinging
      kicked: false, // This swing already hit the ball
      cool: 0,
      stun: 0,
      frozen: 0,
      giant: 0,
      magnet: 0,
      charged: 0, // Next kick is a fire shot
      touchCool: 0,
    });
  }
  state.ball = { x: C.WIDTH / 2, y: C.BALL_DROP_Y, vx: 0, vy: 0, fire: 0, fireTeam: null, skip: 0 };
  state.walls = { A: 0, B: 0 };
  state.touch = [null, null];
}

/** Quick taps between two steps must not get lost, so presses are remembered until a step uses them. */
export function setKeys(p, held) {
  p.press |= held & ~p.held;
  p.held = held;
}

export const sizeOf = (p) => (p.solo ? C.SOLO_SIZE : 1) * (p.giant > 0 ? (p.solo ? 1.3 : C.GIANT_SIZE) : 1);
/** Keep a player between the side walls. Bigger players need more room. */
const insideX = (p, x) => clamp(x, C.PLAYER_R * sizeOf(p), C.WIDTH - C.PLAYER_R * sizeOf(p));
export const goalHeight = (state) => (state.golden ? C.GOLDEN_GOAL_HEIGHT : C.GOAL_HEIGHT);

// ── Simulation ──────────────────────────────────────────────────

const TIMERS = ['kickT', 'cool', 'stun', 'frozen', 'giant', 'magnet', 'charged', 'touchCool'];

function touchBall(state, p, energy) {
  if (state.touch[0] !== p.id) {
    state.touch = [p.id, state.touch[0]];
    state.touchTick = [state.tick, state.touchTick[0]];
  }
  state.touchTick[0] = state.tick;
  if (p.touchCool > 0) return;
  p.touchCool = 0.5;
  addEnergy(p, energy);
}

function addEnergy(p, amount) {
  p.energy = Math.min(100, p.energy + amount * (p.solo ? C.SOLO_ENERGY : 1));
}

function useSkill(state, p, events) {
  const dir = attackDir(p.team);
  const { ball } = state;
  p.energy = 0;
  const event = { type: 'skill', id: p.id, skill: p.skill };
  if (p.skill === 'fire') p.charged = C.FIRE_READY_S;
  else if (p.skill === 'giant') p.giant = C.GIANT_S;
  else if (p.skill === 'magnet') p.magnet = C.MAGNET_S;
  else if (p.skill === 'wall') state.walls[p.team] = C.WALL_S;
  else if (p.skill === 'blink') {
    event.from = [p.x, p.y];
    p.x = insideX(p, ball.x - dir * C.BLINK_GAP);
    p.y = clamp(ball.y - 0.6, 0, 5);
    p.vx = 0;
    p.vy = p.y > 0 ? 2.5 : 0;
    p.cool = 0;
    p.kickT = 0;
  } else if (p.skill === 'ice') {
    // The nearest one who can still move, so two teammates do not waste their ice on the same opponent
    const foes = Object.values(state.players).filter((o) => o.team !== p.team);
    const free = foes.filter((o) => o.frozen <= 0);
    let target = null;
    for (const o of free.length > 0 ? free : foes) {
      if (!target || Math.abs(o.x - p.x) < Math.abs(target.x - p.x)) target = o;
    }
    if (target) {
      target.frozen = C.FREEZE_S;
      target.kickT = 0;
      target.vx = 0;
      event.target = target.id;
    }
  }
  events.push(event);
}

function movePlayer(state, p, dt, events) {
  for (const t of TIMERS) if (p[t] > 0) p[t] = Math.max(0, p[t] - dt);
  const helpless = p.stun > 0 || p.frozen > 0;
  const grounded = p.y <= 0;
  const press = p.press;
  p.press = 0;

  if (!helpless) {
    const want = (p.held & KEY_RIGHT ? 1 : 0) - (p.held & KEY_LEFT ? 1 : 0);
    const top = C.RUN_SPEED * (p.solo ? C.SOLO_SPEED : 1);
    const accel = (grounded ? C.RUN_ACCEL : C.AIR_ACCEL) * dt;
    p.vx += clamp(want * top - p.vx, -accel, accel);
    if (grounded && (p.held | press) & KEY_JUMP) {
      p.vy = C.JUMP_SPEED;
      p.y = 0.001;
      events.push({ type: 'jump', id: p.id });
    }
    if (press & KEY_SKILL && p.energy >= 100 && state.phase === 'play') useSkill(state, p, events);
    if (press & KEY_KICK && p.cool <= 0) {
      p.kickT = C.KICK_ACTIVE_S;
      p.cool = C.KICK_COOLDOWN_S;
      p.kicked = false;
      events.push({ type: 'swing', id: p.id });
    }
  } else if (grounded) {
    p.vx *= Math.exp(-4 * dt);
  }

  if (p.y > 0 || p.vy > 0) p.vy -= C.PLAYER_GRAVITY * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (p.y <= 0) {
    p.y = 0;
    p.vy = 0;
  }
  const x = insideX(p, p.x);
  if (x !== p.x) {
    p.x = x;
    p.vx = 0;
  }
}

/** Opponents block each other; teammates pass through so they never jam in front of their own goal. */
function separatePlayers(list) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.team === b.team) continue;
      const gapX = (C.PLAYER_R * (sizeOf(a) + sizeOf(b))) * 0.92;
      const dx = b.x - a.x;
      if (Math.abs(dx) >= gapX) continue;
      const low = a.y <= b.y ? a : b;
      const high = low === a ? b : a;
      const tall = C.PLAYER_TALL * sizeOf(low);
      if (high.y - low.y >= tall) continue;
      if (high.y - low.y > tall * 0.72 && high.vy < 0) {
        high.vy = C.HEAD_HOP; // Landed on somebody's head
        continue;
      }
      const side = dx !== 0 ? Math.sign(dx) : a.team === 'A' ? 1 : -1;
      const push = (gapX - Math.abs(dx)) / 2;
      a.x = insideX(a, a.x - side * push);
      b.x = insideX(b, b.x + side * push);
    }
  }
}

export function canReach(p, ball) {
  const s = sizeOf(p);
  const dir = attackDir(p.team);
  const dx = ball.x - (p.x + dir * 0.6 * s);
  const dy = ball.y - (p.y + 0.6 * s);
  return dir * (ball.x - p.x) > -0.45 * s && Math.hypot(dx, dy) < C.KICK_REACH * s + C.BALL_R;
}

/** All kicks of one step together, so the order of the players never decides a duel. */
function resolveKicks(state, list, events) {
  const { ball } = state;
  const kickers = list.filter((p) => p.kickT > 0 && !p.kicked && canReach(p, ball));
  if (kickers.length === 0) return;
  for (const p of kickers) {
    p.kicked = true;
    touchBall(state, p, C.ENERGY_KICK);
  }
  ball.fire = 0;
  ball.fireTeam = null;
  if (kickers.some((p) => p.team !== kickers[0].team)) {
    ball.vx = 0;
    ball.vy = C.DUEL_POP;
    events.push({ type: 'duel', x: ball.x, y: ball.y });
    return;
  }
  const p = kickers.find((k) => k.charged > 0) ?? kickers[0];
  const dir = attackDir(p.team);
  if (p.charged > 0) {
    const aimY = goalHeight(state) * 0.45 - ball.y;
    const aimX = goalLine(otherTeam(p.team)) - ball.x;
    // Next to the goal line the straight line to the goal could point backwards or straight up
    const ang = Math.atan2(aimY, Math.max(2.5, Math.abs(aimX)));
    ball.vx = dir * C.FIRE_SPEED * Math.cos(ang);
    ball.vy = C.FIRE_SPEED * Math.sin(ang);
    ball.fire = C.FIRE_FLY_S;
    ball.fireTeam = p.team;
    p.charged = 0;
    events.push({ type: 'fire', id: p.id });
    return;
  }
  // Running forwards drives the ball low, standing lifts it, leaning back lobs it over a defender
  const lean = ((p.held & KEY_RIGHT ? 1 : 0) - (p.held & KEY_LEFT ? 1 : 0)) * dir;
  const [speed, deg] = lean > 0 ? C.SHOT_DRIVE : lean < 0 ? C.SHOT_LOB : C.SHOT_LIFT;
  const power = speed * (p.giant > 0 ? C.GIANT_POWER : 1);
  const a = (deg * Math.PI) / 180;
  ball.vx = dir * power * Math.cos(a) + p.vx * 0.2;
  ball.vy = power * Math.sin(a) + Math.max(0, p.vy) * 0.15;
  events.push({ type: 'kick', id: p.id, power });
}

function hitCircle(ball, cx, cy, r) {
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const d = Math.hypot(dx, dy);
  if (d >= r + C.BALL_R) return null;
  const nx = d > 1e-6 ? dx / d : 0;
  const ny = d > 1e-6 ? dy / d : 1;
  ball.x = cx + nx * (r + C.BALL_R);
  ball.y = cy + ny * (r + C.BALL_R);
  return { nx, ny };
}

function collideWithPlayer(state, p, events) {
  const { ball } = state;
  const s = sizeOf(p);
  const dir = attackDir(p.team);
  if (ball.fire > 0 && ball.fireTeam !== p.team) {
    const near =
      Math.hypot(ball.x - p.x, ball.y - (p.y + C.HEAD_Y * s)) < C.HEAD_R * s + C.BALL_R ||
      Math.hypot(ball.x - p.x, ball.y - (p.y + C.BODY_Y * s)) < C.BODY_R * s + C.BALL_R;
    if (!near) return null;
    // A fire ball throws the defender aside, but loses its flame and half of its speed
    p.stun = C.FIRE_STUN_S;
    p.vx = Math.sign(ball.vx) * 8;
    p.vy = 6;
    p.y = Math.max(p.y, 0.001);
    p.kickT = 0;
    ball.fire = 0;
    ball.fireTeam = null;
    ball.skip = 0.3;
    ball.vx *= 0.5;
    ball.vy = Math.max(3, ball.vy * 0.5);
    events.push({ type: 'blast', id: p.id, x: ball.x, y: ball.y });
    return null;
  }
  if (ball.skip > 0) return null;

  let side = null;
  for (const [offY, r, head] of [
    [C.HEAD_Y, C.HEAD_R, true],
    [C.BODY_Y, C.BODY_R, false],
  ]) {
    const n = hitCircle(ball, p.x, p.y + offY * s, r * s);
    if (!n) continue;
    side = Math.sign(n.nx);
    const rel = (ball.vx - p.vx) * n.nx + (ball.vy - p.vy) * n.ny;
    if (rel < 0) {
      ball.vx -= (1 + C.PLAYER_BOUNCE) * rel * n.nx;
      ball.vy -= (1 + C.PLAYER_BOUNCE) * rel * n.ny;
      if (rel < -3) events.push({ type: head ? 'header' : 'body', id: p.id, power: -rel });
      touchBall(state, p, C.ENERGY_HEADER);
    }
    if (head && n.ny > 0.5) {
      // Never let the ball rest on somebody's head
      const out = ball.vx * n.nx + ball.vy * n.ny;
      if (out < C.HEAD_POP) {
        ball.vx += (C.HEAD_POP - out) * n.nx + dir * 1.6;
        ball.vy += (C.HEAD_POP - out) * n.ny;
      }
    }
  }
  return side === null ? null : { side, team: p.team };
}

function collideWithGoals(state, events) {
  const { ball } = state;
  const h = goalHeight(state);
  const r = C.BALL_R;
  for (const team of TEAMS) {
    const line = goalLine(team);
    const inwards = attackDir(team); // Points from this goal into the field
    const depth = (line - ball.x) * inwards; // > 0 behind the goal line
    const wasHit = hitCircle(ball, line, h, C.POST_R);
    if (wasHit) {
      const rel = ball.vx * wasHit.nx + ball.vy * wasHit.ny;
      if (rel < 0) {
        ball.vx -= 1.7 * rel * wasHit.nx;
        ball.vy -= 1.7 * rel * wasHit.ny;
        if (rel < -2) events.push({ type: 'post', x: line, y: h, power: -rel });
      }
      ball.fire = 0;
      ball.fireTeam = null;
    } else if (depth > 0 && Math.abs(ball.y - h) < r + C.POST_R) {
      // The roof of the goal is a solid bar that rolls the ball back onto the field
      const above = ball.y >= h;
      ball.y = above ? h + r + C.POST_R : h - r - C.POST_R;
      if (above ? ball.vy < 0 : ball.vy > 0) ball.vy *= -0.5;
      if (above) ball.vx += inwards * 0.5;
    }
    if (state.walls[team] > 0) {
      const front = line + inwards * C.WALL_GAP;
      const ahead = (ball.x - front) * inwards;
      if (ahead < r && ahead > -0.7 && ball.y < C.WALL_HEIGHT + r && ball.vx * inwards < 0) {
        ball.x = front + inwards * r;
        ball.vx *= -0.55;
        state.walls[team] = Math.max(0, state.walls[team] - C.WALL_HIT_S);
        ball.fire = 0;
        ball.fireTeam = null;
        events.push({ type: 'wall', team, y: ball.y });
      }
    }
  }
}

function moveBall(state, list, dt, events) {
  const { ball } = state;
  if (ball.skip > 0) ball.skip = Math.max(0, ball.skip - dt);
  if (ball.fire > 0) {
    ball.fire = Math.max(0, ball.fire - dt);
    if (ball.fire === 0) ball.fireTeam = null;
  } else {
    ball.vy -= C.BALL_GRAVITY * dt;
    const drag = Math.exp(-C.BALL_DRAG * dt);
    ball.vx *= drag;
    ball.vy *= drag;
  }
  for (const p of list) {
    if (p.magnet <= 0 || p.frozen > 0 || p.stun > 0) continue;
    const dx = p.x + attackDir(p.team) * 1.05 - ball.x;
    const dy = p.y + 0.6 - ball.y;
    const d = Math.hypot(dx, dy);
    if (d > C.MAGNET_RANGE || d < 0.05) continue;
    const pull = C.MAGNET_PULL * Math.min(1, d / 1.5);
    ball.vx += ((dx / d) * pull + (p.vx - ball.vx) * 3) * dt;
    ball.vy += ((dy / d) * pull + C.BALL_GRAVITY * 0.8 - ball.vy * 3) * dt;
  }
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > C.BALL_MAX) {
    ball.vx *= C.BALL_MAX / speed;
    ball.vy *= C.BALL_MAX / speed;
  }

  // Two half steps for a fast ball: it must not skip over a thin crossbar
  const parts = speed > 11 ? 2 : 1;
  for (let i = 0; i < parts; i++) {
    ball.x += (ball.vx * dt) / parts;
    ball.y += (ball.vy * dt) / parts;

    const squeezed = { '-1': new Set(), 1: new Set() };
    for (const p of list) {
      const hit = collideWithPlayer(state, p, events);
      if (hit?.side) squeezed[hit.side].add(hit.team);
    }
    // Pinched between two opponents: pop it up instead of leaving it stuck
    if (squeezed[1].size > 0 && squeezed[-1].size > 0) {
      ball.vy = Math.max(ball.vy, C.SQUEEZE_POP);
      ball.vx *= 0.3;
    }
    collideWithGoals(state, events);

    const r = C.BALL_R;
    if (ball.y < r) {
      ball.y = r;
      if (ball.vy < 0) {
        if (ball.vy < -3) events.push({ type: 'bounce', power: -ball.vy });
        ball.vy = ball.vy < -1.2 ? -ball.vy * C.GROUND_BOUNCE : 0;
        ball.vx *= 0.985;
      }
    } else if (ball.y > C.CEILING - r) {
      ball.y = C.CEILING - r;
      ball.vy = -Math.abs(ball.vy) * 0.6;
    }
    if (ball.x < r || ball.x > C.WIDTH - r) {
      ball.x = clamp(ball.x, r, C.WIDTH - r);
      ball.vx *= -0.75;
      ball.fire = 0;
      ball.fireTeam = null;
    }
  }
}

function scoredTeam(state) {
  const { ball } = state;
  if (ball.y > goalHeight(state)) return null;
  if (ball.x + C.BALL_R * 0.6 < goalLine('A')) return 'B';
  if (ball.x - C.BALL_R * 0.6 > goalLine('B')) return 'A';
  return null;
}

function kickOff(state, seconds) {
  resetPositions(state);
  state.phase = 'ready';
  state.phaseT = seconds;
}

/**
 * Advance one fixed step of 1 / STEPS_PER_S and return what happened.
 * With predict = true (on the page) only the server decides goals and the end of the match.
 */
export function stepSoccer(state, { targetScore = Infinity, predict = false } = {}) {
  const dt = 1 / C.STEPS_PER_S;
  const events = [];
  const list = Object.values(state.players);
  state.tick += 1;
  if (state.phase === 'over') return events;

  if (state.phase === 'ready') {
    for (const p of list) p.press = 0;
    state.phaseT -= dt;
    if (state.phaseT <= 0) {
      state.phase = 'play';
      state.phaseT = 0;
      events.push({ type: 'go' });
    }
    return events;
  }

  for (const team of TEAMS) state.walls[team] = Math.max(0, state.walls[team] - dt);
  if (state.phase === 'play') for (const p of list) addEnergy(p, C.ENERGY_PER_S * dt);
  for (const p of list) movePlayer(state, p, dt, events);
  separatePlayers(list);
  if (state.phase === 'play') resolveKicks(state, list, events);
  moveBall(state, list, dt, events);
  if (predict) return events;

  if (state.phase === 'goal') {
    state.phaseT -= dt;
    if (state.phaseT <= 0) {
      const done = state.golden || Math.max(state.scores.A, state.scores.B) >= targetScore;
      if (done) state.phase = 'over';
      else kickOff(state, C.READY_S);
    }
    return events;
  }

  const team = scoredTeam(state);
  if (team) {
    state.scores[team] += 1;
    const [last, before] = state.touch;
    const sideOf = (id) => state.players[id]?.team;
    // A shot that only brushed a defender on its way in still belongs to the shooter
    const deflected = sideOf(last) !== team && sideOf(before) === team && state.tick - state.touchTick[1] < 90;
    const by = deflected ? before : last;
    const own = Boolean(by) && sideOf(by) !== team;
    const assist = !own && !deflected && sideOf(before) === team ? before : null;
    events.push({ type: 'goal', team, by, own, assist });
    for (const p of list) if (p.team !== team) addEnergy(p, C.ENERGY_CONCEDED);
    state.phase = 'goal';
    state.phaseT = C.GOAL_PAUSE_S;
    return events;
  }

  state.clock = Math.max(0, state.clock - dt);
  if (state.clock === 0) {
    if (state.golden || state.scores.A !== state.scores.B) {
      state.phase = 'over'; // Still level after extra time is a draw, so an idle room cannot run forever
      events.push({ type: 'time' });
    } else {
      state.golden = true;
      state.clock = C.GOLDEN_S;
      kickOff(state, C.FIRST_READY_S);
      events.push({ type: 'golden' });
    }
  }
  return events;
}

// ── Network format ──────────────────────────────────────────────

const PHASES = ['ready', 'play', 'goal', 'over'];
const BALL_FIELDS = ['x', 'y', 'vx', 'vy', 'fire', 'skip'];
const PLAYER_FIELDS = [
  'x', 'y', 'vx', 'vy', 'held', 'energy', 'kickT', 'cool', 'stun', 'frozen', 'giant', 'magnet', 'charged', 'touchCool',
];
const round = (v) => Math.round(v * 1000) / 1000;

/** Everything that changes, as short arrays. Players are in roster order. */
export function packSoccer(state) {
  const { ball } = state;
  return [
    state.tick,
    PHASES.indexOf(state.phase),
    round(state.phaseT),
    round(state.clock),
    state.golden ? 1 : 0,
    [state.scores.A, state.scores.B],
    [round(state.walls.A), round(state.walls.B)],
    [...BALL_FIELDS.map((f) => round(ball[f])), TEAMS.indexOf(ball.fireTeam)],
    Object.values(state.players).map((p) => [...PLAYER_FIELDS.map((f) => round(p[f])), p.kicked ? 1 : 0]),
  ];
}

export function unpackSoccer(packed, roster) {
  const [tick, phase, phaseT, clock, golden, scores, walls, ball, players] = packed;
  const state = createSoccerState(roster, { scores: { A: scores[0], B: scores[1] }, clock, golden: golden === 1 });
  Object.assign(state, { tick, phase: PHASES[phase], phaseT, walls: { A: walls[0], B: walls[1] } });
  BALL_FIELDS.forEach((f, i) => { state.ball[f] = ball[i]; });
  state.ball.fireTeam = TEAMS[ball.at(-1)] ?? null;
  roster.forEach((r, n) => {
    const p = state.players[r.id];
    PLAYER_FIELDS.forEach((f, i) => { p[f] = players[n][i]; });
    p.kicked = players[n].at(-1) === 1;
  });
  return state;
}
