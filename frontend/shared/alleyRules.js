// "Hẻm Lắm Bẫy": how a runner moves, what the things from the pile do, and the alleys.
// Pure and deterministic: the same keys give the same run, so the computer can plan a run and a server can repeat it.
// Units are tiles and seconds, y grows downwards. A runner's (x, y) is the point between the feet.

export const COLS = 26;
export const ROWS = 14;
export const DT = 1 / 60;

export const KEY_LEFT = 1;
export const KEY_RIGHT = 2;
export const KEY_JUMP = 4;

/** Everything about how running and jumping feels. */
export const FEEL = {
  HALF: 0.34, // Half the width of a runner
  TALL: 0.94,
  RUN: 7.4,
  GROUND: 78, // Speeding up, and turning around
  STOP: 84,
  AIR: 50,
  AIR_STOP: 20,
  JUMP: 17.3, // About 3.3 tiles high, 0.42 s to the top
  RISE: 47,
  FALL: 80,
  MAX_FALL: 18,
  HANG: 0.5, // Gravity around the top while the key is held...
  HANG_SPEED: 3, // ...as long as it is slower than this
  CUT: 0.45, // What is left of the way up when the key is let go early
  COYOTE: 0.1, // Still allowed to jump this long after leaving an edge
  BUFFER: 0.12, // A key pressed this long before landing still counts
  SLIDE: 3.6,
  WALL_UP: 15,
  WALL_OUT: 8.6,
  WALL_LOCK: 0.155,
  SPRING: 24,
  WIND: 34,
  LIFT: 135,
  LIFT_MAX: 9.5,
  CORNER: 0.4, // Hitting a corner with the head by this little slips past it
  SKIN: 0.07, // Dangerous things have to get this far into the body
  CLIMB: 6,
  TYRE_UP: 19,
  TYRE_OUT: 11,
  ZIP: 10,
  PUSH: 13,
};

// What a cell is made of
export const EMPTY = 0;
export const SOLID = 1;
export const SPRING = 2;
export const OIL = 3;
export const GLUE = 4;
export const GRILL = 5;
export const AWNING = 6; // Only from above
export const LADDER = 7;
export const TYRE = 8;
export const DOOR = 9; // Solid while it is down
export const HOLE = 10; // A manhole cover: into its mouth here, out of the other one there

export const GRILL_CYCLE = { cool: 1.3, warn: 0.6, hot: 1.3 };
export const DOOR_CYCLE = { open: 1.9, warn: 0.7, shut: 1.6 };
export const WAVE = { every: 2.8, warn: 0.55, blow: 0.2, reach: 3, half: 0.75 };
export const MOP = { reach: 2.1, size: 0.4, turn: 3.2 };
export const SLIPPER = { every: 2.2, speed: 8, size: 0.26, first: 0.9, warn: 0.45 };
export const POT = { near: 0.85, shake: 0.5, gravity: 44, fast: 18, back: 2.6, half: 0.4 };
/** The bucket: water runs for `flow` seconds, keeps a grill cool for `dry` seconds, and the steam of that lifts whoever is above. */
export const SPLASH = { every: 3.4, warn: 0.6, flow: 0.55, reach: 3, half: 0.55, push: 11, dry: 2, steam: 1.1, up: 3.2 };
export const HOLES = { rest: 0.3, slow: 10, fast: 16, up: 16 };
export const SHOVED = 1.6; // Falling this soon after a push is the work of whoever put the pusher there. So is slipping off a tray of oil or glue

/**
 * The things in the pile. w, h: cells. turns: how many different ways it can be turned; upright: turning swaps w and h.
 * kind: 'step' to stand on, 'help' or 'trap', 'tool'.
 */
export const ITEMS = {
  plank: { name: 'Tấm ván', hint: 'Bệ đứng dài 3 ô, xoay dọc được.', kind: 'step', w: 3, h: 1, turns: 2, upright: true, cell: SOLID },
  awning: { name: 'Mái hiên', hint: 'Nhảy từ dưới xuyên lên rồi đứng được.', kind: 'step', w: 3, h: 1, turns: 1, cell: AWNING },
  chairs: { name: 'Chồng ghế nhựa', hint: 'Cao 2 ô, đứng lên hoặc nhảy tường.', kind: 'step', w: 1, h: 2, turns: 1, cell: SOLID },
  box: { name: 'Thùng xốp', hint: 'Khối 2 x 2 ô.', kind: 'step', w: 2, h: 2, turns: 1, cell: SOLID },
  mattress: { name: 'Nệm lò xo', hint: 'Nhảy lên là bật cao gấp đôi.', kind: 'help', w: 2, h: 1, turns: 1, cell: SPRING },
  fan: { name: 'Quạt công nghiệp', hint: 'Thổi 5 ô theo hướng mũi tên. Hướng lên thì nâng người.', kind: 'help', w: 1, h: 1, turns: 4, cell: SOLID },
  tyre: { name: 'Lốp xe cũ', hint: 'Chạm phía nào thì nảy ra phía đó.', kind: 'help', w: 1, h: 1, turns: 1, cell: TYRE },
  ladder: { name: 'Thang tre', hint: 'Giữ nhảy để leo, đi ngang qua được.', kind: 'help', w: 1, h: 3, turns: 1, cell: LADDER },
  line: { name: 'Dây phơi đồ', hint: 'Rơi trúng dây thì đu theo, bấm nhảy để buông.', kind: 'help', w: 4, h: 1, turns: 2, cell: EMPTY },
  grill: { name: 'Vỉ nướng', hint: 'Đỏ rực là nóng, nguội mới đứng được.', kind: 'trap', w: 2, h: 1, turns: 1, cell: GRILL },
  mop: { name: 'Cây lau quay', hint: 'Hai đầu lau quay vòng, chạm là văng.', kind: 'trap', w: 1, h: 1, turns: 1, cell: SOLID },
  slipper: { name: 'Máy phóng dép', hint: 'Cứ 2 giây bay ra một chiếc dép.', kind: 'trap', w: 1, h: 1, turns: 4, cell: SOLID },
  pot: { name: 'Chậu cây treo', hint: 'Ai đi ngang bên dưới thì chậu rơi.', kind: 'trap', w: 1, h: 1, turns: 1, cell: EMPTY },
  door: { name: 'Cửa cuốn', hint: 'Đóng mở theo nhịp, bị đè là thua.', kind: 'trap', w: 1, h: 3, turns: 1, cell: DOOR },
  speaker: { name: 'Loa phường', hint: 'Lâu lâu hú một phát, đẩy văng 3 ô.', kind: 'trap', w: 1, h: 1, turns: 4, cell: SOLID },
  oil: { name: 'Khay dầu ăn', hint: 'Trơn, thắng không kịp.', kind: 'trap', w: 2, h: 1, turns: 1, cell: OIL },
  bucket: { name: 'Xô nước hắt', hint: 'Hắt nước 3 ô, đẩy trượt người. Dập được vỉ nướng.', kind: 'trap', w: 1, h: 1, turns: 2, cell: SOLID },
  hole: { name: 'Đôi nắp cống', hint: 'Đặt 2 nắp. Chui vào nắp này, văng ra nắp kia.', kind: 'help', w: 1, h: 1, turns: 4, cell: HOLE },
  glue: { name: 'Khay keo', hint: 'Dính chân: chạy chậm, nhảy thấp.', kind: 'trap', w: 2, h: 1, turns: 1, cell: GLUE },
  hammer: { name: 'Búa tháo đồ', hint: 'Tháo một món đang có trong hẻm.', kind: 'tool', w: 1, h: 1, turns: 1, cell: EMPTY },
};
export const ITEM_IDS = Object.keys(ITEMS);

/** Directions of things that point somewhere: right, down, left, up. */
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
export const FAN_REACH = 5;
/** Which way a turned thing points. The bucket only knows right and left. */
export const aimOf = (p) => DIRS[p.item === 'bucket' ? (p.rot % 2) * 2 : p.rot % 4];

export const LEVELS = [
  {
    id: 'mai-ton',
    name: 'Mái tôn',
    // [x, y, w, h] of what always stands there
    blocks: [
      [0, 9, 5, 5],
      [8, 10, 3, 4],
      [14, 8, 2, 6],
      [21, 8, 5, 6],
    ],
    start: { x: 1.2, y: 9 },
    goal: { x: 23.6, y: 8, half: 0.9, tall: 1.7 },
    // Nothing may be put in here, and nothing dangerous flies in
    calm: [
      [0, 5, 4, 4],
      [22, 4, 4, 4],
    ],
  },
  {
    id: 'cho-dem',
    name: 'Chợ đêm',
    blocks: [
      [0, 10, 4, 4],
      [6, 11, 3, 3],
      [11, 9, 3, 5],
      [16, 11, 2, 3],
      [22, 9, 4, 5],
    ],
    start: { x: 1, y: 10 },
    goal: { x: 24.2, y: 9, half: 0.9, tall: 1.7 },
    calm: [
      [0, 6, 4, 4],
      [22, 5, 4, 4],
    ],
  },
  {
    id: 'cong-truong',
    name: 'Công trường',
    blocks: [
      [0, 11, 5, 3],
      [7, 9, 2, 5],
      [11, 7, 2, 7],
      [17, 8, 2, 6],
      [21, 6, 5, 8],
    ],
    start: { x: 1.2, y: 11 },
    goal: { x: 23.8, y: 6, half: 0.9, tall: 1.7 },
    calm: [
      [0, 7, 4, 4],
      [22, 2, 4, 4],
    ],
  },
];

const inBox = ([bx, by, bw, bh], x, y) => x >= bx && x < bx + bw && y >= by && y < by + bh;
export const isCalm = (level, x, y) => level.calm.some((box) => inBox(box, x, y));

/** Width and height once turned. */
export function sizeOf(item, rot = 0) {
  const { w, h, upright } = ITEMS[item];
  return upright && rot % 2 ? { w: h, h: w } : { w, h };
}

/**
 * Does wind, water, noise or a slipper get through this cell? Only what is really solid stops it: not a ladder, not the
 * edge of an awning, and a door only while it is down. dy: 0 for what flies sideways.
 */
export function airAt(cells, x, y, dy, shut) {
  if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return false;
  const cell = cells[y * COLS + x];
  return cell === EMPTY || cell === LADDER || (cell === AWNING && !dy) || (cell === DOOR && !shut);
}

/** Everything that is asked thousands of times per second, looked up instead of worked out. */
export function compile(level, pieces) {
  const cells = new Uint8Array(COLS * ROWS);
  const owner = new Int16Array(COLS * ROWS).fill(-1);
  for (const [bx, by, bw, bh] of level.blocks) {
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) cells[y * COLS + x] = SOLID;
  }
  const mops = [];
  const slippers = [];
  const pots = [];
  const doors = [];
  const lines = [];
  const waves = [];
  const buckets = [];
  const mates = new Int16Array(pieces.length).fill(-1);
  pieces.forEach((p, i) => {
    const { w, h } = sizeOf(p.item, p.rot);
    for (let y = p.y; y < p.y + h; y++) {
      for (let x = p.x; x < p.x + w; x++) {
        cells[y * COLS + x] = ITEMS[p.item].cell;
        owner[y * COLS + x] = i;
      }
    }
    if (p.item === 'mop') mops.push({ i, x: p.x + 0.5, y: p.y + 0.5, a: (p.x * 1.7 + p.y * 0.9) % Math.PI });
    if (p.item === 'pot') pots.push({ i, x: p.x + 0.5, y: p.y + 0.9 });
    if (p.item === 'line') lines.push({ i, x0: p.x + 0.25, x1: p.x + 3.75, y: p.y, dir: p.rot % 2 ? -1 : 1 });
    if (p.item === 'hole' && p.pair) mates[i] = pieces.findIndex((q) => q !== p && q.pair === p.pair);
    if (p.item === 'door') {
      doors.push(i);
      cells[p.y * COLS + p.x] = SOLID; // The box it rolls into
    }
  });
  /** How many cells something from piece p flies, at most `most`. */
  const flight = (p, most, shut) => {
    const [dx, dy] = aimOf(p);
    let n = 0;
    while (n < most && airAt(cells, p.x + dx * (n + 1), p.y + dy * (n + 1), dy, shut) && !isCalm(level, p.x + dx * (n + 1), p.y + dy * (n + 1))) n++;
    return n;
  };
  const airs = [false, true].map((shut) => ({
    windX: new Float32Array(COLS * ROWS),
    windY: new Float32Array(COLS * ROWS),
    wet: new Uint8Array(pieces.length), // Grills some water reaches
    steams: [],
    shut,
  }));
  pieces.forEach((p, i) => {
    if (!['fan', 'slipper', 'speaker', 'bucket'].includes(p.item)) return;
    const [dx, dy] = aimOf(p);
    const from = { i, x: p.x + 0.5, y: p.y + 0.5, dx, dy };
    // [while the doors are up, while they are down]
    const both = (most) => airs.map(({ shut }) => flight(p, most, shut));
    if (p.item === 'fan') {
      both(FAN_REACH).forEach((reach, k) => {
        for (let n = 1; n <= reach; n++) {
          const at = (p.y + dy * n) * COLS + p.x + dx * n;
          airs[k].windX[at] += dx;
          airs[k].windY[at] += dy;
        }
      });
    } else if (p.item === 'speaker') waves.push({ ...from, reach: both(WAVE.reach) });
    else if (p.item === 'bucket') {
      const reach = both(SPLASH.reach);
      buckets.push({ ...from, reach });
      reach.forEach((far, a) => {
        const { wet, steams } = airs[a];
        const soak = (cx, cy) => {
          const k = cx >= 0 && cx < COLS && cy >= 0 && cy < ROWS ? owner[cy * COLS + cx] : -1;
          if (k < 0 || pieces[k].item !== 'grill' || wet[k]) return;
          wet[k] = 1;
          steams.push({ x0: pieces[k].x, x1: pieces[k].x + 2, y: pieces[k].y });
        };
        for (let n = 1; n <= far; n++) soak(p.x + dx * n, p.y + 1);
        if (far < SPLASH.reach) soak(p.x + dx * (far + 1), p.y);
      });
    } else {
      const reach = flight(p, COLS, false);
      const gates = []; // How far it is to each door on the way
      for (let n = 1; n <= reach; n++) if (cells[(p.y + dy * n) * COLS + p.x + dx * n] === DOOR) gates.push(n - 0.7);
      slippers.push({ ...from, range: reach + 0.3, gates });
    }
  });
  for (const pot of pots) {
    // Everything about a fall is known beforehand: only the moment it starts depends on the people
    const cx = Math.floor(pot.x);
    let floor = Math.floor(pot.y) + 1;
    while (airAt(cells, cx, floor, 1, true)) floor++;
    pot.floor = floor;
    pot.land = fallTime((floor < ROWS ? floor : ROWS + 1) - pot.y);
    pot.cycle = POT.shake + pot.land + POT.back;
    pot.blown = airs.map(({ shut }) => waves.some((w) => inWave(w, pot.x, pot.y - 0.4, shut)));
  }
  return { level, pieces, cells, owner, airs, mops, slippers, pots, doors, lines, waves, buckets, mates, shut: false };
}

const POT_KNEE = POT.fast / POT.gravity; // Seconds until a pot falls no faster
const POT_KNEE_WAY = (POT.gravity * POT_KNEE * POT_KNEE) / 2;
const fallTime = (way) => (way < POT_KNEE_WAY ? Math.sqrt((2 * way) / POT.gravity) : POT_KNEE + (way - POT_KNEE_WAY) / POT.fast);

/** A hanging pot so many seconds after somebody set it off: { state: 'hang' | 'shake' | 'fall' | 'gone', y, t } with t the seconds in that state. */
export function potAt(pot, since) {
  if (since < 0 || since >= pot.cycle) return { state: 'hang', y: pot.y, t: 0 };
  if (since < POT.shake) return { state: 'shake', y: pot.y, t: since };
  const t = since - POT.shake;
  if (t < pot.land) return { state: 'fall', y: pot.y + (t < POT_KNEE ? (POT.gravity * t * t) / 2 : POT_KNEE_WAY + (t - POT_KNEE) * POT.fast), t };
  return { state: 'gone', y: pot.y, t: t - pot.land };
}

/** What is there, whether or not it is in the way. */
const rawAt = (world, cx, cy) => (cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS ? EMPTY : world.cells[cy * COLS + cx]);

/** What is in the way from every side: not awnings and ladders, and a door only while it is down. */
function cellAt(world, cx, cy) {
  const cell = rawAt(world, cx, cy);
  return cell === AWNING || cell === LADDER || (cell === DOOR && !world.shut) ? EMPTY : cell;
}

/** 'open' | 'warn' | 'shut' */
export function doorAt(t) {
  const { open, warn, shut } = DOOR_CYCLE;
  const s = t % (open + warn + shut);
  return s < open ? 'open' : s < open + warn ? 'warn' : 'shut';
}

/** 'idle' | 'warn' | 'blow' */
export function waveAt(t) {
  const left = WAVE.every - (t % WAVE.every);
  return left <= WAVE.blow ? 'blow' : left <= WAVE.blow + WAVE.warn ? 'warn' : 'idle';
}

/** Are the doors down? Without doors nothing depends on it. */
export const doorsShut = (world, t) => world.doors.length > 0 && doorAt(t) === 'shut';

export const inWave = (wave, x, y, shut) => {
  const along = (x - wave.x) * wave.dx + (y - wave.y) * wave.dy;
  const beside = Math.abs((x - wave.x) * wave.dy) + Math.abs((y - wave.y) * wave.dx);
  return along > 0 && along < wave.reach[shut ? 1 : 0] + 0.5 && beside < WAVE.half;
};

/** 'idle' | 'warn' | 'flow' */
export function splashAt(t) {
  const left = SPLASH.every - (t % SPLASH.every);
  return left <= SPLASH.flow ? 'flow' : left <= SPLASH.flow + SPLASH.warn ? 'warn' : 'idle';
}

/** Seconds since the water came out last. */
export function sinceSplash(t) {
  const first = SPLASH.every - SPLASH.flow;
  return t < first ? Infinity : (t - first) % SPLASH.every;
}

/** The air as it was when the water came out: a door that moves meanwhile makes no difference to that gush. */
export const gushAt = (world, t) => world.airs[sinceSplash(t) < SPLASH.every && doorsShut(world, t - sinceSplash(t)) ? 1 : 0];

export const inJet = (bucket, x, y, shut) => {
  const along = (x - bucket.x) * bucket.dx;
  return along > 0.3 && along < bucket.reach[shut ? 1 : 0] + 0.5 && Math.abs(y - bucket.y) < SPLASH.half;
};

/** Height of a clothesline at x: it runs downhill. */
export function ropeAt(line, x) {
  const k = (x - line.x0) / (line.x1 - line.x0);
  return line.y + 0.15 + 0.55 * (line.dir > 0 ? k : 1 - k);
}

/** Is a slipper about to come out? */
export const gunLoads = (t) => t >= SLIPPER.first - SLIPPER.warn && (t - SLIPPER.first + SLIPPER.every) % SLIPPER.every > SLIPPER.every - SLIPPER.warn;

/** Where the two wet ends of a mop are. */
export function mopEnds(mop, t) {
  const a = mop.a + (t * Math.PI * 2) / MOP.turn;
  const x = Math.cos(a) * MOP.reach;
  const y = Math.sin(a) * MOP.reach;
  return [[mop.x + x, mop.y + y], [mop.x - x, mop.y - y]];
}

/** The slippers in the air: [x, y] of each. */
export function slippersAt(gun, t) {
  const out = [];
  for (let age = (t - SLIPPER.first) % SLIPPER.every; t >= SLIPPER.first && age * SLIPPER.speed <= gun.range && age <= t - SLIPPER.first + 1e-9; age += SLIPPER.every) {
    const d = 0.3 + age * SLIPPER.speed;
    if (d > gun.range + 0.3) continue;
    // A door that was down when it got there has stopped it
    if (gun.gates.some((gate) => d > gate && doorAt(t - (d - gate) / SLIPPER.speed) === 'shut')) continue;
    out.push([gun.x + gun.dx * d, gun.y + gun.dy * d]);
  }
  return out;
}

/** 'cool' | 'warn' | 'hot' */
export function grillAt(t) {
  const { cool, warn, hot } = GRILL_CYCLE;
  const s = t % (cool + warn + hot);
  return s < cool ? 'cool' : s < cool + warn ? 'warn' : 'hot';
}

/** The same for one grill, which water may have put out: 'wet' then. */
export const heatOf = (world, i, t) => (sinceSplash(t) < SPLASH.dry && gushAt(world, t).wet[i] ? 'wet' : grillAt(t));

export function newRunner(level, lane = 0) {
  return {
    x: level.start.x + lane * 0.55,
    y: level.start.y,
    vx: 0,
    vy: 0,
    ground: SOLID, // What the feet stand on, EMPTY in the air
    wall: 0,
    coyote: 0,
    buffer: 0,
    lock: 0,
    held: false,
    rising: false, // On the way up from a jump, which letting go cuts short
    face: 1,
    zip: -1, // The clothesline it hangs on
    off: 0, // Not to catch the same line again at once
    ladder: false,
    hole: 0, // Just came out of a manhole
    shover: -1, // What pushed it last, and for how long that still counts
    shove: 0,
    did: '', // What happened in this step: 'jump' | 'wall' | 'spring' | 'bounce' | 'zip' | 'push' | 'splash' | 'hole' | 'land'
    burnt: -1, // The grill that got it
  };
}

const hitsSolid = (world, x, y) => {
  const x0 = Math.floor(x - FEEL.HALF + 1e-6);
  const x1 = Math.floor(x + FEEL.HALF - 1e-6);
  const y0 = Math.floor(y - FEEL.TALL + 1e-6);
  const y1 = Math.floor(y - 1e-6);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) if (cellAt(world, cx, cy) !== EMPTY) return true;
  return false;
};

/** The first closed door cell the body is in, for whoever stood under it. */
function doorOver(world, r) {
  for (const y of [r.y - 0.12, r.y - FEEL.TALL / 2, r.y - FEEL.TALL + 0.12]) {
    for (const x of [r.x - FEEL.HALF + 0.1, r.x + FEEL.HALF - 0.1]) {
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (rawAt(world, cx, cy) === DOOR) return world.owner[cy * COLS + cx];
    }
  }
  return -1;
}

/** A door has come down on the edge of somebody: puts them out on the side they are nearly on, never into it. */
function squeezeOut(world, r) {
  if (!hitsSolid(world, r.x, r.y)) return;
  const left = Math.floor(r.x + FEEL.HALF - 1e-6) - FEEL.HALF;
  const right = Math.floor(r.x - FEEL.HALF + 1e-6) + 1 + FEEL.HALF;
  const out = (r.x - left < right - r.x ? [left, right] : [right, left]).find((x) => Math.abs(x - r.x) < 0.2 && x >= FEEL.HALF && x <= COLS - FEEL.HALF && !hitsSolid(world, x, r.y));
  if (out !== undefined) {
    r.x = out;
    return;
  }
  const y = Math.floor(r.y - FEEL.TALL + 1e-6) + 1 + FEEL.TALL; // Only the head is in it
  if (y - r.y < 0.2 && !hitsSolid(world, r.x, y)) {
    r.y = y;
    r.vy = Math.max(0, r.vy);
  }
}

const toward = (v, to, by) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

/** Into the manhole at (cx, cy), moving in direction `into`, and out of its other half. speed: how fast it went in. */
function throughHole(world, r, cx, cy, into, speed) {
  if (r.hole > 0 || rawAt(world, cx, cy) !== HOLE) return false;
  const i = world.owner[cy * COLS + cx];
  const mate = world.mates[i];
  if (mate < 0 || world.pieces[i].rot % 4 !== (into + 2) % 4) return false; // Alone, or not at its mouth
  const q = world.pieces[mate];
  const [dx, dy] = DIRS[q.rot % 4];
  const x = q.x + 0.5 + dx * (0.52 + FEEL.HALF);
  const y = dy < 0 ? q.y - 0.01 : dy > 0 ? q.y + 1.02 + FEEL.TALL : q.y + 0.98;
  if (x < FEEL.HALF || x > COLS - FEEL.HALF || hitsSolid(world, x, y)) return false;
  const out = Math.max(HOLES.slow, Math.min(HOLES.fast, speed));
  r.x = x;
  r.y = y;
  r.vx = dx ? dx * out : r.vx * 0.3;
  r.vy = dx ? -4 : dy < 0 ? -Math.max(HOLES.up, Math.min(FEEL.TYRE_UP, speed)) : out * 0.7;
  if (dx) {
    r.face = dx;
    r.lock = 0.16;
  }
  Object.assign(r, { hole: HOLES.rest, ground: EMPTY, wall: 0, coyote: 0, rising: false, did: 'hole' });
  return true;
}

/** One step of 1/60 s. t: seconds since the start of the run. */
export function stepRunner(r, keys, world, t) {
  const dir = (keys & KEY_RIGHT ? 1 : 0) - (keys & KEY_LEFT ? 1 : 0);
  const jump = (keys & KEY_JUMP) !== 0;
  r.did = '';
  if (dir) r.face = dir;
  if (jump && !r.held) r.buffer = FEEL.BUFFER;
  else r.buffer = Math.max(0, r.buffer - DT);
  r.held = jump;
  r.lock = Math.max(0, r.lock - DT);
  r.coyote = r.ground ? FEEL.COYOTE : Math.max(0, r.coyote - DT);
  r.off = Math.max(0, r.off - DT);
  r.hole = Math.max(0, r.hole - DT);
  r.shove = Math.max(0, r.shove - DT);
  if (world.doors.length) {
    world.shut = doorAt(t) === 'shut';
    if (world.shut) {
      const door = doorOver(world, r);
      if (door >= 0) {
        r.burnt = door;
        return;
      }
      squeezeOut(world, r);
    }
  }
  const air = world.airs[world.shut ? 1 : 0];

  // Along a clothesline
  if (r.zip >= 0) {
    const line = world.lines[r.zip];
    if (r.buffer > 0) {
      r.zip = -1;
      r.off = 0.35;
      r.coyote = FEEL.COYOTE; // Jumps off it as if off the ground
    } else {
      r.vx = toward(r.vx, line.dir * FEEL.ZIP, 32 * DT);
      const x = r.x + r.vx * DT;
      const y = ropeAt(line, x) + FEEL.TALL + 0.04;
      if (x > line.x0 && x < line.x1 && !hitsSolid(world, x, y)) {
        r.x = x;
        r.y = y;
        r.vy = 0;
        return;
      }
      r.zip = -1;
      r.off = 0.35;
    }
  }

  // Left and right
  const on = r.ground;
  const want = dir * FEEL.RUN * (on === GLUE ? 0.38 : 1);
  let grip;
  if (r.lock > 0) grip = on ? 14 : 8;
  else if (on === OIL) grip = dir ? 11 : 3.5;
  else if (on) grip = dir ? FEEL.GROUND : FEEL.STOP;
  else grip = dir && !(Math.abs(r.vx) > FEEL.RUN && r.vx * dir > 0) ? FEEL.AIR : FEEL.AIR_STOP;
  r.vx = toward(r.vx, want, grip * DT);

  // Wind of the fans, at the middle of the body
  const wx = Math.floor(r.x);
  const wy = Math.floor(r.y - FEEL.TALL / 2);
  let lifted = false;
  if (wx >= 0 && wx < COLS && wy >= 0 && wy < ROWS) {
    const k = wy * COLS + wx;
    if (air.windX[k]) r.vx = Math.max(-13, Math.min(13, r.vx + air.windX[k] * (on ? FEEL.WIND * 1.9 : FEEL.WIND) * DT));
    if (air.windY[k] < 0 && r.vy > -FEEL.LIFT_MAX) {
      r.vy -= FEEL.LIFT * DT;
      lifted = true;
    } else if (air.windY[k] > 0) r.vy += FEEL.WIND * DT;
  }

  if (world.buckets.length && sinceSplash(t) < SPLASH.steam) {
    const { steams } = gushAt(world, t);
    const mid = r.y - FEEL.TALL / 2;
    if (r.vy > -FEEL.LIFT_MAX && steams.some((s) => r.x > s.x0 && r.x < s.x1 && mid < s.y && mid > s.y - SPLASH.up)) {
      r.vy -= FEEL.LIFT * DT;
      lifted = true;
    }
  }

  // Up and down
  const hang = jump && !on && Math.abs(r.vy) < FEEL.HANG_SPEED ? FEEL.HANG : 1;
  r.vy = Math.min(FEEL.MAX_FALL, r.vy + (r.vy < 0 ? FEEL.RISE : FEEL.FALL) * hang * DT);
  if (rawAt(world, wx, wy) === LADDER) {
    r.vy = jump ? -FEEL.CLIMB : Math.min(r.vy, 2.4);
    r.rising = false;
    r.buffer = 0;
    r.coyote = 0;
    r.ladder = true;
  } else if (r.ladder) {
    r.ladder = false;
    if (jump && r.vy < 0) {
      r.vy = -12.5; // Hops off the end, high enough for an awning right above. Letting go does not cut it short
      r.rising = false;
    }
  }
  if (r.wall && dir === r.wall && r.vy > FEEL.SLIDE) r.vy = FEEL.SLIDE;
  if (r.buffer > 0) {
    if (r.coyote > 0) {
      r.vy = -FEEL.JUMP * (on === GLUE ? 0.66 : 1);
      r.coyote = 0;
      r.buffer = 0;
      r.rising = true;
      r.did = 'jump';
    } else if (r.wall) {
      r.vy = -FEEL.WALL_UP;
      r.vx = -r.wall * FEEL.WALL_OUT;
      r.face = -r.wall;
      r.lock = FEEL.WALL_LOCK;
      r.buffer = 0;
      r.rising = true;
      r.did = 'wall';
    }
  }
  if (r.vy >= 0) r.rising = false;
  if (r.rising && !jump) {
    if (r.vy < -5) r.vy *= FEEL.CUT;
    r.rising = false;
  }

  if (world.waves.length && waveAt(t) === 'blow') {
    for (const wave of world.waves) {
      if (!inWave(wave, r.x, r.y - FEEL.TALL / 2, world.shut)) continue;
      if (wave.dx) {
        r.vx = wave.dx * FEEL.PUSH;
        r.lock = 0.2;
      } else r.vy = wave.dy * FEEL.PUSH;
      r.rising = false;
      r.did = 'push';
      r.shover = wave.i;
      r.shove = SHOVED;
    }
  }
  if (world.buckets.length && splashAt(t) === 'flow') {
    const { shut } = gushAt(world, t);
    for (const bucket of world.buckets) {
      if (!inJet(bucket, r.x, r.y - FEEL.TALL / 2, shut)) continue;
      r.vx = bucket.dx * SPLASH.push;
      r.lock = Math.max(r.lock, 0.1);
      r.did = 'splash';
      r.shover = bucket.i;
      r.shove = SHOVED;
    }
  }

  // Sideways first, then up or down
  let nx = Math.max(FEEL.HALF, Math.min(COLS - FEEL.HALF, r.x + r.vx * DT));
  if (hitsSolid(world, nx, r.y)) {
    nx = r.vx > 0 ? Math.floor(nx + FEEL.HALF) - FEEL.HALF : Math.floor(nx - FEEL.HALF) + 1 + FEEL.HALF;
    const side = r.vx > 0 ? 1 : -1;
    const cx = Math.floor(nx + side * (FEEL.HALF + 0.1));
    const into = side > 0 ? 0 : 2;
    if ([0.1, 0.7].some((up) => throughHole(world, r, cx, Math.floor(r.y - up), into, Math.abs(r.vx)))) return;
    if (rawAt(world, cx, Math.floor(r.y - 0.1)) === TYRE || rawAt(world, cx, Math.floor(r.y - 0.7)) === TYRE) {
      r.vx = -side * FEEL.TYRE_OUT;
      r.vy = Math.min(r.vy, -7);
      r.lock = 0.18;
      r.rising = false;
      r.did = 'bounce';
    } else r.vx = 0;
  }
  r.x = nx;

  let ny = r.y + r.vy * DT;
  const before = r.ground;
  r.ground = EMPTY;
  const row0 = Math.floor(ny - 1e-6);
  const shelf = r.vy >= 0 && r.y <= row0 + 1e-6 && [r.x - FEEL.HALF + 1e-6, r.x + FEEL.HALF - 1e-6].some((x) => rawAt(world, Math.floor(x), row0) === AWNING);
  if (shelf && !hitsSolid(world, r.x, ny)) {
    ny = row0;
    if (!before && r.vy > 4) r.did = 'land';
    r.ground = AWNING;
    r.vy = 0;
  } else if (hitsSolid(world, r.x, ny)) {
    if (r.vy >= 0) {
      const row = Math.floor(ny - 1e-6);
      ny = row;
      // The middle of the feet decides, unless it hangs over an edge
      let cx = Math.floor(r.x);
      if (cellAt(world, cx, row) === EMPTY) cx = cellAt(world, Math.floor(r.x - FEEL.HALF + 1e-6), row) !== EMPTY ? Math.floor(r.x - FEEL.HALF + 1e-6) : Math.floor(r.x + FEEL.HALF - 1e-6);
      const under = cellAt(world, cx, row);
      if (under === HOLE && throughHole(world, r, cx, row, 1, r.vy)) return;
      if (under === SPRING) {
        r.vy = -FEEL.SPRING;
        r.rising = false;
        r.did = 'spring';
      } else if (under === TYRE) {
        r.vy = -FEEL.TYRE_UP;
        r.rising = false;
        r.did = 'bounce';
      } else {
        if (under === GRILL) {
          const grill = world.owner[row * COLS + cx];
          if (heatOf(world, grill, t) === 'hot') r.burnt = grill;
        } else if (under === OIL || under === GLUE) {
          r.shover = world.owner[row * COLS + cx];
          r.shove = SHOVED;
        }
        if (!before && r.vy > 4) r.did = 'land';
        r.ground = under;
        r.vy = 0;
      }
    } else {
      if (throughHole(world, r, Math.floor(r.x), Math.floor(ny - FEEL.TALL), 3, -r.vy)) return;
      const slip = [FEEL.CORNER / 2, -FEEL.CORNER / 2, FEEL.CORNER, -FEEL.CORNER].find((d) => !hitsSolid(world, r.x + d, ny));
      if (slip !== undefined) r.x += slip;
      else {
        const top = Math.floor(ny - FEEL.TALL);
        ny = top + 1 + FEEL.TALL;
        const tyre = rawAt(world, Math.floor(r.x), top) === TYRE;
        r.vy = tyre ? 8 : lifted ? -0.5 : 0;
        if (tyre) r.did = 'bounce';
        r.rising = false;
      }
    }
  }
  r.y = ny;

  // Falling past a clothesline with the hands free
  if (!r.ground && r.off <= 0 && r.vy > 0) {
    for (let k = 0; k < world.lines.length; k++) {
      const line = world.lines[k];
      if (r.x <= line.x0 + 0.1 || r.x >= line.x1 - 0.1) continue;
      const rope = ropeAt(line, r.x);
      const hands = r.y - FEEL.TALL;
      if (hands < rope || hands - r.vy * DT > rope + 0.05 || hitsSolid(world, r.x, rope + FEEL.TALL + 0.04)) continue;
      r.zip = k;
      r.y = rope + FEEL.TALL + 0.04;
      r.vy = 0;
      r.wall = 0;
      r.rising = false;
      r.did = 'zip';
      return;
    }
  }

  // A wall beside the body, for sliding and jumping off
  r.wall = 0;
  if (!r.ground) {
    for (const side of dir < 0 ? [-1, 1] : [1, -1]) {
      const cx = Math.floor(r.x + side * (FEEL.HALF + 0.07));
      if (cellAt(world, cx, Math.floor(r.y - 0.2)) !== EMPTY || cellAt(world, cx, Math.floor(r.y - 0.75)) !== EMPTY) {
        r.wall = side;
        break;
      }
    }
  }
}

/** A circle against the body, which forgives the outermost bit. */
export function touches(r, x, y, size) {
  const dx = x - Math.max(r.x - FEEL.HALF + FEEL.SKIN, Math.min(r.x + FEEL.HALF - FEEL.SKIN, x));
  const dy = y - Math.max(r.y - FEEL.TALL + FEEL.SKIN, Math.min(r.y - FEEL.SKIN, y));
  return dx * dx + dy * dy < size * size;
}

export const fellDown = (r) => r.y > ROWS + 1.2;
export const atGoal = (r, { goal }) => Math.abs(r.x - goal.x) < goal.half && r.y <= goal.y + 0.05 && r.y > goal.y - goal.tall;

/** Index of the thing that hits the runner now, or -1. Hanging pots depend on who walked by: see alleyRun.js. */
export function hazardAt(r, world, t) {
  if (r.burnt >= 0) return r.burnt;
  if (isCalm(world.level, r.x, r.y - 0.4)) return -1;
  for (const mop of world.mops) {
    if (Math.abs(mop.x - r.x) > MOP.reach + 1 || Math.abs(mop.y - r.y) > MOP.reach + 1.6) continue;
    for (const [x, y] of mopEnds(mop, t)) if (touches(r, x, y, MOP.size)) return mop.i;
  }
  for (const gun of world.slippers) {
    if (gun.dx ? Math.abs(gun.y - r.y + 0.47) > 1 : Math.abs(gun.x - r.x) > 1) continue;
    for (const [x, y] of slippersAt(gun, t)) if (touches(r, x, y, SLIPPER.size)) return gun.i;
  }
  return -1;
}

/** Why a thing cannot go there, or '' when it can. */
export function placeProblem(level, pieces, item, x, y, rot = 0) {
  if (item === 'hammer') return pieces.some((p) => covers(p, x, y)) ? '' : 'Chọn một món để tháo';
  const { w, h } = sizeOf(item, rot);
  if (x < 0 || y < 1 || x + w > COLS || y + h > ROWS) return 'Ra ngoài hẻm rồi';
  for (let cy = y; cy < y + h; cy++) {
    for (let cx = x; cx < x + w; cx++) {
      if (level.blocks.some((b) => inBox(b, cx, cy)) || pieces.some((p) => covers(p, cx, cy))) return 'Chỗ này có đồ rồi';
      if (isCalm(level, cx, cy)) return 'Chừa chỗ xuất phát và xe bánh mì';
    }
  }
  if (ITEMS[item].cell !== EMPTY) {
    const mouth = pieces.some((p) => {
      if (p.item !== 'hole') return false;
      const [dx, dy] = DIRS[p.rot % 4];
      return covers({ item, x, y, rot }, p.x + dx, p.y + dy);
    });
    if (mouth) return 'Chỗ này bít miệng nắp cống';
  }
  if (item === 'hole') {
    const [dx, dy] = DIRS[rot % 4];
    const fx = x + dx;
    const fy = y + dy;
    if (fx < 0 || fx >= COLS || fy < 0 || fy >= ROWS || level.blocks.some((b) => inBox(b, fx, fy)) || pieces.some((p) => ITEMS[p.item].cell !== EMPTY && covers(p, fx, fy))) return 'Miệng cống bị bít, xoay hướng khác';
  }
  if (item === 'mop') {
    const r = MOP.reach + MOP.size;
    const near = level.calm.some(([bx, by, bw, bh]) => x + 0.5 + r > bx && x + 0.5 - r < bx + bw && y + 0.5 + r > by && y + 0.5 - r < by + bh);
    if (near) return 'Cây lau quay trúng chỗ xuất phát hoặc xe bánh mì';
  }
  return '';
}

export function covers(piece, x, y) {
  const { w, h } = sizeOf(piece.item, piece.rot);
  return x >= piece.x && x < piece.x + w && y >= piece.y && y < piece.y + h;
}
