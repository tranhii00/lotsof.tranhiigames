// Accounts: signing in with Google, the login cookie, saved progress, and everybody's own history.
// Everything lives under /api/account/ of the page's own address, so the login cookie never leaves that address.
import { FRIENDS_ROOM } from '../../shared/friends.js';
import { AVATARS } from '../../shared/protocol.js';
import { mergeProgress, progressText } from '../../shared/saves.js';
import { adminPage, isOwner } from './admin.js';
import { fromBase64Url, makeTicket, randomCode, sha256, toBase64Url } from './crypto.js';
import { countWrites, dayOf, isTaken, mayWrite, withDb } from './db.js';

const HOME = 'raymondgame.pages.dev'; // The one public address where people sign in
const SESSION_MS = 90 * 86_400_000;
const OAUTH_S = 600;
const SAVES_A_DAY = 60;
const MAX_BODY = 20_000;
const GONE_NAME = 'Người chơi đã xóa';

const isLocal = (url) => ['localhost', '127.0.0.1'].includes(url.hostname);
const isDev = (url) => Boolean(import.meta.env?.DEV) && isLocal(url);
const hasGoogle = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** Without a database or Google's keys, at any other address, or with ACCOUNTS_OFF set, the page shows no login at all. */
const isOpen = (env, url) => Boolean(env.DB) && !env.ACCOUNTS_OFF && (url.host === HOME || isLocal(url)) && (hasGoogle(env) || isDev(url));

// ── Answers and cookies ──────────────────────────────────────────
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

function goTo(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

// __Host-: the browser only takes it over https, for exactly this address. localhost has no https.
const cookieName = (url, name) => (url.protocol === 'https:' ? `__Host-${name}` : name);

function setCookie(url, name, value, seconds) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(url, name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
}

function readCookie(request, url, name) {
  const wanted = `${cookieName(url, name)}=`;
  const found = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(wanted));
  return found ? found.slice(wanted.length) : '';
}

/** Only a path on this site: a login link must not send anybody somewhere else. */
export function safeBack(raw, origin) {
  try {
    const to = new URL(String(raw || '/'), origin);
    return to.origin === origin ? to.pathname + to.search + to.hash : '/';
  } catch {
    return '/';
  }
}

const withResult = (back, origin, result) => {
  const to = new URL(back, origin);
  to.searchParams.set('login', result);
  return to.pathname + to.search + to.hash;
};

// ── Who is it ────────────────────────────────────────────────────
/** { user, cookie } where cookie is set once a day to keep an active login alive, or null. */
async function whoIs(request, env, url, now = Date.now()) {
  const token = readCookie(request, url, 'sid');
  if (!token) return null;
  const hash = await sha256(token);
  return withDb(env, async (db) => {
    const row = await db
      .prepare(
        `SELECT s.expires_at, s.seen_day, u.id, u.pub, u.name, u.avatar, u.profile_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
      )
      .bind(hash)
      .first();
    if (!row || row.expires_at <= now) return null;
    let cookie = null;
    if (row.seen_day !== dayOf(now) && (await mayWrite(db, now))) {
      await db.batch([
        db.prepare('UPDATE sessions SET expires_at = ?, seen_day = ? WHERE token_hash = ?').bind(now + SESSION_MS, dayOf(now), hash),
        countWrites(db, now, 1),
      ]);
      cookie = setCookie(url, 'sid', token, SESSION_MS / 1000);
    }
    return { user: row, hash, cookie };
  });
}

/** The account behind this way of signing in; the first time it makes one. */
async function findOrMakeUser(db, provider, subject, now) {
  const find = () => db.prepare('SELECT user_id FROM identities WHERE provider = ? AND subject = ?').bind(provider, subject).first();
  const known = await find();
  if (known) return known.user_id;
  const id = randomCode(16);
  try {
    await db.batch([
      db.prepare('INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?)').bind(provider, subject, id, now),
      // No name is asked from Google: the page sends the one already used in the games
      db.prepare("INSERT INTO users (id, pub, name, avatar, profile_at, created_at) VALUES (?, ?, '', ?, 0, ?)").bind(id, randomCode(9), AVATARS[0].id, now),
      countWrites(db, now, 4),
    ]);
    return id;
  } catch (err) {
    if (!isTaken(err)) throw err;
    return (await find()).user_id; // The same person signed in twice at the same moment
  }
}

/** Set-Cookie for a new login, or null when today's quota is used up. */
async function openSession(env, url, provider, subject, now = Date.now()) {
  const token = randomCode(32);
  const hash = await sha256(token);
  return withDb(env, async (db) => {
    if (!(await mayWrite(db, now, 'login'))) return null;
    const id = await findOrMakeUser(db, provider, subject, now);
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(id, now),
      db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, seen_day) VALUES (?, ?, ?, ?, ?)').bind(hash, id, now, now + SESSION_MS, dayOf(now)),
      countWrites(db, now, 2),
    ]);
    return setCookie(url, 'sid', token, SESSION_MS / 1000);
  });
}

// ── Google (authorization code with PKCE) ────────────────────────
const callbackOf = (url) => `${url.origin}/api/account/google/callback`;

async function startGoogle(env, url) {
  const [state, nonce, verifier] = [randomCode(24), randomCode(24), randomCode(48)];
  const back = safeBack(url.searchParams.get('back'), url.origin);
  const memo = toBase64Url(new TextEncoder().encode(JSON.stringify({ state, nonce, verifier, back })));
  const to = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  to.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: callbackOf(url),
    response_type: 'code',
    scope: 'openid', // Neither the name nor the e-mail address
    state,
    nonce,
    code_challenge: await sha256(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return goTo(to.toString(), [setCookie(url, 'oauth', memo, OAUTH_S)]);
}

/** Google's lasting number for this person. The token came straight from Google over https, so its signature needs no check. */
export function readIdToken(idToken, { clientId, nonce }, now = Date.now()) {
  const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(String(idToken).split('.')[1])));
  const fine =
    ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) &&
    claims.aud === clientId &&
    claims.nonce === nonce &&
    claims.exp * 1000 > now &&
    typeof claims.sub === 'string' &&
    claims.sub.length > 0;
  if (!fine) throw new Error('bad id token');
  return claims.sub;
}

async function finishGoogle(request, env, url) {
  const forget = setCookie(url, 'oauth', '', 0);
  let back = '/';
  const end = (result, cookie) => goTo(withResult(back, url.origin, result), cookie ? [forget, cookie] : [forget]);
  try {
    const memo = JSON.parse(new TextDecoder().decode(fromBase64Url(readCookie(request, url, 'oauth'))));
    back = safeBack(memo.back, url.origin);
    if (!memo.state || memo.state !== url.searchParams.get('state')) return end('failed');
    if (url.searchParams.get('error')) return end('cancelled');
    const answer = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: url.searchParams.get('code') || '',
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: callbackOf(url),
        code_verifier: memo.verifier,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!answer.ok) throw new Error(`Google said ${answer.status}`);
    const { id_token: idToken } = await answer.json();
    const subject = readIdToken(idToken, { clientId: env.GOOGLE_CLIENT_ID, nonce: memo.nonce });
    const cookie = await openSession(env, url, 'google', subject);
    return cookie ? end('ok', cookie) : end('busy');
  } catch (err) {
    console.error('Google login:', err?.message); // Never the code, the token or the person
    return end('failed');
  }
}

// ── Progress ─────────────────────────────────────────────────────
/** The newer name wins, so a change on one device reaches the others; an empty one never replaces anything. */
function newerProfile(user, sent, now) {
  const name = (typeof sent?.name === 'string' && sent.name.trim().slice(0, 20)) || user.name;
  const avatar = AVATARS.some((a) => a.id === sent?.avatar) ? sent.avatar : user.avatar;
  const at = Number.isInteger(sent?.at) ? Math.min(sent.at, now) : 0;
  const first = user.profile_at === 0 || (!user.name && Boolean(name)); // An account without a name takes the first one, whatever the clock of the device says
  if (!sent || (!first && at <= user.profile_at) || (name === user.name && avatar === user.avatar)) return null;
  return { name, avatar, at: Math.max(at, user.profile_at + 1) };
}

async function sync(env, user, body, now = Date.now()) {
  return withDb(env, async (db) => {
    const profile = newerProfile(user, body.profile, now);
    const shown = profile || { name: user.name, avatar: user.avatar, at: user.profile_at };
    for (let tries = 0; tries < 4; tries++) {
      const row = await db.prepare('SELECT data, rev, updated_at, day, writes FROM saves WHERE user_id = ?').bind(user.id).first();
      const before = row ? JSON.parse(row.data) : {};
      const progress = mergeProgress(before, body.progress);
      const data = progressText(progress);
      const changed = data !== progressText(before);
      const answer = { progress, profile: shown, savedAt: row?.updated_at ?? null };
      if (!changed && !profile) return answer;

      const today = row?.day === dayOf(now) ? row.writes : 0;
      if (today >= SAVES_A_DAY || !(await mayWrite(db, now))) return { ...answer, profile: { name: user.name, avatar: user.avatar, at: user.profile_at }, paused: true };
      const write = row
        ? db.prepare('UPDATE saves SET data = ?, rev = rev + 1, updated_at = ?, day = ?, writes = ? WHERE user_id = ? AND rev = ?').bind(data, now, dayOf(now), today + 1, user.id, row.rev)
        : db.prepare('INSERT INTO saves (user_id, data, rev, updated_at, day, writes) VALUES (?, ?, 1, ?, ?, 1) ON CONFLICT DO NOTHING').bind(user.id, data, now, dayOf(now));
      const [written] = await db.batch([
        write,
        ...(profile ? [db.prepare('UPDATE users SET name = ?, avatar = ?, profile_at = ? WHERE id = ?').bind(profile.name, profile.avatar, profile.at, user.id)] : []),
        countWrites(db, now, profile ? 2 : 1),
      ]);
      if (written.meta.changes > 0) return { ...answer, savedAt: now };
      // Another device was faster: merge again with what it wrote
    }
    throw new Error('save kept colliding');
  });
}

// ── My own numbers ───────────────────────────────────────────────
const PAIRS = `SELECT b AS other, game, a_wins AS wins, b_wins AS losses, draws, last_at FROM pair_stats WHERE a = ?1
  UNION ALL SELECT a, game, b_wins, a_wins, draws, last_at FROM pair_stats WHERE b = ?1`;

async function profileOf(env, user, matches = 20) {
  return withDb(env, async (db) => {
    const [games, rivals, recent] = await db.batch([
      db.prepare('SELECT game, played, wins, losses, draws, streak, best_streak AS best FROM player_stats WHERE user_id = ? ORDER BY played DESC').bind(user.id),
      db
        .prepare(
          `SELECT u.name, u.avatar, SUM(p.wins) AS wins, SUM(p.losses) AS losses, SUM(p.draws) AS draws, MAX(p.last_at) AS last
           FROM (${PAIRS}) p JOIN users u ON u.id = p.other GROUP BY p.other ORDER BY last DESC LIMIT 30`
        )
        .bind(user.id),
      db
        .prepare(
          `SELECT m.game, m.mode, p.result, p.ended_at AS at, m.people FROM match_players p JOIN matches m ON m.id = p.match_id
           WHERE p.user_id = ? ORDER BY p.ended_at DESC LIMIT ?`
        )
        .bind(user.id, matches),
    ]);
    return {
      games: games.results,
      rivals: rivals.results,
      recent: recent.results.map(({ people, ...m }) => ({
        ...m,
        others: JSON.parse(people).filter((p) => p.p !== user.pub).map((p) => ({ name: p.n, avatar: p.a, result: p.r })),
      })),
    };
  });
}

/** Me against the people in this room: { [pub]: { wins, losses, draws } }. Nobody can ask about two others. */
async function versus(env, user, url) {
  const pubs = [...new Set((url.searchParams.get('with') || '').split(','))].filter((p) => /^[\w-]{12}$/.test(p) && p !== user.pub).slice(0, 8);
  if (pubs.length === 0) return {};
  return withDb(env, async (db) => {
    const { results } = await db
      .prepare(
        `SELECT u.pub, SUM(p.wins) AS wins, SUM(p.losses) AS losses, SUM(p.draws) AS draws
         FROM users u JOIN (${PAIRS}) p ON p.other = u.id WHERE u.pub IN (${pubs.map((_, i) => `?${i + 2}`).join(', ')}) GROUP BY u.pub`
      )
      .bind(user.id, ...pubs)
      .all();
    return Object.fromEntries(results.map(({ pub, ...r }) => [pub, r]));
  });
}

/** Everything goes, except that the matches of the others stay, without this person's name in them. */
async function deleteUser(env, user, now = Date.now()) {
  await withDb(env, (db) =>
    db.batch([
      db
        .prepare(
          `UPDATE matches SET people = (
             SELECT json_group_array(json(CASE WHEN json_extract(value, '$.p') = ?1
               THEN json_set(value, '$.p', NULL, '$.n', ?2, '$.a', '') ELSE value END))
             FROM json_each(matches.people)
           ) WHERE id IN (SELECT match_id FROM match_players WHERE user_id = ?3)`
        )
        .bind(user.pub, GONE_NAME, user.id),
      ...['match_players', 'player_stats', 'saves', 'sessions', 'identities'].map((t) => db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(user.id)),
      db.prepare('DELETE FROM pair_stats WHERE a = ?1 OR b = ?1').bind(user.id),
      db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
      countWrites(db, now, 20),
    ])
  );
}

// ── The door ─────────────────────────────────────────────────────
async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const body = JSON.parse(text || '{}');
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

async function route(request, env, url) {
  const what = `${request.method} ${url.pathname.slice('/api/account/'.length)}`;
  if (!isOpen(env, url)) return what === 'GET me' ? json({ enabled: false }) : json({ error: 'off' }, 404);

  if (what === 'GET google/start' && hasGoogle(env)) return startGoogle(env, url);
  if (what === 'GET google/callback' && hasGoogle(env)) return finishGoogle(request, env, url);
  if (what === 'GET dev-login' && isDev(url)) {
    const cookie = await openSession(env, url, 'dev', url.searchParams.get('as') || 'thu');
    return goTo(withResult(safeBack(url.searchParams.get('back'), url.origin), url.origin, 'ok'), [cookie]);
  }

  // Another site can make a browser send the cookie along, but not this header
  if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) return json({ error: 'origin' }, 403);
  const who = await whoIs(request, env, url);
  const headers = who?.cookie ? { 'Set-Cookie': who.cookie } : {};

  if (what === 'GET me') {
    const user = who && { pub: who.user.pub, name: who.user.name, avatar: who.user.avatar };
    return json({ enabled: true, google: hasGoogle(env), user }, 200, headers);
  }
  if (!who) return json({ error: 'login' }, 401);
  const { user } = who;

  if (what === 'GET profile') return json(await profileOf(env, user), 200, headers);
  if (what === 'GET versus') return json(await versus(env, user, url), 200, headers);
  if (what.startsWith('GET admin/')) {
    if (!(await isOwner(env, user, isDev(url)))) return json({ error: 'owner' }, 403, headers);
    const page = await adminPage(env, what.slice('GET admin/'.length), url, profileOf);
    return page ? json(page, 200, headers) : json({ error: 'unknown' }, 404, headers);
  }
  if (request.method !== 'POST') return json({ error: 'unknown' }, 404);
  const body = await readBody(request);
  if (!body) return json({ error: 'body' }, 400);

  if (what === 'POST sync') return json(await sync(env, user, body), 200, headers);
  if (what === 'POST ticket') {
    const [room, client] = [String(body.room || ''), String(body.client || '')];
    const friends = room === FRIENDS_ROOM;
    if (!(friends || /^[A-Z0-9]{6}$/.test(room)) || !client || client.length > 64) return json({ error: 'body' }, 400);
    const shown = friends ? { n: user.name, a: user.avatar } : {};
    return json({ ticket: await makeTicket(env, { u: user.id, p: user.pub, ...shown, room, client }) }, 200, headers);
  }
  const bye = { 'Set-Cookie': setCookie(url, 'sid', '', 0) };
  if (what === 'POST logout') {
    await withDb(env, (db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(who.hash).run());
    return json({ ok: true }, 200, bye);
  }
  if (what === 'POST logout-all') {
    await withDb(env, (db) => db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run());
    await env.FRIENDS?.getByName('all').disconnect(user.pub).catch((err) => console.error('friends:', err?.message));
    return json({ ok: true }, 200, bye);
  }
  if (what === 'POST delete' && body.sure === true) {
    await env.FRIENDS?.getByName('all').forget(user.pub); // First: when it fails the account is still there to try again
    await deleteUser(env, user);
    return json({ ok: true }, 200, bye);
  }
  return json({ error: 'unknown' }, 404);
}

export async function handleAccount(request, env) {
  try {
    return await route(request, env, new URL(request.url));
  } catch (err) {
    console.error('account:', err?.message);
    return json({ error: 'busy' }, 503);
  }
}
