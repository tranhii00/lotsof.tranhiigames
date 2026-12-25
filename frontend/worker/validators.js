import { BOARD_SIZE, BOMB_CONFIG, DEFAULT_SETTINGS, GAME_TYPES, sanitizeAvatar } from '../shared/protocol.js';
import { ALL_KEYS } from '../shared/soccerRules.js';
import { clampInput } from '../shared/sumoPhysics.js';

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

export function validateChat({ message } = {}) {
  if (typeof message !== 'string' || !message.trim()) return err('Tin nhắn trống');
  return { ok: true, message: message.trim().slice(0, 200) };
}

export function validateGameType(gameType) {
  return Object.values(GAME_TYPES).includes(gameType);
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
  } else if (gameType === GAME_TYPES.SUMO_ARENA || gameType === GAME_TYPES.BOMB_ARENA) {
    if ([3, 5].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
  } else if (gameType === GAME_TYPES.HEAD_SOCCER) {
    if ([3, 5, 7].includes(incoming.targetScore)) base.targetScore = incoming.targetScore;
    if ([90, 120, 180].includes(incoming.matchS)) base.matchS = incoming.matchS;
    if (['auto', 'on', 'off'].includes(incoming.bots)) base.bots = incoming.bots;
  }
  return base;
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
  return { ok: true, ...clampInput(payload.mx, payload.my), seq: payload.seq };
}

export function validateSumoDash(payload) {
  if (!isValidSeq(payload?.seq)) return err('Dữ liệu điều khiển không hợp lệ');
  const { mx: dx, my: dy } = clampInput(payload.dx, payload.dy);
  return { ok: true, dx, dy, seq: payload.seq };
}

export function validateSoccerInput(payload) {
  const k = payload?.k;
  if (!Number.isInteger(k) || k < 0 || k > ALL_KEYS) return err('Dữ liệu điều khiển không hợp lệ');
  return { ok: true, k };
}

export function validateBombInput(payload) {
  const isDirection = (d) => Number.isInteger(d) && d >= 0 && d <= 4;
  if (!isValidSeq(payload?.seq) || !isDirection(payload.d) || !isDirection(payload.d2)) {
    return err('Dữ liệu điều khiển không hợp lệ');
  }
  return { ok: true, d: payload.d, d2: payload.d2, seq: payload.seq };
}

export function validateBombPlace(payload) {
  const isCell = (v, max) => Number.isInteger(v) && v >= 0 && v < max;
  if (!isValidSeq(payload?.seq) || !isCell(payload.c, BOMB_CONFIG.COLS) || !isCell(payload.r, BOMB_CONFIG.ROWS)) {
    return err('Dữ liệu điều khiển không hợp lệ');
  }
  return { ok: true, c: payload.c, r: payload.r, seq: payload.seq };
}
