// Match history: what a finished match means for each account, and writing it down exactly once.
import { teamCountOf, balanceTeams } from '../../shared/teams.js';
import { countWrites, isTaken, mayWrite, withDb } from './db.js';

const TOO_SHORT_MS = 30_000; // Two people, one gives up at once: probably the wrong game, not a match

/** Begins with the match. Kept inside the room, never sent to anybody. */
export function openLog(room, ids, now = Date.now()) {
  const settings = room.settings?.[room.selectedGame] || {};
  const teamCount = teamCountOf(room.selectedGame, settings, ids.length);
  const teams = teamCount ? balanceTeams(ids, room.teams, teamCount) : null;
  return {
    id: crypto.randomUUID(),
    game: room.selectedGame,
    mode: String(settings.teamMode && settings.teamMode !== 'ffa' && (teamCount || settings.teamMode !== 'teams') ? settings.teamMode : settings.mode || ''),
    startedAt: now,
    people: ids.map((id) => ({ id, name: room.players[id].name, avatar: room.players[id].avatar?.id || '', team: teams?.[id] || null })),
    winners: [],
    quit: {}, // { [id]: 'forfeit' | 'left' | 'timeout' | 'kicked' }
  };
}

/** Accounts are read as late as possible, so somebody who signed in during the match still counts. */
export function noteAccounts(log, accounts) {
  for (const p of log.people) if (accounts?.[p.id]) p.account = accounts[p.id];
}

/**
 * What goes into the books, or null when nothing should: nobody has an account, one account sat on two seats, or two
 * people never really finished (network trouble, removed by the host, given up within half a minute).
 */
export function judge(log, now = Date.now()) {
  const { quit, winners } = log;
  const people = log.people.filter((p) => quit[p.id] !== 'kicked');
  const known = people.filter((p) => p.account);
  if (known.length === 0 || new Set(known.map((p) => p.account.u)).size < known.length) return null;
  if (log.people.length < 3 && Object.keys(quit).length > 0) {
    if (people.length < 2 || Object.values(quit).includes('timeout') || now - log.startedAt < TOO_SHORT_MS) return null;
  }
  const coop = log.mode === 'coop';
  const resultOf = (p) => {
    if (coop) return 'coop';
    if (quit[p.id]) return 'loss';
    if (winners.length === 0) return 'draw';
    return winners.includes(p.id) ? 'win' : 'loss';
  };
  const done = people.map((p) => ({ ...p, result: resultOf(p) }));

  const pairs = [];
  for (let i = 0; i < done.length; i++) {
    for (let j = i + 1; j < done.length; j++) {
      const [x, y] = [done[i], done[j]];
      if (coop || !x.account || !y.account || (x.team && x.team === y.team)) continue;
      const decided = x.result !== y.result && [x.result, y.result].includes('win');
      const drawn = x.result === 'draw' && y.result === 'draw';
      if (!decided && !drawn) continue; // Two people who both lost to a third learn nothing about each other
      const [a, b] = x.account.u < y.account.u ? [x, y] : [y, x];
      pairs.push({ a: a.account.u, b: b.account.u, aWin: a.result === 'win' ? 1 : 0, bWin: b.result === 'win' ? 1 : 0, draw: drawn ? 1 : 0 });
    }
  }
  return {
    id: log.id,
    game: log.game,
    mode: log.mode,
    startedAt: log.startedAt,
    endedAt: now,
    people: done.map((p) => ({ p: p.account?.p || null, n: p.name, a: p.avatar, t: p.team, r: p.result })),
    players: done.filter((p) => p.account).map((p) => ({ u: p.account.u, result: p.result })),
    pairs,
  };
}

const STAT = `INSERT INTO player_stats (user_id, game, played, wins, losses, draws, streak, best_streak)
  VALUES (?1, ?2, 1, ?3, ?4, ?5, ?3, ?3)
  ON CONFLICT (user_id, game) DO UPDATE SET played = played + 1, wins = wins + ?3, losses = losses + ?4, draws = draws + ?5,
    streak = CASE WHEN ?3 = 1 THEN streak + 1 ELSE 0 END,
    best_streak = MAX(best_streak, CASE WHEN ?3 = 1 THEN streak + 1 ELSE 0 END)`;
const PAIR = `INSERT INTO pair_stats (a, b, game, a_wins, b_wins, draws, last_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
  ON CONFLICT (a, b, game) DO UPDATE SET a_wins = a_wins + ?4, b_wins = b_wins + ?5, draws = draws + ?6, last_at = MAX(last_at, ?7)`;

/** 'saved' | 'known' (already in the books) | 'gone' (all accounts deleted) | 'later' (today's quota is used up) */
export async function saveMatch(env, m, now = Date.now()) {
  return withDb(env, async (db) => {
    if (!(await mayWrite(db, now))) return 'later';
    const ids = m.players.map((p) => p.u);
    const { results } = await db
      .prepare(`SELECT id FROM users WHERE id IN (${ids.map(() => '?').join(', ')})`)
      .bind(...ids)
      .all();
    const alive = new Set(results.map((r) => r.id)); // Somebody may have deleted the account meanwhile
    const players = m.players.filter((p) => alive.has(p.u));
    const pairs = m.pairs.filter((p) => alive.has(p.a) && alive.has(p.b));
    if (players.length === 0) return 'gone';
    try {
      await db.batch([
        // A plain INSERT: a match that is already there makes the whole batch fail, so nothing is counted twice
        db
          .prepare('INSERT INTO matches (id, game, mode, started_at, ended_at, people) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(m.id, m.game, m.mode, m.startedAt, m.endedAt, JSON.stringify(m.people)),
        ...players.flatMap((p) => [
          db.prepare('INSERT INTO match_players (user_id, ended_at, match_id, result) VALUES (?, ?, ?, ?)').bind(p.u, m.endedAt, m.id, p.result),
          db.prepare(STAT).bind(p.u, m.game, Number(p.result === 'win'), Number(p.result === 'loss'), Number(p.result === 'draw')),
        ]),
        ...pairs.map((p) => db.prepare(PAIR).bind(p.a, p.b, m.game, p.aWin, p.bWin, p.draw, m.endedAt)),
        countWrites(db, now, 1 + players.length * 2 + pairs.length * 2),
      ]);
      return 'saved';
    } catch (err) {
      if (isTaken(err)) return 'known';
      throw err;
    }
  });
}
