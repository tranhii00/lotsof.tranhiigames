// Cờ cá ngựa, Vietnamese rules. Shared by the Worker (who decides) and the page (who draws).
//
// Board: 15 x 15 cells, a ring of 56 squares, four colours a quarter apart, a home column of 6 slots each.
// A horse is one number, counted from its own start square:
//   -1 in the stable, 0..55 on the ring (55 = its home door), 56..61 = home slots 1..6

export const RING = 56;
export const STABLE = -1;
export const DOOR = 55;
export const TOP = 61; // Home slot 6
export const LUDO_MODES = ['classic', 'skill'];
export const SKILLS = ['shield', 'double', 'choose', 'leap'];
export const MAX_SKILLS = 2;
const SHIELD_TURNS = 3; // Turns of its owner a shield lasts
const MAX_TRIES = 3; // Rolls in a row to bring a horse out while none is on the ring
const MAX_TIMEOUTS = 3;
const GIFTS = [4, 10]; // Skill squares, counted from every start square

export const isGift = (cell) => GIFTS.includes(cell % 14);
export const slotOf = (pos) => (pos > DOOR ? pos - DOOR : 0);

// ── Geometry ────────────────────────────────────────────────────

/** Column and row of ring square 0..55. Quarter 0 starts at the top and runs clockwise. */
export function ringCell(n) {
  const quarter = Math.floor(n / 14) % 4;
  const k = n % 14;
  const [x, y] = k < 7 ? [8, k] : k < 13 ? [k + 2, 6] : [14, 7];
  return turn(x, y, quarter);
}

function turn(x, y, quarters) {
  for (let i = 0; i < quarters; i++) [x, y] = [14 - y, x];
  return [x, y];
}

export const homeCell = (quarter, slot) => turn(7, slot, quarter);
/** Resting place of horse i in the stable (between cells, in the corner beside the start square). */
export const stableCell = (quarter, i) => turn(...[[10, 1], [13, 1], [13, 4], [10, 4]][i], quarter);
export const stableCentre = (quarter) => turn(11.5, 2.5, quarter);

export function cellOf(quarter, pos, i) {
  if (pos === STABLE) return stableCell(quarter, i);
  return pos > DOOR ? homeCell(quarter, slotOf(pos)) : ringCell((quarter * 14 + pos) % RING);
}

const ringOf = (m, id, pos) => (m.quarters[id] * 14 + pos) % RING;

// ── Who is who ──────────────────────────────────────────────────

export const activeIds = (m) => m.order.filter((id) => !m.quit[id]);
const goal = (m) => Array.from({ length: m.horses[m.order[0]].length }, (_, k) => TOP - k);
/** All horses in the highest slots: 6-5-4-3, or 6-5 in a quick match. */
export function isHome(m, id) {
  const held = new Set(m.horses[id]);
  return goal(m).every((pos) => held.has(pos));
}
export const partnerOf = (m, id) => (m.teams ? m.order.find((p) => p !== id && m.teams[p] === m.teams[id]) : undefined);
const sameSide = (m, a, b) => a === b || Boolean(m.teams && m.teams[a] === m.teams[b]);

/** Whose horses somebody moves: their own, then their partner's (also when the partner has left). */
export function riderOf(m, id) {
  const partner = partnerOf(m, id);
  return isHome(m, id) && partner ? partner : id;
}

/** The horse standing on a ring square: { id, i } or null. */
export function horseAt(m, cell) {
  for (const id of m.order) {
    const i = m.horses[id].findIndex((pos) => pos >= 0 && pos <= DOOR && ringOf(m, id, pos) === cell);
    if (i >= 0) return { id, i };
  }
  return null;
}

export const isShielded = (m, id, i) => (m.shields[id]?.[i] || 0) > 0;

// ── Moves ───────────────────────────────────────────────────────

function blockedOnRing(m, id, from, to, leap) {
  if (leap) return false;
  for (let p = from + 1; p < to; p++) if (horseAt(m, ringOf(m, id, p))) return true;
  return false;
}

const blockedAtHome = (m, id, from, to) => m.horses[id].some((p) => p > Math.max(from, DOOR) && p <= to);

/** Where horse i would end up with this roll, or null when it cannot move. */
export function moveOf(m, by, i, die = m.die) {
  const id = riderOf(m, by);
  const from = m.horses[id][i];
  let to;
  if (from === STABLE) {
    if (die !== 1 && die !== 6) return null;
    to = 0;
  } else if (from < DOOR) {
    to = from + die * (m.using === 'double' ? 2 : 1);
    if (to > DOOR && !m.settings.quick) return null; // Has to stop at the door first
    if (to > TOP || blockedOnRing(m, id, from, Math.min(to, DOOR + 1), m.using === 'leap')) return null;
    if (to > DOOR && blockedAtHome(m, id, from, to)) return null;
  } else {
    // From the door: up to the slot with the number of the roll. Inside: one slot up with exactly the next number.
    if (m.settings.quick || from === DOOR) to = from + die;
    else if (die === slotOf(from) + 1) to = from + 1;
    else return null;
    if (to > TOP || blockedAtHome(m, id, from, to)) return null;
  }
  if (to > DOOR) return { i, id, from, to, kick: null };
  const there = horseAt(m, ringOf(m, id, to));
  if (there && (sameSide(m, there.id, id) || isShielded(m, there.id, there.i))) return null;
  return { i, id, from, to, kick: there };
}

/** Every different move of this roll. Horses in the stable are all the same, so only one of them is listed. */
export function legalMoves(m, by = m.turn, die = m.die) {
  const moves = [];
  let out = false;
  for (let i = 0; i < m.horses[riderOf(m, by)].length; i++) {
    const move = moveOf(m, by, i, die);
    if (!move || (move.from === STABLE && out)) continue;
    out ||= move.from === STABLE;
    moves.push(move);
  }
  return moves;
}

/** Squares a horse passes, start included: for the hopping. */
export function pathOf(from, to) {
  if (from === STABLE || to === STABLE) return [from, to];
  return Array.from({ length: to - from + 1 }, (_, k) => from + k);
}

// ── Match ───────────────────────────────────────────────────────

const d6 = (rng) => 1 + Math.floor(rng() * 6);

export function createLudoMatch(order, settings, { teams = null, starter = 0, rng = Math.random } = {}) {
  const quarters = order.length === 2 ? [0, 2] : [0, 1, 2, 3];
  const each = (f) => Object.fromEntries(order.map((id, i) => [id, f(i)]));
  const horses = settings.quick ? [0, STABLE] : [STABLE, STABLE, STABLE, STABLE];
  return {
    settings,
    order: [...order],
    teams,
    quarters: each((i) => quarters[i]),
    horses: each(() => [...horses]),
    shields: each(() => horses.map(() => 0)),
    skills: each(() => (settings.mode === 'skill' ? [SKILLS[Math.floor(rng() * SKILLS.length)]] : [])),
    turn: order[starter % order.length],
    phase: 'roll', // 'roll' | 'move' | 'over'
    die: 0,
    using: null, // Skill working on this roll
    tries: 0,
    timeouts: each(() => 0),
    kicks: each(() => 0),
    quit: {},
    winners: null,
    how: null,
    n: 0,
  };
}

const no = (error) => ({ ok: false, error, events: [] });

function nextTurn(m) {
  const at = m.order.indexOf(m.turn);
  for (let k = 1; k <= m.order.length; k++) {
    const id = m.order[(at + k) % m.order.length];
    if (m.quit[id]) continue;
    m.turn = id;
    break;
  }
  m.phase = 'roll';
  m.die = 0;
  m.using = null;
  m.tries = 0;
  // A partner who left has no turns any more, so their shields wear off here
  const partner = partnerOf(m, m.turn);
  for (const id of partner && m.quit[partner] ? [m.turn, partner] : [m.turn]) {
    m.shields[id] = m.shields[id].map((n) => Math.max(0, n - 1));
  }
}

function rollAgain(m) {
  m.phase = 'roll';
  m.die = 0;
  m.using = null;
}

function finish(m, winners, how, events) {
  m.phase = 'over';
  m.winners = winners;
  m.how = how;
  events.push({ t: 'win', by: winners[0] ?? null, winners, how });
}

function throwDie(m, events, die, rng) {
  m.die = die ?? d6(rng);
  const by = m.turn;
  events.push({ t: 'roll', by, die: m.die, using: m.using });
  const lucky = m.die === 1 || m.die === 6;
  const moves = legalMoves(m);
  if (moves.length === 1) {
    moveHorse(m, moves[0], events, rng);
    return;
  }
  if (moves.length > 1) {
    m.phase = 'move';
    return;
  }
  events.push({ t: 'stuck', by });
  const horses = m.horses[riderOf(m, by)];
  const comingOut = horses.includes(STABLE) && !horses.some((p) => p >= 0 && p <= DOOR);
  if (lucky) {
    rollAgain(m);
    m.tries = 0;
  } else if (comingOut && m.tries + 1 < MAX_TRIES) {
    rollAgain(m);
    m.tries += 1;
  } else nextTurn(m);
}

function moveHorse(m, move, events, rng) {
  const by = m.turn;
  const { id, i, from, to, kick } = move;
  events.push({ t: 'move', by, id, i, from, to });
  m.horses[id][i] = to;
  if (kick) {
    const was = m.horses[kick.id][kick.i];
    m.horses[kick.id][kick.i] = STABLE;
    m.kicks[by] += 1;
    events.push({ t: 'kick', by, id: kick.id, i: kick.i, from: was });
  }
  if (to > DOOR) m.shields[id][i] = 0;
  const skillMode = m.settings.mode === 'skill';
  if (skillMode && to >= 0 && to <= DOOR && isGift(ringOf(m, id, to)) && m.skills[by].length < MAX_SKILLS) {
    const skill = SKILLS[Math.floor(rng() * SKILLS.length)];
    m.skills[by].push(skill);
    events.push({ t: 'gift', by, skill });
  }
  const partner = partnerOf(m, by);
  if (isHome(m, id)) {
    if (!partner || (isHome(m, partner) && isHome(m, by))) {
      finish(m, activeIds(m).filter((p) => sameSide(m, p, by)), 'win', events);
      return;
    }
    events.push({ t: 'home', by: id });
  }
  // A 1 or a 6 rolls again; with skills a kick does too
  if (m.die === 1 || m.die === 6 || (skillMode && kick)) {
    rollAgain(m);
    m.tries = 0;
    events.push({ t: 'again', by });
  } else nextTurn(m);
}

function useSkill(m, a, events, rng) {
  const by = m.turn;
  const at = m.skills[by].indexOf(a.skill);
  if (at < 0) return 'Bạn không có phép này.';
  if (m.using) return 'Mỗi lần đổ chỉ dùng 1 phép.';
  const id = riderOf(m, by);
  if (a.skill === 'shield') {
    const pos = m.horses[id][a.i];
    if (!(pos >= 0 && pos <= DOOR)) return 'Chọn ngựa đang ở trên đường đua.';
    if (isShielded(m, id, a.i)) return 'Ngựa này có khiên rồi.';
    m.shields[id][a.i] = SHIELD_TURNS;
  } else if (a.skill === 'choose' && !(Number.isInteger(a.die) && a.die >= 1 && a.die <= 6)) return 'Chọn số từ 1 đến 6.';
  m.skills[by].splice(at, 1);
  events.push({ t: 'skill', by, skill: a.skill, id, i: a.skill === 'shield' ? a.i : undefined });
  if (a.skill !== 'shield') m.using = a.skill;
  if (a.skill === 'choose') throwDie(m, events, a.die, rng);
  return null;
}

/** Actions: { t: 'roll' } | { t: 'move', i } | { t: 'skill', skill, i, die } */
export function act(m, id, a, rng = Math.random) {
  if (m.phase === 'over') return no('Ván đã kết thúc.');
  if (m.turn !== id || m.quit[id]) return no('Chưa tới lượt bạn.');
  const events = [];
  if (a.t === 'roll') {
    if (m.phase !== 'roll') return no('Chọn ngựa để đi đã.');
    throwDie(m, events, null, rng);
  } else if (a.t === 'move') {
    if (m.phase !== 'move') return no('Đổ xúc xắc trước đã.');
    const move = legalMoves(m).find((x) => x.i === a.i || (x.from === STABLE && m.horses[x.id][a.i] === STABLE));
    if (!move) return no('Ngựa này không đi được.');
    moveHorse(m, move, events, rng);
  } else if (a.t === 'skill') {
    if (m.phase !== 'roll') return no('Dùng phép trước khi đổ xúc xắc.');
    const error = useSkill(m, a, events, rng);
    if (error) return no(error);
  } else return no('Thao tác không hợp lệ.');
  m.timeouts[id] = 0;
  m.n += 1;
  return { ok: true, error: null, events };
}

/** The move most people would pick: kick, get home, come out, then run with the horse in most danger. */
export function bestMove(m, by = m.turn) {
  const danger = (id, pos) => {
    if (pos < 0 || pos > DOOR) return 0;
    let n = 0;
    for (let k = 1; k <= 6; k++) {
      const h = horseAt(m, (ringOf(m, id, pos) - k + RING) % RING);
      if (h && !sameSide(m, h.id, id)) n += 1;
    }
    return n;
  };
  const worth = ({ id, from, to, kick }) =>
    (kick ? 60 + m.horses[kick.id][kick.i] : 0) + (to > DOOR ? 45 + to - DOOR : to === DOOR ? 35 : 0) +
    (from === STABLE ? 40 : 0) + 9 * (danger(id, from) - danger(id, to)) + from / 10;
  return legalMoves(m, by).reduce((a, b) => (!a || worth(b) > worth(a) ? b : a), null);
}

/** The clock ran out: play for them. After three in a row the player is out. */
export function applyTimeout(m, rng = Math.random) {
  const by = m.turn;
  m.timeouts[by] += 1;
  const count = m.timeouts[by];
  if (count >= MAX_TIMEOUTS) return { by, out: true, events: [] };
  const events = [{ t: 'timeout', by, count }];
  if (m.phase === 'roll') throwDie(m, events, null, rng);
  if (m.phase === 'move' && m.turn === by) moveHorse(m, bestMove(m), events, rng);
  m.n += 1;
  return { by, out: false, events };
}

/**
 * Somebody is gone. Their horses leave the ring; in 2v2 they stay, because the partner still has to bring
 * them home (otherwise giving up would be a short cut to winning). Returns the events, or null when nothing changes.
 */
export function removeLudoPlayer(m, id, reason = 'forfeit') {
  if (m.phase === 'over' || !m.horses[id] || m.quit[id]) return null;
  m.quit[id] = reason;
  if (!m.teams) m.horses[id] = m.horses[id].map((p) => (p > DOOR ? p : STABLE));
  m.n += 1;
  const events = [{ t: 'quit', who: id }];
  const left = activeIds(m);
  const sides = new Set(left.map((p) => (m.teams ? m.teams[p] : p)));
  if (sides.size <= 1) finish(m, left, 'forfeit', events);
  else if (m.turn === id) nextTurn(m);
  return events;
}

// ── Pace ────────────────────────────────────────────────────────

export const HOP_MS = 150;

export function ludoEventMs(e) {
  switch (e.t) {
    case 'roll': return 950;
    case 'move': return e.from === STABLE ? 480 : Math.min(1900, (e.to - e.from) * HOP_MS + 160);
    case 'kick': return 750;
    case 'stuck': return 550;
    case 'skill': return 650;
    case 'gift': return 600;
    case 'home': return 900;
    case 'quit': return 500;
    default: return 0;
  }
}
export const ludoShowMs = (events) => events.reduce((sum, e) => sum + ludoEventMs(e), 0);
