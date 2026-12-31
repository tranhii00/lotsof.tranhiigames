import { GOALS_PER_HOUSE } from '../../shared/movingGoals.js';
import { BOARD_SIZE, DEFAULT_SETTINGS, GAME_TYPES, TANK_CONFIG, TEAM_LABELS } from '../constants';
import { createInitialOthelloBoard } from '../../shared/othelloRules.js';
import { buildJungleResult } from '../utils/jungleText';
import { buildWallResult } from '../utils/wallText';

export const mkBoard = () =>
  Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));

export const initialCaroState = () => ({
  board: mkBoard(),
  turn: 'X',
  symbol: null, // 'X' | 'O'
  xPlayerId: null,
  oPlayerId: null,
  lastMove: null,
  winningLine: null,
  gameEnded: false,
  turnDuration: DEFAULT_SETTINGS.caro.turnMs,
});

export const initialOthelloState = () => ({
  size: DEFAULT_SETTINGS.othello.boardSize,
  board: createInitialOthelloBoard(DEFAULT_SETTINGS.othello.boardSize),
  turn: 'B',
  myColor: null, // 'B' | 'W'
  blackPlayerId: null,
  whitePlayerId: null,
  counts: { B: 2, W: 2, empty: DEFAULT_SETTINGS.othello.boardSize ** 2 - 4 },
  lastMove: null,
  lastFlips: [],
  moveCount: 0,
  passNotice: null, // { id, color, playerId, playerName, nextPlayerId, nextPlayerName }
  gameEnded: false,
  turnDuration: DEFAULT_SETTINGS.othello.turnMs,
  settings: { ...DEFAULT_SETTINGS.othello },
});

export const initialSsState = () => ({
  round: 1,
  totalRounds: DEFAULT_SETTINGS.sentence_scramble.targetScore,
  words: [],
  scores: {},
  submitResult: null, // { id, correct, reason?, solvedAnswer? }
  lastSolvedAnswer: null,
  skipResult: null, // { id, skippedAnswer }
});

export const initialWcState = () => ({
  activePlayerId: '',
  currentWord: '',
  requiredLetter: '',
  hp: {},
  maxHp: DEFAULT_SETTINGS.word_chain.maxHp,
  wordList: [],
  wordHistory: [],
  submitResult: null, // { id, correct, reason? }
  damagedEvent: null, // { id, playerId, reason }
  turnDuration: DEFAULT_SETTINGS.word_chain.turnMs,
  syncToken: 0, // Changes after a reconnect or a new match so the input form unlocks
});

export const initialEwbState = () => ({
  round: 1,
  targetScore: DEFAULT_SETTINGS.english_word_builder.targetScore,
  phase: 'setting',
  firstLetterPlayerId: '',
  lastLetterPlayerId: '',
  firstLetter: '',
  lastLetter: '',
  lettersSubmitted: {},
  myLetter: '', // My letter restored after F5 during the setting phase
  scores: {},
  minLength: DEFAULT_SETTINGS.english_word_builder.minLength,
  submitResult: null, // { id, correct, reason? }
  skipState: null,
  roundEndResult: null,
  syncToken: 0, // Changes after a reconnect or a new match so the input form unlocks
});

export const initialTankState = () => ({
  round: 1,
  targetScore: DEFAULT_SETTINGS.ricochet_tanks.targetScore,
  teamMap: null,
  scores: {},
  eliminated: {},
  phase: 'fighting', // 'fighting' | 'round_end' | 'game_over'
  maze: null,
  initialTanks: {},
  initialBullets: [],
  initialCrates: [],
  zoneRadius: TANK_CONFIG.ZONE_START_RADIUS,
  roundStartedAt: 0,
  roundEndInfo: null,
  syncToken: 0,
});

export const initialSumoState = () => ({
  round: 1,
  targetScore: DEFAULT_SETTINGS.sumo_arena.targetScore,
  style: 'classic', // 'classic' | 'crowd' (points by place, five people and more) | 'teams'
  teamMap: null,
  kos: {},
  scores: {},
  eliminated: {},
  phase: 'fighting', // 'fighting' | 'round_end' | 'game_over'
  initialPlayers: {},
  initialTiles: '',
  fightAt: 0,
  rules: null, // { skills, items, map, card, mode }, see shared/sumoRound.js
  seed: 0,
  bots: {}, // The computer players of this match, like `players`
  items: [],
  crown: null,
  hold: {},
  rules: null, // { skills, items, map, card, mode }, see shared/sumoRound.js
  seed: 0,
  bots: {}, // Computer players of this match, like `players`
  items: [],
  crown: null,
  hold: {},
  roundEndInfo: null,
  syncToken: 0,
});

function sumoRoundFromPayload(prev, p) {
  return {
    ...prev,
    round: p.round ?? prev.round,
    targetScore: p.targetScore ?? prev.targetScore,
    style: p.style || 'classic',
    teamMap: p.teamMap || null,
    kos: p.kos || {},
    scores: p.scores || prev.scores,
    eliminated: p.eliminated || {},
    phase: p.phase || 'fighting',
    initialPlayers: p.players || {},
    initialTiles: p.tiles || '',
    fightAt: p.fightAt || 0,
    rules: p.rules || null,
    seed: p.seed || 0,
    bots: p.bots || {},
    items: p.items || [],
    crown: p.crown || null,
    hold: p.hold || {},
    roundEndInfo: null,
    syncToken: prev.syncToken + 1,
  };
}

export const initialBombState = () => ({
  round: 1,
  targetScore: DEFAULT_SETTINGS.bomb_arena.targetScore,
  scores: {},
  eliminated: {},
  phase: 'fighting', // 'fighting' | 'round_end' | 'game_over'
  initialPlayers: {},
  initialBombs: [],
  grid: '',
  items: [],
  layout: 0,
  fightAt: 0,
  suddenAt: 0,
  roundEndInfo: null,
  syncToken: 0,
});

function bombRoundFromPayload(prev, p) {
  return {
    ...prev,
    round: p.round ?? prev.round,
    targetScore: p.targetScore ?? prev.targetScore,
    scores: p.scores || prev.scores,
    eliminated: p.eliminated || {},
    phase: p.phase || 'fighting',
    initialPlayers: p.players || {},
    initialBombs: p.bombs || [],
    grid: p.grid || '',
    items: p.items || [],
    layout: p.layout || 0,
    fightAt: p.fightAt || 0,
    suddenAt: p.suddenAt || 0,
    roundEndInfo: null,
    syncToken: prev.syncToken + 1,
  };
}

export const initialSoccerState = () => ({
  targetScore: DEFAULT_SETTINGS.head_soccer.targetScore,
  scores: { A: 0, B: 0 },
  roster: [], // [{ id, team, skill, name, avatar, bot }]
  goals: {}, // { [playerId]: number }
  quit: {},
  theme: 0,
  phase: 'fighting', // 'fighting' | 'game_over'
  packed: null, // Match state at the moment of (re)joining; the live one goes straight to the canvas
  lastGoal: null,
  syncToken: 0,
});

function soccerFromPayload(prev, p) {
  return {
    ...initialSoccerState(),
    targetScore: p.targetScore ?? prev.targetScore,
    scores: p.scores || prev.scores,
    roster: p.roster || prev.roster,
    goals: p.goals || {},
    quit: p.quit || {},
    theme: p.theme || 0,
    phase: p.phase || 'fighting',
    packed: p.state || null,
    syncToken: prev.syncToken + 1,
  };
}

export const initialIceState = () => ({
  mode: DEFAULT_SETTINGS.ice_cream.mode,
  stage: 0,
  stages: 0,
  hearts: 0,
  maxHearts: 0,
  collectTeam: null,
  name: '',
  field: '',
  theme: 0,
  waves: [], // [[fruit, count]] of this level
  scores: {}, // At the last stage change; the live ones go straight to the screen
  roster: [], // [{ id, team, color, name, avatar, bot }]
  quit: {},
  phase: 'fighting', // 'fighting' | 'stage_end' | 'game_over'
  fightAt: 0,
  world: null, // Full board at the moment of (re)joining
  stageEnd: null, // { result, points, catches, team }
  syncToken: 0,
});

export const initialMovingState = () => ({
  house: 0, // An index of HOUSES in shared/movingHouses.js
  stage: 0,
  stages: 0,
  tries: 0,
  maxTries: 0,
  stars: [], // Of the houses that are done
  scores: {}, // Things brought to the truck, without the running house
  roster: [], // [{ id, name, avatar, color }]
  quit: {},
  phase: 'fighting', // 'fighting' | 'stage_end' | 'game_over'
  fightAt: 0,
  world: null, // The whole house at the moment of (re)joining
  stageEnd: null, // { clear, stars, broken, goals, loaded, total, secondsLeft }
  won: false,
  syncToken: 0,
});

const movingFromPayload = (prev, p) => ({ ...initialMovingState(), ...p, syncToken: prev.syncToken + 1 });

const iceFromPayload = (prev, p) => ({ ...initialIceState(), ...p, syncToken: prev.syncToken + 1 });

export const initialTunnelState = () => ({
  mode: 'race', // 'race' | 'last'
  rounds: DEFAULT_SETTINGS.lantern_run.targetScore,
  round: 1,
  scores: {}, // { [playerId]: points }
  teamMap: null,
  teamScores: null,
  roster: [], // [{ id, name, avatar, slot, shoe }]
  quit: {},
  phase: 'fighting', // 'fighting' | 'game_over'
  race: null, // { options, runners, startAt, packs, cracks, fx }, see RemoteRace
  standing: null, // Places of the race that just ended
  syncToken: 0,
});

function tunnelFromPayload(prev, p) {
  return {
    ...initialTunnelState(),
    mode: p.mode || prev.mode,
    rounds: p.rounds ?? prev.rounds,
    round: p.round ?? 1,
    scores: p.scores || {},
    teamMap: p.teamMap || null,
    teamScores: p.teamScores || null,
    roster: p.roster || prev.roster,
    quit: p.quit || {},
    phase: p.phase || 'fighting',
    race: p.options ? { options: p.options, runners: p.runners, startAt: performance.now() + (p.startIn || 0), packs: p.packs || {}, cracks: p.cracks || [], fx: p.fx || [] } : null,
    standing: p.standing || null,
    syncToken: prev.syncToken + 1,
  };
}

function buildTunnelResult({ winnerId, winnerTeam, winnerName, teamMap, scores, stats, reason, myId }) {
  if (stats?.quit?.[myId]) return { title: 'Đã bỏ cuộc', msg: 'Bạn đã bỏ cuộc đua này.', type: 'lose' };
  if (!winnerId && !winnerTeam) return { title: 'Hết cuộc đua', msg: 'Không còn ai trên đường đua.', type: 'draw' };
  const won = winnerTeam ? teamMap?.[myId] === winnerTeam : winnerId === myId;
  const mine = scores && myId in scores ? `Bạn được ${scores[myId]} điểm` : null;
  const detail = [teamScores(stats?.teamScores, teamMap, 'đ'), mine].filter(Boolean).join(' • ') || null;
  if (won) return { title: winnerTeam ? 'Đội bạn vô địch!' : 'Vô địch!', msg: reason === 'win' ? 'Đôi chân nhanh nhất đêm hội trăng là đây!' : 'Mọi người đã bỏ cuộc, bạn thắng.', detail, type: 'win' };
  return { title: 'Chưa vô địch', msg: `${winnerName || 'Đối thủ'} đã vô địch Đèn Kéo Quân.`, detail, type: 'lose' };
}

export const initialAlleyState = () => ({
  view: null, // The last ALLEY_VIEW, with its times turned into moments on this page
  seq: 0,
  heard: [], // [{ n, e }]: what happened, numbered, so nothing is lost when two messages arrive together
  count: 0,
  phase: 'fighting', // 'fighting' | 'game_over'
  syncToken: 0, // Changes when there is nothing to go on from: a new match, or back after a lost connection
});

function alleyFromPayload(prev, p, fresh = false) {
  const now = performance.now();
  const events = fresh ? [] : p.events || [];
  return {
    view: { ...p, startAt: now + (p.startIn || 0), deadline: p.msLeft === null || p.msLeft === undefined ? null : now + p.msLeft },
    seq: prev.seq + 1,
    heard: [...prev.heard, ...events.map((e, i) => ({ n: prev.count + i + 1, e }))].slice(-60),
    count: prev.count + events.length,
    phase: p.phase || 'fighting',
    syncToken: prev.syncToken + (fresh ? 1 : 0),
  };
}

const freshAlley = (prev) => ({ ...initialAlleyState(), seq: prev.seq + 1, count: prev.count, syncToken: prev.syncToken + 1 });

function buildAlleyResult({ winnerId, winnerName, scores, stats, reason, myId }) {
  if (stats?.quit?.[myId]) return { title: 'Đã bỏ cuộc', msg: 'Bạn đã bỏ cuộc trận này.', type: 'lose' };
  const detail = scores && myId in scores ? `Bạn gom được ${scores[myId]} xu` : null;
  if (!winnerId) return { title: 'Hòa nhau!', msg: 'Bằng xu, bằng cả thứ hạng vòng cuối.', detail, type: 'draw' };
  if (winnerId === myId) return { title: 'Trùm hẻm!', msg: reason === 'win' ? 'Bẫy nào cũng né, bánh mì nào cũng có phần.' : 'Mọi người đã bỏ cuộc, bạn thắng.', detail, type: 'win' };
  return { title: 'Hết bánh mì', msg: `${winnerName || 'Đối thủ'} đã thắng Hẻm Lắm Bẫy.`, detail, type: 'lose' };
}

export const initialArchersState = () => ({
  mode: 'ffa', // 'ffa' | '2v2' | 'coop'
  targetScore: DEFAULT_SETTINGS.puppet_archers.targetScore,
  scores: {}, // { [team]: rounds won }; the screen keeps them up to date by itself
  roster: [], // [{ id, team, name, avatar, slot }]
  quit: {},
  phase: 'fighting', // 'fighting' | 'game_over'
  setup: null, // Places, wind and people of the round, and the moment itself, when (re)joining
  packed: null,
  offers: null,
  syncToken: 0,
});

function archersFromPayload(prev, p) {
  return {
    ...initialArchersState(),
    mode: p.mode || prev.mode,
    targetScore: p.targetScore ?? prev.targetScore,
    scores: p.scores || {},
    roster: p.roster || prev.roster,
    quit: p.quit || {},
    phase: p.phase || 'fighting',
    setup: p.setup || null,
    packed: p.state || null,
    offers: p.offers || null,
    syncToken: prev.syncToken + 1,
  };
}

function buildArchersResult({ winnerId, winnerTeam, winnerName, scores, teamMap, stats, reason, myId }) {
  if (stats?.quit?.[myId]) return { title: 'Đã bỏ cuộc', msg: 'Bạn đã bỏ cuộc trận này.', type: 'lose' };
  if (stats?.coop) {
    return {
      title: stats.waves > 0 ? `Qua ${stats.waves} đợt!` : 'Gục ngay đợt đầu',
      msg: `Cả nhóm được ${(stats.points || 0).toLocaleString('vi-VN')} điểm.`,
      type: 'draw',
    };
  }
  const detail = teamMap && scores ? `${TEAM_LABELS.A} ${scores.A || 0} – ${scores.B || 0} ${TEAM_LABELS.B}` : null;
  const won = teamMap ? Boolean(winnerTeam) && teamMap[myId] === winnerTeam : Boolean(winnerId) && winnerId === myId;
  if (!winnerId && !winnerTeam) return { title: 'Hết trận', msg: 'Không còn ai trên sân.', detail, type: 'draw' };
  return {
    title: won ? (teamMap ? 'Đội bạn thắng!' : 'Vô địch!') : 'Thất bại',
    msg: won ? (reason === 'win' ? 'Tay cung số một của hội làng là đây!' : 'Đối thủ đã bỏ cuộc, bạn thắng.') : `${winnerName || 'Đối thủ'} đã thắng trận bắn cung.`,
    detail,
    type: won ? 'win' : 'lose',
  };
}

export const initialPoolState = () => ({
  packet: null, // Latest message from the server; PoolScreen decides when to show it (balls may still be rolling)
  syncToken: 0, // Changes when the packet must replace whatever is on the table
});

// UNO and other table games: every message is a view of the whole table plus what just happened
export const initialPacketState = () => ({ packets: [], syncToken: 0 });

const MAX_PACKETS = 24; // More than a page can fall behind before it jumps ahead

const withDeadline = (p, seq) => ({ ...p, seq, deadline: Date.now() + (p.msLeft || 0) });

const addPacket = (slice, packet) => ({
  ...slice,
  packets: [...slice.packets, withDeadline(packet, (slice.packets.at(-1)?.seq ?? -1) + 1)].slice(-MAX_PACKETS),
});

const freshPackets = (slice, packet = null) => ({ packets: packet ? [withDeadline({ ...packet, events: [] }, 0)] : [], syncToken: slice.syncToken + 1 });

export function createInitialState() {
  return {
    connStatus: 'connecting',
    screen: 'menu', // 'menu' | 'waiting' (alone in the room) | 'lobby' | 'rules_ready' | 'caro' | 'othello' | 'sentence_scramble' | 'word_chain' | 'english_word_builder' | 'ricochet_tanks' | 'sumo_arena' | 'bomb_arena' | 'head_soccer' | 'pool'
    roomId: '',
    roomRole: null, // 'host' | 'guest'
    hostId: null,
    players: {},
    spectators: {}, // { [id]: { id, name, avatar, wantsSeat } }
    teams: {}, // { [playerId]: 'A' | 'B' }
    locked: false,
    voice: {}, // { [id]: { mic, ear, micTeam?, earTeam? } } of everybody who takes part in the voice chat
    sides: null, // { [playerId]: 'A' | 'B' } while people play in teams: who "only my team" means
    wishes: {}, // { [playerId]: the game this guest asked the host for }
    choice: null, // After a match: { votes: { [playerId]: 'rematch' | 'lobby' }, endsAt }
    notice: '', // Why I am suddenly alone in the room, or have none yet
    renewed: false, // My empty room was lost, the next code is a new one
    settings: {
      [GAME_TYPES.CARO]: { ...DEFAULT_SETTINGS.caro },
      [GAME_TYPES.OTHELLO]: { ...DEFAULT_SETTINGS.othello },
      [GAME_TYPES.SENTENCE_SCRAMBLE]: { ...DEFAULT_SETTINGS.sentence_scramble },
      [GAME_TYPES.WORD_CHAIN]: { ...DEFAULT_SETTINGS.word_chain },
      [GAME_TYPES.ENGLISH_WORD_BUILDER]: { ...DEFAULT_SETTINGS.english_word_builder },
      [GAME_TYPES.RICOCHET_TANKS]: { ...DEFAULT_SETTINGS.ricochet_tanks },
      [GAME_TYPES.SUMO_ARENA]: { ...DEFAULT_SETTINGS.sumo_arena },
      [GAME_TYPES.BOMB_ARENA]: { ...DEFAULT_SETTINGS.bomb_arena },
      [GAME_TYPES.ICE_CREAM]: { ...DEFAULT_SETTINGS.ice_cream },
      [GAME_TYPES.HEAD_SOCCER]: { ...DEFAULT_SETTINGS.head_soccer },
      [GAME_TYPES.PUPPET_ARCHERS]: { ...DEFAULT_SETTINGS.puppet_archers },
      [GAME_TYPES.LANTERN_RUN]: { ...DEFAULT_SETTINGS.lantern_run },
      [GAME_TYPES.POOL]: { ...DEFAULT_SETTINGS.pool },
      [GAME_TYPES.UNO]: { ...DEFAULT_SETTINGS.uno },
      [GAME_TYPES.LUDO]: { ...DEFAULT_SETTINGS.ludo },
      [GAME_TYPES.JUNGLE]: { ...DEFAULT_SETTINGS.jungle },
      [GAME_TYPES.WALL_CHESS]: { ...DEFAULT_SETTINGS.wall_chess },
      [GAME_TYPES.TRAP_ALLEY]: { ...DEFAULT_SETTINGS.trap_alley },
      [GAME_TYPES.MOVING_HOUSE]: { ...DEFAULT_SETTINGS.moving_house },
    },
    pendingAction: null, // 'create' | 'join' | null
    joinError: '',
    rulesGameType: null,
    readyStatus: {},
    showCountdown: false,
    countdownInfo: null,
    timerInfo: null,
    caro: initialCaroState(),
    othello: initialOthelloState(),
    ss: initialSsState(),
    wc: initialWcState(),
    ewb: initialEwbState(),
    tank: initialTankState(),
    sumo: initialSumoState(),
    bomb: initialBombState(),
    soccer: initialSoccerState(),
    ice: initialIceState(),
    archers: initialArchersState(),
    tunnel: initialTunnelState(),
    alley: initialAlleyState(),
    moving: initialMovingState(),
    pool: initialPoolState(),
    uno: initialPacketState(),
    ludo: initialPacketState(),
    jungle: initialPacketState(),
    walls: initialPacketState(),
    chatMsgs: [],
    modal: null,
    reviewingBoard: false,
    reconnectingPlayers: {}, // { [clientId]: { clientId, playerName, deadline } }
  };
}

const POOL_WIN_TEXT = {
  eight: ['Bi 8 rơi gọn vào lỗ — quá đẹp!', 'đã đánh rơi bi 8 trước.'],
  eight_early: ['Đối thủ đánh rơi bi 8 quá sớm.', 'thắng vì bi 8 rơi quá sớm.'],
  eight_foul: ['Đối thủ phạm lỗi khi đánh bi 8.', 'thắng vì bi 8 rơi khi phạm lỗi.'],
  nine: ['Bi 9 vào lỗ — bạn thắng!', 'đã đánh rơi bi 9.'],
  cards: ['Bạn là người hết bài đầu tiên!', 'đã hết bài trước.'],
  points: ['Bạn đạt đủ điểm trước!', 'đã đạt đủ điểm trước.'],
  innings: ['Hết lượt cơ, bạn nhiều điểm nhất!', 'nhiều điểm hơn khi hết lượt cơ.'],
};

function buildLudoResult({ stats, winnerName, winnerTeam, myId }) {
  const { winners = [], quit = {}, how, kicks = {} } = stats || {};
  const detail = kicks[myId] ? `Bạn đã đá ${kicks[myId]} ngựa về chuồng` : null;
  if (quit[myId]) {
    return quit[myId] === 'idle'
      ? { title: 'Hết giờ!', msg: 'Bạn để hết giờ 3 lần liên tiếp nên bị loại.', detail, type: 'lose' }
      : { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng ván này.', detail, type: 'lose' };
  }
  const team = winners.length > 1;
  if (winners.includes(myId)) {
    const msg = how === 'win' ? `${team ? 'Cả hai đã đưa' : 'Bạn đưa'} hết ngựa về đích đầu tiên!` : 'Đối thủ đã bỏ cuộc, chiến thắng thuộc về bạn!';
    return { title: team ? 'Đội bạn thắng!' : 'Chiến thắng!', msg, detail, type: 'win' };
  }
  const who = winnerName || TEAM_LABELS[winnerTeam] || 'Đối thủ';
  return { title: 'Thất bại', msg: `${who} ${how === 'win' ? 'đưa hết ngựa về đích trước.' : 'thắng ván này.'}`, detail, type: 'lose' };
}

/** "Đội Xanh 3 – 2 Đội Đỏ", or every team from the best one down when there are more than two. */
function teamScores(scores, teamMap, unit = '') {
  const teams = Object.keys(TEAM_LABELS).filter((t) => Object.values(teamMap || {}).includes(t));
  if (!scores || teams.length < 2) return null;
  const of = (t) => `${scores[t] || 0}${unit}`;
  if (teams.length === 2) return `${TEAM_LABELS[teams[0]]} ${of(teams[0])} – ${of(teams[1])} ${TEAM_LABELS[teams[1]]}`;
  return teams
    .sort((a, b) => (scores[b] || 0) - (scores[a] || 0))
    .map((t) => `${TEAM_LABELS[t]} ${of(t)}`)
    .join(' • ');
}

/** Sumo in teams, or with so many people that places and throws count. */
function buildSumoResult({ stats, scores, teamMap, winnerId, winnerTeam, winnerName, reason, myId }) {
  const { kos = {}, quit = {}, best } = stats;
  const parts = [];
  if (teamMap) parts.push(teamScores(scores, teamMap));
  else if (scores?.[myId] !== undefined) {
    const place = 1 + Object.values(scores).filter((s) => s > scores[myId]).length;
    parts.push(`Bạn hạng ${place}/${Object.keys(scores).length} • ${scores[myId]} điểm • húc văng ${kos[myId] || 0} lần`);
  }
  if (best) parts.push(`Húc văng nhiều nhất: ${best.name} (${best.kos})`);
  const detail = parts.filter(Boolean).join(' • ') || null;
  if (quit[myId]) return { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng trận này.', detail, type: 'lose' };
  if (!winnerId && !winnerTeam) return { title: 'Trận hòa!', msg: 'Không còn ai trụ lại trên đài băng.', detail, type: 'draw' };
  const won = teamMap ? teamMap[myId] === winnerTeam : winnerId === myId;
  const mine = teamMap ? 'Đội bạn làm chủ đài băng!' : 'Bạn dẫn đầu cả đài băng!';
  return {
    title: won ? (teamMap ? 'Đội bạn thắng!' : 'Vô địch!') : 'Thất bại',
    msg: won
      ? reason === 'win'
        ? mine
        : 'Các đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!'
      : `${winnerName || 'Đối thủ'} ${reason === 'win' ? 'đã làm chủ đài băng.' : 'là người ở lại cuối cùng.'}`,
    detail,
    type: won ? 'win' : 'lose',
  };
}

function buildUnoResult({ stats, scores, teamMap, winnerName, winnerTeam, myId }) {
  const { winners = [], quit = {}, how, points } = stats || {};
  const detail = points ? teamScores(scores, teamMap, 'đ') : null;
  if (quit[myId]) {
    return quit[myId] === 'idle'
      ? { title: 'Hết giờ!', msg: 'Bạn để hết giờ 3 lần liên tiếp nên bị loại.', detail, type: 'lose' }
      : { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng ván này.', detail, type: 'lose' };
  }
  const won = winners.includes(myId);
  const who = winnerName || TEAM_LABELS[winnerTeam] || 'Đối thủ';
  const mine = {
    win: points ? 'Bạn gom đủ điểm trước cả bàn!' : winners.length > 1 && stats.by !== myId ? 'Đồng đội đã đánh hết bài!' : 'Bạn đánh hết bài đầu tiên!',
    mercy: `Cả bàn ôm quá ${stats?.limit || 25} lá, chỉ còn ${winners.length > 1 ? 'đội bạn' : 'bạn'} trụ lại!`,
  };
  const theirs = { win: points ? 'gom đủ điểm trước.' : 'đánh hết bài trước.', mercy: 'là người trụ lại cuối cùng.' };
  return {
    title: won ? (winners.length > 1 ? 'Đội bạn thắng!' : 'Chiến thắng!') : 'Thất bại',
    msg: won ? mine[how] || 'Đối thủ đã bỏ cuộc, chiến thắng thuộc về bạn!' : `${who} ${theirs[how] || 'thắng ván này.'}`,
    detail,
    type: won ? 'win' : 'lose',
  };
}

/** Everybody gets a sentence of their own: people who gave up, both sides of a hunt, and the whole co-op team. */
function buildIceResult({ stats, scores, teamMap, winnerId, winnerTeam, winnerName, reason, myId }) {
  const { mode, won, stage, stages, quit = {} } = stats || {};
  const mine = scores?.[myId];
  const detail =
    mode === 'hunt'
      ? `${TEAM_LABELS.A} ${scores.A} – ${scores.B} ${TEAM_LABELS.B}`
      : mine === undefined
        ? null
        : `Bạn hái được ${mine} ${mode === 'coop' ? 'trái' : 'điểm'}`;
  if (quit[myId]) return { title: 'Đã bỏ cuộc', msg: 'Bạn đã rút khỏi trận này.', detail, type: 'lose' };
  if (mode === 'coop') {
    return won
      ? { title: 'Phá đảo!', msg: `Cả nhóm đã qua hết ${stages} ải!`, detail, type: 'win' }
      : { title: 'Kem tan hết rồi!', msg: `Cả nhóm dừng ở ải ${stage}/${stages}. Làm lại ván nữa nha!`, detail, type: 'lose' };
  }
  if (!winnerId && !winnerTeam) return { title: 'Trận hòa!', msg: 'Hai bên hái ngang nhau tới giây cuối.', detail, type: 'draw' };
  const isWin = mode === 'hunt' ? teamMap?.[myId] === winnerTeam : winnerId === myId;
  const isTeam = Object.values(teamMap || {}).filter((t) => t === winnerTeam).length > 1;
  const tie = mode === 'hunt' && scores.A === scores.B;
  if (!isWin) {
    const who = winnerName || TEAM_LABELS[winnerTeam] || 'Đối thủ';
    return { title: 'Thất bại', msg: tie ? `Hái bằng nhau, nhưng ${who} bắt được nhiều lần hơn.` : `${who} hái được nhiều trái cây hơn.`, detail, type: 'lose' };
  }
  return {
    title: isTeam ? 'Đội bạn thắng!' : 'Chiến thắng!',
    msg:
      reason !== 'win'
        ? 'Đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!'
        : tie
          ? 'Hái bằng nhau, nhưng bạn bắt được nhiều lần hơn!'
          : 'Giỏ trái cây đầy nhất thuộc về bạn!',
    detail,
    type: 'win',
  };
}

function buildMovingResult({ stats, scores, myId, reason }) {
  const { won, stage, stages, stars = [], broken = 0, goals, quit = {} } = stats || {};
  const got = stars.reduce((a, b) => a + b, 0);
  const detail = [stars.length ? `${got}/${stars.length * 3} sao` : null, scores?.[myId] ? `Bạn đưa lên xe ${scores[myId]} món` : null, won ? (broken ? `Vỡ ${broken} món` : 'Không vỡ món nào') : null, stars.length && goals !== undefined ? `${goals}/${stars.length * GOALS_PER_HOUSE} nhiệm vụ mật` : null].filter(Boolean).join(' • ') || null;
  if (quit[myId]) return { title: 'Đã nghỉ khiêng', msg: 'Bạn đã rút khỏi ván này.', detail, type: 'lose' };
  if (won) return { title: got === stars.length * 3 ? 'Dọn nhà thần tốc!' : 'Dọn xong hết rồi!', msg: stages > 1 ? `Cả nhóm đã dọn xong ${stages} căn nhà.` : 'Đồ đạc đã lên xe đầy đủ.', detail, type: 'win' };
  if (reason !== 'timeout') return { title: 'Ván đã dừng', msg: 'Không còn ai khiêng đồ.', detail, type: 'lose' };
  return { title: 'Hết giờ mất rồi!', msg: `Cả nhóm dừng ở căn ${stage}/${stages}. Làm lại ván nữa nha!`, detail, type: 'lose' };
}

function buildPoolResult({ stats, scores, teamMap, winnerName, winnerTeam, myId }) {
  const { winners = [], quit = {}, how } = stats || {};
  let detail = null;
  if (teamMap && scores) {
    // 8-ball between two players also counts by side, but nobody there is in a team
    const mine = teamMap[myId];
    if (Object.keys(teamMap).length > 2) detail = `${TEAM_LABELS.A} ${scores.A} – ${scores.B} ${TEAM_LABELS.B}`;
    else if (mine && scores.A + scores.B > 1) detail = `Số ván: bạn ${scores[mine]} – ${scores[mine === 'A' ? 'B' : 'A']}`;
  }
  if (quit[myId]) {
    return quit[myId] === 'idle'
      ? { title: 'Hết giờ!', msg: 'Bạn để hết giờ 3 lần liên tiếp nên bị xử thua.', detail, type: 'lose' }
      : { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng trận này.', detail, type: 'lose' };
  }
  if (winners.length === 0) {
    return { title: 'Trận hòa!', msg: 'Hết lượt cơ mà vẫn bằng điểm nhau.', detail, type: 'draw' };
  }
  const won = winners.includes(myId);
  const [mine, theirs] = POOL_WIN_TEXT[how] || [
    'Đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!',
    'giành chiến thắng chung cuộc.',
  ];
  return {
    title: won ? (winners.length > 1 ? 'Đội bạn thắng!' : 'Chiến thắng!') : 'Thất bại',
    msg: won ? mine : `${winnerName || TEAM_LABELS[winnerTeam] || 'Đối thủ'} ${theirs}`,
    detail,
    type: won ? 'win' : 'lose',
  };
}

/** The result as seen by the person at this device; people who only watched get a neutral text. */
export function buildResultModal({ spectating = false, ...result }) {
  const { winnerName, winnerTeam, winnerId, winner, stats } = result;
  // Everybody on one side: nobody gets a point for the session, so the card shows none
  const coop = Boolean(stats?.coop || stats?.mode === 'coop');
  const own = coop ? { ...buildOwnResult(result), coop } : buildOwnResult(result);
  if (!spectating) return own;
  // How far they got is the news, nobody has won or drawn
  if (coop) return { ...own, msg: own.msg.replace(' Làm lại ván nữa nha!', ''), type: 'info' };
  const decided = Boolean(winnerName || winnerTeam || winnerId || winner);
  return {
    title: decided ? `${winnerName || TEAM_LABELS[winnerTeam] || 'Đã có người'} thắng!` : 'Trận hòa!',
    msg: 'Trận bạn đang xem đã kết thúc.',
    detail: own.detail,
    canReviewBoard: own.canReviewBoard,
    type: decided ? 'info' : 'draw',
  };
}

/** Which of these sides is mine: null for spectators. */
function sideOf(myId, sides) {
  return Object.keys(sides).find((side) => sides[side] === myId) || null;
}

function buildOwnResult({
  gameType,
  reason,
  winnerId = null,
  winnerTeam = null,
  winnerName = '',
  winner = null,
  myId = null,
  myCaroSymbol = null,
  myOthelloColor = null,
  lastAnswer = null,
  stats = null,
  teamMap = null,
  scores = null,
}) {
  if (gameType === GAME_TYPES.CARO) {
    const canReviewBoard = true;
    const isWin = winner ? winner === myCaroSymbol : winnerId === myId;
    if (reason === 'draw') {
      return {
        title: 'Trận hòa!',
        msg: 'Bàn cờ đã kín — hai bạn ngang tài ngang sức.',
        type: 'draw',
        canReviewBoard,
      };
    }
    if (reason === 'forfeit') {
      return isWin
        ? {
            title: 'Chiến thắng!',
            msg: 'Đối thủ đã đầu hàng. Bạn thắng ván này.',
            type: 'win',
            canReviewBoard,
          }
        : {
            title: 'Đã đầu hàng',
            msg: 'Bạn đã nhận thua ván này.',
            type: 'lose',
            canReviewBoard,
          };
    }
    if (reason === 'timeout') {
      return isWin
        ? {
            title: 'Chiến thắng!',
            msg: 'Đối thủ hết giờ suy nghĩ. Bạn thắng ván này.',
            type: 'win',
            canReviewBoard,
          }
        : {
            title: 'Hết giờ!',
            msg: 'Bạn đã hết thời gian suy nghĩ cho lượt này.',
            type: 'lose',
            canReviewBoard,
          };
    }
    return isWin
      ? {
          title: 'Chiến thắng!',
          msg: 'Chuỗi 5 quân hợp lệ — bạn đã thắng.',
          type: 'win',
          canReviewBoard,
        }
      : {
          title: 'Thất bại',
          msg: 'Đối thủ đã nối đủ 5 quân trước.',
          type: 'lose',
          canReviewBoard,
        };
  }

  if (gameType === GAME_TYPES.OTHELLO) {
    const canReviewBoard = true;
    const isDraw = !winner && !winnerId;
    const isOthelloWin = winner ? winner === myOthelloColor : winnerId === myId;
    const counts = stats?.counts || null;
    const parts = [];
    if (counts) {
      parts.push(`Đen ${counts.B} – ${counts.W} Trắng`);
    }
    if (stats?.biggestFlip > 0) {
      parts.push(`Lật nhiều nhất: ${stats.biggestFlip} quân`);
    }
    if (stats?.passCount > 0) {
      parts.push(`${stats.passCount} lần mất lượt`);
    }
    if (reason === 'no_moves' && counts?.empty > 0) {
      parts.push(`Còn ${counts.empty} ô trống`);
    }
    const detail = parts.length > 0 ? parts.join(' • ') : null;

    if (isDraw) {
      const msg =
        reason === 'no_moves'
          ? 'Cả hai đều hết nước đi hợp lệ — số quân bằng nhau!'
          : 'Bàn cờ đã đầy — hai bạn ngang tài ngang sức!';
      return {
        title: 'Trận hòa!',
        msg,
        detail,
        type: 'draw',
        canReviewBoard,
      };
    }

    if (reason === 'forfeit') {
      return isOthelloWin
        ? {
            title: 'Chiến thắng!',
            msg: 'Đối thủ đã đầu hàng. Bạn thắng ván này.',
            detail,
            type: 'win',
            canReviewBoard,
          }
        : {
            title: 'Đã đầu hàng',
            msg: 'Bạn đã nhận thua ván này.',
            detail,
            type: 'lose',
            canReviewBoard,
          };
    }

    if (reason === 'timeout') {
      return isOthelloWin
        ? {
            title: 'Chiến thắng!',
            msg: 'Đối thủ hết giờ suy nghĩ. Bạn thắng ván này.',
            detail,
            type: 'win',
            canReviewBoard,
          }
        : {
            title: 'Hết giờ!',
            msg: 'Bạn đã hết thời gian suy nghĩ cho lượt này.',
            detail,
            type: 'lose',
            canReviewBoard,
          };
    }

    if (reason === 'wipeout') {
      return isOthelloWin
        ? {
            title: 'Chiến thắng áp đảo!',
            msg: 'Bạn đã lật sạch toàn bộ quân cờ của đối thủ.',
            detail,
            type: 'win',
            canReviewBoard,
          }
        : {
            title: 'Thất bại',
            msg: 'Đối thủ đã quét sạch quân của bạn trên bàn cờ.',
            detail,
            type: 'lose',
            canReviewBoard,
          };
    }

    if (reason === 'no_moves') {
      return isOthelloWin
        ? {
            title: 'Chiến thắng!',
            msg: 'Cả hai hết nước đi hợp lệ — bạn giữ nhiều quân hơn.',
            detail,
            type: 'win',
            canReviewBoard,
          }
        : {
            title: 'Thất bại',
            msg: 'Cả hai hết nước đi hợp lệ — đối thủ giữ nhiều quân hơn.',
            detail,
            type: 'lose',
            canReviewBoard,
          };
    }

    return isOthelloWin
      ? {
          title: 'Chiến thắng!',
          msg: 'Bàn cờ đã kín — bạn kiểm soát nhiều quân hơn.',
          detail,
          type: 'win',
          canReviewBoard,
        }
      : {
          title: 'Thất bại',
          msg: 'Bàn cờ đã kín — đối thủ kiểm soát nhiều quân hơn.',
          detail,
          type: 'lose',
          canReviewBoard,
        };
  }

  const isWin = winnerId === myId;
  const isDraw = winnerId === null;

  if (gameType === GAME_TYPES.SENTENCE_SCRAMBLE) {
    const msg =
      reason === 'forfeit'
        ? isWin
          ? 'Đối thủ đã đầu hàng.'
          : 'Bạn đã đầu hàng trận này.'
        : isWin
          ? 'Phản xạ cực nhanh — bạn đã về đích đầu tiên.'
          : `${winnerName || 'Đối thủ'} đã hoàn thành trước.`;
    return {
      title: isWin ? 'Chiến thắng!' : isDraw ? 'Hòa!' : 'Thất bại',
      msg,
      detail: !isWin && lastAnswer ? `Đáp án câu vừa rồi: "${lastAnswer}"` : null,
      type: isWin ? 'win' : isDraw ? 'draw' : 'lose',
    };
  }

  if (gameType === GAME_TYPES.WORD_CHAIN) {
    const detail = stats?.totalWords
      ? `Tổng cộng ${stats.totalWords} từ • Từ dài nhất: "${(stats.longestWord || '').toUpperCase()}"`
      : null;
    return {
      title: isWin ? 'Chiến thắng!' : 'Thất bại',
      msg:
        reason === 'forfeit'
          ? isWin
            ? 'Đối thủ đã đầu hàng.'
            : 'Bạn đã đầu hàng trận này.'
          : isWin
            ? 'Vốn từ đỉnh cao — bạn đã chiến thắng.'
            : `${winnerName || 'Đối thủ'} đã trụ vững đến cuối cùng.`,
      detail,
      type: isWin ? 'win' : 'lose',
    };
  }

  if (gameType === GAME_TYPES.RICOCHET_TANKS) {
    const isTeamMode = Boolean(teamMap && (winnerTeam || scores?.A !== undefined));
    const myTeam = teamMap?.[myId] || null;
    const isTankWin = isTeamMode ? Boolean(winnerTeam && winnerTeam === myTeam) : winnerId === myId;
    const isTankDraw = isTeamMode ? !winnerTeam : winnerId === null;
    const detail = isTeamMode && scores
      ? `${TEAM_LABELS.A}: ${scores.A ?? 0}  •  ${TEAM_LABELS.B}: ${scores.B ?? 0}`
      : null;

    if (stats?.quit?.[myId]) {
      return { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng trận này.', detail, type: 'lose' };
    }
    if (isTankDraw) {
      return {
        title: 'Trận hòa!',
        msg: 'Các xe tăng đã ngang tài ngang sức đến phút cuối.',
        detail,
        type: 'draw',
      };
    }

    const label = winnerName || (winnerTeam ? TEAM_LABELS[winnerTeam] : 'Đối thủ');
    const msg =
      reason !== 'win'
        ? isTankWin
          ? 'Đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!'
          : `${label} giành chiến thắng chung cuộc.`
        : isTankWin
          ? isTeamMode
            ? `${TEAM_LABELS[myTeam] || 'Đội bạn'} đã áp đảo đấu trường xe tăng!`
            : 'Kỹ năng bắn nảy đỉnh cao — bạn là người chiến thắng!'
          : `${label} đã chinh phục đấu trường Xe Tăng Nảy Đạn.`;

    return {
      title: isTankWin ? (isTeamMode ? 'Đội bạn thắng!' : 'Chiến thắng!') : 'Thất bại',
      msg,
      detail,
      type: isTankWin ? 'win' : 'lose',
    };
  }

  if (gameType === GAME_TYPES.SUMO_ARENA && stats && stats.style !== 'classic') return buildSumoResult({ stats, scores, teamMap, winnerId, winnerTeam, winnerName, reason, myId });

  if (gameType === GAME_TYPES.SUMO_ARENA) {
    if (isDraw) {
      return { title: 'Trận hòa!', msg: 'Không còn ai trụ lại trên đài băng.', type: 'draw' };
    }
    const wonMsg =
      reason === 'win'
        ? 'Không ai hất nổi bạn khỏi đài băng!'
        : 'Các đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!';
    return {
      title: isWin ? 'Vô địch!' : 'Thất bại',
      msg: isWin
        ? wonMsg
        : reason === 'win'
          ? `${winnerName || 'Đối thủ'} đã làm chủ đài băng.`
          : 'Bạn đã đầu hàng trận này.', // Without a target score the match only ends when all others gave up
      type: isWin ? 'win' : 'lose',
    };
  }

  if (gameType === GAME_TYPES.BOMB_ARENA) {
    if (isDraw) {
      return { title: 'Trận hòa!', msg: 'Không còn ai sống sót sau vụ nổ.', type: 'draw' };
    }
    const wonMsg =
      reason === 'win'
        ? 'Bạn là vua đặt bom của phòng này!'
        : 'Các đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!';
    return {
      title: isWin ? 'Vô địch!' : 'Thất bại',
      msg: isWin
        ? wonMsg
        : reason === 'win'
          ? `${winnerName || 'Đối thủ'} đã cho nổ tung cả sân.`
          : 'Bạn đã đầu hàng trận này.', // Without a target score the match only ends when all others gave up
      type: isWin ? 'win' : 'lose',
    };
  }

  if (gameType === GAME_TYPES.HEAD_SOCCER) {
    const detail = scores ? `${TEAM_LABELS.A} ${scores.A} – ${scores.B} ${TEAM_LABELS.B}` : null;
    const myTeam = teamMap?.[myId];
    if (stats?.quit?.[myId]) {
      return { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng trận này.', detail, type: 'lose' };
    }
    if (!winnerTeam) {
      return { title: 'Trận hòa!', msg: 'Đá hết cả hiệp phụ vẫn ngang tài ngang sức.', detail, type: 'draw' };
    }
    const won = winnerTeam === myTeam;
    const isTeam = Object.values(teamMap || {}).filter((t) => t === winnerTeam).length > 1;
    return {
      title: won ? (isTeam ? 'Đội bạn thắng!' : 'Chiến thắng!') : 'Thất bại',
      msg: won
        ? reason === 'win'
          ? 'Tiếng còi mãn cuộc vang lên — chiến thắng xứng đáng!'
          : 'Đối thủ đã bỏ cuộc — chiến thắng thuộc về bạn!'
        : `${winnerName || TEAM_LABELS[winnerTeam]} đã thắng trận bóng này.`,
      detail,
      type: won ? 'win' : 'lose',
    };
  }

  if (gameType === GAME_TYPES.LANTERN_RUN) return buildTunnelResult({ winnerId, winnerTeam, winnerName, teamMap, scores, stats, reason, myId });
  if (gameType === GAME_TYPES.TRAP_ALLEY) return buildAlleyResult({ winnerId, winnerName, scores, stats, reason, myId });
  if (gameType === GAME_TYPES.PUPPET_ARCHERS) return buildArchersResult({ winnerId, winnerTeam, winnerName, scores, teamMap, stats, reason, myId });

  if (gameType === GAME_TYPES.POOL) {
    return buildPoolResult({ stats, scores, teamMap, winnerName, winnerTeam, myId });
  }

  if (gameType === GAME_TYPES.ICE_CREAM) {
    return buildIceResult({ stats, scores, teamMap, winnerId, winnerTeam, winnerName, reason, myId });
  }
  if (gameType === GAME_TYPES.MOVING_HOUSE) return buildMovingResult({ stats, scores, myId, reason });
  if (gameType === GAME_TYPES.LUDO) return buildLudoResult({ stats, winnerName, winnerTeam, myId });
  if (gameType === GAME_TYPES.JUNGLE) return buildJungleResult({ winnerId, winnerName, reason, stats, myId });
  if (gameType === GAME_TYPES.WALL_CHESS) return buildWallResult({ stats, winnerName, winnerTeam, myId });
  if (gameType === GAME_TYPES.UNO) return buildUnoResult({ stats, scores, teamMap, winnerName, winnerTeam, myId });

  return {
    title: isWin ? 'Chiến thắng!' : isDraw ? 'Hòa!' : 'Thất bại',
    msg:
      reason === 'forfeit'
        ? isWin
          ? 'Đối thủ đã đầu hàng.'
          : 'Bạn đã đầu hàng trận này.'
        : isWin
          ? 'Chúc mừng! Bạn đã đạt mục tiêu điểm trước.'
          : `${winnerName || 'Đối thủ'} đã giành chiến thắng chung cuộc.`,
    type: isWin ? 'win' : isDraw ? 'draw' : 'lose',
  };
}

/** Who is in the room; every message about members carries all of this. */
function membersFrom(state, p, myId) {
  const players = p.players || state.players;
  return {
    hostId: p.hostId ?? null,
    players,
    spectators: p.spectators || {},
    teams: p.teams || {},
    locked: Boolean(p.locked),
    voice: p.voice || {},
    sides: p.sides || null,
    wishes: p.wishes || {},
    roomRole: players[myId]?.role || null,
  };
}

/** The "lost connection" bars of those who still have a seat. */
const stillSeated = (away, players) => Object.fromEntries(Object.entries(away).filter(([id]) => players[id]));

/** Server clocks and mine differ, so only the remaining time travels. */
const choiceFrom = (c) => (c ? { votes: c.votes || {}, endsAt: Date.now() + c.msLeft, totalMs: c.totalMs } : null);

function resetPerMatchSlices(state) {
  return {
    ...state,
    timerInfo: null,
    modal: null,
    reviewingBoard: false,
    choice: null,
    caro: initialCaroState(),
    othello: initialOthelloState(),
    ss: initialSsState(),
    wc: initialWcState(),
    ewb: initialEwbState(),
    tank: initialTankState(),
    sumo: initialSumoState(),
    bomb: initialBombState(),
    soccer: initialSoccerState(),
    ice: { ...initialIceState(), syncToken: state.ice.syncToken + 1 },
    archers: initialArchersState(),
    tunnel: initialTunnelState(),
    alley: freshAlley(state.alley),
    moving: { ...initialMovingState(), syncToken: state.moving.syncToken + 1 },
    pool: initialPoolState(),
    uno: freshPackets(state.uno),
    ludo: freshPackets(state.ludo),
    jungle: freshPackets(state.jungle),
    walls: freshPackets(state.walls),
  };
}

/** A room without a code. The page asks for a real one as soon as the server answers. */
function localRoom(state, { me, renewed = false }) {
  return {
    ...resetPerMatchSlices(state),
    screen: 'waiting',
    roomId: '',
    roomRole: 'host',
    hostId: me.id,
    players: { [me.id]: me },
    spectators: {},
    teams: {},
    voice: {},
    sides: null,
    wishes: {},
    locked: false,
    rulesGameType: null,
    readyStatus: {},
    reconnectingPlayers: {},
    chatMsgs: [],
    pendingAction: null,
    joinError: '',
    renewed: renewed || state.renewed,
    notice: 'Chưa nối được máy chủ nên phòng chưa có mã mời. Bạn vẫn chơi một mình được, có mạng là phòng tự có mã.',
  };
}

export function gameReducer(state, action) {
  switch (action.type) {
    case 'CONN_STATUS':
      return { ...state, connStatus: action.status };

    case 'SET_PENDING':
      return { ...state, pendingAction: action.pending, joinError: '' };

    case 'SET_JOIN_ERROR':
      // No server, no code: the room then exists on this device only, which is enough to play alone
      if (state.pendingAction === 'create') return localRoom(state, action);
      return { ...state, joinError: action.error || '', pendingAction: null };

    case 'LOCAL_ROOM':
      return localRoom(state, action);

    // A room on this device only: no server passes my new name on
    case 'ME_CHANGED': {
      const { id, name, avatar } = action.me;
      if (state.roomId || !state.players[id]) return state;
      return { ...state, players: { ...state.players, [id]: { ...state.players[id], name, avatar } } };
    }

    case 'ROOM_CREATED':
      return {
        ...resetPerMatchSlices(state),
        screen: 'waiting',
        roomId: action.payload.roomId,
        roomRole: 'host',
        settings: action.payload.settings || state.settings,
        pendingAction: null,
        joinError: '',
        chatMsgs: [],
        hostId: action.myId,
        players: action.payload.players || {},
        spectators: {},
        teams: {},
        voice: {},
        sides: null,
        wishes: {},
        locked: false,
        notice: state.renewed ? 'Phòng cũ đã đóng vì mất kết nối lâu. Đây là mã mới, gửi lại link cho bạn nha.' : '',
        renewed: false,
      };

    case 'ROOM_READY':
    case 'RETURNED_TO_LOBBY': {
      const { roomId, settings, alone, notice } = action.payload;
      const members = membersFrom(state, action.payload, action.myId);
      return {
        ...resetPerMatchSlices(state),
        ...members,
        screen: alone ? 'waiting' : 'lobby',
        notice: alone ? notice || '' : '',
        roomId: roomId || state.roomId,
        settings: settings || state.settings,
        rulesGameType: null,
        readyStatus: {},
        showCountdown: false,
        countdownInfo: null,
        pendingAction: null,
        joinError: '',
        reconnectingPlayers: stillSeated(state.reconnectingPlayers, members.players),
        chatMsgs: action.type === 'ROOM_READY' ? [] : state.chatMsgs,
      };
    }

    case 'ROOM_MEMBERS': {
      const members = membersFrom(state, action.payload, action.myId);
      return {
        ...state,
        ...members,
        // Nobody waits for a seat that is gone, e.g. the old tab of somebody who came back in a new one
        reconnectingPlayers: stillSeated(state.reconnectingPlayers, members.players),
      };
    }

    case 'CHOICE_UPDATE':
      return { ...state, choice: choiceFrom(action.payload) };

    case 'PLAYER_LEFT': {
      const { clientId } = action.payload || {};
      const nextReconnecting = { ...state.reconnectingPlayers };
      if (clientId) delete nextReconnecting[clientId];
      const nextReady = { ...state.readyStatus };
      if (clientId) delete nextReady[clientId];
      return {
        ...state,
        ...membersFrom(state, action.payload || {}, action.myId),
        readyStatus: nextReady,
        reconnectingPlayers: nextReconnecting,
      };
    }

    case 'SETTINGS_UPDATED':
      return {
        ...state,
        settings: {
          ...state.settings,
          [action.payload.gameType]: action.payload.settings,
        },
      };

    case 'GAME_SELECTED':
      return {
        ...state,
        screen: 'rules_ready',
        rulesGameType: action.payload.gameType,
        readyStatus: action.payload.readyStatus || {},
        settings: action.payload.settings
          ? { ...state.settings, [action.payload.gameType]: action.payload.settings }
          : state.settings,
        modal: null,
        reviewingBoard: false,
        choice: null,
        showCountdown: false,
        countdownInfo: null,
      };

    case 'READY_UPDATE':
      return { ...state, readyStatus: action.payload.readyStatus || {} };

    case 'COUNTDOWN_START':
      return {
        ...state,
        modal: null,
        reviewingBoard: false,
        choice: null,
        showCountdown: true,
        countdownInfo: {
          gameType: action.gameType,
          durationMs: action.durationMs || 2400,
          isRematch: Boolean(action.isRematch),
          startedAt: Date.now(),
        },
      };

    case 'COUNTDOWN_END':
      return { ...state, showCountdown: false, countdownInfo: null };

    case 'GAME_STARTED': {
      const p = action.payload;
      const base = {
        ...resetPerMatchSlices(state),
        rulesGameType: null,
        readyStatus: {},
        showCountdown: false,
        countdownInfo: null,
      };
      if (p.gameType === GAME_TYPES.CARO) {
        return {
          ...base,
          screen: GAME_TYPES.CARO,
          caro: {
            ...initialCaroState(),
            turn: p.turn || 'X',
            symbol: sideOf(action.myId, { X: p.xPlayerId, O: p.oPlayerId }),
            xPlayerId: p.xPlayerId,
            oPlayerId: p.oPlayerId,
            turnDuration: p.turnDuration ?? state.settings.caro.turnMs,
          },
        };
      }
      if (p.gameType === GAME_TYPES.OTHELLO) {
        const size = p.size === 6 ? 6 : 8;
        const othelloSettings = p.settings || state.settings.othello || { ...DEFAULT_SETTINGS.othello };
        return {
          ...base,
          screen: GAME_TYPES.OTHELLO,
          othello: {
            ...initialOthelloState(),
            size,
            board: p.board || createInitialOthelloBoard(size),
            turn: p.turn || 'B',
            myColor: sideOf(action.myId, { B: p.blackPlayerId, W: p.whitePlayerId }),
            blackPlayerId: p.blackPlayerId,
            whitePlayerId: p.whitePlayerId,
            counts: p.counts || { B: 2, W: 2, empty: size * size - 4 },
            turnDuration: p.turnDuration ?? othelloSettings.turnMs ?? DEFAULT_SETTINGS.othello.turnMs,
            settings: othelloSettings,
          },
        };
      }
      if (p.gameType === GAME_TYPES.SENTENCE_SCRAMBLE) {
        return {
          ...base,
          screen: GAME_TYPES.SENTENCE_SCRAMBLE,
          ss: {
            ...initialSsState(),
            totalRounds: p.targetScore || state.settings.sentence_scramble.targetScore,
          },
        };
      }
      if (p.gameType === GAME_TYPES.WORD_CHAIN) {
        return {
          ...base,
          screen: GAME_TYPES.WORD_CHAIN,
          wc: {
            ...initialWcState(),
            maxHp: p.maxHp || state.settings.word_chain.maxHp,
            turnDuration: p.turnDuration ?? state.settings.word_chain.turnMs,
          },
        };
      }
      if (p.gameType === GAME_TYPES.ENGLISH_WORD_BUILDER) {
        return {
          ...base,
          screen: GAME_TYPES.ENGLISH_WORD_BUILDER,
          ewb: {
            ...initialEwbState(),
            targetScore: p.targetScore || state.settings.english_word_builder.targetScore,
            minLength: p.settings?.minLength ?? state.settings.english_word_builder.minLength,
            syncToken: state.ewb.syncToken + 1,
          },
        };
      }
      if (p.gameType === GAME_TYPES.RICOCHET_TANKS) {
        return {
          ...base,
          screen: GAME_TYPES.RICOCHET_TANKS,
          tank: {
            ...initialTankState(),
            targetScore: p.targetScore || state.settings.ricochet_tanks.targetScore,
            teamMap: p.teamMap || null,
            scores: p.scores || {},
          },
        };
      }
      if (p.gameType === GAME_TYPES.SUMO_ARENA) {
        return {
          ...base,
          screen: GAME_TYPES.SUMO_ARENA,
          sumo: {
            ...initialSumoState(),
            targetScore: p.targetScore ?? state.settings.sumo_arena.targetScore, // 0: a fixed number of rounds
            scores: p.scores || {},
          },
        };
      }
      if (p.gameType === GAME_TYPES.BOMB_ARENA) {
        return {
          ...base,
          screen: GAME_TYPES.BOMB_ARENA,
          bomb: {
            ...initialBombState(),
            targetScore: p.targetScore || state.settings.bomb_arena.targetScore,
            scores: p.scores || {},
          },
        };
      }
      if (p.gameType === GAME_TYPES.LANTERN_RUN) {
        return { ...base, screen: GAME_TYPES.LANTERN_RUN, tunnel: { ...initialTunnelState(), rounds: p.targetScore, syncToken: state.tunnel.syncToken + 1 } };
      }
      if (p.gameType === GAME_TYPES.TRAP_ALLEY) return { ...base, screen: GAME_TYPES.TRAP_ALLEY, alley: freshAlley(state.alley) };
      if (p.gameType === GAME_TYPES.PUPPET_ARCHERS) {
        return { ...base, screen: GAME_TYPES.PUPPET_ARCHERS, archers: { ...initialArchersState(), targetScore: p.targetScore, syncToken: state.archers.syncToken + 1 } };
      }
      if (p.gameType === GAME_TYPES.HEAD_SOCCER) {
        return {
          ...base,
          screen: GAME_TYPES.HEAD_SOCCER,
          soccer: { ...initialSoccerState(), targetScore: p.targetScore, syncToken: state.soccer.syncToken + 1 },
        };
      }
      if (p.gameType === GAME_TYPES.ICE_CREAM) return { ...base, screen: GAME_TYPES.ICE_CREAM };
      if (p.gameType === GAME_TYPES.MOVING_HOUSE) return { ...base, screen: GAME_TYPES.MOVING_HOUSE };
      if (p.gameType === GAME_TYPES.POOL) {
        return { ...base, screen: GAME_TYPES.POOL, pool: { packet: null, syncToken: state.pool.syncToken + 1 } };
      }
      if (p.gameType === GAME_TYPES.LUDO) return { ...base, screen: GAME_TYPES.LUDO, ludo: freshPackets(state.ludo) };
      if (p.gameType === GAME_TYPES.JUNGLE) return { ...base, screen: GAME_TYPES.JUNGLE, jungle: freshPackets(state.jungle) };
      if (p.gameType === GAME_TYPES.WALL_CHESS) return { ...base, screen: GAME_TYPES.WALL_CHESS, walls: freshPackets(state.walls) };
      if (p.gameType === GAME_TYPES.UNO) return { ...base, screen: GAME_TYPES.UNO, uno: freshPackets(state.uno) };
      return base;
    }

    case 'ROOM_STATE_SYNC': {
      const snap = action.payload;
      const restoredReconnecting = {};
      for (const [pid, info] of Object.entries(snap.reconnectingPlayers || {})) {
        restoredReconnecting[pid] = {
          clientId: pid,
          playerName: info.playerName,
          deadline: Date.now() + (info.timeoutMs || 25_000),
        };
      }
      let next = {
        ...state,
        connStatus: 'connected',
        roomId: snap.roomId,
        ...membersFrom(state, snap, action.myId),
        choice: choiceFrom(snap.choice),
        notice: '',
        chatMsgs: snap.joined ? [] : state.chatMsgs,
        settings: snap.settings || state.settings,
        readyStatus: snap.readyStatus || {},
        timerInfo: snap.turnTimer || null,
        pendingAction: null,
        joinError: '',
        reconnectingPlayers: restoredReconnecting,
        // Anything below may have changed while this page was offline
        showCountdown: false,
        countdownInfo: null,
        modal: null,
        reviewingBoard: false,
      };

      if (snap.status === 'waiting') {
        next.screen = 'waiting';
      } else if (snap.status === 'lobby') {
        next.screen = 'lobby';
        next.rulesGameType = null;
      } else if (snap.status === 'rules_ready' || snap.status === 'countdown') {
        next.screen = 'rules_ready';
        next.rulesGameType = snap.selectedGame;
      } else if ((snap.status === 'playing' || snap.status === 'finished') && snap.selectedGame) {
        next.screen = snap.selectedGame;
        const gs = snap.gameSnapshot;
        if (gs && snap.selectedGame === GAME_TYPES.CARO) {
          next.caro = {
            ...initialCaroState(),
            board: gs.board,
            turn: gs.turn,
            symbol: sideOf(action.myId, { X: gs.xPlayerId, O: gs.oPlayerId }),
            xPlayerId: gs.xPlayerId,
            oPlayerId: gs.oPlayerId,
            lastMove: gs.lastMove,
            winningLine: gs.winningLine,
            gameEnded: snap.status === 'finished',
            turnDuration: gs.turnDuration,
          };
        } else if (gs && snap.selectedGame === GAME_TYPES.OTHELLO) {
          const size = gs.size === 6 ? 6 : 8;
          next.othello = {
            ...initialOthelloState(),
            size,
            board: gs.board || createInitialOthelloBoard(size),
            turn: gs.turn,
            myColor: sideOf(action.myId, { B: gs.blackPlayerId, W: gs.whitePlayerId }),
            blackPlayerId: gs.blackPlayerId,
            whitePlayerId: gs.whitePlayerId,
            counts: gs.counts || { B: 2, W: 2, empty: size * size - 4 },
            lastMove: gs.lastMove || null,
            lastFlips: gs.lastFlips || [],
            moveCount: gs.moveCount || 0,
            passNotice: null,
            gameEnded: snap.status === 'finished',
            turnDuration: gs.turnDuration ?? DEFAULT_SETTINGS.othello.turnMs,
            settings: gs.settings || snap.settings?.othello || { ...DEFAULT_SETTINGS.othello },
          };
        } else if (gs && snap.selectedGame === GAME_TYPES.SENTENCE_SCRAMBLE) {
          next.ss = {
            ...initialSsState(),
            round: gs.round,
            totalRounds: gs.totalRounds,
            words: gs.words,
            scores: gs.scores,
          };
        } else if (gs && snap.selectedGame === GAME_TYPES.WORD_CHAIN) {
          next.wc = {
            ...initialWcState(),
            activePlayerId: gs.activePlayerId,
            currentWord: gs.currentWord,
            requiredLetter: gs.requiredLetter,
            hp: gs.hp,
            maxHp: gs.maxHp,
            wordList: gs.wordList,
            wordHistory: gs.wordHistory || [],
            turnDuration: gs.turnDuration,
            syncToken: state.wc.syncToken + 1,
          };
        } else if (gs && snap.selectedGame === GAME_TYPES.ENGLISH_WORD_BUILDER) {
          next.ewb = {
            ...initialEwbState(),
            round: gs.round,
            targetScore: gs.targetScore,
            phase: gs.phase,
            firstLetterPlayerId: gs.firstLetterPlayerId,
            lastLetterPlayerId: gs.lastLetterPlayerId,
            firstLetter: gs.firstLetter,
            lastLetter: gs.lastLetter,
            lettersSubmitted: gs.lettersSubmitted || {},
            myLetter: gs.myLetter || '',
            scores: gs.scores || {},
            minLength: gs.minLength ?? 3,
            skipState: gs.skipState || null,
            syncToken: state.ewb.syncToken + 1,
          };
        } else if (gs && snap.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
          next.tank = {
            ...initialTankState(),
            round: gs.round || 1,
            targetScore: gs.targetScore || 3,
            teamMap: gs.teamMap || null,
            scores: gs.scores || {},
            eliminated: gs.eliminated || {},
            phase: gs.phase || 'fighting',
            maze: gs.maze || null,
            initialTanks: gs.tanks || {},
            initialBullets: gs.bullets || [],
            initialCrates: gs.crates || [],
            zoneRadius: gs.zoneRadius ?? TANK_CONFIG.ZONE_START_RADIUS,
            roundStartedAt: gs.roundStartedAt || Date.now(),
            syncToken: Date.now(),
          };
        } else if (gs && snap.selectedGame === GAME_TYPES.SUMO_ARENA) {
          next.sumo = sumoRoundFromPayload(state.sumo, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.BOMB_ARENA) {
          next.bomb = bombRoundFromPayload(state.bomb, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.HEAD_SOCCER) {
          next.soccer = soccerFromPayload(state.soccer, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.ICE_CREAM) {
          next.ice = iceFromPayload(state.ice, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.MOVING_HOUSE) {
          next.moving = movingFromPayload(state.moving, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.PUPPET_ARCHERS) {
          next.archers = archersFromPayload(state.archers, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.LANTERN_RUN) {
          next.tunnel = tunnelFromPayload(state.tunnel, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.TRAP_ALLEY) {
          next.alley = alleyFromPayload(state.alley, gs, true);
        } else if (gs && snap.selectedGame === GAME_TYPES.POOL) {
          next.pool = { packet: gs, syncToken: state.pool.syncToken + 1 };
        } else if (gs && snap.selectedGame === GAME_TYPES.UNO) {
          next.uno = freshPackets(state.uno, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.LUDO) {
          next.ludo = freshPackets(state.ludo, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.JUNGLE) {
          next.jungle = freshPackets(state.jungle, gs);
        } else if (gs && snap.selectedGame === GAME_TYPES.WALL_CHESS) {
          next.walls = freshPackets(state.walls, gs);
        }

        if (snap.status === 'finished' && snap.finishedInfo) {
          const fi = snap.finishedInfo;
          next.modal = buildResultModal({
            gameType: snap.selectedGame,
            reason: fi.reason,
            winnerId: fi.winnerId,
            winnerTeam: fi.winnerTeam,
            winnerName: fi.winnerName,
            winner: fi.winner,
            myId: action.myId,
            myCaroSymbol: next.caro.symbol,
            myOthelloColor: next.othello.myColor,
            spectating: !snap.players?.[action.myId],
            stats: fi.stats || null,
            teamMap: fi.teamMap,
            scores: fi.scores,
          });
        }
      }
      return next;
    }

    // ── Caro ───────────────────────────────────────────────────
    case 'MOVE_MADE': {
      const { r, c, role } = action.payload;
      const nextBoard = state.caro.board.map((row) => [...row]);
      nextBoard[r][c] = role;
      return {
        ...state,
        caro: { ...state.caro, board: nextBoard, lastMove: { r, c } },
      };
    }

    case 'TURN_UPDATE':
      return { ...state, caro: { ...state.caro, turn: action.turn } };

    case 'TURN_TIMER':
      return { ...state, timerInfo: action.payload };

    case 'CARO_OVER_MARK':
      return {
        ...state,
        timerInfo: null,
        players: action.payload.players || state.players,
        caro: {
          ...state.caro,
          winningLine: action.payload.winningLine || null,
          gameEnded: true,
        },
      };

    // ── Othello ────────────────────────────────────────────────
    case 'OTHELLO_MOVE_MADE': {
      const { r, c, color, flips = [], counts, nextTurn, moveCount, passed } = action.payload || {};
      const nextBoard = state.othello.board.map((row) => [...row]);
      if (
        Number.isInteger(r) &&
        Number.isInteger(c) &&
        r >= 0 &&
        r < nextBoard.length &&
        c >= 0 &&
        c < nextBoard[r].length
      ) {
        nextBoard[r][c] = color;
      }
      for (let i = 0; i < flips.length; i++) {
        const f = flips[i];
        if (nextBoard[f.r] && f.c >= 0 && f.c < nextBoard[f.r].length) {
          nextBoard[f.r][f.c] = color;
        }
      }
      return {
        ...state,
        othello: {
          ...state.othello,
          board: nextBoard,
          counts: counts || state.othello.counts,
          turn: nextTurn,
          lastMove: { r, c },
          lastFlips: flips,
          moveCount: moveCount ?? state.othello.moveCount + 1,
          passNotice: passed ? { id: Date.now() + Math.random(), ...passed } : null,
        },
      };
    }

    case 'OTHELLO_CLEAR_PASS':
      return {
        ...state,
        othello: {
          ...state.othello,
          passNotice: null,
        },
      };

    case 'OTHELLO_OVER_MARK':
      return {
        ...state,
        timerInfo: null,
        players: action.payload?.players || state.players,
        othello: {
          ...state.othello,
          turn: null,
          counts: action.payload?.counts || state.othello.counts,
          passNotice: null,
          gameEnded: true,
        },
      };

    // ── Sentence Scramble ──────────────────────────────────────
    case 'SS_ROUND_STARTED':
      return {
        ...state,
        ss: {
          ...state.ss,
          round: action.payload.round,
          totalRounds: action.payload.totalRounds || state.ss.totalRounds,
          words: action.payload.words || [],
          submitResult: null,
        },
      };

    case 'SS_SCORE_UPDATE':
      return {
        ...state,
        ss: { ...state.ss, scores: action.payload.scores || state.ss.scores },
      };

    case 'SS_SUBMIT_RESULT': {
      const p = action.payload;
      return {
        ...state,
        ss: {
          ...state.ss,
          submitResult: { id: Date.now() + Math.random(), correct: p.correct, reason: p.reason },
          lastSolvedAnswer: p.correct ? p.solvedAnswer || null : state.ss.lastSolvedAnswer,
          round: p.correct && p.round ? p.round : state.ss.round,
          totalRounds: p.totalRounds || state.ss.totalRounds,
          words: p.correct && Array.isArray(p.words) ? p.words : state.ss.words,
        },
      };
    }

    case 'SS_SKIP_RESULT': {
      const p = action.payload || {};
      return {
        ...state,
        ss: {
          ...state.ss,
          round: p.round || state.ss.round + 1,
          totalRounds: p.totalRounds || state.ss.totalRounds,
          words: Array.isArray(p.words) ? p.words : state.ss.words,
          submitResult: null,
          skipResult: { id: Date.now() + Math.random(), skippedAnswer: p.skippedAnswer || '' },
        },
      };
    }

    case 'SS_CLEAR_FEEDBACK':
      return { ...state, ss: { ...state.ss, submitResult: null } };

    // ── Word Chain ─────────────────────────────────────────────
    case 'WC_ROUND_STARTED':
      return {
        ...state,
        wc: {
          ...state.wc,
          activePlayerId: action.payload.activePlayerId,
          currentWord: action.payload.currentWord,
          requiredLetter: action.payload.requiredLetter,
          hp: action.payload.hp || state.wc.hp,
          maxHp: action.payload.maxHp || state.wc.maxHp,
          wordList: action.payload.wordList || [],
          wordHistory: action.payload.wordHistory || [],
          turnDuration: action.payload.turnDuration ?? state.wc.turnDuration,
          submitResult: null,
        },
      };

    case 'WC_HP_UPDATE':
      return {
        ...state,
        wc: {
          ...state.wc,
          hp: action.payload.hp,
          damagedEvent: {
            id: Date.now() + Math.random(),
            playerId: action.payload.damagedPlayerId,
            reason: action.payload.reason,
          },
        },
      };

    case 'WC_VALIDATION':
      return {
        ...state,
        wc: {
          ...state.wc,
          submitResult: {
            id: Date.now() + Math.random(),
            correct: action.payload.correct,
            reason: action.payload.reason,
          },
        },
      };

    // ── English Word Builder ───────────────────────────────────
    case 'EWB_ROUND_STARTED':
      return {
        ...state,
        ewb: {
          ...state.ewb,
          round: action.payload.round,
          targetScore: action.payload.targetScore || state.ewb.targetScore,
          phase: 'setting',
          firstLetterPlayerId: action.payload.firstLetterPlayerId,
          lastLetterPlayerId: action.payload.lastLetterPlayerId,
          firstLetter: '',
          lastLetter: '',
          lettersSubmitted: {},
          myLetter: '',
          scores: action.payload.scores || state.ewb.scores,
          minLength: action.payload.minLength ?? state.ewb.minLength,
          submitResult: null,
          skipState: null,
          roundEndResult: null,
        },
      };

    case 'EWB_LETTER_SUBMITTED':
      return {
        ...state,
        ewb: {
          ...state.ewb,
          lettersSubmitted: {
            ...state.ewb.lettersSubmitted,
            [action.payload.playerId]: true,
          },
        },
      };

    case 'EWB_SOLVING_START':
      return {
        ...state,
        timerInfo: null,
        ewb: {
          ...state.ewb,
          phase: 'solving',
          firstLetter: action.payload.firstLetter,
          lastLetter: action.payload.lastLetter,
          minLength: action.payload.minLength ?? state.ewb.minLength,
          submitResult: null,
        },
      };

    case 'EWB_WORD_RESULT':
      return {
        ...state,
        ewb: {
          ...state.ewb,
          submitResult: {
            id: Date.now() + Math.random(),
            correct: action.payload.correct,
            reason: action.payload.reason,
          },
        },
      };

    case 'EWB_SKIP_UPDATE':
      return {
        ...state,
        ewb: { ...state.ewb, skipState: action.payload },
      };

    case 'EWB_ROUND_END':
      return {
        ...state,
        ewb: {
          ...state.ewb,
          phase: 'round_end',
          scores: action.payload.scores || state.ewb.scores,
          firstLetter: action.payload.firstLetter || state.ewb.firstLetter,
          lastLetter: action.payload.lastLetter || state.ewb.lastLetter,
          skipState: null,
          roundEndResult: {
            winnerId: action.payload.winnerId,
            reason: action.payload.reason,
            correctWord: action.payload.correctWord,
            exampleWord: action.payload.exampleWord,
          },
        },
      };

    // ── Ricochet Tanks (Low-frequency lifecycle only; 20Hz state lives in Canvas ref) ──
    case 'TANK_ROUND_STARTED': {
      const p = action.payload || {};
      return {
        ...state,
        tank: {
          ...state.tank,
          round: p.round ?? state.tank.round,
          targetScore: p.targetScore ?? state.tank.targetScore,
          teamMap: p.teamMap ?? state.tank.teamMap,
          scores: p.scores || state.tank.scores,
          eliminated: p.eliminated || state.tank.eliminated,
          phase: 'fighting',
          maze: p.maze || state.tank.maze,
          initialTanks: p.tanks || {},
          initialBullets: [],
          initialCrates: p.crates || [],
          zoneRadius: p.zoneRadius ?? TANK_CONFIG.ZONE_START_RADIUS,
          roundStartedAt: p.roundStartedAt || Date.now(),
          roundEndInfo: null,
          syncToken: Date.now() + Math.random(),
        },
      };
    }

    case 'TANK_ROUND_END': {
      const p = action.payload || {};
      return {
        ...state,
        tank: {
          ...state.tank,
          phase: 'round_end',
          scores: p.scores || state.tank.scores,
          roundEndInfo: {
            round: p.round,
            winnerId: p.winnerId ?? null,
            winnerTeam: p.winnerTeam ?? null,
            winnerName: p.winnerName || '',
            reason: p.reason || 'round_win',
          },
        },
      };
    }

    case 'TANK_OVER_MARK':
      return {
        ...state,
        timerInfo: null,
        players: action.payload.players || state.players,
        tank: {
          ...state.tank,
          phase: 'game_over',
          scores: action.payload.scores || state.tank.scores,
        },
      };

    // ── Sumo Arena (30Hz state goes straight to the 3D screen, not through React) ──
    case 'SUMO_ROUND_STARTED':
      return { ...state, sumo: sumoRoundFromPayload(state.sumo, action.payload || {}) };

    case 'SUMO_ROUND_END': {
      const p = action.payload || {};
      return {
        ...state,
        sumo: {
          ...state.sumo,
          phase: 'round_end',
          scores: p.scores || state.sumo.scores,
          kos: p.kos || state.sumo.kos,
          roundEndInfo: { round: p.round, winnerId: p.winnerId ?? null, winnerTeam: p.winnerTeam ?? null, winnerName: p.winnerName || '', gains: p.gains || null },
        },
      };
    }

    case 'SUMO_OVER_MARK':
      return {
        ...state,
        players: action.payload.players || state.players,
        sumo: {
          ...state.sumo,
          phase: 'game_over',
          scores: action.payload.scores || state.sumo.scores,
        },
      };

    // ── Bomb Arena (30Hz state goes straight to the canvas, not through React) ──
    case 'BOMB_ROUND_STARTED':
      return { ...state, bomb: bombRoundFromPayload(state.bomb, action.payload || {}) };

    case 'BOMB_ROUND_END': {
      const p = action.payload || {};
      return {
        ...state,
        bomb: {
          ...state.bomb,
          phase: 'round_end',
          scores: p.scores || state.bomb.scores,
          roundEndInfo: { round: p.round, winnerId: p.winnerId ?? null, winnerName: p.winnerName || '' },
        },
      };
    }

    case 'BOMB_OVER_MARK':
      return {
        ...state,
        players: action.payload.players || state.players,
        bomb: {
          ...state.bomb,
          phase: 'game_over',
          scores: action.payload.scores || state.bomb.scores,
        },
      };

    // ── Lantern Run (30Hz state goes straight to the 3D scene) ──
    case 'TUNNEL_RACE':
      return { ...state, tunnel: tunnelFromPayload(state.tunnel, action.payload || {}) };

    case 'TUNNEL_RACE_END': {
      const { standing, scores, teamScores = null, round, rounds } = action.payload;
      return { ...state, tunnel: { ...state.tunnel, standing, scores, teamScores, round, rounds } };
    }

    case 'TUNNEL_QUIT':
      return { ...state, tunnel: { ...state.tunnel, quit: action.payload?.quit || {} } };

    case 'TUNNEL_OVER_MARK':
      return { ...state, players: action.payload.players || state.players, tunnel: { ...state.tunnel, scores: action.payload.scores || state.tunnel.scores, phase: 'game_over' } };

    // ── Trap Alley (30Hz state goes straight to the canvas) ─────
    case 'ALLEY_VIEW':
      return { ...state, alley: alleyFromPayload(state.alley, action.payload || {}) };

    case 'ALLEY_OVER_MARK':
      return { ...state, players: action.payload.players || state.players, alley: { ...state.alley, phase: 'game_over' } };

    // ── Puppet Archers (30Hz state goes straight to the canvas) ──
    case 'ARCHER_MATCH':
      return { ...state, archers: archersFromPayload(state.archers, action.payload || {}) };

    case 'ARCHER_QUIT':
      return { ...state, archers: { ...state.archers, quit: action.payload?.quit || {} } };

    case 'ARCHER_OVER_MARK':
      return { ...state, players: action.payload.players || state.players, archers: { ...state.archers, phase: 'game_over' } };

    // ── Head Soccer (30Hz state goes straight to the canvas, not through React) ──
    case 'SOCCER_MATCH':
      return { ...state, soccer: soccerFromPayload(state.soccer, action.payload || {}) };

    case 'SOCCER_GOAL': {
      const p = action.payload || {};
      return {
        ...state,
        soccer: {
          ...state.soccer,
          scores: p.scores || state.soccer.scores,
          goals: p.goals || state.soccer.goals,
          lastGoal: { team: p.team, by: p.by, own: p.own, assist: p.assist, id: p.tick },
        },
      };
    }

    case 'SOCCER_QUIT':
      return { ...state, soccer: { ...state.soccer, quit: action.payload?.quit || {} } };

    case 'SOCCER_OVER_MARK':
      return {
        ...state,
        players: action.payload.players || state.players,
        soccer: {
          ...state.soccer,
          phase: 'game_over',
          winnerTeam: action.payload.winnerTeam,
          scores: action.payload.scores || state.soccer.scores,
        },
      };

    // ── Ice Cream (30Hz state goes straight to the canvas, not through React) ──
    case 'ICE_STAGE':
      return { ...state, ice: iceFromPayload(state.ice, action.payload || {}) };

    case 'ICE_STAGE_END': {
      const p = action.payload || {};
      return {
        ...state,
        ice: {
          ...state.ice,
          phase: 'stage_end',
          scores: p.scores || state.ice.scores,
          hearts: p.hearts ?? state.ice.hearts,
          stageEnd: { result: p.result, points: p.points, catches: p.catches, team: p.team },
        },
      };
    }

    case 'ICE_QUIT':
      return { ...state, ice: { ...state.ice, quit: action.payload?.quit || {} } };

    case 'ICE_OVER_MARK':
      return {
        ...state,
        players: action.payload.players || state.players,
        ice: {
          ...state.ice,
          phase: 'game_over',
          scores: action.payload.scores || state.ice.scores,
          hearts: action.payload.stats?.won === false ? 0 : state.ice.hearts,
        },
      };

    // ── Moving House (30Hz state goes straight to the 3D scene) ──
    case 'MOVING_STAGE':
      return { ...state, moving: movingFromPayload(state.moving, action.payload || {}) };

    case 'MOVING_STAGE_END': {
      const { scores, tries, allStars, ...stageEnd } = action.payload || {};
      return { ...state, moving: { ...state.moving, phase: 'stage_end', scores: scores || state.moving.scores, tries: tries ?? state.moving.tries, stars: allStars || state.moving.stars, stageEnd } };
    }

    case 'MOVING_QUIT':
      return { ...state, moving: { ...state.moving, quit: action.payload?.quit || {} } };

    case 'MOVING_OVER_MARK': {
      const { players, scores, stats } = action.payload;
      return {
        ...state,
        players: players || state.players,
        moving: { ...state.moving, phase: 'game_over', scores: scores || state.moving.scores, stars: stats?.stars || state.moving.stars, tries: stats?.won === false ? 0 : state.moving.tries, won: stats?.won === true },
      };
    }

    // ── Pool (every message carries the whole table) ───────────
    case 'POOL_MATCH':
      return { ...state, pool: { packet: action.payload, syncToken: state.pool.syncToken + 1 } };

    case 'POOL_PACKET':
      return {
        ...state,
        players: action.payload.players || state.players,
        pool: { ...state.pool, packet: action.payload },
      };

    case 'UNO_PACKET':
      return { ...state, players: action.payload.players || state.players, uno: addPacket(state.uno, action.payload) };

    case 'LUDO_PACKET':
      return { ...state, players: action.payload.players || state.players, ludo: addPacket(state.ludo, action.payload) };

    case 'JUNGLE_PACKET':
      return { ...state, players: action.payload.players || state.players, jungle: addPacket(state.jungle, action.payload) };

    case 'WALL_PACKET':
      return { ...state, players: action.payload.players || state.players, walls: addPacket(state.walls, action.payload) };

    // ── Shared / Modals / Chat / Reactions ─────────────────────
    case 'UPDATE_PLAYERS':
      return { ...state, players: action.players || state.players };

    case 'SET_MODAL':
      return { ...state, modal: action.modal, reviewingBoard: false };

    case 'TOGGLE_REVIEW_BOARD':
      return { ...state, reviewingBoard: !state.reviewingBoard };

    case 'CHAT_APPEND':
      // Old ones are dropped, so the number of messages stands still at some point; seq goes on
      return { ...state, chatMsgs: [...state.chatMsgs.slice(-100), { ...action.msg, seq: (state.chatMsgs.at(-1)?.seq ?? 0) + 1 }] };

    case 'OPPONENT_RECONNECTING': {
      const key = action.payload?.clientId || action.payload?.playerName || 'opp';
      return {
        ...state,
        reconnectingPlayers: {
          ...state.reconnectingPlayers,
          [key]: {
            clientId: key,
            playerName: action.payload?.playerName || 'Người chơi',
            deadline: Date.now() + (action.payload?.timeoutMs || 25_000),
          },
        },
      };
    }

    case 'OPPONENT_RECONNECTED': {
      const key = action.payload?.clientId;
      if (!key) {
        return { ...state, reconnectingPlayers: {} };
      }
      const next = { ...state.reconnectingPlayers };
      delete next[key];
      return { ...state, reconnectingPlayers: next };
    }

    case 'RESET_TO_MENU':
      return {
        ...createInitialState(),
        connStatus: state.connStatus,
      };

    default:
      return state;
  }
}
