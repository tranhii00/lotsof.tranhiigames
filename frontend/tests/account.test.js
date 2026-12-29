import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES } from '../shared/protocol.js';
import { mergeProgress, progressText } from '../shared/saves.js';
import { detectInApp, outsideUrl } from '../src/utils/inApp.js';
import { makeTicket, readTicket, toBase64Url } from '../worker/account/crypto.js';
import { handleAccount, readIdToken, safeBack } from '../worker/account/index.js';
import { judge, saveMatch } from '../worker/account/matches.js';
import { createRoom } from './roomHarness.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

/** Cloudflare D1 on top of a real SQLite in memory; batch() is all or nothing, as there. */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, values = []) => {
    const named = /\?\d/.test(sql);
    const args = () => (named ? [Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]))] : values);
    const statement = {
      bind: (...v) => prepare(sql, v),
      run: async () => ({ results: [], meta: { changes: Number(db.prepare(sql).run(...args()).changes) } }),
      all: async () => ({ results: db.prepare(sql).all(...args()).map((r) => ({ ...r })), meta: { changes: 0 } }),
      first: async () => (await statement.all()).results[0] ?? null,
      go: () => (/^\s*SELECT/i.test(sql) ? statement.all() : statement.run()),
    };
    return statement;
  };
  return {
    prepare,
    async batch(list) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of list) out.push(await s.go());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

const ORIGIN = 'http://localhost:5173';
/** A browser: remembers the login cookie. */
function browser(env) {
  let cookie = '';
  const ask = async (path, body, headers = {}) => {
    const res = await handleAccount(
      new Request(`${ORIGIN}/api/account/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Cookie: cookie, ...(body ? { Origin: ORIGIN } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      }),
      env
    );
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return res;
  };
  return { ask, get: async (path) => (await ask(path)).json(), post: async (path, body = {}) => (await ask(path, body)).json(), login: (as) => ask(`dev-login?as=${as}`) };
}

describe('Merging progress', () => {
  const phone = { 2048: { best: 900 }, kem: { level: 3 }, lantern: { stars: [3, 1], times: [500, 0], far: [10] }, walls: { stars: [1], mazes: [true, false, true], learned: false } };
  const laptop = { 2048: { best: 400 }, kem: { level: 5 }, lantern: { stars: [2, 2, 1], times: [450, 700], far: [4, 8] }, walls: { stars: [2], mazes: [false, true], learned: true } };

  it('keeps the best of both, in either order, and gains nothing from a repeat', () => {
    const both = mergeProgress(phone, laptop);
    expect(both).toMatchObject({
      2048: { best: 900 },
      kem: { level: 5 },
      lantern: { stars: [3, 2, 1], times: [450, 700], far: [10, 8] },
      walls: { stars: [2], mazes: [true, true, true], learned: true },
    });
    expect(progressText(mergeProgress(laptop, phone))).toBe(progressText(both));
    expect(progressText(mergeProgress(both, phone))).toBe(progressText(both));
  });

  it('survives broken data', () => {
    for (const bad of [null, 'x', [], { 2048: null, archers: { stars: 'abc', wave: -5 }, lantern: { times: [1.5, '9', -1] } }]) {
      expect(progressText(mergeProgress(bad, phone))).toBe(progressText(mergeProgress({}, phone)));
    }
  });
});

describe('Links opened inside other apps', () => {
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const webview = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83';
  const chrome = 'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

  it('knows them from real browsers', () => {
    expect(detectInApp(`${chrome} Zalo android/12100`)).toEqual({ app: 'Zalo', phone: 'android' });
    expect(detectInApp(`${webview} [FBAN/MessengerForiOS;FBAV/480.0]`)).toEqual({ app: 'Messenger', phone: 'ios' });
    expect(detectInApp(chrome.replace('SM-S921B', 'SM-S921B; wv'))).toEqual({ app: '', phone: 'android' });
    expect(detectInApp(webview)).toEqual({ app: '', phone: 'ios' });
    expect([detectInApp(safari), detectInApp(chrome), detectInApp(webview, true), detectInApp('Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36')]).toEqual([null, null, null, null]);
  });

  it('keeps the room code on the way out', () => {
    expect(outsideUrl('https://raymondgame.pages.dev/?room=AB12CD', 'android')).toBe('intent://raymondgame.pages.dev/?room=AB12CD#Intent;scheme=https;package=com.android.chrome;end');
    expect(outsideUrl('https://raymondgame.pages.dev/?room=AB12CD', 'ios')).toBe('x-safari-https://raymondgame.pages.dev/?room=AB12CD');
  });
});

describe('Accounts', () => {
  it('stay hidden without a database or at another address', async () => {
    const me = async (url, env) => (await handleAccount(new Request(url), env)).json();
    expect(await me(`${ORIGIN}/api/account/me`, {})).toEqual({ enabled: false });
    expect(await me('https://tranhiigame.phamtranhuy.workers.dev/api/account/me', { DB: fakeD1(), GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' })).toEqual({ enabled: false });
    expect(await me('https://raymondgame.pages.dev/api/account/me', { DB: fakeD1(), GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' })).toMatchObject({ enabled: true, user: null });
  });

  it('take progress from one device to another', async () => {
    const env = { DB: fakeD1() };
    const [phone, laptop, stranger] = [browser(env), browser(env), browser(env)];
    await phone.login('huy');
    const first = await phone.post('sync', { progress: { kem: { level: 4 } }, profile: { name: 'Huy', avatar: 'cat', at: 0 } });
    expect(first.profile).toMatchObject({ name: 'Huy', avatar: 'cat' });
    await laptop.login('huy');
    const second = await laptop.post('sync', { progress: { 2048: { best: 77 } }, profile: { name: '', avatar: 'fox', at: 0 } });
    expect(second).toMatchObject({ progress: { kem: { level: 4 }, 2048: { best: 77 } }, profile: { name: 'Huy', avatar: 'cat' } });
    expect((await phone.get('me')).user.pub).toBe((await laptop.get('me')).user.pub);
    expect((await stranger.ask('profile')).status).toBe(401);
    expect((await phone.ask('sync', {}, { Origin: 'https://evil.example' })).status).toBe(403);

    await phone.post('logout-all');
    expect((await laptop.get('me')).user).toBeNull();
  });

  it('stay without a name until one is chosen, then never lose it to an empty one', async () => {
    const page = browser({ DB: fakeD1() });
    await page.login('moi');
    expect((await page.get('me')).user.name).toBe('');
    await page.post('sync', { progress: { kem: { level: 2 } }, profile: null });
    expect((await page.get('me')).user.name).toBe('');
    await page.post('sync', { profile: { name: '', avatar: 'cat', at: 500 } }); // As pages before this rule could send it
    expect((await page.post('sync', { profile: { name: 'Nga', avatar: 'panda', at: 9 } })).profile).toEqual({ name: 'Nga', avatar: 'panda', at: 501 });
    expect((await page.post('sync', { profile: { name: ' ', avatar: 'fox', at: 900 } })).profile).toEqual({ name: 'Nga', avatar: 'fox', at: 900 });
    expect((await page.get('me')).user).toMatchObject({ name: 'Nga', avatar: 'fox' });
  });

  it('sign in through Google and come back to the same room link', async () => {
    const env = { DB: fakeD1(), GOOGLE_CLIENT_ID: 'my-id', GOOGLE_CLIENT_SECRET: 'my-secret' };
    const HOME = 'https://raymondgame.pages.dev';
    const visit = (path, cookie = '') => handleAccount(new Request(HOME + path, { headers: { Cookie: cookie } }), env);
    const start = await visit(`/api/account/google/start?back=${encodeURIComponent('/?room=AB12CD')}`);
    const google = new URL(start.headers.get('Location'));
    const asked = Object.fromEntries(google.searchParams);
    expect(asked).toMatchObject({ client_id: 'my-id', scope: 'openid', redirect_uri: `${HOME}/api/account/google/callback`, code_challenge_method: 'S256' });
    const memo = start.headers.get('Set-Cookie');
    expect(memo).toMatch(/^__Host-oauth=.*HttpOnly; SameSite=Lax; .*Secure$/);

    const token = `x.${toBase64Url(new TextEncoder().encode(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'my-id', nonce: asked.nonce, exp: 9e9, sub: '42' })))}.y`;
    const fetched = vi.fn(async () => Response.json({ id_token: token }));
    vi.stubGlobal('fetch', fetched);
    const back = await visit(`/api/account/google/callback?code=abc&state=${asked.state}`, memo.split(';')[0]);
    expect(back.headers.get('Location')).toBe('/?room=AB12CD&login=ok');
    expect(fetched.mock.calls[0][1].body.get('code')).toBe('abc');
    const sid = back.headers.getSetCookie().find((c) => c.startsWith('__Host-sid='));
    expect(sid).toMatch(/HttpOnly; SameSite=Lax; .*Secure$/);
    expect((await (await visit('/api/account/me', sid.split(';')[0])).json()).user.pub).toHaveLength(12);

    // Somebody else's link to the callback, and "Cancel" on Google's page
    const forged = await visit('/api/account/google/callback?code=abc&state=other', memo.split(';')[0]);
    expect(forged.headers.get('Location')).toBe('/?room=AB12CD&login=failed');
    const cancelled = await visit(`/api/account/google/callback?error=access_denied&state=${asked.state}`, memo.split(';')[0]);
    expect(cancelled.headers.get('Location')).toBe('/?room=AB12CD&login=cancelled');
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('send nobody to another site and trust only Google answers meant for this page', () => {
    expect(['//evil.example', 'https://evil.example/x', '/\\evil.example', 'javascript:alert(1)'].map((b) => safeBack(b, ORIGIN))).toEqual(['/', '/', '/', '/']);
    expect(safeBack('/?room=AB12CD#2048', ORIGIN)).toBe('/?room=AB12CD#2048');
    const good = { iss: 'https://accounts.google.com', aud: 'me', nonce: 'n', exp: 2e9, sub: '42' };
    const read = (change) => readIdToken(`x.${toBase64Url(new TextEncoder().encode(JSON.stringify({ ...good, ...change })))}.y`, { clientId: 'me', nonce: 'n' }, 1e12);
    expect(read({})).toBe('42');
    for (const bad of [{ aud: 'other' }, { nonce: 'old' }, { exp: 1 }, { iss: 'https://evil.example' }, { sub: '' }]) expect(() => read(bad)).toThrow();
  });

  it('give tickets that fit one seat for one minute', async () => {
    const env = { GOOGLE_CLIENT_SECRET: 'test' };
    const seat = { room: 'ROOM01', client: 'a' };
    const ticket = await makeTicket(env, { u: 'secret', p: 'public', ...seat }, 1000);
    expect(await readTicket(env, ticket, seat, 2000)).toEqual({ u: 'secret', p: 'public' });
    expect(await readTicket(env, ticket, { ...seat, client: 'b' }, 2000)).toBeNull();
    expect(await readTicket(env, ticket, seat, 62_000)).toBeNull();
    expect(await readTicket({ GOOGLE_CLIENT_SECRET: 'other' }, ticket, seat, 2000)).toBeNull();
  });
});

describe('Judging a match', () => {
  const log = (n, change = {}) => ({
    id: 'm',
    game: 'uno',
    mode: '',
    startedAt: 0,
    people: ['a', 'b', 'c', 'd'].slice(0, n).map((id) => ({ id, name: id, avatar: 'fox', team: null, account: { u: `u${id}`, p: `p${id}` } })),
    winners: ['a'],
    quit: {},
    ...change,
  });
  const results = (l, at = 60_000) => judge(l, at)?.players.map((p) => p.result);

  it('counts wins, draws, teams and playing together', () => {
    expect(results(log(2))).toEqual(['win', 'loss']);
    expect(results(log(2, { winners: [] }))).toEqual(['draw', 'draw']);
    expect(judge(log(3), 60_000).pairs.map((p) => p.a + p.b)).toEqual(['uaub', 'uauc']); // b and c both lost to a
    const teams = log(4, { winners: ['a', 'b'] });
    teams.people.forEach((p, i) => (p.team = i < 2 ? 'A' : 'B'));
    expect(judge(teams, 60_000).pairs).toHaveLength(4); // Partners have no score against each other
    expect(judge(log(2, { mode: 'coop', winners: [] }), 60_000)).toMatchObject({ pairs: [], players: [{ result: 'coop' }, { result: 'coop' }] });
  });

  it('counts giving up as a loss, but not lost connections, false starts or one account on two seats', () => {
    expect(results(log(2, { quit: { b: 'left' } }))).toEqual(['win', 'loss']);
    expect(results(log(2, { quit: { b: 'timeout' } }))).toBeUndefined();
    expect(results(log(2, { quit: { b: 'kicked' } }))).toBeUndefined();
    expect(results(log(2, { quit: { b: 'forfeit' } }), 5_000)).toBeUndefined();
    const twice = log(2);
    twice.people[1].account = twice.people[0].account;
    expect(judge(twice, 60_000)).toBeNull();
    const guests = log(2);
    guests.people.forEach((p) => delete p.account);
    expect(judge(guests, 60_000)).toBeNull();
  });
});

describe('Matches in a room', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  async function twoFriends() {
    const env = { DB: fakeD1() };
    const game = createRoom(env);
    const people = [];
    for (const [id, name] of [['a', 'Huy'], ['b', 'Minh']]) {
      const page = browser(env);
      await page.login(name);
      await page.post('sync', { profile: { name, avatar: 'fox', at: 5 } });
      const ws = await game.connect(id, id === 'a' ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: name });
      const { ticket } = await page.post('ticket', { room: 'ROOM01', client: id });
      await ws.emit(EVENTS.LINK_ACCOUNT, { ticket });
      people.push({ page, ws, pub: (await page.get('me')).user.pub });
    }
    const [a, b] = people;
    const start = async () => {
      await a.ws.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.CARO });
      await a.ws.emit(EVENTS.PLAYER_READY);
      await b.ws.emit(EVENTS.PLAYER_READY);
      await game.advance(2_500);
    };
    return { env, ...game, a, b, start };
  }

  it('end up in both histories exactly once, and only the public code is shown to others', async () => {
    const { env, room, advance, a, b, start } = await twoFriends();
    expect(room.loadRoom().players.b.acc).toBe(b.pub);
    const secret = room.loadRoom().accounts.a.u;
    await start();
    vi.setSystemTime(Date.now() + 40_000); // Without waking the turn timer
    await b.ws.emit(EVENTS.FORFEIT_GAME);
    await advance(1_000);

    expect(await a.page.get(`versus?with=${b.pub}`)).toEqual({ [b.pub]: { wins: 1, losses: 0, draws: 0 } });
    const mine = await b.page.get('profile');
    expect(mine).toMatchObject({ games: [{ game: 'caro', played: 1, wins: 0, losses: 1 }], rivals: [{ name: 'Huy', wins: 0, losses: 1 }], recent: [{ game: 'caro', result: 'loss', others: [{ name: 'Huy', result: 'win' }] }] });
    expect(JSON.stringify([mine, a.ws.log, b.ws.log])).not.toContain(secret);

    const again = { id: 'same', game: 'caro', mode: '', startedAt: 0, endedAt: 9, people: [], players: [{ u: secret, result: 'win' }], pairs: [] };
    expect([await saveMatch(env, again), await saveMatch(env, again)]).toEqual(['saved', 'known']);
    expect((await a.page.get('profile')).games[0].played).toBe(2);
  });

  it('give the old seat to the same account that comes back in a new tab, except during a match', async () => {
    const comeBack = async ({ env, connect }, person, id, name) => {
      const ws = await connect(id, EVENTS.JOIN_ROOM, { playerName: name });
      const { ticket } = await person.page.post('ticket', { room: 'ROOM01', client: id });
      await ws.emit(EVENTS.LINK_ACCOUNT, { ticket });
      return ws;
    };
    const lobby = await twoFriends();
    lobby.room.saveRoom({ ...lobby.room.loadRoom(), players: { ...lobby.room.loadRoom().players, a: { ...lobby.room.loadRoom().players.a, score: 3 } } });
    await lobby.a.ws.drop(); // The host this time
    const ws = await comeBack(lobby, lobby.a, 'a2', 'Huy');
    let room = lobby.room.loadRoom();
    expect(Object.keys(room.players).sort()).toEqual(['a2', 'b']);
    expect(room.players.a2).toMatchObject({ role: 'host', score: 3, slotIndex: 0, acc: lobby.a.pub });
    expect(room.players.b.role).toBe('guest');
    expect(room.disconnectedPlayers).toEqual({});
    expect(Object.keys(lobby.b.ws.last(EVENTS.ROOM_MEMBERS).players).sort()).toEqual(['a2', 'b']);
    const said = (socket) => socket.log.filter((m) => m.event === EVENTS.SYSTEM_MSG).map((m) => m.payload.message).join('\n');
    expect(said(lobby.b.ws)).toContain('Huy đã vào lại phòng.');
    expect(said(lobby.b.ws)).not.toMatch(/Huy đã tham gia|Huy vào xem/);
    expect(said(ws)).not.toContain('đã có người chọn');
    await lobby.advance(60_000); // The clock of the old seat is gone too
    room = lobby.room.loadRoom();
    expect(Object.keys(room.players).sort()).toEqual(['a2', 'b']);

    // Alone in the room: still alone afterwards, not together with the own ghost
    await lobby.b.ws.emit(EVENTS.LEAVE_ROOM);
    await ws.drop();
    await comeBack(lobby, lobby.a, 'a3', 'Huy');
    expect(lobby.room.loadRoom()).toMatchObject({ status: 'waiting', players: { a3: { role: 'host' } } });
    expect(Object.keys(lobby.room.loadRoom().players)).toEqual(['a3']);

    const match = await twoFriends();
    await match.start();
    await match.b.ws.drop();
    await comeBack(match, match.b, 'b2', 'Minh');
    expect(match.room.loadRoom().players.b).toBeDefined();
    expect(match.room.loadRoom().spectators.b2).toBeDefined();
  });

  it('keep three teams as they are when somebody comes back in a new tab on the rules screen', async () => {
    const { room, connect, a, b } = await twoFriends();
    for (const id of ['c', 'd', 'e', 'f']) await connect(id, EVENTS.JOIN_ROOM, { playerName: `Bạn ${id}` });
    await a.ws.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    await a.ws.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.UNO, settings: { teamMode: 'teams', teamCount: 3 } });
    const before = room.loadRoom().teams;
    expect(new Set(Object.values(before)).size).toBe(3);

    await b.ws.drop();
    const ws = await connect('b2', EVENTS.JOIN_ROOM, { playerName: 'Minh' });
    const { ticket } = await b.page.post('ticket', { room: 'ROOM01', client: 'b2' });
    await ws.emit(EVENTS.LINK_ACCOUNT, { ticket });
    const now = room.loadRoom();
    expect(now.status).toBe('rules_ready');
    expect(now.players.b).toBeUndefined();
    const { b: old, ...others } = before;
    expect(now.teams).toEqual({ ...others, b2: old });
  });

  it('leave two connected devices of one account alone', async () => {
    const { room, connect, b } = await twoFriends();
    const second = await connect('b2', EVENTS.JOIN_ROOM, { playerName: 'Minh' });
    const { ticket } = await b.page.post('ticket', { room: 'ROOM01', client: 'b2' });
    await second.emit(EVENTS.LINK_ACCOUNT, { ticket });
    expect(Object.keys(room.loadRoom().players).sort()).toEqual(['a', 'b', 'b2']);
  });

  it('count for whoever stays when the other one leaves, even if the room closes right after', async () => {
    const { room, advance, a, b, start } = await twoFriends();
    await start();
    vi.setSystemTime(Date.now() + 40_000);
    await b.ws.emit(EVENTS.LEAVE_ROOM);
    await a.ws.emit(EVENTS.LEAVE_ROOM);
    expect(room.loadRoom()).toBeNull();
    await advance(1_000);
    expect((await a.page.get('profile')).games[0]).toMatchObject({ wins: 1, losses: 0 });
  });

  it('wait in the room while the database is away', async () => {
    const { env, advance, a, b, start } = await twoFriends();
    await start();
    await advance(20_000);
    const real = env.DB;
    env.DB = { prepare: () => { throw new Error('D1 is down'); } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.setSystemTime(Date.now() + 15_000);
    await b.ws.emit(EVENTS.FORFEIT_GAME);
    await advance(1_000);
    env.DB = real;
    expect((await a.page.get('profile')).games).toEqual([]);
    await advance(31_000);
    expect((await a.page.get('profile')).games[0]).toMatchObject({ wins: 1 });
    vi.restoreAllMocks();
  });

  it('forget somebody who deletes the account, but not the matches of the other one', async () => {
    const { advance, a, b, start } = await twoFriends();
    await start();
    await advance(20_000);
    vi.setSystemTime(Date.now() + 15_000);
    await b.ws.emit(EVENTS.FORFEIT_GAME);
    await advance(1_000);
    await b.page.post('delete', { sure: true });
    expect(await a.page.get('profile')).toMatchObject({ rivals: [], games: [{ wins: 1 }], recent: [{ others: [{ name: 'Người chơi đã xóa' }] }] });
    expect((await b.page.get('me')).user).toBeNull();
  });
});
