// Who plays on which side. The room keeps one map { [playerId]: 'A' | 'B' } for every game with teams.
import { GAME_TYPES, TEAM_LABELS } from './protocol.js';

export const TEAMS = ['A', 'B'];
const TEAM_SIZE = 2;

/** Games with a setting 'ffa' | '2v2'. */
export const TEAM_MODE_GAMES = [GAME_TYPES.RICOCHET_TANKS, GAME_TYPES.UNO, GAME_TYPES.LUDO, GAME_TYPES.PUPPET_ARCHERS, GAME_TYPES.WALL_CHESS];

/** Do the players of this match choose sides? */
export function usesTeams(gameType, settings, playerCount) {
  if (gameType === GAME_TYPES.HEAD_SOCCER) return playerCount >= 2;
  if (gameType === GAME_TYPES.ICE_CREAM) return settings?.mode === 'hunt' && playerCount >= 2;
  if (gameType === GAME_TYPES.POOL) return settings?.mode === 'eight' && playerCount >= 3;
  if (TEAM_MODE_GAMES.includes(gameType)) return settings?.teamMode === '2v2' && playerCount === 4;
  return false;
}

/** Teams that can start: keeps the wishes that fit, everybody else goes to the smaller side. ids are in seat order. */
export function balanceTeams(ids, wanted = {}) {
  const cap = ids.length <= 2 ? 1 : TEAM_SIZE;
  const count = { A: 0, B: 0 };
  const teams = {};
  const put = (id, team) => {
    teams[id] = team;
    count[team] += 1;
  };
  for (const id of ids) if (TEAMS.includes(wanted[id]) && count[wanted[id]] < cap) put(id, wanted[id]);
  for (const id of ids) if (!teams[id]) put(id, count.A <= count.B ? 'A' : 'B');
  return teams;
}

/** Moves one player. Sides may be uneven while people are choosing; two players simply trade sides. */
export function pickTeam(ids, teams, id, team) {
  const next = { ...balanceTeams(ids), ...teams, [id]: team };
  if (ids.length === 2) next[ids.find((other) => other !== id)] = team === 'A' ? 'B' : 'A';
  return next;
}

/** Why the match cannot start with these teams, or null. */
export function teamProblem(ids, teams) {
  for (const team of TEAMS) {
    const size = ids.filter((id) => teams?.[id] === team).length;
    if (size > TEAM_SIZE) return `${TEAM_LABELS[team]} đang ${size} người, chuyển bớt ${size - TEAM_SIZE} người qua bên kia nha.`;
    if (size === 0) return `${TEAM_LABELS[team]} chưa có ai.`;
  }
  return null;
}

/** Seat order that alternates between the sides, so partners do not start next to each other's enemies by chance. */
export function alternateTeams(ids, teams) {
  if (!teams) return ids;
  const sides = TEAMS.map((team) => ids.filter((id) => teams[id] === team));
  return ids.flatMap((_, i) => sides.map((side) => side[i]).filter(Boolean));
}
