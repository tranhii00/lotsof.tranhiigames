// Single source of truth shared between Cloudflare Worker/Durable Object and React Client

export const BOARD_SIZE = 15;
export const MAX_MEMBERS = 12; // Everybody in a room, players and spectators
export const MAX_PLAYERS = 10; // Seats of the biggest games, and of the lobby; every other game says its own maxPlayers
export const CROWD = 5; // From so many players on, UNO, Sumo and the lantern use their rules for a full table
export const RECONNECT_GRACE_MS = 25_000;
// A host alone in the room usually left the browser to send the invite link, so keep the room much longer
export const WAITING_GRACE_MS = 5 * 60_000;
export const COUNTDOWN_MS = 2_400;
// After a match everybody chooses what comes next; whoever has not chosen by then stays in the room and watches
export const RESULT_CHOICE_MS = 10_000;
/** More people need longer to make up their minds. */
export const choiceMs = (playerCount) => (playerCount >= CROWD ? 20_000 : RESULT_CHOICE_MS);

// By seat. The first four are also the only ones in games up to four players
export const PLAYER_COLORS = ['#22d3ee', '#fb7185', '#f59e0b', '#10b981', '#a855f7', '#3b82f6', '#fde047', '#f1f5f9', '#a3e635', '#e879f9', '#b45309', '#94a3b8'];
export const TEAM_COLORS = { A: '#22d3ee', B: '#fb7185', C: '#fbbf24', D: '#4ade80', E: '#a78bfa' };
export const TEAM_LABELS = { A: 'Đội Xanh', B: 'Đội Đỏ', C: 'Đội Vàng', D: 'Đội Lá', E: 'Đội Tím' };
export const TEAM_ICONS = { A: '◆', B: '●', C: '▲', D: '■', E: '★' }; // For whoever cannot tell the colours apart

export const TANK_CONFIG = {
  COLS: 13,
  ROWS: 9,
  CELL: 64,
  WIDTH: 13 * 64, // 832
  HEIGHT: 9 * 64, // 576
  WALL_HALF: 4,
  TANK_RADIUS: 15,
  BARREL_LENGTH: 22,
  BULLET_RADIUS: 5,
  CRATE_RADIUS: 14,
  TANK_SPEED: 175,
  TANK_ACCEL_RATE: 26, // Exponential ramp (1/s) — ~80% speed in 60ms, timestep-independent
  TANK_DECEL_RATE: 32, // Crisp stop damping (1/s) — settles in ~5.5px without floaty drift
  CORNER_ASSIST_REACH: 11, // px onto wall end-cap where cardinal move auto-funnels into open doorway
  CORNER_ASSIST_RATIO: 0.92, // Sideways slide speed fraction when rounding an exposed doorway corner
  SPEED_MULT: 1.45,
  SPEED_BUFF_MS: 7_000,
  BULLET_SPEED: 360,
  MAX_BOUNCES: 3,
  BULLET_TTL_MS: 4_800,
  MAX_ACTIVE_BULLETS: 5,
  FIRE_COOLDOWN_MS: 280,
  LASER_BOUNCES: 3,
  LASER_RANGE: 1650,
  CRATE_INTERVAL_MS: 7_500,
  MAX_CRATES: 3,
  ZONE_DELAY_MS: 40_000,
  ZONE_SHRINK_MS: 25_000,
  ZONE_START_RADIUS: 520,
  ZONE_END_RADIUS: 96,
  ZONE_HOLD_MS: 20_000, // Time to settle it in the small circle before it closes completely
  ZONE_FINAL_SHRINK_MS: 12_000,
  ZONE_DAMAGE_INTERVAL_MS: 1_500,
  ROUND_PAUSE_MS: 2_300,
  KILL_TIE_GRACE_MS: 600,
  TICK_MS: 33, // 30Hz authoritative broadcast (outgoing WS is free on Cloudflare DO!)
};

// Units are "world meters": 1 = hex tile circumradius. Physics is 2D (x, y); the client draws y as depth.
export const SUMO_CONFIG = {
  TICK_MS: 33,
  RINGS: 5, // 91 hex tiles; more people get more ice, see ARENAS
  PLAYER_RADIUS: 0.62,
  MOVE_ACCEL: 13,
  ICE_DRAG: 1.9, // Top speed = MOVE_ACCEL / ICE_DRAG (~6.8/s); low drag = slippery
  DASH_SPEED: 10.5,
  DASH_CARRY: 0.35, // Fraction of old velocity kept when dashing, so dashes turn crisply
  DASH_ACTIVE_S: 0.32, // Window in which a hit counts as a "dash hit"
  DASH_COOLDOWN_S: 1.5,
  RESTITUTION: 0.9,
  DASH_HIT_BONUS: 3.2,
  BUMP_EVENT_MIN: 2.6,
  HIT_CREDIT_MS: 3_000,
  READY_MS: 1_900, // Frozen "get ready" moment at the start of each round
  // The more people, the more ice, which also goes a little faster: 91, 127 or 169 tiles
  ARENAS: [
    { from: 0, rings: 5, spawn: 5.2, delayMs: 5_000, spanMs: 62_000 },
    { from: 5, rings: 6, spawn: 6.6, delayMs: 4_500, spanMs: 54_000 },
    { from: 8, rings: 7, spawn: 8.2, delayMs: 4_000, spanMs: 48_000 },
  ],
  TEAMMATE_PUSH: 0.35, // How much of a bump reaches a teammate
  CROWD_POINTS: [5, 3, 2, 1], // By place; everybody thrown off is worth one more
  CROWD_ROUNDS: 5,
  CROWD_PAUSE_MS: 4_600, // Time to read who got what
  STREAK_MS: 4_000,
  TILE_WARN_MS: 1_400,
  FALL_TIE_GRACE_MS: 400,
  ROUND_PAUSE_MS: 2_600,

  // ── The new rules (settings.play 'new'); the classic game uses nothing below ──
  GRIP_ACCEL: 20, // Walking holds on to the ice: top speed 6.25/s, and half the way to a stop
  GRIP_DRAG: 3.2,
  SLIP_MIN: 2.6, // A push harder than this takes the grip away: that is how people still fly off ...
  SLIP_S: 0.2, // ... for this long ...
  SLIP_PER_PUSH: 0.06, // ... and longer the harder it was
  SLIP_MAX_S: 0.8,
  NEW_READY_MS: 2_700, // Time to read which arena and which card it is
  CHARGE_S: 0.8, // Holding the button this long gives the hardest charge
  CHARGE_TAP_S: 0.14, // Let go before that: an ordinary dash
  CHARGE_SLOW: 0.42, // Steering while holding
  CHARGE_SPEED: 0.26, // A full charge flies this much faster ...
  CHARGE_HIT: 0.75, // ... and hits this much harder
  HIT_SOFT: 0.62, // Pushes are gentler than in the classic game: the heat makes up for it
  BRACE_S: 0.5,
  BRACE_COOLDOWN_S: 2.4,
  BRACE_REWARD_S: 0.5, // A dash that was held off gives the brace back this soon
  PARRY_PUSH: 6,
  STUN_S: 0.6,
  HEAT_HIT: 11, // Every dash taken makes the next one throw further
  HEAT_MAX: 150,
  HEAT_PUSH: 0.006,
  BIG_RADIUS: 0.98,
  BIG_MASS: 2.1,
  BUN_S: 6,
  BOOTS_S: 8,
  SAFE_S: 1.3, // After coming back into a round
  ITEM_FIRST_MS: 3_200,
  ITEM_FALL_MS: 900,
  ITEM_UNTIL_MS: 46_000, // The end of a round is for the players alone
  ITEM_REACH: 0.65,
  CRACKER_RADIUS: 3.4,
  CRACKER_PUSH: 9,
  PATCH_TILES: 7,
  PATCH_MS: 11_000,
  WEAR_STEPS: 4,
  SNOW_COOLDOWN_MS: 2_600,
  SNOW_FLIGHT_MS: 750,
  SNOW_RADIUS: 1.25,
  SNOW_PUSH: 3.4,
  // Keep the crown
  CROWN_HOLD_S: 15,
  CROWN_HOLD_CROWD_S: 10, // From five on, when it changes hands all the time
  CROWN_LIMIT_MS: 90_000,
  CROWN_SLOW: 0.84,
  CROWN_KEEP_S: 0.7, // Nobody can take it back at once
  RESPAWN_MS: 1_800,
  MAX_TOTAL: 10, // People and computer players together
};

// Bomb game units: 1 = one grid cell
export const BOMB_CONFIG = {
  TICK_MS: 33,
  COLS: 13,
  ROWS: 11,
  BASE_SPEED: 3.7, // Cells per second
  SPEED_STEP: 0.5,
  MAX_SPEED_LEVEL: 5,
  TURN_ASSIST: 0.75, // How far past an opening a player may be and still turn into it
  START_BOMBS: 1,
  MAX_BOMBS: 6,
  START_RANGE: 2,
  MAX_RANGE: 8,
  FUSE_MS: 2_400,
  CHAIN_MS: 70, // Delay between bombs setting each other off
  FLAME_MS: 420,
  KICK_SPEED: 8.5,
  SHIELD_SAFE_MS: 1_600,
  ITEM_GUARD_MS: 600, // Fresh items survive the explosion that revealed them
  DEATH_DROPS: 3,
  CRATE_RATE: 0.8,
  READY_MS: 2_300, // Frozen "get ready" moment at the start of each round
  SUDDEN_DELAY_MS: 75_000,
  STONE_STEP_MS: 520,
  STONE_WARN_MS: 1_100,
  TIE_GRACE_MS: 700,
  ROUND_PAUSE_MS: 3_200,
};

// Ice cream game: same grid and units as the bomb game, whose walking rules it shares
export const ICE_CONFIG = {
  TICK_MS: 33,
  COLS: BOMB_CONFIG.COLS,
  ROWS: BOMB_CONFIG.ROWS,
  SPEED: 4.1, // Cells per second
  CATCHER_SPEED: 4.3,
  ICE_COOLDOWN_MS: 240,
  SMASH_COOLDOWN_MS: 420, // Catchers only break one block at a time
  TOUCH: 0.62, // Centers closer than this count as touching
  RESCUE: 0.8,
  SAFE_MS: 1_800, // After being rescued or thawed
  READY_MS: 2_400,
  STAGE_PAUSE_MS: 3_600,
  RUSH_MS: 90_000, // Monsters of a level get faster from here on
  LEVEL_MAX_MS: 180_000,
  RUSH_SPEED: 1.35,
  HUNT_MS: 60_000,
  HUNT_HEAD_START_MS: 1_500,
  HUNT_THAW_MS: 7_000,
  HUNT_SOLO_THAW_MS: 3_500, // Without a teammate to help
  HUNT_FRUITS: 7, // Always this many on the board
  FFA_MS: 45_000,
  FFA_STAGES: 3,
  FFA_THAW_MS: 2_500,
  FFA_LOSS: 2, // Points lost by touching a monster
  FFA_OVERTIME_MS: 25_000,
  RESPAWN_MS: 700,
};

// Football units: a player is about 1.7 tall, x runs along the pitch, y = 0 is the grass
export const SOCCER_CONFIG = {
  TICK_MS: 33,
  STEPS_PER_S: 60, // Physics steps; the server does about two per broadcast
  WIDTH: 18,
  CEILING: 8.4,
  GOAL_DEPTH: 1.35,
  GOAL_HEIGHT: 2.75,
  GOLDEN_GOAL_HEIGHT: 4.2, // Bigger goals in extra time so it ends quickly
  POST_R: 0.1,
  MATCH_S: 120,
  GOLDEN_S: 45,
  FIRST_READY_S: 2.4,
  READY_S: 1.3,
  GOAL_PAUSE_S: 2.4,
  SPAWN_X: [5.6, 3],

  PLAYER_R: 0.52,
  PLAYER_TALL: 1.74,
  HEAD_R: 0.62,
  HEAD_Y: 1.12,
  BODY_R: 0.42,
  BODY_Y: 0.42,
  RUN_SPEED: 5.8,
  RUN_ACCEL: 52,
  AIR_ACCEL: 30,
  JUMP_SPEED: 9.6,
  PLAYER_GRAVITY: 25,
  HEAD_HOP: 7,
  PLAYER_BOUNCE: 0.55,
  HEAD_POP: 5.2,

  BALL_R: 0.32,
  BALL_DROP_Y: 5.4,
  BALL_GRAVITY: 14.5,
  BALL_DRAG: 0.22,
  BALL_MAX: 22,
  GROUND_BOUNCE: 0.68,
  SQUEEZE_POP: 8.5,
  DUEL_POP: 9.5,

  KICK_REACH: 0.78,
  KICK_ACTIVE_S: 0.16,
  KICK_COOLDOWN_S: 0.36,
  SHOT_DRIVE: [15, 13], // [speed, degrees] while running forwards
  SHOT_LIFT: [13.5, 36],
  SHOT_LOB: [12.5, 60],

  ENERGY_START: 35,
  ENERGY_PER_S: 5,
  ENERGY_KICK: 6,
  ENERGY_HEADER: 4,
  ENERGY_CONCEDED: 25,
  // Somebody facing two opponents alone
  SOLO_ENERGY: 2.8,
  SOLO_SPEED: 1.22,
  SOLO_SIZE: 1.35,

  FIRE_READY_S: 5,
  FIRE_SPEED: 19,
  FIRE_FLY_S: 1.1,
  FIRE_STUN_S: 0.9,
  FREEZE_S: 2,
  GIANT_S: 7,
  GIANT_SIZE: 1.5,
  GIANT_POWER: 1.35,
  MAGNET_S: 3.5,
  MAGNET_RANGE: 7,
  MAGNET_PULL: 65,
  WALL_S: 4,
  WALL_HIT_S: 1.4, // Every hit wears the wall down
  WALL_GAP: 0.35,
  WALL_HEIGHT: 2.1, // Leaves a gap under the crossbar for lobs
  BLINK_GAP: 0.95,
};

export const GAME_TYPES = {
  CARO: 'caro',
  OTHELLO: 'othello',
  SENTENCE_SCRAMBLE: 'sentence_scramble',
  WORD_CHAIN: 'word_chain',
  ENGLISH_WORD_BUILDER: 'english_word_builder',
  RICOCHET_TANKS: 'ricochet_tanks',
  SUMO_ARENA: 'sumo_arena',
  BOMB_ARENA: 'bomb_arena',
  HEAD_SOCCER: 'head_soccer',
  PUPPET_ARCHERS: 'puppet_archers',
  LANTERN_RUN: 'lantern_run',
  POOL: 'pool',
  UNO: 'uno',
  LUDO: 'ludo',
  ICE_CREAM: 'ice_cream',
  JUNGLE: 'jungle',
  WALL_CHESS: 'wall_chess',
  TRAP_ALLEY: 'trap_alley',
  MOVING_HOUSE: 'moving_house',
};

/** Games for one person. They run on the device itself, so they also work without a network. gameType: the same game with friends. */
export const SOLO_GAMES = [
  { id: 'sumo', hash: '#sumo', title: 'Sumo Rớt Đài', gameType: GAME_TYPES.SUMO_ARENA },
  { id: 'moving', hash: '#chuyennha', title: 'Chuyển Nhà Náo Loạn', gameType: GAME_TYPES.MOVING_HOUSE },
  { id: 'alley', hash: '#hem', title: 'Hẻm Lắm Bẫy', gameType: GAME_TYPES.TRAP_ALLEY },
  { id: 'walls', hash: '#chantuong', title: 'Cờ Chặn Tường', gameType: GAME_TYPES.WALL_CHESS },
  { id: 'jungle', hash: '#cothu', title: 'Cờ Thú', gameType: GAME_TYPES.JUNGLE },
  { id: 'lantern', hash: '#denkeoquan', title: 'Đèn Kéo Quân', gameType: GAME_TYPES.LANTERN_RUN },
  { id: 'archers', hash: '#bancung', title: 'Rối Gỗ Bắn Cung', gameType: GAME_TYPES.PUPPET_ARCHERS },
  { id: 'kem', hash: '#kem', title: 'Kem Băng', gameType: GAME_TYPES.ICE_CREAM },
  { id: '2048', hash: '#2048', title: '2048', gameType: null },
];
export const soloGame = (id) => SOLO_GAMES.find((s) => s.id === id) || null;

export const AVATARS = [
  { id: 'fox', name: 'Cáo', emoji: '🦊', color: '#F97316' },
  { id: 'cat', name: 'Mèo', emoji: '🐱', color: '#F59E0B' },
  { id: 'panda', name: 'Gấu trúc', emoji: '🐼', color: '#64748B' },
  { id: 'frog', name: 'Ếch', emoji: '🐸', color: '#10B981' },
  { id: 'octopus', name: 'Bạch tuộc', emoji: '🐙', color: '#EC4899' },
  { id: 'unicorn', name: 'Kỳ lân', emoji: '🦄', color: '#A855F7' },
  { id: 'dragon', name: 'Rồng', emoji: '🐉', color: '#EF4444' },
  { id: 'alien', name: 'Quái vật', emoji: '👾', color: '#06B6D4' },
  { id: 'duck', name: 'Vịt vàng', emoji: '🦆', color: '#EAB308' },
  { id: 'owl', name: 'Cú mèo', emoji: '🦉', color: '#92400E' },
  { id: 'dog', name: 'Cún con', emoji: '🐶', color: '#D97706' },
  { id: 'bee', name: 'Ong mật', emoji: '🐝', color: '#FACC15' },
];

/** Seconds to pick a thing and to place it in "Hẻm Lắm Bẫy". */
export const ALLEY_PACE = {
  quick: { pick: 8, place: 14 },
  normal: { pick: 12, place: 24 },
  slow: { pick: 25, place: 50 },
};

export const DEFAULT_SETTINGS = {
  [GAME_TYPES.CARO]: {
    blockTwoEnds: true,
    turnMs: 30_000,
  },
  [GAME_TYPES.OTHELLO]: {
    boardSize: 8,
    turnMs: 30_000,
    showHints: true,
  },
  [GAME_TYPES.SENTENCE_SCRAMBLE]: {
    targetScore: 5,
  },
  [GAME_TYPES.WORD_CHAIN]: {
    turnMs: 10_000,
    maxHp: 3,
    hardMode: false,
  },
  [GAME_TYPES.ENGLISH_WORD_BUILDER]: {
    targetScore: 10,
    minLength: 3,
    settingMs: 15_000,
    noRepeat: true,
  },
  [GAME_TYPES.RICOCHET_TANKS]: {
    targetScore: 3,
    maxHp: 1,
    itemsEnabled: true,
    teamMode: 'ffa',
  },
  [GAME_TYPES.SUMO_ARENA]: {
    targetScore: 3, // Rounds to win, for up to four players and for teams
    crowdScore: 15, // From five players on: points to win (15 | 25), 0 = five rounds and the most points win, -1 = one point a round up to targetScore
    teamMode: 'ffa', // 'ffa' | 'teams' (from four players on)
    teamCount: 2,
    friendlyFire: false, // Teammates can throw each other off
    play: 'new', // 'new' (charge, brace, snowballs from those who fell) | 'classic' (only the dash, flat ice)
    mode: 'last', // 'last' (last one on the ice) | 'crown' (keep the crown long enough)
    map: 'random', // 'random' or an id of shared/sumoMaps.js
    items: true,
    events: true, // From the second round on a card changes the round
    bots: 0, // Computer players join until so many are on the ice: 0 (none) | 4 | 6 | 8
  },
  [GAME_TYPES.BOMB_ARENA]: {
    targetScore: 3,
  },
  [GAME_TYPES.ICE_CREAM]: {
    mode: 'coop', // 'coop' (together against monsters) | 'hunt' (collectors and catchers) | 'ffa'
    levels: 4, // Co-op: how many levels, 4 or 8
    hearts: 3, // Co-op: tries for the whole team
    turns: 2, // Hunt: turns in total, both teams collect equally often
    bots: 'auto', // Hunt: 'auto' (three people get one) | 'on' (always 2v2)
  },
  [GAME_TYPES.HEAD_SOCCER]: {
    targetScore: 5,
    matchS: 120,
    bots: 'auto', // 'auto' (only when the teams are uneven) | 'on' (always 2v2) | 'off'
    picks: {}, // { [playerId]: { team, skill } }, changed through SOCCER_PICK only
  },
  [GAME_TYPES.PUPPET_ARCHERS]: {
    teamMode: 'ffa', // 'ffa' | '2v2' (exactly four players) | 'coop' (all together against waves)
    targetScore: 3,
    perch: 'random', // or one of PERCHES in archerData.js
    wind: true,
    gifts: true,
  },
  [GAME_TYPES.LANTERN_RUN]: {
    mode: 'race', // 'race' (first at the finish) | 'last' (no finish, whoever stays inside longest)
    targetScore: 3, // How many races
    shape: 'random', // or an index of SHAPES in tunnelRules.js
    length: 12, // Sections of a race
    level: 1, // 0 | 1 | 2
    items: true,
    teamMode: 'ffa', // 'ffa' | 'teams' (from four players on)
    teamCount: 2,
    picks: {}, // { [playerId]: { shoe } }, changed through TUNNEL_PICK only
  },
  [GAME_TYPES.TRAP_ALLEY]: {
    level: 'random', // or an index of LEVELS in alleyRules.js
    targetScore: 20, // Coins to win
    pace: 'normal', // A key of ALLEY_PACE
  },
  [GAME_TYPES.MOVING_HOUSE]: {
    start: 0, // An index of HOUSES in movingHouses.js
    houses: 3, // How many houses in a row, one of HOUSE_COUNTS, as far as there are any
    pace: 'normal', // A key of PACES in movingWorld.js
  },
  [GAME_TYPES.POOL]: {
    mode: 'eight', // 'eight' | 'cards' | 'nine' | 'carom'
    racks: 1, // Racks to win (all modes except carom)
    handSize: 4, // Cards dealt to each player
    points: 5, // Carom points to win
    cushions: 3, // Cushions a carom needs: 3, 1 or 0
    turnMs: 30_000,
    guide: 'long', // Aiming line: 'long' | 'short' | 'off'
  },
  [GAME_TYPES.LUDO]: {
    mode: 'classic', // 'classic' | 'skill' (gift squares hand out one-time skills)
    quick: true, // Two horses, one already out, straight into the home column
    teamMode: 'ffa', // 'ffa' | '2v2' (exactly four players)
    turnMs: 15_000,
  },
  [GAME_TYPES.JUNGLE]: {
    turnMs: 30_000,
  },
  [GAME_TYPES.WALL_CHESS]: {
    mode: 'race', // 'race' (to the other side) | 'crown' (to the middle)
    size: 9, // 9 | 7
    hammer: false, // One hammer each, breaks any fence
    teamMode: 'ffa', // 'ffa' | '2v2' (exactly four players)
    guide: true, // Shows steps to go, and what a fence costs the others
    turnMs: 45_000,
  },
  [GAME_TYPES.UNO]: {
    mode: 'classic', // 'classic' | 'nomercy' (168 cards, always stacks and swaps, out at 25 cards)
    teamMode: 'ffa', // 'ffa' | 'teams' (from four players on; partners see each other's cards when a team has two)
    teamCount: 2,
    handSize: 7, // 7 | 5
    cap: 0, // Out with more cards than this; 0 = never (No Mercy always has its own limit)
    tuned: false, // true: the faster turns for six and more were suggested; 'hand': somebody chose them, leave them alone
    target: 0, // Points to win the match; 0 = whoever goes out first wins
    stack: true, // +2 on +2, +4 on +4
    jumpIn: false, // The very same card may be played out of turn
    sevenZero: false, // 7 swaps two hands, 0 passes all hands on
    turnMs: 20_000,
  },
};

export const GAME_CATEGORIES = [
  {
    id: 'party',
    title: 'Bài & Cờ Vui',
    subtitle: '2–10 người chơi',
    accent: 'rose',
    games: [GAME_TYPES.WALL_CHESS, GAME_TYPES.UNO, GAME_TYPES.LUDO],
  },
  {
    id: 'strategy',
    title: 'Cờ Chiến Thuật',
    subtitle: '2 người chơi',
    accent: 'cyan',
    games: [GAME_TYPES.JUNGLE, GAME_TYPES.CARO, GAME_TYPES.OTHELLO],
  },
  {
    id: 'action',
    title: 'Hành Động & Thể Thao',
    subtitle: '2–10 người chơi',
    accent: 'violet',
    games: [GAME_TYPES.MOVING_HOUSE, GAME_TYPES.TRAP_ALLEY, GAME_TYPES.LANTERN_RUN, GAME_TYPES.PUPPET_ARCHERS, GAME_TYPES.ICE_CREAM, GAME_TYPES.POOL, GAME_TYPES.HEAD_SOCCER, GAME_TYPES.BOMB_ARENA, GAME_TYPES.SUMO_ARENA, GAME_TYPES.RICOCHET_TANKS],
  },
  {
    id: 'english',
    title: 'Thử Thách Tiếng Anh',
    subtitle: '2 người chơi',
    accent: 'amber',
    games: [
      GAME_TYPES.SENTENCE_SCRAMBLE,
      GAME_TYPES.WORD_CHAIN,
      GAME_TYPES.ENGLISH_WORD_BUILDER,
    ],
  },
];

export const GAME_META = {
  [GAME_TYPES.CARO]: {
    id: GAME_TYPES.CARO,
    title: 'Cờ Caro',
    badge: '15×15 • 30S',
    tagline: 'Nối đủ 5 quân liên tiếp, tính giờ 30 giây mỗi lượt.',
    accent: 'cyan',
    minPlayers: 2,
    maxPlayers: 2,
    getRules: () => [
      'Nối đủ 5 quân liên tiếp (ngang, dọc, chéo) không bị chặn 2 đầu để thắng.',
      'Mỗi lượt có 30 giây suy nghĩ — hết giờ sẽ xử thua ngay.',
    ],
  },
  [GAME_TYPES.OTHELLO]: {
    id: GAME_TYPES.OTHELLO,
    title: 'Cờ Lật Othello',
    badge: '8×8 / 6×6 • 30S',
    tagline: 'Kẹp quân 8 hướng để lật ngược thế cờ — 1 nước chiếm góc đổi cả ván.',
    accent: 'emerald',
    minPlayers: 2,
    maxPlayers: 2,
    getRules: () => [
      'Quân Đen đi trước — kẹp quân đối thủ theo 8 hướng để lật màu; hết nước đi tự mất lượt.',
      'Mỗi lượt 30 giây. Đầy bàn hoặc cả hai hết nước đi — ai nhiều quân hơn thắng.',
    ],
  },
  [GAME_TYPES.SENTENCE_SCRAMBLE]: {
    id: GAME_TYPES.SENTENCE_SCRAMBLE,
    title: 'Đua Xếp Câu',
    badge: 'PHẢN XẠ',
    tagline: 'Ghép mảnh từ thành câu tiếng Anh hoàn chỉnh nhanh hơn đối thủ.',
    accent: 'amber',
    minPlayers: 2,
    maxPlayers: 2,
    getRules: (s = DEFAULT_SETTINGS.sentence_scramble) => [
      'Chạm ghép các thẻ từ thành câu tiếng Anh đúng ngữ pháp (có thể Bỏ qua câu khó).',
      `Hoàn thành đủ ${s.targetScore} câu đúng trước đối thủ sẽ thắng.`,
    ],
  },
  [GAME_TYPES.WORD_CHAIN]: {
    id: GAME_TYPES.WORD_CHAIN,
    title: 'Nối Từ Tiếng Anh',
    badge: '369K TỪ • 10S',
    tagline: 'Nối tiếp bằng chữ cái cuối của đối thủ trước khi cạn máu.',
    accent: 'emerald',
    minPlayers: 2,
    maxPlayers: 2,
    getRules: () => [
      'Gõ từ tiếng Anh (≥3 chữ, không lặp) bắt đầu bằng chữ cái cuối của từ trước.',
      'Mỗi lượt 10 giây, có 3 HP — hết giờ mất 1 HP, ai trụ sau cùng thắng.',
    ],
  },
  [GAME_TYPES.ENGLISH_WORD_BUILDER]: {
    id: GAME_TYPES.ENGLISH_WORD_BUILDER,
    title: 'Tạo Từ Tiếng Anh',
    badge: 'ĐỐI KHÁNG',
    tagline: 'Bí mật đặt chữ đầu & cuối, đua tìm từ tiếng Anh khớp nhanh nhất.',
    accent: 'rose',
    minPlayers: 2,
    maxPlayers: 2,
    getRules: (s = DEFAULT_SETTINGS.english_word_builder) => [
      `Mỗi vòng bí mật đặt chữ ĐẦU & CUỐI, rồi đua gõ từ tiếng Anh (≥${s.minLength ?? 3} chữ, không lặp) khớp cả 2 chữ (+1đ).`,
      `Bấm Bỏ qua để thách đối thủ giải trong 15s — đạt ${s.targetScore} điểm trước thắng.`,
    ],
  },
  [GAME_TYPES.RICOCHET_TANKS]: {
    id: GAME_TYPES.RICOCHET_TANKS,
    title: 'Xe Tăng Nảy Đạn',
    badge: '2–4 NGƯỜI • MÊ CUNG',
    tagline: 'Bắn đạn nảy 3 lần trong mê cung, nhặt Item và né vòng bo.',
    accent: 'violet',
    minPlayers: 2,
    maxPlayers: 4,
    getRules: (s = DEFAULT_SETTINGS.ricochet_tanks) => [
      'Đạn nảy tối đa 3 lần, dội ngược lại trúng mình cũng nổ (đường ngắm đỏ là sắp dính). Nhặt hòm Item và né vòng bo sau 40s.',
      s.teamMode === '2v2'
        ? `Chế độ Đội 2v2: đạn đồng đội không gây sát thương, đội sống sót cuối ghi +1đ. Đạt ${s.targetScore} điểm trước thắng.`
        : `Người sống sót cuối mỗi round ghi +1đ — đạt ${s.targetScore} điểm trước thắng.`,
    ],
  },
  [GAME_TYPES.SUMO_ARENA]: {
    id: GAME_TYPES.SUMO_ARENA,
    title: 'Sumo Rớt Đài',
    badge: '3D • 2–10 NGƯỜI',
    tagline: 'Tụ lực húc văng nhau khỏi đài: 8 đài khác nhau, vật phẩm, biến cố và máy để đấu.',
    accent: 'cyan',
    minPlayers: 2,
    maxPlayers: 10,
    getRules: (s = DEFAULT_SETTINGS.sumo_arena, players = 2) => {
      const fresh = s.play !== 'classic';
      const how = fresh
        ? 'Chạm HÚC để lao tới, giữ lâu thì húc mạnh hơn. THỦ đúng lúc là người húc bị bật ngược. Vòng dưới chân càng đỏ càng dễ bay.'
        : 'Bấm HÚC để lao tới hất đối thủ rớt đài — băng rất trơn, ô nào rung đỏ là sắp rụng.';
      const crown = fresh && s.mode === 'crown';
      const hold = players < CROWD ? SUMO_CONFIG.CROWN_HOLD_S : SUMO_CONFIG.CROWN_HOLD_CROWD_S;
      if (s.teamMode === 'teams' && players >= 4) {
        return [how, `${crown ? `Đội giữ vương miện đủ ${hold} giây` : 'Đội còn người trụ lại cuối round'} ghi +1đ — đạt ${s.targetScore} điểm trước thắng. ${s.friendlyFire ? 'Húc trúng đồng đội là bay thật.' : 'Húc đồng đội chỉ đẩy nhẹ.'}`];
      }
      const last = crown ? `Ai giữ vương miện đủ ${hold} giây` : 'Người trụ lại cuối mỗi round';
      if (players < CROWD || s.crowdScore === -1) return [how, `${last} ghi +1đ — đạt ${s.targetScore} điểm trước thắng.`];
      const goal = s.crowdScore ? `đạt ${s.crowdScore} điểm trước thắng` : 'sau 5 round ai nhiều điểm nhất thắng';
      return [how, `${crown ? 'Giữ vương miện lâu nhất' : 'Trụ cuối'} +5đ, kế đó +3, +2, +1; hất rớt mỗi người +1đ — ${goal}.`];
    },
  },
  [GAME_TYPES.BOMB_ARENA]: {
    id: GAME_TYPES.BOMB_ARENA,
    title: 'Đặt Bom',
    badge: '2–4 NGƯỜI • NỔ DÂY CHUYỀN',
    tagline: 'Đặt bom phá thùng, nhặt đồ rồi gài đối thủ — cuối trận đá rơi khép dần sân.',
    accent: 'amber',
    minPlayers: 2,
    maxPlayers: 4,
    getRules: (s = DEFAULT_SETTINGS.bomb_arena) => [
      'Đặt bom phá thùng để nhặt đồ rồi hạ đối thủ. Bom nổ hình chữ thập, lửa của chính mình cũng chết nên nhớ núp vào góc.',
      `Sau 75 giây đá rơi khép dần từ ngoài vào. Người sống cuối ghi +1đ — đạt ${s.targetScore} điểm trước thắng.`,
    ],
  },
};

GAME_META[GAME_TYPES.HEAD_SOCCER] = {
  id: GAME_TYPES.HEAD_SOCCER,
  title: 'Bóng Đá Đầu To',
  badge: '2–4 NGƯỜI • 6 SKILL',
  tagline: 'Đánh đầu, sút xoáy, tung skill — đá 1v1 hoặc chia đội 2v2, thiếu người có máy đá cùng.',
  accent: 'emerald',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s = DEFAULT_SETTINGS.head_soccer) => [
    'Chạy, nhảy, đánh đầu và sút bóng vào gôn đối thủ. Đầy thanh năng lượng thì tung skill đã chọn.',
    `Đội nào ghi ${s.targetScore} bàn trước, hoặc dẫn bàn khi hết ${s.matchS} giây, sẽ thắng. Hòa thì đá thêm với gôn to hơn.`,
  ],
};

const ICE_RULES = {
  coop: (s) => [
    'Gom hết trái cây và né quái. Một nút để tạo hàng băng trước mặt, bấm vào băng thì phá cả hàng. Băng chặn được đường quái.',
    `Ai chạm quái là tan chảy, đồng đội chạm vào là cứu được. Cả nhóm cùng tan thì mất 1 tim. Có ${s.hearts} tim để qua ${s.levels} ải.`,
  ],
  hunt: (s) => [
    'Đội Hái gom trái cây và tạo băng chặn đường. Đội Bắt chạy nhanh hơn, chỉ đập được từng khối băng; chạm vào ai là người đó đóng băng vài giây, đồng đội chạm vào thì tan ngay.',
    `Mỗi lượt 60 giây rồi đổi vai, mỗi đội hái ${s.turns / 2} lượt. Trái biết chạy được 2 điểm. Đội hái nhiều điểm hơn thắng.`,
  ],
  ffa: () => [
    'Ai hái nhiều trái cây hơn thì thắng, trái biết chạy được 2 điểm. Tạo băng để chặn đường đối thủ, chạm quái thì đứng hình và rơi 2 điểm.',
    `Chơi ${ICE_CONFIG.FFA_STAGES} sân, mỗi sân ${ICE_CONFIG.FFA_MS / 1000} giây. Hòa thì chơi thêm giờ, ai vượt lên trước là thắng.`,
  ],
};

GAME_META[GAME_TYPES.ICE_CREAM] = {
  id: GAME_TYPES.ICE_CREAM,
  title: 'Kem Băng',
  badge: '2–4 NGƯỜI • 3 KIỂU CHƠI',
  tagline: 'Cây kem đi hái trái cây: tạo băng chặn quái, cùng nhau vượt ải hoặc chia đội hái và bắt.',
  accent: 'cyan',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s) => {
    const settings = { ...DEFAULT_SETTINGS.ice_cream, ...s };
    return (ICE_RULES[settings.mode] || ICE_RULES.coop)(settings);
  },
};

GAME_META[GAME_TYPES.LANTERN_RUN] = {
  id: GAME_TYPES.LANTERN_RUN,
  title: 'Đèn Kéo Quân',
  badge: '2–10 NGƯỜI • ĐUA 3D',
  tagline: 'Chạy đua trong lồng đèn khổng lồ giữa trời sao: rẽ lên vách là vách thành sàn.',
  accent: 'amber',
  minPlayers: 2,
  maxPlayers: 10,
  getRules: (s = DEFAULT_SETTINGS.lantern_run, players = 2) => [
    'Nhân vật tự chạy. Rẽ trái phải để né lỗ, chạy tới mép thì leo luôn lên vách. Nhảy, giữ lâu để bay xa. Đèn nhỏ cho đồ để tăng tốc hoặc phá người phía trước.',
    (s.mode === 'last'
      ? `Rơi ra khỏi đèn là bị loại, càng chạy càng nhanh. Chơi ${s.targetScore} vòng, nhiều điểm nhất là vô địch.`
      : `Rơi thì quay lại đầu đoạn, rơi 3 lần thì được đưa qua. Chạy ${s.targetScore} đường, về trước được nhiều điểm hơn.`) +
      (s.teamMode === 'teams' && players >= 4 ? ' Điểm cả đội cộng lại, đồ phá không trúng đồng đội.' : ''),
  ],
};

GAME_META[GAME_TYPES.TRAP_ALLEY] = {
  id: GAME_TYPES.TRAP_ALLEY,
  title: 'Hẻm Lắm Bẫy',
  badge: '2–4 NGƯỜI • ĐẶT BẪY RỒI ĐUA',
  tagline: 'Mỗi vòng thêm một món vào con hẻm, rồi cả bọn chạy đua tới xe bánh mì.',
  accent: 'amber',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s = DEFAULT_SETTINGS.trap_alley) => [
    'Đầu vòng mỗi người chọn đồ rồi đặt vào hẻm: chỗ đứng để đi, bẫy để cản người khác. Sau đó cùng chạy tới xe bánh mì, dính bẫy hay rơi là ở lại.',
    `Tới trước được nhiều xu hơn (5, 3, 2, 1), người khác dính bẫy của mình được thêm 2 xu. Ai đủ ${s.targetScore} xu trước là thắng, tối đa 8 vòng.`,
  ],
};

GAME_META[GAME_TYPES.MOVING_HOUSE] = {
  id: GAME_TYPES.MOVING_HOUSE,
  title: 'Chuyển Nhà Náo Loạn',
  badge: '2–4 NGƯỜI • CÙNG PHE',
  tagline: 'Khiêng tủ lạnh, ném nồi cơm, né mèo với xe đá. Cả nhóm dọn hết đồ lên xe ba gác trước khi hết giờ!',
  accent: 'amber',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s = DEFAULT_SETTINGS.moving_house) => [
    'Tới gần đồ rồi bấm Bê, đem chạm vào xe là xong. Đồ nhẹ ném được cho nhau hay thẳng lên xe. Đồ nặng cần hai người khiêng, cùng giữ nút Quăng là nó bay. Tay không thì nút đó là Tát: đập cửa kính làm đường tắt, đuổi mèo.',
    `Đập cửa kính thoải mái, còn làm vỡ đồ thì hụt 1 sao. Hết giờ thì dọn lại căn đó, cả nhóm có 3 lượt. Mỗi căn giấu 2 nhiệm vụ mật. ${s.houses > 1 ? 'Nhà sau khó hơn nhà trước.' : 'Dọn nhanh, không vỡ gì là được 3 sao.'}`,
  ],
};

GAME_META[GAME_TYPES.PUPPET_ARCHERS] = {
  id: GAME_TYPES.PUPPET_ARCHERS,
  title: 'Rối Gỗ Bắn Cung',
  badge: '2–4 NGƯỜI • NGÃ LĂN LỐC',
  tagline: 'Trúng tay thì tay rũ, trúng chân thì sụm, trúng đầu là ngã ngửa. Lồm cồm bò dậy bắn tiếp!',
  accent: 'amber',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s = DEFAULT_SETTINGS.puppet_archers) => [
    'Kéo ngược hướng muốn bắn rồi thả. Trúng đâu yếu chỗ đó, ngã thì bấm Đứng lên. Rơi xuống nước mất 25 máu. Đầy nộ được bắn tên đặc biệt, mỗi ván máy bốc một loại chung cho cả sân.',
    s.teamMode === 'coop'
      ? 'Cả nhóm cùng hạ rối máy qua từng đợt, xong đợt mỗi người chọn 1 món quà. Còn một người đứng là còn chơi tiếp.'
      : `Còn đứng cuối cùng thì thắng round, ${s.targetScore} round thắng trận. Quá 45 giây nước dâng lên. Bắn đèn trời để nhận quà.`,
  ],
};

const racksText = (n) => (n > 1 ? `thắng ${n} ván trước` : 'thắng 1 ván');

const POOL_RULES = {
  eight: (s) => [
    'Bi trơn đấu bi sọc: đánh hết bi nhóm mình rồi mới đánh bi 8. Đánh rơi bi 8 sớm là thua ván.',
    `Phạm lỗi thì đối thủ được đặt bi cái chỗ nào cũng được. Ai ${racksText(s.racks)} là thắng trận.`,
  ],
  cards: (s) => [
    `Mỗi người giữ ${s.handSize} lá bí mật, bi số mấy rơi thì ai có lá số đó đều được bỏ. Hết bài trước là thắng ván.`,
    `Phạm lỗi thì bi rơi được đặt lại và bốc thêm 1 lá. Ai ${racksText(s.racks)} là thắng trận.`,
  ],
  nine: (s) => [
    'Bi cái phải chạm bi số nhỏ nhất trước, bi nào rơi cũng được đánh tiếp. Ai đánh rơi bi 9 đúng luật là thắng ván.',
    `Phạm lỗi thì đối thủ được đặt bi cái chỗ nào cũng được. Ai ${racksText(s.racks)} là thắng trận.`,
  ],
  carom: (s) => [
    `Bi của bạn phải chạm cả 2 bi kia${s.cushions > 0 ? `, và chạm ít nhất ${s.cushions} băng trước khi tới bi thứ hai` : ''}. Được thì +1đ và đánh tiếp.`,
    `Đạt ${s.points} điểm trước là thắng. Hết ${s.points * 6} lượt cơ thì ai nhiều điểm hơn thắng.`,
  ],
};

GAME_META[GAME_TYPES.POOL] = {
  id: GAME_TYPES.POOL,
  title: 'Bida',
  badge: '3D • 4 KIỂU CHƠI',
  tagline: '8 bi, Bida Bài, 9 bi và 3 băng trên bàn 3D — bi lăn, xoáy và dội băng như thật.',
  accent: 'emerald',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s) => {
    const settings = { ...DEFAULT_SETTINGS.pool, ...s };
    return (POOL_RULES[settings.mode] || POOL_RULES.eight)(settings);
  },
};

GAME_META[GAME_TYPES.LUDO] = {
  id: GAME_TYPES.LUDO,
  title: 'Cờ Cá Ngựa',
  badge: '2–4 NGƯỜI • PHÉP THUẬT • 2V2',
  tagline: 'Đổ xúc xắc, cho ngựa ra quân, đá ngựa đối thủ về chuồng rồi leo lên đích trước!',
  accent: 'amber',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s) => {
    const set = { ...DEFAULT_SETTINGS.ludo, ...s };
    const skills = set.mode === 'skill' ? ' Dừng ở ô quà được 1 phép: khiên, xúc xắc đôi, chọn số hoặc nhảy qua.' : '';
    return [
      `Đổ 1 hoặc 6 để ra quân và được đổ thêm. Không được nhảy qua đầu ngựa khác; dừng đúng ô có ngựa đối thủ là đá nó về chuồng.${skills}`,
      set.quick
        ? 'Đi hết 1 vòng thì chạy thẳng lên chuồng của mình. Ai đưa 2 ngựa vào ô 6 và 5 trước là thắng.'
        : 'Đi hết 1 vòng phải dừng đúng cửa chuồng, đổ số mấy lên ô đó, rồi lên từng ô bằng đúng số kế tiếp. Đủ 4 ngựa ở ô 6, 5, 4, 3 trước là thắng.',
    ];
  },
};

GAME_META[GAME_TYPES.JUNGLE] = {
  id: GAME_TYPES.JUNGLE,
  title: 'Cờ Thú',
  badge: 'ĐẤU THÚ KỲ • 7×9',
  tagline: 'Voi, Sư Tử, Hổ... và cả Chuột ăn được Voi. Vượt sông, né bẫy, vào hang đối thủ trước là thắng!',
  accent: 'emerald',
  minPlayers: 2,
  maxPlayers: 2,
  getRules: () => [
    'Mỗi lượt đi 1 ô. Con lớn ăn con bằng hoặc nhỏ hơn: Voi > Sư Tử > Hổ > Báo > Chó > Sói > Mèo > Chuột, riêng Chuột ăn được Voi. Chỉ Chuột bơi được, Sư Tử và Hổ nhảy qua sông.',
    'Đưa một con vào hang đối thủ là thắng. Con nào đứng trong bẫy cạnh hang đối thủ thì mất hết sức, con gì cũng ăn được.',
  ],
};

GAME_META[GAME_TYPES.WALL_CHESS] = {
  id: GAME_TYPES.WALL_CHESS,
  title: 'Cờ Chặn Tường',
  badge: '3D • 2–4 NGƯỜI • 2V2',
  tagline: 'Đi 1 bước hay cắm 1 hàng rào chặn đường? Hiểu luật trong 15 giây, bẻ kèo nhau tới bước cuối.',
  accent: 'emerald',
  minPlayers: 2,
  maxPlayers: 4,
  getRules: (s) => {
    const set = { ...DEFAULT_SETTINGS.wall_chess, ...s };
    return [
      `${set.mode === 'crown' ? 'Ai vào ô vương miện ở giữa sân trước là thắng' : 'Ai đưa thú của mình sang tới bờ bên kia trước là thắng'}. Mỗi lượt đi 1 ô hoặc cắm 1 hàng rào dài 2 ô, đứng sát nhau thì được nhảy qua đầu.`,
      `Rào không được bịt kín, ai cũng phải còn ít nhất 1 đường.${set.hammer ? ' Mỗi người có 1 búa, dùng 1 lượt để phá 1 hàng rào.' : ''}${set.teamMode === '2v2' ? ' Đội có một người tới đích là thắng.' : ''}`,
    ];
  },
};

const UNO_HOUSE = [
  ['stack', 'cộng dồn +2/+4'],
  ['jumpIn', 'cướp lượt'],
  ['sevenZero', '7 đổi bài, 0 xoay bài'],
];

GAME_META[GAME_TYPES.UNO] = {
  id: GAME_TYPES.UNO,
  title: 'UNO',
  badge: '2–10 NGƯỜI • NO MERCY',
  tagline: 'Cùng màu, cùng số là đánh. Còn 1 lá nhớ hô UNO, quên là bị bắt bốc thêm 2 lá!',
  accent: 'rose',
  minPlayers: 2,
  maxPlayers: 10,
  getRules: (s) => {
    const set = { ...DEFAULT_SETTINGS.uno, ...s };
    const goal = set.target > 0 ? `Hết bài thì ăn điểm bài còn lại của đối thủ, đủ ${set.target} điểm là thắng` : 'Hết bài trước là thắng';
    if (set.mode === 'nomercy') {
      return [
        'Có lá hợp là phải đánh, không có thì bốc tới khi có. Lá phạt chồng được lên lá bằng hoặc lớn hơn; số 7 đổi bài, số 0 xoay bài.',
        `Ôm đủ 25 lá là bị loại. Còn 1 lá phải hô UNO. ${goal}, hoặc là người trụ lại cuối cùng.`,
      ];
    }
    const house = UNO_HOUSE.filter(([key]) => set[key]).map(([, name]) => name);
    if (set.cap) house.push(`ôm quá ${set.cap} lá là bị loại`);
    return [
      'Đánh lá cùng màu, cùng số hoặc cùng ký hiệu; lá đổi màu đánh lúc nào cũng được. Không có thì bốc 1 lá. Nghi +4 đánh láo thì bấm Bắt bài.',
      `Còn 1 lá phải hô UNO, bị bắt thì bốc 2. ${goal}.${house.length ? ` Luật nhà: ${house.join(', ')}.` : ''}`,
    ];
  },
};

/** How long the page shows the end of the match before the result box covers it. */
export function resultDelayMs(gameType, reason) {
  switch (gameType) {
    case GAME_TYPES.CARO:
      return reason === 'win' ? 1_400 : 400;
    case GAME_TYPES.OTHELLO:
      return reason === 'timeout' || reason === 'forfeit' ? 400 : 950;
    case GAME_TYPES.SUMO_ARENA:
      return 1_500; // The last one to fly off is shown slowly
    case GAME_TYPES.BOMB_ARENA:
    case GAME_TYPES.ICE_CREAM:
      return 1_500;
    case GAME_TYPES.MOVING_HOUSE:
      return reason === 'win' ? 2_600 : 1_200; // Time to see the truck drive off
    case GAME_TYPES.HEAD_SOCCER:
    case GAME_TYPES.PUPPET_ARCHERS:
      return 1_600;
    case GAME_TYPES.LANTERN_RUN:
    case GAME_TYPES.TRAP_ALLEY:
      return 600; // The table of places was already shown
    case GAME_TYPES.POOL:
      return 1_300;
    case GAME_TYPES.JUNGLE:
      return ['den', 'wiped', 'stuck'].includes(reason) ? 3_000 : 900;
    case GAME_TYPES.WALL_CHESS:
      return reason === 'win' || reason === 'limit' ? 3_400 : 1_000;
    case GAME_TYPES.UNO:
    case GAME_TYPES.LUDO:
      return reason === 'win' ? 3_200 : 900;
    default:
      return 0;
  }
}

export const EVENTS = {
  // Heartbeat & Sync
  PING: 'ping',
  PONG: 'pong',

  // Client -> Server
  CREATE_ROOM: 'create_room',
  JOIN_ROOM: 'join_room',
  RESUME_ROOM: 'resume_room',
  LEAVE_ROOM: 'leave_room',
  CANCEL_ROOM: 'cancel_room',
  SELECT_GAME: 'select_game',
  SOLO_PLAY: 'solo_play', // What I play alone while the room stays open, or null
  CANCEL_GAME_SELECT: 'cancel_game_select',
  UPDATE_SETTINGS: 'update_settings',
  PLAYER_READY: 'player_ready',
  PLAYER_UNREADY: 'player_unready',
  FORFEIT_GAME: 'forfeit_game',
  REQUEST_REMATCH: 'request_rematch',
  REQUEST_LOBBY: 'request_lobby',
  CHAT_MSG: 'chat_message',
  PICK_TEAM: 'pick_team',
  TAKE_SEAT: 'take_seat', // Spectator -> player
  STAND_UP: 'stand_up', // Player -> spectator, before a match; the host may also ask somebody else to: { id }
  KICK_MEMBER: 'kick_member',
  TRANSFER_HOST: 'transfer_host',
  LOCK_ROOM: 'lock_room',
  SET_PROFILE: 'set_profile', // My new name and character, between matches: { playerName, avatar }
  LINK_ACCOUNT: 'link_account', // { ticket } from /api/account/ticket, or { ticket: null } after signing out
  WISH_GAME: 'wish_game', // A guest asks the host for a game; the same game again takes it back
  SHUFFLE_TEAMS: 'shuffle_teams',
  VOICE_STATE: 'voice_state', // My microphone and speaker: { mic, ear, micTeam?, earTeam? }
  VOICE_ALLOW: 'voice_allow', // The host lets a spectator of a big room talk, or not any more: { id, on }
  VOICE_SIGNAL: 'voice_signal', // Passed on to one other person; both directions

  // Game Client -> Server
  MAKE_MOVE: 'make_move',
  OTHELLO_MOVE: 'othello_move',
  SENTENCE_SUBMIT_ANSWER: 'sentence_submit_answer',
  SENTENCE_SKIP: 'sentence_skip',
  WORD_SUBMIT_ANSWER: 'word_submit_answer',
  EWB_SUBMIT_LETTER: 'ewb_submit_letter',
  EWB_SUBMIT_WORD: 'ewb_submit_word',
  EWB_SKIP: 'ewb_skip',
  TANK_INPUT: 'tank_input',
  TANK_FIRE: 'tank_fire',
  SUMO_INPUT: 'sumo_input',
  SUMO_DASH: 'sumo_dash',
  SUMO_BRACE: 'sumo_brace',
  SUMO_THROW: 'sumo_throw',
  BOMB_INPUT: 'bomb_input',
  BOMB_PLACE: 'bomb_place',
  ICE_INPUT: 'ice_input',
  ICE_USE: 'ice_use',
  SOCCER_PICK: 'soccer_pick',
  SOCCER_INPUT: 'soccer_input',
  TUNNEL_PICK: 'tunnel_pick',
  TUNNEL_INPUT: 'tunnel_input',
  ALLEY_INPUT: 'alley_input',
  ALLEY_ACTION: 'alley_action', // Pick a thing, place it, or place nothing
  MOVING_INPUT: 'moving_input',
  MOVING_ACT: 'moving_act', // Take, drop or throw a thing
  ARCHER_INPUT: 'archer_input',
  ARCHER_SHOOT: 'archer_shoot',
  ARCHER_BLESS: 'archer_bless',
  POOL_AIM: 'pool_aim',
  POOL_SHOOT: 'pool_shoot',
  UNO_ACTION: 'uno_action',
  LUDO_ACTION: 'ludo_action',
  JUNGLE_MOVE: 'jungle_move',
  WALL_ACTION: 'wall_action',

  // Server -> Client
  ROOM_CREATED: 'room_created',
  JOIN_ERROR: 'join_error',
  ROOM_READY: 'room_ready',
  PLAYER_JOINED: 'player_joined',
  PLAYER_LEFT: 'player_left',
  RETURNED_TO_LOBBY: 'returned_to_lobby',
  ROOM_STATE_SYNC: 'room_state_sync',
  SETTINGS_UPDATED: 'settings_updated',
  GAME_SELECTED: 'game_selected',
  READY_UPDATE: 'ready_update',
  START_COUNTDOWN: 'start_countdown',
  GAME_STARTED: 'game_started',
  TURN_TIMER: 'turn_timer',
  ROOM_MEMBERS: 'room_members', // Host, players, spectators, teams and lock, after any change
  CHOICE_UPDATE: 'choice_update', // Votes for the next match and the time left
  REMOVED_FROM_ROOM: 'removed_from_room',
  SYSTEM_MSG: 'system_message',
  OPPONENT_RECONNECTING: 'opponent_reconnecting',
  OPPONENT_RECONNECTED: 'opponent_reconnected',
  OPPONENT_DISCONNECTED: 'opponent_disconnected',

  // Caro Server -> Client
  MOVE_MADE: 'move_made',
  TURN_UPDATE: 'turn_update',
  GAME_OVER: 'game_over',

  // Othello Server -> Client
  OTHELLO_MOVE_MADE: 'othello_move_made',
  OTHELLO_GAME_OVER: 'othello_game_over',

  // Sentence Scramble Server -> Client
  SENTENCE_ROUND_STARTED: 'sentence_round_started',
  SENTENCE_SUBMIT_RESULT: 'sentence_submit_result',
  SENTENCE_SKIP_RESULT: 'sentence_skip_result',
  SENTENCE_ROUND_REVEAL: 'sentence_round_reveal',
  SENTENCE_SCORE_UPDATE: 'sentence_score_update',
  SENTENCE_GAME_OVER: 'sentence_game_over',

  // Word Chain Server -> Client
  WORD_ROUND_STARTED: 'word_round_started',
  WORD_HP_UPDATE: 'word_hp_update',
  WORD_VALIDATION_RESULT: 'word_validation_result',
  WORD_GAME_OVER: 'word_game_over',

  // English Word Builder Server -> Client
  EWB_ROUND_STARTED: 'ewb_round_started',
  EWB_LETTER_SUBMITTED: 'ewb_letter_submitted',
  EWB_SOLVING_START: 'ewb_solving_start',
  EWB_WORD_RESULT: 'ewb_word_result',
  EWB_SKIP_UPDATE: 'ewb_skip_update',
  EWB_ROUND_END: 'ewb_round_end',
  EWB_GAME_OVER: 'ewb_game_over',

  // Ricochet Tanks Server -> Client
  TANK_ROUND_STARTED: 'tank_round_started',
  TANK_STATE: 'tank_state',
  TANK_EVENT: 'tank_event',
  TANK_ROUND_END: 'tank_round_end',
  TANK_GAME_OVER: 'tank_game_over',

  // Sumo Arena Server -> Client
  SUMO_ROUND_STARTED: 'sumo_round_started',
  SUMO_STATE: 'sumo_state',
  SUMO_EVENT: 'sumo_event',
  SUMO_ROUND_END: 'sumo_round_end',
  SUMO_GAME_OVER: 'sumo_game_over',

  // Bomb Arena Server -> Client
  BOMB_ROUND_STARTED: 'bomb_round_started',
  BOMB_STATE: 'bomb_state',
  BOMB_EVENT: 'bomb_event',
  BOMB_ROUND_END: 'bomb_round_end',
  BOMB_GAME_OVER: 'bomb_game_over',

  // Ice Cream Server -> Client
  ICE_STAGE_STARTED: 'ice_stage_started',
  ICE_STATE: 'ice_state',
  ICE_STAGE_END: 'ice_stage_end',
  ICE_QUIT: 'ice_quit',
  ICE_GAME_OVER: 'ice_game_over',

  // Head Soccer Server -> Client
  SOCCER_MATCH: 'soccer_match',
  SOCCER_STATE: 'soccer_state',
  SOCCER_GOAL: 'soccer_goal',
  SOCCER_QUIT: 'soccer_quit',
  SOCCER_GAME_OVER: 'soccer_game_over',

  // Lantern Run Server -> Client
  TUNNEL_RACE: 'tunnel_race',
  TUNNEL_STATE: 'tunnel_state',
  TUNNEL_RACE_END: 'tunnel_race_end',
  TUNNEL_QUIT: 'tunnel_quit',
  TUNNEL_GAME_OVER: 'tunnel_game_over',

  // Trap Alley Server -> Client
  ALLEY_VIEW: 'alley_view', // The whole match, after any change but the running itself
  ALLEY_STATE: 'alley_state',
  ALLEY_GAME_OVER: 'alley_game_over',

  // Moving House Server -> Client
  MOVING_STAGE_STARTED: 'moving_stage_started',
  MOVING_STATE: 'moving_state',
  MOVING_STAGE_END: 'moving_stage_end',
  MOVING_QUIT: 'moving_quit',
  MOVING_GAME_OVER: 'moving_game_over',

  // Puppet Archers Server -> Client
  ARCHER_MATCH: 'archer_match',
  ARCHER_STATE: 'archer_state',
  ARCHER_QUIT: 'archer_quit',
  ARCHER_GAME_OVER: 'archer_game_over',

  // Pool Server -> Client
  POOL_MATCH: 'pool_match',
  POOL_AIMING: 'pool_aiming',
  POOL_SHOT: 'pool_shot',
  POOL_TURN: 'pool_turn',
  POOL_GAME_OVER: 'pool_game_over',

  // UNO Server -> Client
  UNO_STATE: 'uno_state',
  UNO_GAME_OVER: 'uno_game_over',

  // Cờ cá ngựa Server -> Client
  LUDO_STATE: 'ludo_state',
  LUDO_GAME_OVER: 'ludo_game_over',

  // Cờ thú Server -> Client
  JUNGLE_STATE: 'jungle_state',
  JUNGLE_GAME_OVER: 'jungle_game_over',

  // Cờ chặn tường Server -> Client
  WALL_STATE: 'wall_state',
  WALL_GAME_OVER: 'wall_game_over',
};

/** The wanted character, or the first one nobody in the room has. */
export function pickFreeAvatar(wanted, players) {
  const taken = new Set(players.map((p) => p.avatar?.id));
  if (!taken.has(wanted.id)) return wanted;
  return AVATARS.find((a) => !taken.has(a.id)) || wanted;
}

export function sanitizeAvatar(avatar) {
  if (avatar && typeof avatar.id === 'string') {
    const found = AVATARS.find((a) => a.id === avatar.id);
    if (found) return found;
  }
  return AVATARS[0];
}
