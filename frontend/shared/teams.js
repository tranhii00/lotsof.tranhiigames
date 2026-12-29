// Who plays on which side. The room keeps one map { [playerId]: 'A' | 'B' | ... } for every game with teams.
import { GAME_TYPES, TEAM_LABELS } from './protocol.js';

/** The two sides of the games that only know two. */
export const TEAMS = ['A', 'B'];
/** Every side there can be, in the games for a full table. */
export const ALL_TEAMS = ['A', 'B', 'C', 'D', 'E'];

/** Games up to ten people, where the host also chooses how many teams there are: { teamMode: 'ffa' | 'teams', teamCount }. */
export const BIG_TEAM_GAMES = [GAME_TYPES.UNO, GAME_TYPES.SUMO_ARENA, GAME_TYPES.LANTERN_RUN];
/** Games with a setting 'ffa' | '2v2' (or 'teams'). */
export const TEAM_MODE_GAMES = [GAME_TYPES.RICOCHET_TANKS, GAME_TYPES.LUDO, GAME_TYPES.PUPPET_ARCHERS, GAME_TYPES.WALL_CHESS, ...BIG_TEAM_GAMES];

/** How many teams a match with these settings has; 0 when everybody plays alone. Nobody is ever a team of one by choice. */
export function teamCountOf(gameType, settings, playerCount) {
  const two = (yes) => (yes ? 2 : 0);
  if (gameType === GAME_TYPES.HEAD_SOCCER) return two(playerCount >= 2);
  if (gameType === GAME_TYPES.ICE_CREAM) return two(settings?.mode === 'hunt' && playerCount >= 2);
  if (gameType === GAME_TYPES.POOL) return two(settings?.mode === 'eight' && playerCount >= 3);
  if (BIG_TEAM_GAMES.includes(gameType)) {
    if (!['teams', '2v2'].includes(settings?.teamMode) || playerCount < 4) return 0;
    return Math.min(settings.teamCount || 2, ALL_TEAMS.length, Math.floor(playerCount / 2));
  }
  if (TEAM_MODE_GAMES.includes(gameType)) return two(settings?.teamMode === '2v2' && playerCount === 4);
  return 0;
}

/** Do the players of this match choose sides? */
export const usesTeams = (gameType, settings, playerCount) => teamCountOf(gameType, settings, playerCount) > 0;

/** Teams that can start: keeps the wishes that fit, everybody else goes to the smallest side. ids are in seat order. */
export function balanceTeams(ids, wanted = {}, teamCount = 2) {
  const sides = ALL_TEAMS.slice(0, teamCount);
  const small = Math.floor(ids.length / teamCount);
  let extra = ids.length % teamCount; // So many teams have one person more than the others
  const count = Object.fromEntries(sides.map((team) => [team, 0]));
  const teams = {};
  const fits = (team) => count[team] < small || (count[team] === small && extra > 0);
  const put = (id, team) => {
    if (count[team] === small) extra -= 1;
    teams[id] = team;
    count[team] += 1;
  };
  for (const id of ids) if (sides.includes(wanted?.[id]) && fits(wanted[id])) put(id, wanted[id]);
  for (const id of ids) if (!teams[id]) put(id, sides.filter(fits).reduce((a, b) => (count[b] < count[a] ? b : a)));
  return teams;
}

/**
 * Who has a teammate, and on which side: { [playerId]: 'A' | 'B' | ... }, or null when nobody does.
 * This is what "only my team" means for voices and messages; `teams` itself is also filled in games without teams.
 */
export function sidesOf(gameType, settings, ids, teams = {}) {
  if (!usesTeams(gameType, settings, ids.length)) return null;
  const paired = ids.filter((id) => teams[id] && ids.some((other) => other !== id && teams[other] === teams[id]));
  return paired.length > 0 ? Object.fromEntries(paired.map((id) => [id, teams[id]])) : null;
}

/** Everybody gets a side by chance, and at least one person gets another teammate than before. */
export function shuffleTeams(ids, teams = {}, teamCount = 2, random = Math.random) {
  const partners = (map) => ids.map((id) => ids.findIndex((other) => map[other] === map[id])).join();
  let next = teams;
  for (let i = 0; i < 20; i++) {
    const order = ids.map((id) => [random(), id]).sort((a, b) => a[0] - b[0]);
    next = balanceTeams(order.map(([, id]) => id), {}, teamCount);
    if (ids.length < 3 || partners(next) !== partners(teams)) break;
  }
  return next;
}

/** Moves one player. Sides may be uneven while people are choosing; two players simply trade sides. */
export function pickTeam(ids, teams, id, team, teamCount = 2) {
  const next = { ...balanceTeams(ids, {}, teamCount), ...teams, [id]: team };
  if (ids.length === 2) next[ids.find((other) => other !== id)] = team === 'A' ? 'B' : 'A';
  return next;
}

/** Why the match cannot start with these teams, or null. */
export function teamProblem(ids, teams, teamCount = 2) {
  const [least, most] = [Math.floor(ids.length / teamCount), Math.ceil(ids.length / teamCount)];
  const sizes = ALL_TEAMS.slice(0, teamCount).map((team) => [team, ids.filter((id) => teams?.[id] === team).length]);
  const big = sizes.find(([, size]) => size > most);
  if (big) return `${TEAM_LABELS[big[0]]} đang ${big[1]} người, chuyển bớt ${big[1] - most} người qua ${teamCount > 2 ? 'đội khác' : 'bên kia'} nha.`;
  const small = sizes.find(([, size]) => size < least || size === 0);
  if (!small) return null;
  return small[1] === 0 ? `${TEAM_LABELS[small[0]]} chưa có ai.` : `${TEAM_LABELS[small[0]]} mới có ${small[1]} người, thêm ${least - small[1]} người nữa nha.`;
}

/** Seat order that alternates between the sides, so partners do not start next to each other's enemies by chance. */
export function alternateTeams(ids, teams) {
  if (!teams) return ids;
  const sides = ALL_TEAMS.map((team) => ids.filter((id) => teams[id] === team)).sort((a, b) => b.length - a.length);
  return ids.flatMap((_, i) => sides.map((side) => side[i]).filter(Boolean));
}
