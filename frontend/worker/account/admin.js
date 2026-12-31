// The page of the site's owner: who is online, everybody with an account, and all matches. Reading only.
// ADMIN_PUBS is a secret of the Worker: the public codes of the accounts that may look, separated by commas.
import { isPub } from '../../shared/friends.js';
import { withDb } from './db.js';

const PEOPLE = 500;
const PAGE = 40;

const hubOf = (env) => env.FRIENDS?.getByName('all');

export async function isOwner(env, user, dev = false) {
  const codes = String(env.ADMIN_PUBS || '').split(/[\s,]+/).filter(isPub);
  if (codes.includes(user.pub)) return true;
  if (!dev) return false;
  // On this computer there is no secret: the test login "quanly" is the owner
  return withDb(env, async (db) => Boolean(await db.prepare("SELECT 1 AS yes FROM identities WHERE provider = 'dev' AND subject = 'quanly' AND user_id = ?").bind(user.id).first()));
}

const online = async (env) => ({ now: Date.now(), online: (await hubOf(env)?.whoIsHere()) || [] });

/** day: the last day they came, for people whose visits were not written down yet. */
async function people(env) {
  const [rows, latest] = await Promise.all([
    withDb(env, (db) =>
      db
        .prepare(
          `SELECT u.pub, u.name, u.avatar, u.created_at AS since,
             (SELECT MAX(seen_day) FROM sessions WHERE user_id = u.id) AS day,
             (SELECT SUM(played) FROM player_stats WHERE user_id = u.id) AS played
           FROM users u ORDER BY u.created_at DESC LIMIT ${PEOPLE}`
        )
        .all()
    ),
    hubOf(env)?.lastVisits(),
  ]);
  const list = rows.results.map((r) => ({ ...r, played: r.played || 0, seen: latest?.[r.pub]?.seen || null, here: Boolean(latest?.[r.pub]?.here) }));
  const lastOf = (p) => (p.here ? Infinity : p.seen || (p.day ? p.day * 86_400_000 : p.since));
  return { people: list.sort((a, b) => (lastOf(b) > lastOf(a) ? 1 : lastOf(b) < lastOf(a) ? -1 : 0)) };
}

async function person(env, url, profileOf) {
  const pub = url.searchParams.get('pub');
  if (!isPub(pub)) return null;
  const user = await withDb(env, (db) => db.prepare('SELECT id, pub, name, avatar, created_at AS since FROM users WHERE pub = ?').bind(pub).first());
  if (!user) return null;
  const [book, visits] = await Promise.all([profileOf(env, user, 60), hubOf(env)?.visitsOf(pub)]);
  const { id: _, ...shown } = user; // The id of an account never leaves the server
  return { ...shown, games: book.games, recent: book.recent, visits: visits || [] };
}

async function matches(env, url) {
  const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
  const game = String(url.searchParams.get('game') || '').slice(0, 40);
  const { results } = await withDb(env, (db) =>
    db
      .prepare('SELECT id, game, mode, started_at AS began, ended_at AS ended, people FROM matches WHERE ended_at < ?1 AND (?2 = \'\' OR game = ?2) ORDER BY ended_at DESC LIMIT ?3')
      .bind(before, game, PAGE + 1)
      .all()
  );
  return {
    more: results.length > PAGE,
    matches: results.slice(0, PAGE).map(({ people: list, ...m }) => ({ ...m, people: JSON.parse(list).map((p) => ({ pub: p.p, name: p.n, avatar: p.a, result: p.r })) })),
  };
}

/** The answer, or null when there is nothing under that name. */
export async function adminPage(env, what, url, profileOf) {
  if (what === 'online') return online(env);
  if (what === 'people') return people(env);
  if (what === 'person') return person(env, url, profileOf);
  if (what === 'matches') return matches(env, url);
  return null;
}
