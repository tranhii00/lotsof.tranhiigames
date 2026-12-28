// The accounts database (Cloudflare D1). It makes its own tables the first time it is used.

const SCHEMA = [
  // id never leaves the server; pub is what others in a room may see. name and avatar: as last used on any device
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, pub TEXT NOT NULL UNIQUE, name TEXT NOT NULL, avatar TEXT NOT NULL,
    profile_at INTEGER NOT NULL, created_at INTEGER NOT NULL
  ) WITHOUT ROWID`,
  // One account may get more ways to sign in later
  `CREATE TABLE IF NOT EXISTS identities (
    provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY (provider, subject)
  ) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS identities_user ON identities(user_id)',
  // Only the SHA-256 of a session token is stored. seen_day: written at most once a day
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL, seen_day INTEGER NOT NULL
  ) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)',
  // rev goes up with every write, so two devices cannot overwrite each other. day, writes: how often today
  `CREATE TABLE IF NOT EXISTS saves (
    user_id TEXT PRIMARY KEY, data TEXT NOT NULL, rev INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    day INTEGER NOT NULL, writes INTEGER NOT NULL
  ) WITHOUT ROWID`,
  'CREATE TABLE IF NOT EXISTS usage_daily (day INTEGER PRIMARY KEY, writes INTEGER NOT NULL)',
  // id is made when the match begins: recording it twice fails as a whole. people: JSON, only for showing
  `CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY, game TEXT NOT NULL, mode TEXT NOT NULL, started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL, people TEXT NOT NULL
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS match_players (
    user_id TEXT NOT NULL, ended_at INTEGER NOT NULL, match_id TEXT NOT NULL, result TEXT NOT NULL,
    PRIMARY KEY (user_id, ended_at, match_id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS player_stats (
    user_id TEXT NOT NULL, game TEXT NOT NULL, played INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL,
    draws INTEGER NOT NULL, streak INTEGER NOT NULL, best_streak INTEGER NOT NULL,
    PRIMARY KEY (user_id, game)
  ) WITHOUT ROWID`,
  // Head to head, always a < b
  `CREATE TABLE IF NOT EXISTS pair_stats (
    a TEXT NOT NULL, b TEXT NOT NULL, game TEXT NOT NULL, a_wins INTEGER NOT NULL, b_wins INTEGER NOT NULL,
    draws INTEGER NOT NULL, last_at INTEGER NOT NULL,
    PRIMARY KEY (a, b, game), CHECK (a < b)
  ) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS pair_b ON pair_stats(b)',
];

/** Runs fn(db); a brand-new database gets its tables first. */
export async function withDb(env, fn) {
  try {
    return await fn(env.DB);
  } catch (err) {
    if (!/no such table/i.test(String(err?.message))) throw err;
    await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
    return fn(env.DB);
  }
}

// D1's free plan allows 100,000 written rows a day for the whole Cloudflare account, and other projects live there too.
// Saves and match history stop well before that; both catch up the next day.
const WRITES_FOR_SAVES = 40_000;
const WRITES_FOR_LOGIN = 50_000;

export const dayOf = (ms) => Math.floor(ms / 86_400_000);

export async function mayWrite(db, now, kind = 'save') {
  const row = await db.prepare('SELECT writes FROM usage_daily WHERE day = ?').bind(dayOf(now)).first();
  return (row?.writes ?? 0) < (kind === 'login' ? WRITES_FOR_LOGIN : WRITES_FOR_SAVES);
}

/** Goes into the same batch as the rows it counts. */
export const countWrites = (db, now, rows) =>
  db
    .prepare('INSERT INTO usage_daily (day, writes) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET writes = writes + ?2')
    .bind(dayOf(now), rows + 1);

export const isTaken = (err) => /UNIQUE constraint/i.test(String(err?.message));
