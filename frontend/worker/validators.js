import { ALLEY_PACE, BOARD_SIZE, BOMB_CONFIG, DEFAULT_SETTINGS, GAME_TYPES, ICE_CONFIG, sanitizeAvatar } from '../shared/protocol.js';
import { AIM_UNIT, POWER_UNIT, SPIN_UNIT } from '../shared/poolPhysics.js';
import { POOL_MODES } from '../shared/poolRules.js';
import { ALL_KEYS as ARCHER_KEYS, isPerch } from '../shared/archerRules.js';
import { ALL_KEYS } from '../shared/soccerRules.js';
import { ALL_KEYS as TUNNEL_KEYS, SHAPES } from '../shared/tunnelRules.js';
import { SUMO_MAP_IDS } from '../shared/sumoMaps.js';
import { clampInput } from '../shared/sumoPhysics.js';
import { COLS as ALLEY_COLS, LEVELS as ALLEY_LEVELS, ROWS as ALLEY_ROWS } from '../shared/alleyRules.js';
import { ICE_MODES } from '../shared/iceRules.js';
import { HOUSES, HOUSE_COUNTS } from '../shared/movingHouses.js';
import { PACES as MOVING_PACES } from '../shared/movingWorld.js';
import { SQUARES as JUNGLE_SQUARES } from '../shared/jungleRules.js';
import { LUDO_MODES, SKILLS } from '../shared/ludoRules.js';
import { WALL_MODES, WALL_SIZES, fenceCount } from '../shared/wallRules.js';
import { UNO_COLORS, UNO_MODES } from '../shared/unoRules.js';

function err(msg) {
  return { ok: false, error: msg };
}
const ok = { ok: true };

export function validateCreateRoom({ playerName, avatar } = {}) {
  if (typeof playerName !== 'string' || !playerName.trim()) return err('Tên không được để trống');
  const trimmed = playerName.trim();
  if (trimmed.length > 20) return err('Tên tối đa 20 ký tự');
  return { ok: true, playerName: trimmed, avatar: sanitizeAvatar(avatar) };
}

export function validateJoinRoom({ roomId, playerName, avatar } = {}) {
  if (typeof roomId !== 'string' || !/^[A-Z0-9]{6}$/.test(roomId.trim().toUpperCase())) {
    return err('Mã phòng phải gồm đúng 6 ký tự');
  }
  if (typeof playerName !== 'string' || !playerName.trim()) return err('Tên không được để trống');
  const trimmed = playerName.trim();
  if (trimmed.length > 20) return err('Tên tối đa 20 ký tự');
  return {
    ok: true,
    roomId: roomId.trim().toUpperCase(),
    playerName: trimmed,
    avatar: sanitizeAvatar(avatar),
  };
}

export function validateMove({ r, c } = {}) {
  if (!Number.isInteger(r) || !Number.isInteger(c)) return err('Toạ độ không hợp lệ');
  if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) return err('Toạ độ ngoài bàn cờ');
  return ok;
}

export function validateOthelloMove(payload, size = 8) {
  if (!payload || typeof payload !== 'object') return err('Toạ độ không hợp lệ');
  const { r, c } = payload;
  if (!Number.isInteger(r) || !Number.isInteger(c)) return err('Toạ độ không hợp lệ');
  if (r < 0 || r >= size || c < 0 || c >= size) return err('Toạ độ ngoài bàn cờ');
  return ok;
}

export function validateChat({ message, team } = {}) {
  if (typeof message !== 'string' || !message.trim()) return err('Tin nhắn trống');
  return { ok: true, message: message.trim().slice(0, 200), team: team === true };
}

export function validateGameType(gameType) {
  return Object.values(GAME_TYPES).includes(gameType);
}

/** The big games: alone, or in two to five teams. '2v2' is how rooms remembered it before. */
function takeTeams(base, incoming) {
  if (['ffa', 'teams'].includes(incoming.teamMode)) base.teamMode = incoming.teamMode;
  else if (incoming.teamMode === '2v2') base.teamMode = 'teams';
  if ([2, 3, 4, 5].includes(incoming.teamCount)) base.teamCount = incoming.teamCount;
}

export function sanitizeSettings(gameType, incoming = {}) {
  const base = { ...(DEFAULT_SETTINGS[gameType] || {}) };
  if (!incoming || typeof incoming !== 'object') return base;

  if (gameType === GAME_TYPES.CARO) {
    if (typeof incoming.blockTwoEnds === 'boolean') base.blockTwoEnds = incoming.blockTwoEnds;
    if ([0, 15_000, 30_000, 60_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
  } else if (gameType === GAME_TYPES.OTHELLO) {
    if ([6, 8].includes(incoming.boardSize)) base.boardSize = incoming.boardSize;
    if ([0, 15_000, 30_000, 60_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
    if (typeof incoming.showHints === 'boolean') base.showHints = incoming.showHints;
  } else if (gameType === GAME_TYPES.SENTENCE_SCRAMBLE) {
    if ([5, 7, 10].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
  } else if (gameType === GAME_TYPES.WORD_CHAIN) {
    if ([10_000, 15_000, 20_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
    if ([3, 5].includes(incoming.maxHp)) base.maxHp = incoming.maxHp;
    if (typeof incoming.hardMode === 'boolean') base.hardMode = incoming.hardMode;
  } else if (gameType === GAME_TYPES.ENGLISH_WORD_BUILDER) {
    if ([5, 10].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if ([2, 3].includes(incoming.minLength)) base.minLength = incoming.minLength;
    if ([0, 15_000].includes(incoming.settingMs)) base.settingMs = incoming.settingMs;
    if (typeof incoming.noRepeat === 'boolean') base.noRepeat = incoming.noRepeat;
  } else if (gameType === GAME_TYPES.RICOCHET_TANKS) {
    if ([3, 5].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if ([1, 3].includes(incoming.maxHp)) base.maxHp = incoming.maxHp;
    if (typeof incoming.itemsEnabled === 'boolean') base.itemsEnabled = incoming.itemsEnabled;
    if (['ffa', '2v2'].includes(incoming.teamMode)) base.teamMode = incoming.teamMode;
  } else if (gameType === GAME_TYPES.BOMB_ARENA) {
    if ([3, 5].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
  } else if (gameType === GAME_TYPES.SUMO_ARENA) {
    if ([3, 5].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if ([-1, 0, 15, 25].includes(incoming.crowdScore)) base.crowdScore = incoming.crowdScore;
    if (typeof incoming.friendlyFire === 'boolean') base.friendlyFire = incoming.friendlyFire;
    if (['new', 'classic'].includes(incoming.play)) base.play = incoming.play;
    if (['last', 'crown'].includes(incoming.mode)) base.mode = incoming.mode;
    if (incoming.map === 'random' || SUMO_MAP_IDS.includes(incoming.map)) base.map = incoming.map;
    if (typeof incoming.items === 'boolean') base.items = incoming.items;
    if (typeof incoming.events === 'boolean') base.events = incoming.events;
    if ([0, 4, 6, 8].includes(incoming.bots)) base.bots = incoming.bots;
    takeTeams(base, incoming);
  } else if (gameType === GAME_TYPES.ICE_CREAM) {
    if (ICE_MODES.includes(incoming.mode)) base.mode = incoming.mode;
    if ([4, 8].includes(incoming.levels)) base.levels = incoming.levels;
    if ([3, 5].includes(incoming.hearts)) base.hearts = incoming.hearts;
    if ([2, 4].includes(incoming.turns)) base.turns = incoming.turns;
    if (['auto', 'on'].includes(incoming.bots)) base.bots = incoming.bots;
  } else if (gameType === GAME_TYPES.HEAD_SOCCER) {
    if ([3, 5, 7].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if ([90, 120, 180].includes(incoming.matchS)) base.matchS = incoming.matchS;
    if (['auto', 'on', 'off'].includes(incoming.bots)) base.bots = incoming.bots;
  } else if (gameType === GAME_TYPES.LANTERN_RUN) {
    if (['race', 'last'].includes(incoming.mode)) base.mode = incoming.mode;
    if ([1, 3, 5].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if (incoming.shape === 'random' || (Number.isInteger(incoming.shape) && SHAPES[incoming.shape])) base.shape = incoming.shape;
    if ([8, 12, 18].includes(incoming.length)) base.length = incoming.length;
    if ([0, 1, 2].includes(incoming.level)) base.level = incoming.level;
    if (typeof incoming.items === 'boolean') base.items = incoming.items;
    takeTeams(base, incoming);
  } else if (gameType === GAME_TYPES.TRAP_ALLEY) {
    if (incoming.level === 'random' || (Number.isInteger(incoming.level) && ALLEY_LEVELS[incoming.level])) base.level = incoming.level;
    if ([12, 20, 30].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if (typeof incoming.pace === 'string' && Object.hasOwn(ALLEY_PACE, incoming.pace)) base.pace = incoming.pace;
  } else if (gameType === GAME_TYPES.MOVING_HOUSE) {
    if (Number.isInteger(incoming.start) && HOUSES[incoming.start]) base.start = incoming.start;
    if (HOUSE_COUNTS.includes(incoming.houses)) base.houses = incoming.houses;
    if (typeof incoming.pace === 'string' && Object.hasOwn(MOVING_PACES, incoming.pace)) base.pace = incoming.pace;
  } else if (gameType === GAME_TYPES.PUPPET_ARCHERS) {
    if (['ffa', '2v2', 'coop'].includes(incoming.teamMode)) base.teamMode = incoming.teamMode;
    if ([3, 5].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if (incoming.perch === 'random' || isPerch(incoming.perch)) base.perch = incoming.perch;
    for (const key of ['wind', 'gifts']) if (typeof incoming[key] === 'boolean') base[key] = incoming[key];
  } else if (gameType === GAME_TYPES.POOL) {
    if (POOL_MODES.includes(incoming.mode)) base.mode = incoming.mode;
    if ([1, 2, 3].includes(incoming.racks)) base.racks = incoming.racks;
    if ([3, 4, 5].includes(incoming.handSize)) base.handSize = incoming.handSize;
    if ([3, 5, 10].includes(incoming.points)) base.points = incoming.points;
    if ([0, 1, 3].includes(incoming.cushions)) base.cushions = incoming.cushions;
    if ([20_000, 30_000, 60_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
    if (['long', 'short', 'off'].includes(incoming.guide)) base.guide = incoming.guide;
  } else if (gameType === GAME_TYPES.UNO) {
    if (UNO_MODES.includes(incoming.mode)) base.mode = incoming.mode;
    takeTeams(base, incoming);
    if ([5, 7].includes(incoming.handSize)) base.handSize = incoming.handSize;
    if ([0, 20].includes(incoming.cap)) base.cap = incoming.cap;
    if ([true, false, 'hand'].includes(incoming.tuned)) base.tuned = incoming.tuned;
    if ([0, 200, 300, 500, 1000].includes(incoming.target)) base.target = incoming.target;
    for (const key of ['stack', 'jumpIn', 'sevenZero']) if (typeof incoming[key] === 'boolean') base[key] = incoming[key];
    if ([10_000, 12_000, 15_000, 20_000, 30_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
  } else if (gameType === GAME_TYPES.JUNGLE) {
    if ([20_000, 30_000, 60_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
  } else if (gameType === GAME_TYPES.LUDO) {
    if (LUDO_MODES.includes(incoming.mode)) base.mode = incoming.mode;
    if (typeof incoming.quick === 'boolean') base.quick = incoming.quick;
    if (['ffa', '2v2'].includes(incoming.teamMode)) base.teamMode = incoming.teamMode;
    if ([10_000, 15_000, 25_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
  } else if (gameType === GAME_TYPES.WALL_CHESS) {
    if (WALL_MODES.includes(incoming.mode)) base.mode = incoming.mode;
    if (WALL_SIZES.includes(incoming.size)) base.size = incoming.size;
    if (['ffa', '2v2'].includes(incoming.teamMode)) base.teamMode = incoming.teamMode;
    for (const key of ['hammer', 'guide']) if (typeof incoming[key] === 'boolean') base[key] = incoming[key];
    if ([20_000, 45_000, 90_000].includes(incoming.turnMs)) base.turnMs = incoming.turnMs;
  }
  return base;
}

/** The settings of every game for a new room, starting from what the host used last time. */
export function rememberedSettings(incoming) {
  const saved = incoming && typeof incoming === 'object' ? incoming : {};
  return Object.fromEntries(Object.values(GAME_TYPES).map((type) => [type, sanitizeSettings(type, Object.hasOwn(saved, type) ? saved[type] : {})]));
}

export function validateTankInput(payload = {}) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Dữ liệu điều khiển không hợp lệ' };
  }
  const rawMx = Number(payload.mx);
  const rawMy = Number(payload.my);
  const mx = Number.isFinite(rawMx) ? Math.max(-1, Math.min(1, rawMx)) : 0;
  const my = Number.isFinite(rawMy) ? Math.max(-1, Math.min(1, rawMy)) : 0;

  let aim = null;
  if (payload.aim !== undefined && payload.aim !== null) {
    const rawAim = Number(payload.aim);
    if (Number.isFinite(rawAim)) {
      // Normalize angle into (-PI, PI]
      aim = Math.atan2(Math.sin(rawAim), Math.cos(rawAim));
    }
  }
  const rawSeq = Number(payload.seq);
  const seq = Number.isInteger(rawSeq) && rawSeq >= 0 ? rawSeq : null;
  return { ok: true, mx, my, aim, seq };
}

function isValidSeq(seq) {
  return Number.isSafeInteger(seq) && seq >= 0;
}

export function validateSumoInput(payload) {
  if (!isValidSeq(payload?.seq)) return err('Dữ liệu điều khiển không hợp lệ');
  return { ok: true, ...clampInput(payload.mx, payload.my), ch: payload.ch === true, seq: payload.seq };
}

export function validateSumoDash(payload) {
  if (!isValidSeq(payload?.seq)) return err('Dữ liệu điều khiển không hợp lệ');
  const { mx: dx, my: dy } = clampInput(payload.dx, payload.dy);
  return { ok: true, dx, dy, k: Number.isFinite(payload.k) ? Math.max(0, Math.min(1, payload.k)) : 0, seq: payload.seq };
}

export function validateSumoThrow(payload) {
  const { x, y } = payload || {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) return err('Dữ liệu điều khiển không hợp lệ');
  return { ok: true, x: Math.max(-30, Math.min(30, x)), y: Math.max(-30, Math.min(30, y)) };
}

export function validateMovingInput(payload) {
  if (!isValidSeq(payload?.seq)) return err('Dữ liệu điều khiển không hợp lệ');
  return { ok: true, ...clampInput(payload.mx, payload.my), seq: payload.seq };
}

/** { a: 'take' | 'drop' }, { a: 'heave', on }, { a: 'slap', dx, dy } or { a: 'throw', dx, dy, p }, p: how hard, 0 to 1. */
export function validateMovingAct(payload) {
  const { a } = payload || {};
  if (a === 'take' || a === 'drop') return { ok: true, a };
  if (a === 'heave') return { ok: true, a, on: payload.on === true };
  if (a === 'slap') {
    const { mx: dx, my: dy } = clampInput(payload.dx, payload.dy);
    return { ok: true, a, dx, dy };
  }
  if (a !== 'throw' || !Number.isFinite(payload.p)) return err('Dữ liệu điều khiển không hợp lệ');
  const { mx: dx, my: dy } = clampInput(payload.dx, payload.dy);
  return { ok: true, a, dx, dy, p: Math.max(0, Math.min(1, payload.p)) };
}

export function validateSoccerInput(payload) {
  const k = payload?.k;
  if (!Number.isInteger(k) || k < 0 || k > ALL_KEYS) return err('Dữ liệu điều khiển không hợp lệ');
  return { ok: true, k };
}

const isAim = (a) => Number.isInteger(a) && Math.abs(a) <= 20_000;
const isShare = (p) => Number.isInteger(p) && p >= 0 && p <= 100;

const isStep = (n) => Number.isInteger(n) && n >= 0 && n <= 1e6;

/** n: the last step the page has run; e: [step, keys, step, keys, ...] for every change of the keys since the last message. */
function readSteps(payload, most) {
  const { n, e, s } = payload || {};
  if (!isStep(n) || !Array.isArray(e) || e.length > 80 || e.length % 2) return err('Dữ liệu điều khiển không hợp lệ');
  const keys = [];
  for (let i = 0; i < e.length; i += 2) {
    if (!isStep(e[i]) || !Number.isInteger(e[i + 1]) || e[i + 1] < 0 || e[i + 1] > most) return err('Dữ liệu điều khiển không hợp lệ');
    keys.push([e[i], e[i + 1]]);
  }
  return { ok: true, n, keys, race: Number.isInteger(s) ? s : null };
}

export const validateTunnelInput = (payload) => readSteps(payload, TUNNEL_KEYS);
export const validateAlleyInput = (payload) => readSteps(payload, 7);

/** { r: round, a: 'pick', slot } | { r, a: 'place', x, y, rot } | { r, a: 'skip' } */
export function validateAlleyAction(payload) {
  const { r, a, slot, x, y, rot } = payload || {};
  const below = (v, top) => Number.isInteger(v) && v >= 0 && v < top;
  if (!below(r, 100)) return err('Dữ liệu không hợp lệ');
  if (a === 'pick' && below(slot, 12)) return { ok: true, round: r, a, slot };
  if (a === 'place' && below(x, ALLEY_COLS) && below(y, ALLEY_ROWS) && below(rot, 4)) return { ok: true, round: r, a, x, y, rot };
  if (a === 'skip') return { ok: true, round: r, a };
  return err('Dữ liệu không hợp lệ');
}

/** Only what changed: k keys, a aim in thousandths of a radian, p power 0..100, d drawing, x special arrow. */
export function validateArcherInput(payload) {
  if (!payload || typeof payload !== 'object') return err('Dữ liệu điều khiển không hợp lệ');
  const { k, a, p, d, x } = payload;
  const input = {};
  if (Number.isInteger(k) && k >= 0 && k <= ARCHER_KEYS) input.k = k;
  if (isAim(a)) input.a = a / 1000;
  if (isShare(p)) input.p = p / 100;
  if (typeof d === 'boolean') input.d = d;
  if (typeof x === 'boolean') input.x = x;
  return { ok: true, input };
}

export function validateArcherShot(payload) {
  const { a, p } = payload || {};
  if (!isAim(a) || !isShare(p)) return err('Phát bắn không hợp lệ');
  return { ok: true, a: a / 1000, p: p / 100 };
}

/** The aim as whole numbers (see packShot): direction a/b, power p, spin s/t, cue ball spot x/y. */
export function validatePoolAim(payload) {
  const { a, b, p, s, t, x, y } = payload || {};
  if (![a, b, p, s, t].every(Number.isSafeInteger)) return err('Cú đánh không hợp lệ');
  const length = Math.sqrt(a * a + b * b) / AIM_UNIT;
  if (length < 0.99 || length > 1.01 || p < 0 || p > POWER_UNIT) return err('Cú đánh không hợp lệ');
  if (Math.sqrt(s * s + t * t) > SPIN_UNIT + 2) return err('Cú đánh không hợp lệ');
  const placed = Number.isSafeInteger(x) && Number.isSafeInteger(y);
  return { ok: true, aim: placed ? { a, b, p, s, t, x, y } : { a, b, p, s, t } };
}

export function validatePoolShot(payload) {
  const v = validatePoolAim(payload);
  if (!v.ok || v.aim.p < 1 || !Number.isInteger(payload.n)) return err('Cú đánh không hợp lệ');
  const { x, y, ...shot } = v.aim;
  return { ok: true, shot, place: x === undefined ? null : { x, y } };
}

const MAX_SDP = 20_000;

/** What two devices tell each other to connect for the voice chat. Null for anything else. */
export function validateVoiceSignal(data) {
  if (!Number.isSafeInteger(data?.s)) return null;
  const { k, s, sdp, c } = data;
  if (k === 'again') return { k, s };
  if (k === 'offer' || k === 'answer') return typeof sdp === 'string' && sdp.length <= MAX_SDP ? { k, s, sdp } : null;
  if (k !== 'ice' || typeof c?.candidate !== 'string' || c.candidate.length > 1000) return null;
  const { candidate, sdpMid, sdpMLineIndex } = c;
  return {
    k,
    s,
    c: { candidate, sdpMid: typeof sdpMid === 'string' ? sdpMid.slice(0, 20) : null, sdpMLineIndex: Number.isInteger(sdpMLineIndex) ? sdpMLineIndex : null },
  };
}

const UNO_ACTIONS = ['play', 'draw', 'keep', 'challenge', 'color', 'uno', 'catch', 'back'];

/** Keeps only the known fields; the rules decide whether the move is allowed. */
export function validateUnoAction(payload) {
  if (!UNO_ACTIONS.includes(payload?.t)) return null;
  const action = { t: payload.t };
  if (payload.t === 'play' && !Number.isInteger(payload.card)) return null;
  if (Number.isInteger(payload.card)) action.card = payload.card;
  if (UNO_COLORS.includes(payload.color)) action.color = payload.color;
  if (typeof payload.target === 'string') action.target = payload.target;
  return action;
}

/** Two squares of the board; the rules decide whether the move is allowed. */
export function validateJungleMove(payload) {
  const isSquare = (v) => Number.isInteger(v) && v >= 0 && v < JUNGLE_SQUARES;
  return isSquare(payload?.from) && isSquare(payload.to) ? { from: payload.from, to: payload.to } : null;
}

/** Keeps only the known fields; the rules decide whether the move is allowed. */
export function validateLudoAction(payload) {
  if (payload?.t === 'roll') return { t: 'roll' };
  const action = { t: payload?.t };
  if (Number.isInteger(payload?.i) && payload.i >= 0 && payload.i <= 3) action.i = payload.i;
  if (action.t === 'move') return action.i === undefined ? null : action;
  if (action.t !== 'skill' || !SKILLS.includes(payload.skill)) return null;
  if (payload.skill === 'shield' && action.i === undefined) return null;
  return { ...action, skill: payload.skill, die: payload.die };
}

/** Keeps only the known fields; the rules decide whether the move is allowed. */
export function validateWallAction(payload) {
  const { t, to, id } = payload || {};
  const isNumber = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
  if (t === 'move') return isNumber(to, 81) ? { t, to } : null;
  if (t === 'fence' || t === 'smash') return isNumber(id, fenceCount(9)) ? { t, id } : null;
  return null;
}

export function validateBombInput(payload) {
  const isDirection = (d) => Number.isInteger(d) && d >= 0 && d <= 4;
  if (!isValidSeq(payload?.seq) || !isDirection(payload.d) || !isDirection(payload.d2)) {
    return err('Dữ liệu điều khiển không hợp lệ');
  }
  return { ok: true, d: payload.d, d2: payload.d2, seq: payload.seq };
}

/** Where I stand, where I look: the server compares it with its own idea of me. */
export function validateIceUse(payload) {
  const isCell = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
  const { c, r, d, seq } = payload || {};
  if (!isValidSeq(seq) || !isCell(c, ICE_CONFIG.COLS) || !isCell(r, ICE_CONFIG.ROWS) || ![1, 2, 3, 4].includes(d)) {
    return err('Dữ liệu điều khiển không hợp lệ');
  }
  return { ok: true, c, r, d, seq };
}

export function validateBombPlace(payload) {
  const isCell = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
  if (!isValidSeq(payload?.seq) || !isCell(payload.c, BOMB_CONFIG.COLS) || !isCell(payload.r, BOMB_CONFIG.ROWS)) {
    return err('Dữ liệu điều khiển không hợp lệ');
  }
  return { ok: true, c: payload.c, r: payload.r, seq: payload.seq };
}
