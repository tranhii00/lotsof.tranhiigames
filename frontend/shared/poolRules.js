// Rules of the four billiard games. Pure functions on plain data: the Durable Object owns the match and
// stores it as JSON, the browser uses the same helpers to know which balls it may hit.
import { PLACE_UNIT, PoolSim, isFreeSpot, nearestFreeSpot, spotBall, tableOf } from './poolPhysics.js';

export const POOL_MODES = ['eight', 'cards', 'nine', 'carom'];

export const POOL_MODE_INFO = {
  eight: { name: '8 bi', icon: '🎱' },
  cards: { name: 'Bida Bài', icon: '🃏' },
  nine: { name: '9 bi', icon: '9️⃣' },
  carom: { name: '3 băng', icon: '🔴' },
};

export const SUITS = ['♠', '♥', '♦', '♣'];
export const CARD_BALLS = 13; // Balls 1-13 stand for A, 2 ... Q, K
export const rankLabel = (n) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' })[n] || String(n);

export const CUE = 0;
export const CAROM_YELLOW = 1; // The other cue ball
export const CAROM_RED = 2;
export const TIMEOUTS_TO_LOSE = 3;
export const INNINGS_PER_POINT = 6; // Three-cushion ends after target x 6 innings, so weak players finish too

const isSolid = (id) => id >= 1 && id <= 7;
const isStripe = (id) => id >= 9 && id <= 15;
export const groupOf = (id) => (isSolid(id) ? 'solid' : isStripe(id) ? 'stripe' : null);
export const otherGroup = (group) => (group === 'solid' ? 'stripe' : 'solid');
export const GROUP_LABELS = { solid: 'bi trơn', stripe: 'bi sọc' };
export const otherTeam = (team) => (team === 'A' ? 'B' : 'A');

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Racks ───────────────────────────────────────────────────────

/** Ball ids row by row, from the apex (foot spot) towards the foot rail. */
function rackOrder(mode, rng) {
  if (mode === 'eight') {
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7], rng);
    const stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rng);
    const corners = shuffle([solids.pop(), stripes.pop()], rng); // One of each at the back corners
    const rest = shuffle([...solids, ...stripes], rng);
    const ids = [];
    for (let i = 0; i < 15; i++) ids.push(i === 4 ? 8 : i === 10 ? corners[0] : i === 14 ? corners[1] : rest.pop());
    return { ids, rows: [1, 2, 3, 4, 5] };
  }
  if (mode === 'nine') {
    const rest = shuffle([2, 3, 4, 5, 6, 7, 8], rng);
    return { ids: [1, ...rest.slice(0, 3), 9, ...rest.slice(3)], rows: [1, 2, 3, 2, 1] };
  }
  return { ids: shuffle(Array.from({ length: CARD_BALLS }, (_, i) => i + 1), rng), rows: [1, 2, 3, 4, 3] };
}

export function rackBalls(mode, rng = Math.random) {
  const table = tableOf(mode);
  if (mode === 'carom') {
    return [
      { id: CUE, x: table.headX, y: -0.1825 },
      { id: CAROM_YELLOW, x: table.headX, y: 0 },
      { id: CAROM_RED, x: table.footX, y: 0 },
    ];
  }
  const { ids, rows } = rackOrder(mode, rng);
  const pitch = table.R * 2 + 0.0001; // A tight rack still has hair-thin gaps
  const rowStep = pitch * 0.8660254037844386;
  const wobble = () => (rng() - 0.5) * 0.00006;
  const balls = [{ id: CUE, x: table.headX, y: 0 }];
  let n = 0;
  rows.forEach((count, row) => {
    for (let i = 0; i < count; i++) {
      balls.push({
        id: ids[n++],
        x: table.footX + row * rowStep + wobble(),
        y: (i - (count - 1) / 2) * pitch + wobble(),
      });
    }
  });
  return balls;
}

/** Different ranks inside one hand; two players may hold the same rank in another suit. */
export function dealHands(ids, size, rng = Math.random) {
  const deck = shuffle(Array.from({ length: CARD_BALLS * 4 }, (_, i) => ({ n: (i % CARD_BALLS) + 1, s: Math.floor(i / CARD_BALLS) })), rng);
  const hands = Object.fromEntries(ids.map((id) => [id, []]));
  for (let round = 0; round < size; round++) {
    for (const id of ids) {
      const k = deck.findIndex((c) => !hands[id].some((h) => h.n === c.n));
      hands[id].push(...deck.splice(k, 1));
    }
  }
  for (const id of ids) hands[id].sort((a, b) => a.n - b.n);
  return hands;
}

// ── Match ───────────────────────────────────────────────────────

/**
 * @param ids player ids in seat order
 * @param settings { mode, racks, handSize, points, cushions, ... } already sanitised
 * @param teams { [playerId]: 'A' | 'B' } for 8-ball; every other seat when left out
 */
export function createPoolMatch(ids, settings, { rng = Math.random, starter = 0, teams = null } = {}) {
  const { mode } = settings;
  const match = {
    mode,
    settings,
    order: [...ids],
    teams: null, // 8-ball only: { [playerId]: 'A' | 'B' }
    quit: {}, // { [playerId]: 'forfeit' | 'left' | 'timeout' | 'idle' }
    scores: Object.fromEntries(ids.map((id) => [id, 0])), // Racks won, or carom points
    timeouts: {},
    rack: 0,
    starter: starter % ids.length,
    shotNo: 0,
    winners: null, // Ids, once the match is over ([] = draw)
    how: null,
  };
  if (mode === 'eight') {
    match.teams = teams || Object.fromEntries(ids.map((id, i) => [id, i % 2 === 0 ? 'A' : 'B']));
    match.scores = { A: 0, B: 0 };
    match.lastShooter = {};
  }
  startRack(match, rng);
  return match;
}

export function startRack(match, rng = Math.random) {
  const { mode, order } = match;
  match.rack += 1;
  match.balls = rackBalls(mode, rng);
  match.breaking = mode !== 'carom';
  match.ballInHand = mode === 'carom' ? null : 'kitchen'; // null | 'kitchen' | 'any'
  match.cueId = CUE;
  match.group = null; // 8-ball: group of team A once decided
  match.hands = mode === 'cards' ? dealHands(active(match), match.settings.handSize, rng) : null;
  match.innings = Object.fromEntries(order.map((id) => [id, 0]));
  match.run = 0;
  match.best = match.best || {};
  // The break rotates from rack to rack among those who are still playing
  const seats = active(match);
  const first = seats[(match.starter + match.rack - 1) % seats.length];
  if (match.teams) {
    const team = (match.starter + match.rack - 1) % 2 === 0 ? 'A' : 'B';
    match.turn = nextOfTeam(match, team) || first;
    match.lastShooter[team] = match.turn;
  } else {
    match.turn = first;
  }
  if (mode === 'carom') match.innings[match.turn] = 1;
}

const active = (match) => match.order.filter((id) => !match.quit[id]);

function nextOfTeam(match, team) {
  const mates = active(match).filter((id) => match.teams[id] === team);
  if (mates.length === 0) return null;
  return mates[(mates.indexOf(match.lastShooter[team]) + 1) % mates.length];
}

function passTurn(match) {
  match.run = 0;
  if (match.teams) {
    const team = otherTeam(match.teams[match.turn]);
    match.turn = nextOfTeam(match, team) || match.turn;
    match.lastShooter[team] = match.turn;
    return;
  }
  const { order } = match;
  let i = order.indexOf(match.turn);
  do i = (i + 1) % order.length;
  while (match.quit[order[i]] && order[i] !== match.turn);
  match.turn = order[i];
  if (match.mode === 'carom') {
    match.cueId = match.cueId === CUE ? CAROM_YELLOW : CUE; // The next player takes the other cue ball
    match.innings[match.turn] = (match.innings[match.turn] || 0) + 1;
  }
}

export const teamGroup = (match, team) => (!match.group ? null : team === 'A' ? match.group : otherGroup(match.group));

/** Object balls the player may touch first. Empty means any. */
export function legalTargets(match, playerId = match.turn) {
  const on = match.balls.filter((b) => b.id !== CUE).map((b) => b.id);
  if (match.mode === 'nine') return [Math.min(...on)];
  if (match.mode === 'eight') {
    const group = teamGroup(match, match.teams[playerId]);
    if (!group) return on.filter((id) => id !== 8);
    const mine = on.filter((id) => groupOf(id) === group);
    return mine.length > 0 ? mine : [8];
  }
  return [];
}

// ── One shot ────────────────────────────────────────────────────

/** What happened during the shot, read from the physics events. */
export function readShot(events, cueId) {
  const info = { first: null, potted: [], cuePotted: false, railAfter: false, railed: new Set(), cushions: 0, touched: [], carom: null };
  for (const e of events) {
    if (e.type === 'hit') {
      const other = e.a === cueId ? e.b : e.b === cueId ? e.a : null;
      if (other === null) continue;
      if (info.first === null) info.first = other;
      if (!info.touched.includes(other)) {
        info.touched.push(other);
        if (info.touched.length === 2) info.carom = info.cushions;
      }
    } else if (e.type === 'cushion') {
      if (e.a === cueId) info.cushions += 1;
      else info.railed.add(e.a);
      if (info.first !== null) info.railAfter = true;
    } else if (e.type === 'pocket') {
      if (e.a === cueId) info.cuePotted = true;
      else info.potted.push(e.a);
    }
  }
  return info;
}

/** Runs the physics. `place` moves the cue ball first when it is in hand. */
export function simulateShot(match, shot, place = null) {
  const balls = match.balls.map((b) => (place && b.id === match.cueId ? { ...b, ...place } : b));
  const sim = new PoolSim(tableOf(match.mode), balls);
  sim.strike(shot, match.cueId);
  return sim;
}

function respot(match, ids) {
  const table = tableOf(match.mode);
  for (const id of ids) match.balls.push(spotBall(table, match.balls, id));
}

/** The cue ball always lies on the cloth between shots, also when it is about to be placed by hand. */
function returnCue(match, zone) {
  const table = tableOf(match.mode);
  if (match.balls.some((b) => b.id === CUE)) return;
  match.balls.unshift({ id: CUE, ...nearestFreeSpot(table, match.balls, table.headX, 0, { zone }) });
}

function winRack(match, winners, how) {
  const side = match.teams ? match.teams[winners[0]] : winners[0];
  match.scores[side] += 1;
  if (match.scores[side] >= match.settings.racks) finish(match, winners, how);
  return { type: 'rack', winners, how, over: Boolean(match.winners) };
}

function finish(match, winners, how) {
  match.winners = winners;
  match.how = how;
}

const teamIds = (match, team) => active(match).filter((id) => match.teams[id] === team);

/**
 * Applies a finished simulation to the match.
 * @returns result for the players: { by, foul, potted, notes, keeps, rackEnd, cards, points }
 */
export function applyShot(match, sim, rng = Math.random) {
  const by = match.turn;
  const info = readShot(sim.events, match.cueId);
  const result = { by, foul: null, potted: info.potted, keeps: false, notes: [], rackEnd: null };
  const legal = legalTargets(match, by); // Before the potted balls disappear
  const breaking = match.breaking;
  match.balls = sim.layout();
  match.shotNo += 1;
  match.timeouts[by] = 0;
  match.breaking = false;
  match.ballInHand = null;

  if (match.mode === 'carom') {
    applyCarom(match, info, result);
    return result;
  }

  // Fouls every pocket game shares
  if (info.first === null) result.foul = 'no_hit';
  else if (legal.length > 0 && !legal.includes(info.first) && !(breaking && match.mode === 'eight')) result.foul = 'wrong_ball';
  else if (info.cuePotted) result.foul = 'scratch';
  else if (breaking && info.potted.length === 0 && info.railed.size < 4) result.foul = 'weak_break';
  else if (!breaking && info.potted.length === 0 && !info.railAfter) result.foul = 'no_rail';
  if (info.cuePotted && result.foul !== 'scratch') result.notes.push('scratch');

  const ended = { eight: applyEight, nine: applyNine, cards: applyCards }[match.mode](match, info, result, { breaking, legal, rng });
  if (ended) {
    result.rackEnd = ended;
    if (!match.winners) startRack(match, rng);
    return result;
  }

  const zone = breaking && info.cuePotted && match.mode === 'eight' ? 'kitchen' : 'any';
  if (result.foul) match.ballInHand = zone;
  returnCue(match, match.ballInHand === 'kitchen' ? 'kitchen' : null);
  if (result.keeps) match.run += 1;
  else passTurn(match);
  return result;
}

function applyEight(match, info, result, { breaking, legal }) {
  const team = match.teams[result.by];
  if (info.potted.includes(8)) {
    if (breaking) {
      respot(match, [8]);
      result.notes.push('eight_respot');
    } else {
      const cleared = legal.length === 1 && legal[0] === 8;
      if (cleared && !result.foul) return winRack(match, teamIds(match, team), 'eight');
      return winRack(match, teamIds(match, otherTeam(team)), cleared ? 'eight_foul' : 'eight_early');
    }
  }
  const scored = info.potted.filter((id) => id !== 8);
  if (result.foul) return null;
  if (!match.group && !breaking && scored.length > 0) {
    // The first ball down decides who plays what
    const mine = groupOf(scored[0]);
    match.group = team === 'A' ? mine : otherGroup(mine);
    result.notes.push('groups');
  }
  const group = teamGroup(match, team);
  result.keeps = scored.some((id) => !group || groupOf(id) === group);
  return null;
}

function applyNine(match, info, result) {
  if (info.potted.includes(9)) {
    if (!result.foul) return winRack(match, [result.by], 'nine');
    respot(match, [9]);
    result.notes.push('nine_respot');
  }
  result.keeps = !result.foul && info.potted.length > 0;
  return null;
}

/** Card pool: every ball down frees that rank from all hands, whoever potted it. */
function applyCards(match, info, result, { rng }) {
  const shed = {};
  if (result.foul) {
    respot(match, info.potted);
    result.potted = [];
    result.back = info.potted;
    const hand = match.hands[result.by];
    const free = match.balls.map((b) => b.id).filter((id) => id !== CUE && !hand.some((c) => c.n === id));
    if (free.length > 0) {
      const card = { n: free[Math.floor(rng() * free.length)], s: Math.floor(rng() * 4) };
      hand.push(card);
      hand.sort((a, b) => a.n - b.n);
      result.drew = result.by;
    }
    return null;
  }
  for (const id of active(match)) {
    const gone = match.hands[id].filter((c) => info.potted.includes(c.n));
    if (gone.length === 0) continue;
    shed[id] = gone;
    match.hands[id] = match.hands[id].filter((c) => !info.potted.includes(c.n));
  }
  result.shed = shed;
  result.keeps = info.potted.length > 0;
  // The shooter wins a tie, otherwise the player whose turn would have come first
  const order = active(match);
  const from = order.indexOf(result.by);
  const winner = order.map((_, i) => order[(from + i) % order.length]).find((id) => match.hands[id].length === 0);
  return winner ? winRack(match, [winner], 'cards') : null;
}

function applyCarom(match, info, result) {
  const { points, cushions } = match.settings;
  const { by } = result;
  result.cushions = info.carom ?? info.cushions;
  result.touched = info.touched.length;
  result.keeps = info.carom !== null && info.carom >= cushions;
  if (result.keeps) {
    match.scores[by] += 1;
    match.run += 1;
    match.best[by] = Math.max(match.best[by] || 0, match.run);
    result.points = 1;
    if (match.scores[by] >= points) finish(match, [by], 'points');
    return;
  }
  passTurn(match);
  settleCaromInnings(match);
}

/** Everybody gets the same number of innings; when they are used up the highest score wins. */
function settleCaromInnings(match) {
  const limit = match.settings.points * INNINGS_PER_POINT;
  if (match.innings[match.turn] <= limit) return;
  const top = Math.max(...active(match).map((id) => match.scores[id]));
  const best = active(match).filter((id) => match.scores[id] === top);
  finish(match, best.length === 1 ? best : [], 'innings');
}

/** Time ran out. Returns { out: true } when the player has now lost their seat. */
export function applyTimeout(match) {
  const by = match.turn;
  match.timeouts[by] = (match.timeouts[by] || 0) + 1;
  match.shotNo += 1;
  const out = !match.quit[by] && match.timeouts[by] >= TIMEOUTS_TO_LOSE; // Nobody can be put out twice
  if (!out) {
    passTurn(match);
    if (match.mode === 'carom') settleCaromInnings(match);
    else match.ballInHand = match.breaking ? 'kitchen' : 'any';
  }
  return { by, count: match.timeouts[by], out };
}

/** Somebody gave up or left. Ends the match when only one side is left. */
export function removePlayer(match, id, reason = 'forfeit') {
  if (match.winners || match.quit[id] || !match.order.includes(id)) return false;
  match.quit[id] = reason;
  const left = active(match);
  if (match.teams) {
    const teams = [...new Set(left.map((p) => match.teams[p]))];
    if (teams.length < 2) finish(match, left, reason);
  } else if (left.length < 2) {
    finish(match, left, reason);
  }
  if (!match.winners && match.turn === id) {
    const mate = match.teams && nextOfTeam(match, match.teams[id]);
    if (mate) {
      match.turn = mate;
      match.lastShooter[match.teams[id]] = mate;
    } else {
      passTurn(match);
      if (match.mode === 'carom') settleCaromInnings(match);
    }
    if (match.mode !== 'carom') match.ballInHand = match.breaking ? 'kitchen' : 'any';
    match.shotNo += 1;
  }
  return true;
}

/** Checks where the player wants to put the cue ball. */
export function canPlaceCue(match, x, y) {
  if (!match.ballInHand) return false;
  return isFreeSpot(tableOf(match.mode), match.balls, x, y, {
    zone: match.ballInHand === 'kitchen' ? 'kitchen' : null,
    ignore: match.cueId,
  });
}

/**
 * Where the cue ball goes when it is held at (x, y), on the whole-number grid the shot travels in.
 * The edges are rounded inwards: rounded to the nearest number, a ball against the cushion lies outside the table.
 * @param free also move away from other balls, so the spot is always allowed
 */
export function placeCue(match, x, y, { free = false } = {}) {
  const table = tableOf(match.mode);
  const { R, halfL, halfW } = table;
  const zone = match.ballInHand === 'kitchen' ? 'kitchen' : null;
  const snap = (v, lo, hi) =>
    Math.max(Math.ceil(lo * PLACE_UNIT), Math.min(Math.floor(hi * PLACE_UNIT), Math.round(v * PLACE_UNIT))) / PLACE_UNIT;
  const at = (px, py) => ({ x: snap(px, -halfL + R, zone ? table.headX : halfL - R), y: snap(py, -halfW + R, halfW - R) });
  const spot = at(x, y);
  if (!free || canPlaceCue(match, spot.x, spot.y)) return spot;
  const near = nearestFreeSpot(table, match.balls, spot.x, spot.y, { zone, ignore: match.cueId, gap: 0.0006 });
  return at(near.x, near.y);
}

/** The match as one player may see it: other people's cards stay hidden. */
export function viewMatch(match, viewerId) {
  const { hands, ...open } = match;
  if (!hands) return open;
  const reveal = Boolean(match.winners);
  return {
    ...open,
    hand: hands[viewerId] || [],
    counts: Object.fromEntries(Object.entries(hands).map(([id, h]) => [id, h.length])),
    hands: reveal ? hands : null,
  };
}
