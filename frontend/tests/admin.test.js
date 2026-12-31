import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanDoing, doingText } from '../shared/activity.js';
import { SOLO_GAMES } from '../shared/protocol.js';
import { agoText, spanText } from '../src/utils/adminText.js';
import { extractRoomCode, isAdminCode } from '../src/utils/invite.js';
import { handleAccount } from '../worker/account/index.js';
import { saveMatch } from '../worker/account/matches.js';
import { VISIT_KEEP_MS, Visits } from '../worker/visits.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const MIN = 60_000;
const START = new Date('2027-01-05T12:00:00Z').getTime();

function diary() {
  const db = new DatabaseSync(':memory:');
  return new Visits((query, ...values) => (/^SELECT/.test(query) ? db.prepare(query).all(...values).map((r) => ({ ...r })) : (db.prepare(query).run(...values), [])));
}

describe('Visits', () => {
  it('writes down when somebody came and went', () => {
    const v = diary();
    v.arrive('huy', START);
    v.leave('huy', START + 30 * MIN);
    v.arrive('huy', START + 90 * MIN);
    expect(v.of('huy')).toEqual([
      { came: START + 90 * MIN, seen: START + 90 * MIN, open: 1 },
      { came: START, seen: START + 30 * MIN, open: 0 },
    ]);
  });

  it('takes F5 and a short break for the same visit', () => {
    const v = diary();
    v.arrive('huy', START);
    v.leave('huy', START + 10 * MIN);
    v.arrive('huy', START + 11 * MIN);
    v.leave('huy', START + 20 * MIN);
    expect(v.of('huy')).toEqual([{ came: START, seen: START + 20 * MIN, open: 0 }]);
  });

  it('ends a visit that broke off without a word when it was last heard', () => {
    const v = diary();
    v.arrive('huy', START);
    v.arrive('huy', START + 300 * MIN, START + 40 * MIN);
    expect(v.of('huy').map((x) => [x.came, x.seen, x.open])).toEqual([
      [START + 300 * MIN, START + 300 * MIN, 1],
      [START, START + 40 * MIN, 0],
    ]);
  });

  it('goes on when the server was restarted under somebody', () => {
    const v = diary();
    v.arrive('huy', START);
    v.arrive('huy', START + 300 * MIN, START + 299 * MIN);
    expect(v.of('huy')).toHaveLength(1);
  });

  it('forgets after 30 days, but nobody who is still here', () => {
    const v = diary();
    v.arrive('huy', START);
    v.leave('huy', START + MIN);
    v.arrive('lan', START);
    expect(v.nextPurge()).toBe(START + MIN + VISIT_KEEP_MS);
    v.purge(START + MIN + VISIT_KEEP_MS);
    expect([v.of('huy').length, v.of('lan').length, v.nextPurge()]).toEqual([0, 1, null]);
  });
});

describe('Words', () => {
  it('knows what somebody is doing and refuses anything else', () => {
    expect(['', 'room', 'uno', 'watch:uno', 'solo:2048'].map(doingText)).toEqual(['Ở sảnh', 'Trong phòng chờ', 'Đang chơi UNO', 'Đang xem UNO', 'Chơi một mình 2048']);
    expect(SOLO_GAMES.every((s) => doingText(`solo:${s.id}`))).toBe(true);
    expect(['constructor', 'solo:x', 'watch:x', 'watch:toString', null, {}, 7, '<b>'].map(cleanDoing)).toEqual(Array(8).fill(''));
  });

  it('tells times', () => {
    expect([10_000, 5 * MIN, 60 * MIN, 95 * MIN].map(spanText)).toEqual(['dưới 1 phút', '5 phút', '1 giờ', '1 giờ 35 phút']);
    expect(agoText({ here: true })).toBe('Đang online');
    expect(agoText({ seen: null, day: null })).toBe('Chưa đăng nhập lại');
  });

  it('opens only with 00', () => {
    expect(['00', ' 00 ', '0', '000', 'AB1200'].map((c) => isAdminCode(extractRoomCode(c)))).toEqual([true, true, false, false, false]);
  });
});

/** Cloudflare D1 on top of a real SQLite in memory. */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, values = []) => {
    const args = () => (/\?\d/.test(sql) ? [Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]))] : values);
    const statement = {
      bind: (...v) => prepare(sql, v),
      run: async () => ({ results: [], meta: { changes: Number(db.prepare(sql).run(...args()).changes) } }),
      all: async () => ({ results: db.prepare(sql).all(...args()).map((r) => ({ ...r })) }),
      first: async () => (await statement.all()).results[0] ?? null,
      go: () => (/^\s*SELECT/i.test(sql) ? statement.all() : statement.run()),
    };
    return statement;
  };
  return { prepare, batch: async (list) => { const out = []; for (const s of list) out.push(await s.go()); return out; }, raw: db };
}

const ORIGIN = 'http://localhost:5173';
async function browser(env, as) {
  let cookie = '';
  const ask = async (path) => {
    const res = await handleAccount(new Request(`${ORIGIN}/api/account/${path}`, { headers: { Cookie: cookie }, redirect: 'manual' }), env);
    cookie = res.headers.get('Set-Cookie')?.split(';')[0] || cookie;
    return res;
  };
  if (as) await ask(`dev-login?as=${as}`);
  return { status: async (path) => (await ask(path)).status, get: async (path) => (await ask(path)).json() };
}

describe("The owner's page", () => {
  const PAGES = ['online', 'people', 'matches', 'person?pub=huy_________'];
  let env;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    env = { DB: fakeD1() };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays shut for guests and for every other account', async () => {
    const [guest, huy] = [await browser(env), await browser(env, 'huy')];
    for (const page of PAGES) {
      expect(await guest.status(`admin/${page}`)).toBe(401);
      expect(await huy.status(`admin/${page}`)).toBe(403);
    }
    const { user } = await huy.get('me');
    expect(await huy.get('admin/people')).toEqual({ error: 'owner' });
    env.ADMIN_PUBS = `${user.pub}x, ,`; // Almost right is not right
    expect(await huy.status('admin/people')).toBe(403);
    env.ADMIN_PUBS = `someone_else, ${user.pub}\n`;
    expect(await huy.status('admin/people')).toBe(200);
  });

  it('shows accounts, visits and matches, and never the id of an account', async () => {
    const [boss, huy, lan] = [await browser(env, 'quanly'), await browser(env, 'huy'), await browser(env, 'lan')];
    const pubs = { huy: (await huy.get('me')).user.pub, lan: (await lan.get('me')).user.pub };
    const ids = Object.fromEntries(env.DB.raw.prepare('SELECT pub, id FROM users').all().map((r) => [r.pub, r.id]));
    env.FRIENDS = {
      getByName: () => ({
        whoIsHere: async () => [{ pub: pubs.huy, name: 'Huy', avatar: 'fox', doing: 'uno', came: START - MIN }],
        lastVisits: async () => ({ [pubs.huy]: { came: START - MIN, seen: START, here: true } }),
        visitsOf: async () => [{ came: START - MIN, gone: null }],
      }),
    };
    for (let i = 0; i < 45; i++) {
      await saveMatch(env, {
        id: `m${i}`, game: i % 9 ? 'uno' : 'caro', mode: '', startedAt: START - (i + 1) * MIN, endedAt: START - i * MIN,
        people: [{ p: pubs.huy, n: 'Huy', a: 'fox', r: 'win' }, { p: null, n: 'Khách', a: 'cat', r: 'loss' }],
        players: [{ u: ids[pubs.huy], result: 'win' }], pairs: [],
      });
    }
    const [online, people, first, caro, person] = [await boss.get('admin/online'), await boss.get('admin/people'), await boss.get('admin/matches'), await boss.get('admin/matches?game=caro'), await boss.get(`admin/person?pub=${pubs.huy}`)];
    expect(online.online[0]).toMatchObject({ name: 'Huy', doing: 'uno' });
    expect(people.people).toHaveLength(3);
    expect(people.people[0]).toMatchObject({ pub: pubs.huy, here: true, played: 45 });
    expect(first).toMatchObject({ more: true });
    expect(first.matches).toHaveLength(40);
    expect(first.matches[0].people.map((p) => [p.name, p.result])).toEqual([['Huy', 'win'], ['Khách', 'loss']]);
    const rest = await boss.get(`admin/matches?before=${first.matches.at(-1).ended}`);
    expect([rest.matches.length, rest.more]).toEqual([5, false]);
    expect(caro.matches.map((m) => m.game)).toEqual(Array(5).fill('caro'));
    expect(person).toMatchObject({ pub: pubs.huy, visits: [{ gone: null }], games: [{ game: 'uno', played: 40 }, { game: 'caro', played: 5 }] });
    expect(person.recent[0].others).toEqual([{ name: 'Khách', avatar: 'cat', result: 'loss' }]);
    const everything = JSON.stringify([online, people, first, person]);
    for (const id of Object.values(ids)) expect(everything).not.toContain(id);
    expect(await boss.status('admin/person?pub=nobody______')).toBe(404);
    expect(await boss.status('admin/other')).toBe(404);
  });
});
