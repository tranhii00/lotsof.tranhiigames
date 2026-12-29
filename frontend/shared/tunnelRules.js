// "Đèn Kéo Quân": a race inside giant revolving lanterns. The server, the page and the computer runners all use
// this file. Every runner lives on its own clock of 60 steps a second, so a race is fair at any ping.
//
// A runner is described by the wall it runs on (f), how far to the right on it (x), the height above it (h) and the
// distance along the tunnel (s). Touching another wall turns gravity towards that wall.

export const STEP_S = 1 / 60;
export const KEY_LEFT = 1;
export const KEY_RIGHT = 2;
export const KEY_JUMP = 4;
export const KEY_ITEM = 8;
export const ALL_KEYS = 15;

export const ROW = 2; // Length of a panel
const RING = 3; // Full rows at the start of every section, where fallen runners come back
export const TUNE = {
  SPEED: 11.5,
  GRAVITY: 21,
  JUMP: 6.6,
  HOLD_TICKS: 16,
  SIDE: 6.4,
  LOST_TICKS: 42,
  TRIES: 3, // Falls in one section until the runner is carried past it
  CRACK_DELAY: 18,
  CRACK_BACK: 300,
  CROWD_CRACK_BACK: 150, // With so many feet there would soon be no floor left
  BOOST: 1.4,
  WARN_TICKS: 36, // From somebody using an item against me until it happens
};

export const EMPTY = 0;
export const PANEL = 1;
export const CRACKED = 2;
export const BOOST = 3;
export const SPRING = 4;
export const ICE = 5;
export const BELT_L = 6;
export const BELT_R = 7;
export const CRATE = 8;

/** Lanterns: how many walls, lanes on each wall and how wide a lane is. */
export const SHAPES = [
  { id: 'vuong', name: 'Đèn vuông', sides: 4, lanes: 4, lane: 1.45 },
  { id: 'luc', name: 'Đèn lục giác', sides: 6, lanes: 3, lane: 1.4 },
  { id: 'bat', name: 'Đèn bát giác', sides: 8, lanes: 2, lane: 1.55 },
];

export const SHOES = [
  { id: 'gio', name: 'Hài Gió', icon: '💨', hint: 'Chạy nhanh hơn một chút, nhảy thấp hơn.', speed: 1.01, jump: 0.94 },
  { id: 'loxo', name: 'Hài Lò Xo', icon: '🦘', hint: 'Nhảy cao và xa hơn hẳn.', jump: 1.13 },
  { id: 'longvu', name: 'Hài Lông Vũ', icon: '🕊️', hint: 'Nhẹ tênh: không làm vỡ ô nứt, rơi chậm.', light: true, fall: 0.86 },
  { id: 'dinh', name: 'Hài Đinh', icon: '🥾', hint: 'Bám chắc: không trượt băng, rẽ nhanh, vấp thùng đỡ đau.', grip: true, side: 1.15 },
];

/** Points for the places in one race. */
export const RACE_POINTS = [10, 6, 3, 1];
export const CROWD_RACE_POINTS = [15, 12, 10, 8, 6, 5, 4, 3, 2, 1]; // Five people and more
export const pointsFor = (runnerCount) => (runnerCount > 4 ? CROWD_RACE_POINTS : RACE_POINTS);

/** { [team]: points }. A team that is one short gets its points scaled up, so 3 against 2 is a fair race. */
export function teamPoints(scores, teamMap) {
  const sides = [...new Set(Object.values(teamMap))].sort();
  const mates = (team) => Object.keys(teamMap).filter((id) => teamMap[id] === team);
  const most = Math.max(...sides.map((team) => mates(team).length));
  return Object.fromEntries(sides.map((team) => [team, Math.round((mates(team).reduce((sum, id) => sum + (scores[id] || 0), 0) * most) / mates(team).length)]));
}

/** Everybody in the room gets a valid pair of shoes. */
export function normalizeShoes(ids, picks) {
  return Object.fromEntries(ids.map((id) => [id, { shoe: SHOES[picks?.[id]?.shoe] && Number.isInteger(picks[id].shoe) ? picks[id].shoe : 0 }]));
}

export const ITEMS = [
  null,
  { id: 'hoatien', name: 'Hỏa Tiễn', icon: '🚀', hint: 'Phóng nhanh trong 1,6 giây' },
  { id: 'canh', name: 'Cánh Chuồn', icon: '🦋', hint: 'Nhảy thêm lần nữa trên không, 8 giây' },
  { id: 'khien', name: 'Khiên Sen', icon: '🌸', hint: 'Đỡ một lần rơi hoặc một lần bị phá' },
  { id: 'set', name: 'Sét Trời', icon: '⚡', hint: 'Người phía trước chạy chậm lại' },
  { id: 'lat', name: 'Lộn Ngược', icon: '🙃', hint: 'Hất người phía trước sang vách đối diện' },
];
const ROCKET = 1;
const WINGS = 2;
const SHIELD = 3;
const ZAP = 4;
const FLIP = 5;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Tunnels ─────────────────────────────────────────────────────

const fill = (n, cols, type) => Array.from({ length: n }, () => new Uint8Array(cols).fill(type));

/** Walks a way through the section that every section type keeps open. Returns its column for every row. */
function wander(ctx, n, turn = 0.6) {
  let dir = ctx.rng() < 0.5 ? -1 : 1;
  const way = [];
  for (let r = 0; r < n; r++) {
    if (r > 1 && r % 2 === 0) {
      if (ctx.rng() < 0.25) dir = -dir;
      if (ctx.rng() < turn) ctx.col = (ctx.col + dir + ctx.cols) % ctx.cols;
    }
    way.push(ctx.col);
  }
  return way;
}

/** Cuts holes everywhere except on the way (and beside it, where it changes lanes). */
function pierce(ctx, rows, way, density) {
  const { rng, cols } = ctx;
  const count = Math.round(rows.length * cols * density * 0.5);
  for (let i = 0; i < count; i++) {
    const r = Math.floor(rng() * rows.length);
    const c = Math.floor(rng() * cols);
    const long = 1 + Math.floor(rng() * 3);
    const wide = 1 + Math.floor(rng() * 2);
    for (let a = 0; a < long; a++) {
      for (let b = 0; b < wide; b++) {
        const row = rows[r + a];
        const col = (c + b) % cols;
        if (row && way[r + a] !== col && way[r + a - 1] !== col && way[r + a + 1] !== col) row[col] = EMPTY;
      }
    }
  }
}

const SECTIONS = {
  holes(ctx, hard) {
    const rows = fill(14, ctx.cols, PANEL);
    pierce(ctx, rows, wander(ctx, 14), 0.35 + hard * 0.75);
    return rows;
  },
  /** Gaps all the way round: jump. */
  gaps(ctx, hard) {
    const rows = fill(18, ctx.cols, PANEL);
    let r = 2;
    while (r < 14) {
      const g = 2 + (ctx.rng() < hard ? 1 : 0) + (hard > 0.8 && ctx.rng() < 0.3 ? 1 : 0);
      const bridge = ctx.rng() < 0.45 - hard * 0.3 ? Math.floor(ctx.rng() * ctx.cols) : -1;
      for (let a = 0; a < g; a++) rows[r + a].fill(EMPTY).fill(PANEL, Math.max(0, bridge), bridge + 1);
      r += g + (hard > 0.6 ? 3 : 4);
    }
    return rows;
  },
  /** A narrow band that winds around the lantern, so everybody has to run up the walls. */
  ribbon(ctx, hard) {
    const rows = fill(20, ctx.cols, EMPTY);
    const dir = ctx.rng() < 0.5 ? -1 : 1;
    const wide = hard < 0.6 ? 3 : 2;
    for (let r = 0; r < 20; r++) {
      const beat = r % 10;
      if (beat > 6) {
        // Straight on around the cut
        if (beat === 8 || (hard > 0.7 && beat === 7)) continue;
      } else if (r > 1 && r % 2 === 0) ctx.col = (ctx.col + dir + ctx.cols) % ctx.cols;
      for (let b = 0; b < wide; b++) rows[r][(ctx.col + b * -dir + ctx.cols * 2) % ctx.cols] = PANEL;
    }
    return rows;
  },
  islands(ctx, hard) {
    const rows = fill(20, ctx.cols, EMPTY);
    let face = Math.floor(ctx.col / ctx.lanes);
    let r = 0;
    while (r < 20) {
      for (let a = 0; a < 5 && r + a < 20; a++) for (let b = 0; b < ctx.lanes; b++) rows[r + a][face * ctx.lanes + b] = PANEL;
      r += 5 + (hard > 0.5 ? 2 : 1);
      if (ctx.rng() < 0.75) {
        // The next island hangs on the wall beside this one and begins a little earlier
        face = (face + (ctx.rng() < 0.5 ? 1 : ctx.sides - 1)) % ctx.sides;
        r -= 2;
      }
    }
    ctx.col = face * ctx.lanes + Math.floor(ctx.lanes / 2);
    return rows;
  },
  cracked(ctx, hard) {
    const rows = fill(16, ctx.cols, CRACKED);
    pierce(ctx, rows, wander(ctx, 16), 0.2 + hard * 0.6);
    return rows;
  },
  ice(ctx, hard) {
    const rows = fill(16, ctx.cols, ICE);
    pierce(ctx, rows, wander(ctx, 16, 0.4), 0.15 + hard * 0.45);
    return rows;
  },
  crates(ctx, hard) {
    const rows = fill(16, ctx.cols, PANEL);
    const way = wander(ctx, 16);
    for (let r = 2; r < 15; r += 2) for (let c = 0; c < ctx.cols; c++) if (way[r] !== c && ctx.rng() < 0.22 + hard * 0.3) rows[r][c] = CRATE;
    pierce(ctx, rows, way, hard * 0.4);
    return rows;
  },
  belts(ctx, hard) {
    const rows = fill(16, ctx.cols, PANEL);
    for (let r = 1; r < 15; r++) for (let c = 0; c < ctx.cols; c++) rows[r][c] = Math.floor(c / ctx.lanes) % 2 ? BELT_L : BELT_R;
    pierce(ctx, rows, wander(ctx, 16, 0.4), 0.2 + hard * 0.5);
    return rows;
  },
  /** One half of the lantern ends. Springs throw runners across; the long way round works as well. */
  springs(ctx) {
    const { sides, lanes, cols } = ctx;
    const rows = fill(24, cols, PANEL);
    const face = Math.floor(ctx.col / lanes);
    for (let f = 0; f < sides; f++) {
      const away = Math.min((f - face + sides) % sides, (face - f + sides) % sides);
      if (away * 4 > sides) continue;
      for (let b = 0; b < lanes; b++) {
        rows[6][f * lanes + b] = SPRING;
        for (let r = 13; r < 24; r++) rows[r][f * lanes + b] = EMPTY;
      }
    }
    ctx.col = ((face + sides / 2) % sides) * lanes + Math.floor(lanes / 2);
    return rows;
  },
  boosts(ctx, hard) {
    const rows = fill(18, ctx.cols, PANEL);
    const way = wander(ctx, 18);
    for (const r of [2, 9]) {
      for (let a = 0; a < 2; a++) rows[r + a][way[r]] = BOOST;
      rows[r + 1][(way[r] + 1) % ctx.cols] = BOOST;
      for (let a = 0; a < 3; a++) rows[r + 4 + a].fill(EMPTY);
    }
    pierce(ctx, rows, way, hard * 0.4);
    return rows;
  },
};

const NARROW = ['ribbon', 'islands'];
const EASY = ['holes', 'gaps', 'crates', 'boosts'];
const MORE = [...EASY, 'ribbon', 'cracked', 'ice', 'springs', 'belts', 'islands'];

/**
 * The same seed gives the same tunnel everywhere. sections: how many until the finish; 0 = it never ends.
 * hard: 0..1 at the start and `slope` more with every section.
 * wide: one more lane on every wall of the lanterns with six and eight walls, for a full table.
 */
export function makeCourse({ seed = 1, shape = 0, sections = 14, hard = 0.2, slope = 0.03, wide = false }) {
  const { sides, lane } = SHAPES[shape];
  const wider = wide && sides > 4;
  const lanes = SHAPES[shape].lanes + (wider ? 1 : 0);
  const cols = sides * lanes;
  const W = lanes * lane;
  const turn = (Math.PI * 2) / sides;
  const ctx = { rng: mulberry32(seed * 7919 + shape), cols, lanes, sides, col: Math.floor(lanes / 2) };
  const rows = [];
  const course = {
    seed, shape, sides, lanes, lane, cols, W,
    R: W / 2 / Math.tan(turn / 2), // From the middle to a wall
    turn,
    cos: Array.from({ length: sides }, (_, j) => Math.cos(j * turn)),
    sin: Array.from({ length: sides }, (_, j) => Math.sin(j * turn)),
    sections,
    starts: [], // First row of every section
    entries: [], // Column that leads into it
    kinds: [],
    gifts: new Map(), // row -> column
    end: Infinity, // Row of the finish line
    row(r) {
      if (r < 0 || r >= course.end) return full;
      while (r >= rows.length) grow();
      return rows[r];
    },
    /** The section a row belongs to. */
    ready(r) {
      while (r >= rows.length && rows.length < course.end) grow();
    },
  };
  const full = new Uint8Array(cols).fill(PANEL);
  const grow = () => {
    const i = course.starts.length;
    const level = Math.min(1, hard + i * slope);
    const pool = i < 2 ? EASY : MORE;
    let kind = i === 0 ? 'holes' : pool[Math.floor(ctx.rng() * pool.length)];
    if (kind === course.kinds[i - 1] || kind === course.kinds[i - 2]) kind = pool[(pool.indexOf(kind) + 1 + Math.floor(ctx.rng() * (pool.length - 1))) % pool.length];
    course.starts.push(rows.length);
    course.kinds.push(kind);
    const before = ctx.col;
    course.entries.push(before);
    // Narrow sections leave time to run round to where they begin
    for (let r = 0; r < (i === 0 || NARROW.includes(kind) ? RING + 5 + (wider ? 3 : 0) : RING); r++) rows.push(full);
    const at = rows.length;
    rows.push(...SECTIONS[kind](ctx, i === 0 ? 0 : level));
    if (i % 2 === 1 || ctx.rng() < 0.3) course.gifts.set(at - 2, (before + 1) % cols);
    if (i === sections - 1) course.end = rows.length + 2;
  };
  if (sections) for (let i = 0; i < sections; i++) grow();
  else grow();
  while (rows.length < course.end && sections) rows.push(full);
  return course;
}

// ── Running ─────────────────────────────────────────────────────

/** pace: 1 for people; computer runners may be a little slower. */
export function makeRunner({ id, shoe = 0, pace = 1, seat = 0, seats = 1, wall = 0 }, course) {
  return {
    id, shoe, pace,
    tick: 0, state: 'run', // 'run' | 'lost' (falling out) | 'done' | 'out'
    s: 1, f: wall, x: ((seat + 0.5) * course.W) / seats, h: 0,
    vs: 0, vx: 0, vh: 0,
    ground: 1, coyote: 0, buffer: 0, hold: 0, air: 0,
    boost: 0, stun: 0, immune: 0, wings: 0, shield: 0, item: 0,
    timer: 0, section: 0, giftRow: -1, falls: 0, tries: 0, finish: 0, keys: 0,
  };
}

/** Where a full table starts: side by side on the lowest wall and the two beside it. */
function startSpot(seat, seats, sides) {
  const walls = [0, 1, sides - 1];
  const i = seat % walls.length;
  return { wall: walls[i], seat: Math.floor(seat / walls.length), seats: Math.ceil((seats - i) / walls.length) };
}

/** world: { course, cracks: Map(panel -> step), crackBack, fx: [{ id, at, k, v }], last: Boolean, test?: Boolean } */
export function makeWorld(course, last = false, crackBack = TUNE.CRACK_BACK) {
  return { course, cracks: new Map(), crackBack, fx: [], last };
}

function panelType(w, row, col, tick) {
  const type = w.course.row(row)[col];
  if (type !== CRACKED) return type;
  const t = w.cracks.get(row * w.course.cols + col);
  return t !== undefined && tick >= t + TUNE.CRACK_DELAY && tick < t + w.crackBack ? EMPTY : type;
}

const spot = { row: 0, col: 0, type: 0 };

/** What carries a foot at this place; feet that overlap an edge a little still count. */
function under(w, f, x, s, tick) {
  const { lane, lanes, W } = w.course;
  for (let i = 0; i < 5; i++) {
    const px = i === 1 ? x - 0.28 : i === 2 ? x + 0.28 : x;
    const ps = i === 3 ? s - 0.32 : i === 4 ? s + 0.32 : s;
    if (i && (px < 0 || px >= W)) continue;
    const row = Math.floor(ps / ROW);
    const col = f * lanes + Math.max(0, Math.min(lanes - 1, Math.floor(px / lane)));
    const type = panelType(w, row, col, tick);
    if (!type) continue;
    spot.row = row;
    spot.col = col;
    spot.type = type;
    return type;
  }
  return EMPTY;
}

/** Describes the same place and motion as seen from the wall j further round. */
function turnTo(r, c, j) {
  const co = c.cos[j];
  const si = c.sin[j];
  const a = r.x - c.W / 2;
  const b = r.h - c.R;
  const { vx, vh } = r;
  r.f = (r.f + j) % c.sides;
  r.x = a * co + b * si + c.W / 2;
  r.h = -a * si + b * co + c.R;
  r.vx = vx * co + vh * si;
  r.vh = -vx * si + vh * co;
}

/** Thrown across to the wall on the other side. */
function flip(r, c) {
  turnTo(r, c, c.sides / 2);
  r.vh = -5;
  r.ground = 0;
  r.coyote = 0;
  r.hold = 0;
  r.air = 0;
}

function lose(w, r, out) {
  if (r.shield) {
    // The lotus throws its runner back up, high enough for a second try
    r.shield = 0;
    r.h = Math.max(r.h, 0);
    r.vh = TUNE.JUMP * 1.25;
    r.hold = TUNE.HOLD_TICKS;
    r.wings = Math.max(r.wings, 60);
    r.air = 0;
    r.ground = 0;
    out?.push({ k: 'saved', id: r.id });
    return;
  }
  r.state = 'lost';
  r.timer = TUNE.LOST_TICKS;
  r.ground = 0;
  r.falls += 1;
  r.tries += 1;
  if (w.last) r.finish = r.tick;
  out?.push({ k: 'fall', id: r.id });
}

function comeBack(w, r, out) {
  const { course: c } = w;
  r.state = 'run';
  const carried = r.tries >= TUNE.TRIES;
  const final = r.section + 1 >= c.starts.length;
  if (carried) {
    if (!final) r.section += 1;
    r.tries = 0;
  }
  // Nothing comes after the last section but the full rows in front of the finish
  r.s = (carried && final ? c.end - 1.4 : c.starts[r.section] + 0.6) * ROW;
  r.f = Math.floor(c.entries[r.section] / c.lanes);
  r.x = ((c.entries[r.section] % c.lanes) + 0.5) * c.lane;
  Object.assign(r, { h: 0, vs: 6.5, vx: 0, vh: 0, ground: 1, coyote: 0, buffer: 0, hold: 0, air: 0, boost: 0, stun: 0, immune: 80 });
  out?.push({ k: 'back', id: r.id, carried });
}

const toward = (v, to, by) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

/** One step of 1/60 s for one runner. What happens is added to `out`. */
export function stepRunner(w, r, keys, out = null) {
  const { course: c } = w;
  const dt = STEP_S;
  const shoe = SHOES[r.shoe];
  r.tick += 1;
  const press = keys & ~r.keys;
  r.keys = keys;
  if (r.boost > 0) r.boost -= 1;
  if (r.stun > 0) r.stun -= 1;
  if (r.immune > 0) r.immune -= 1;
  if (r.wings > 0) r.wings -= 1;

  if (r.state === 'out') return;
  if (r.state === 'done') {
    r.vs = Math.max(0, r.vs - 9 * dt);
    r.s += r.vs * dt;
    r.vh -= TUNE.GRAVITY * dt;
    r.h = Math.max(0, r.h + r.vh * dt);
    if (!r.h) r.vh = 0;
    r.vx *= 0.9;
    r.x = Math.max(0.3, Math.min(c.W - 0.3, r.x + r.vx * dt));
    return;
  }
  // A gift that is already on its way arrives even while falling
  for (const e of w.fx) if (e.k === 'item' && e.id === r.id && e.at === r.tick && !r.item) r.item = e.v;
  if (r.state === 'lost') {
    r.vh -= TUNE.GRAVITY * dt;
    r.h += r.vh * dt;
    r.x += r.vx * dt;
    r.s += r.vs * 0.4 * dt;
    if (--r.timer > 0) return;
    if (w.last) {
      r.state = 'out';
      out?.push({ k: 'out', id: r.id });
    } else comeBack(w, r, out);
    return;
  }

  // What others did to me
  for (const e of w.fx) {
    if (e.id !== r.id || e.at !== r.tick || e.k === 'item') continue;
    if (r.shield) {
      r.shield = 0;
      out?.push({ k: 'saved', id: r.id });
    } else if (e.k === 'set') {
      r.stun = Math.max(r.stun, 55);
      out?.push({ k: 'zap', id: r.id });
    } else if (e.k === 'lat') {
      flip(r, c);
      out?.push({ k: 'flip', id: r.id });
    }
  }
  if (press & KEY_ITEM && r.item) {
    out?.push({ k: 'use', id: r.id, item: r.item });
    if (r.item === ROCKET) r.boost = Math.max(r.boost, 96);
    else if (r.item === WINGS) r.wings = 480;
    else if (r.item === SHIELD) r.shield = 1;
    r.item = 0;
  }

  // Standing on something?
  let type = EMPTY;
  if (r.ground) {
    type = under(w, r.f, r.x, r.s, r.tick);
    if (!type) {
      r.ground = 0;
      r.coyote = 6;
      r.vh = 0;
      r.air = 0;
    } else if (type === CRACKED && !shoe.light && !w.test) {
      const key = spot.row * c.cols + spot.col;
      const t = w.cracks.get(key);
      if (t === undefined || r.tick < t || r.tick >= t + w.crackBack) {
        w.cracks.set(key, r.tick);
        out?.push({ k: 'crack', id: r.id, p: key, t: r.tick });
      }
    } else if (type === BOOST) {
      if (r.boost < 20) out?.push({ k: 'boost', id: r.id });
      r.boost = Math.max(r.boost, 48);
    }
  }

  // Speed
  const top = TUNE.SPEED * r.pace * (shoe.speed || 1) * (w.last ? 1 + Math.min(0.55, r.s / 1900) : 1);
  const want = top * (r.boost > 0 ? TUNE.BOOST : 1) * (r.stun > 0 ? 0.42 : 1);
  r.vs = toward(r.vs, want, (r.vs < want ? (r.boost > 0 ? 34 : 13) : r.stun > 0 ? 60 : 12) * dt);
  const steer = (keys & KEY_RIGHT ? 1 : 0) - (keys & KEY_LEFT ? 1 : 0);
  const slippy = type === ICE && !shoe.grip;
  const grip = !r.ground ? 30 : slippy ? 9 : steer ? 58 : 46;
  r.vx = toward(r.vx, steer * TUNE.SIDE * (shoe.side || 1), grip * dt);

  // Jump
  if (press & KEY_JUMP) r.buffer = 8;
  else if (r.buffer > 0) r.buffer -= 1;
  if (r.buffer > 0 && (r.ground || r.coyote > 0)) {
    r.vh = TUNE.JUMP * (shoe.jump || 1);
    r.ground = 0;
    r.coyote = 0;
    r.buffer = 0;
    r.hold = TUNE.HOLD_TICKS;
    r.air = 0;
    out?.push({ k: 'jump', id: r.id });
  } else if (r.buffer > 0 && r.wings > 0 && !r.air) {
    r.vh = TUNE.JUMP;
    r.buffer = 0;
    r.hold = TUNE.HOLD_TICKS;
    r.air = 1;
    out?.push({ k: 'flap', id: r.id });
  }
  if (r.coyote > 0) r.coyote -= 1;

  // Move
  r.s += r.vs * dt;
  let drift = r.vx;
  if (!shoe.grip && r.ground) drift += type === BELT_L ? -3 : type === BELT_R ? 3 : 0;
  r.x += drift * dt;
  if (r.ground) {
    if (type === SPRING) {
      flip(r, c);
      out?.push({ k: 'spring', id: r.id });
    } else if (r.x >= c.W || r.x < 0) {
      // Straight on up the next wall
      const right = r.x >= c.W;
      const over = right ? r.x - c.W : -r.x;
      const f = (r.f + (right ? 1 : c.sides - 1)) % c.sides;
      const x = right ? over : c.W - over - 1e-6;
      if (!steer && drift === r.vx && !under(w, f, x, r.s, r.tick)) {
        // Only sliding on after a landing: holds on at the edge of the hole
        r.x = right ? c.W - 1e-6 : 0;
        r.vx = 0;
      } else {
        r.f = f;
        r.x = x;
        out?.push({ k: 'turn', id: r.id });
      }
    }
  } else {
    let g = TUNE.GRAVITY * (r.vh < 0 ? shoe.fall || 1 : 1);
    if (r.hold > 0 && keys & KEY_JUMP) {
      r.hold -= 1;
      g *= 0.4;
    } else {
      r.hold = 0;
      if (r.vh > 0) g *= 1.5;
    }
    r.vh -= g * dt;
    r.h += r.vh * dt;
    // Any wall that is touched can become the floor. In a corner that may be two: a hole in one does not hide the other
    const a = r.x - c.W / 2;
    const b = r.h - c.R;
    const { vx, vh } = r;
    let hole = -1;
    let deep = -0.12;
    for (let j = 0; j < c.sides; j++) {
      const h = j ? -a * c.sin[j] + b * c.cos[j] + c.R : r.h;
      if (h > 0 || (j ? -vx * c.sin[j] + vh * c.cos[j] >= 0 : vh > 0)) continue;
      const f = (r.f + j) % c.sides;
      if (under(w, f, a * c.cos[j] + b * c.sin[j] + c.W / 2, r.s, r.tick)) {
        if (j) turnTo(r, c, j);
        out?.push({ k: 'land', id: r.id, v: Math.round(-r.vh), turn: j > 0 });
        r.h = 0;
        r.vh = 0;
        r.ground = 1;
        r.air = 0;
        r.x = Math.max(0, Math.min(c.W - 1e-6, r.x));
        break;
      }
      if (h < deep) {
        deep = h;
        hole = j;
      }
    }
    if (hole >= 0 && !r.ground) {
      if (hole) turnTo(r, c, hole);
      lose(w, r, out);
    }
  }
  if (r.state !== 'run') return;

  // Crates: jump over or stumble
  const row = Math.floor((r.s + 0.3) / ROW);
  if (!r.immune && r.h < 0.8 && r.x >= 0 && r.x < c.W && c.row(row)[r.f * c.lanes + Math.floor(r.x / c.lane)] === CRATE) {
    r.immune = 60;
    if (r.shield) {
      r.shield = 0;
      out?.push({ k: 'saved', id: r.id });
    } else {
      r.stun = shoe.grip ? 24 : 42;
      out?.push({ k: 'crate', id: r.id });
    }
  }

  const here = Math.floor(r.s / ROW);
  const gift = c.gifts.get(here);
  if (gift !== undefined && here > r.giftRow && r.h < 1.7) {
    // Everybody can take every lantern gift once
    const at = (gift % c.lanes + 0.5) * c.lane;
    if (r.f === Math.floor(gift / c.lanes) && Math.abs(r.x - at) < 1.05) {
      r.giftRow = here;
      out?.push({ k: 'gift', id: r.id, row: here });
    }
  }
  c.ready(here + 2);
  while (r.section + 1 < c.starts.length && here >= c.starts[r.section + 1]) {
    r.section += 1;
    r.tries = 0;
    out?.push({ k: 'section', id: r.id, n: r.section });
  }
  if (here >= c.end) {
    r.state = 'done';
    r.finish = r.tick;
    out?.push({ k: 'done', id: r.id });
  }
}

// ── A whole race ────────────────────────────────────────────────

const LATE_S = 25; // After the first one is home the others have this long
const CROWD_LATE_S = 15;
const SAFE_TICKS = 120; // In a crowd nobody is hit twice within so many steps

/**
 * roster: [{ id, shoe }]. last: no finish line, whoever stays inside longest wins.
 * crowd: rules for five people and more, wide: see makeCourse. Both sides must get the same options.
 * teams: { [id]: side }, only needed where items are carried out.
 */
export function createRace({ roster, seed = 1, shape = 0, sections = 14, hard = 0.2, slope = 0.03, last = false, items = true, crowd = false, wide = false, teams = null }) {
  const course = makeCourse({ seed, shape, sections: last ? 0 : sections, hard, slope, wide });
  if (!items) course.gifts.clear();
  const race = {
    options: { seed, shape, sections, hard, slope, last, items, crowd, wide },
    course,
    teams,
    hitAt: {}, // { [id]: step of the last blow somebody dealt them }
    world: makeWorld(course, last, crowd ? TUNE.CROWD_CRACK_BACK : TUNE.CRACK_BACK),
    rng: mulberry32(seed ^ 0x5bd1e995),
    runners: roster.map((p, seat) => makeRunner({ ...p, ...(crowd ? startSpot(seat, roster.length, course.sides) : { seat, seats: roster.length }) }, course)),
    gone: {},
  };
  return race;
}

const still = (race) => race.runners.filter((r) => !race.gone[r.id]);

/** Best first. */
export function ranking(race) {
  const { last } = race.world;
  return still(race).sort((a, b) => {
    if (last) {
      const ka = a.finish || Infinity;
      const kb = b.finish || Infinity;
      return ka === kb ? b.s - a.s : kb - ka;
    }
    if (a.finish || b.finish) return (a.finish || Infinity) - (b.finish || Infinity);
    return b.s - a.s;
  });
}

function rollItem(race, r) {
  const order = ranking(race);
  const place = order.length > 1 ? order.indexOf(r) / (order.length - 1) : 0.5;
  // Leaders get protection, the last ones get what brings them back
  const odds = race.runners.length < 2 ? [3, 4, 4, 0, 0] : [0.6 + place * 4, 3 - place, 4 - place * 3, place * 2.4, place * 2.4];
  if (race.world.last) odds[0] *= 0.4;
  let pick = race.rng() * odds.reduce((a, b) => a + b, 0);
  for (let i = 0; i < odds.length; i++) if ((pick -= odds[i]) <= 0) return i + 1;
  return SHIELD;
}

/** Whom an item of r hits. In a crowd only those right in front, or a single rocket start would stop nine people. */
function targetsOf(race, r, item) {
  const mates = (o) => Boolean(race.teams && race.teams[o.id] === race.teams[r.id]);
  const others = still(race).filter((o) => o !== r && o.state === 'run' && !mates(o) && o.s >= r.s - 1);
  const near = others.filter((o) => o.s <= r.s + 90);
  if (!race.options.crowd) return near;
  const open = (o) => race.hitAt[o.id] === undefined || o.tick - race.hitAt[o.id] >= SAFE_TICKS;
  const ahead = near.filter(open).sort((a, b) => a.s - b.s);
  if (item === FLIP) return ahead.slice(0, 1);
  const order = ranking(race);
  const leader = order[0];
  // From the last third the lightning also finds the leader, however far away
  if (order.indexOf(r) >= (order.length * 2) / 3 && others.includes(leader) && open(leader)) return [...new Set([ahead[0] || leader, leader])];
  return ahead.slice(0, 2);
}

/** Steps one runner and carries out what follows for others. Only the server (or a game on one device) calls this. */
export function stepRace(race, r, keys, out) {
  const from = out.length;
  stepRunner(race.world, r, keys, out);
  for (let i = from; i < out.length; i++) {
    const e = out[i];
    if (e.k === 'gift') addFx(race, out, { id: r.id, at: r.tick + 12, k: 'item', v: rollItem(race, r) });
    else if (e.k === 'use' && (e.item === ZAP || e.item === FLIP)) {
      for (const o of targetsOf(race, r, e.item)) {
        race.hitAt[o.id] = o.tick;
        addFx(race, out, { id: o.id, at: o.tick + TUNE.WARN_TICKS, k: e.item === ZAP ? 'set' : 'lat', by: r.id });
      }
    }
  }
}

function addFx(race, out, fx) {
  const { world } = race;
  if (world.fx.length > 40) world.fx.splice(0, 20);
  world.fx.push(fx);
  out.push({ ...fx, k: 'fx', fx: fx.k });
}

export function isOver(race) {
  const all = still(race);
  if (race.world.last) {
    const alive = all.filter((r) => r.state !== 'out');
    return alive.length === 0 || (race.runners.length > 1 && alive.length === 1 && all.every((o) => o === alive[0] || o.finish < alive[0].tick));
  }
  const first = Math.min(...all.map((r) => r.finish || Infinity));
  return all.length === 0 || all.every((r) => r.finish || r.tick > first + (race.options.crowd ? CROWD_LATE_S : LATE_S) * 60);
}

// ── What travels ────────────────────────────────────────────────

const STATES = ['run', 'lost', 'done', 'out'];
const FINE = ['s', 'x', 'h', 'vs', 'vx', 'vh']; // In 1/1000
const WHOLE = ['tick', 'f', 'ground', 'coyote', 'buffer', 'hold', 'air', 'boost', 'stun', 'immune', 'wings', 'shield', 'item', 'timer', 'section', 'giftRow', 'falls', 'tries', 'finish', 'keys'];

export const packRunner = (r) => [STATES.indexOf(r.state), ...FINE.map((k) => Math.round(r[k] * 1000)), ...WHOLE.map((k) => r[k])];

export function unpackRunner(v, r) {
  r.state = STATES[v[0]];
  FINE.forEach((k, i) => (r[k] = v[i + 1] / 1000));
  WHOLE.forEach((k, i) => (r[k] = v[i + 1 + FINE.length]));
  return r;
}

/** Where the middle of a runner's feet is, in the cross-section of the tunnel: [right, up] with wall 0 below. */
export function crossSection(course, f, x, h) {
  const a = x - course.W / 2;
  const b = h - course.R;
  const co = course.cos[f];
  const si = course.sin[f];
  return [a * co - b * si, a * si + b * co];
}
