import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRIENDS_ROOM, INVITE_GAP_MS, MAX_PLANS, PLAN_AHEAD_MS, PLAN_KEEP_MS } from '../shared/friends.js';
import { GAME_TYPES } from '../shared/protocol.js';
import { makeTicket } from '../worker/account/crypto.js';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx, env) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));
vi.stubGlobal('WebSocketRequestResponsePair', class {});
const { FriendsHub } = await import('../worker/FriendsHub.js');
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const START = new Date('2027-01-05T12:00:00Z').getTime();
const PUB = { huy: 'huy_________', minh: 'minh________', lan: 'lan_________' };

/** The real hub on a real SQLite in memory, with rooms that are just a list. */
function createHub(db = new DatabaseSync(':memory:')) {
  const sockets = [];
  const rooms = {}; // { [code]: { locked, game } }
  const storage = {
    alarmAt: null,
    sql: {
      exec(query, ...values) {
        const statement = db.prepare(query);
        const rows = /^SELECT/.test(query) ? statement.all(...values).map((r) => ({ ...r })) : (statement.run(...values), []);
        return { toArray: () => rows };
      },
    },
    async setAlarm(at) { this.alarmAt = at; },
    async deleteAlarm() { this.alarmAt = null; },
  };
  const env = { GOOGLE_CLIENT_SECRET: 'only-for-tests', GAME_ROOMS: { getByName: (id) => ({ describe: async () => rooms[id] || null }) } };
  const ctx = { storage, getWebSockets: () => sockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: (ws) => ws.pinged || null };
  const hub = new FriendsHub(ctx, env);

  const join = async (who, name = who) => {
    let kept = null;
    const ws = {
      log: [],
      send(raw) { ws.log.push(JSON.parse(raw)); },
      close(code) { ws.closed = code; if (sockets.includes(ws)) sockets.splice(sockets.indexOf(ws), 1); },
      serializeAttachment(value) { kept = structuredClone(value); },
      deserializeAttachment: () => kept,
      say: (message) => hub.webSocketMessage(ws, JSON.stringify(message)),
      all: (t) => ws.log.filter((m) => m.t === t),
      last: (t) => ws.log.filter((m) => m.t === t).at(-1),
      get view() { return ws.last('all'); },
      drop() { ws.close(1001); hub.webSocketClose(ws); },
    };
    sockets.push(ws);
    const ticket = await makeTicket(env, { u: `id-${who}`, p: PUB[who], n: name, a: 'fox', room: FRIENDS_ROOM, client: `page-${who}` });
    await ws.say({ t: 'hi', ticket, client: `page-${who}` });
    return ws;
  };
  const befriend = async (a, b, [x, y]) => {
    await a.say({ t: 'ask', pub: PUB[y] });
    await b.say({ t: 'answer', pub: PUB[x], yes: true });
  };
  return { hub, env, db, rooms, storage, join, befriend };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Coming in', () => {
  it('needs a ticket made for this list and this page', async () => {
    const { hub, env, join } = createHub();
    const huy = await join('huy');
    expect(huy.view).toMatchObject({ friends: [], asks: [], plans: [], hidden: false });

    const other = { closed: 0, close(code) { this.closed = code; }, send() {}, serializeAttachment() {}, deserializeAttachment: () => null };
    const forRoom = await makeTicket(env, { u: 'x', p: PUB.minh, room: 'ABC234', client: 'c' });
    await hub.webSocketMessage(other, JSON.stringify({ t: 'hi', ticket: forRoom, client: 'c' }));
    expect(other.closed).toBe(4001);
  });

  it('does nothing for somebody who has not said who they are', async () => {
    const { hub, join } = createHub();
    const huy = await join('huy');
    const before = huy.log.length;
    const stranger = { send: vi.fn(), close() {}, serializeAttachment() {}, deserializeAttachment: () => null };
    await hub.webSocketMessage(stranger, JSON.stringify({ t: 'ask', pub: PUB.huy }));
    await hub.webSocketMessage(stranger, 'nonsense');
    expect(stranger.send).not.toHaveBeenCalled();
    expect(huy.log.length).toBe(before);
  });

  it('never tells anybody the id of an account', async () => {
    const { join, befriend } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await befriend(huy, minh, ['huy', 'minh']);
    await huy.say({ t: 'plan', game: '', at: START + 60_000, who: [PUB.minh] });
    expect(JSON.stringify([huy.log, minh.log])).not.toContain('id-');
  });
});

describe('Friends', () => {
  it('are friends once both agree', async () => {
    const { join } = createHub();
    const [huy, minh] = [await join('huy', 'Huy'), await join('minh', 'Minh')];
    await huy.say({ t: 'ask', pub: PUB.minh });
    expect(huy.view).toMatchObject({ friends: [], sent: [PUB.minh] });
    expect(minh.view.asks).toEqual([{ pub: PUB.huy, name: 'Huy', avatar: 'fox' }]);
    await minh.say({ t: 'answer', pub: PUB.huy, yes: true });
    expect(huy.view).toMatchObject({ friends: [{ name: 'Minh', on: true }], sent: [] });
    expect(minh.view).toMatchObject({ friends: [{ name: 'Huy', on: true }], asks: [] });
  });

  it('see the name of a new account as soon as it has one', async () => {
    const { env, join } = createHub();
    const [huy, minh] = [await join('huy', ''), await join('minh')];
    await huy.say({ t: 'ask', pub: PUB.minh });
    expect(minh.view.asks).toEqual([{ pub: PUB.huy, name: '', avatar: 'fox' }]);
    const ticket = await makeTicket(env, { u: 'id-huy', p: PUB.huy, n: 'Huy', a: 'cat', room: FRIENDS_ROOM, client: 'page-huy' });
    await huy.say({ t: 'hi', ticket, client: 'page-huy' });
    expect(minh.view.asks).toEqual([{ pub: PUB.huy, name: 'Huy', avatar: 'cat' }]);
  });

  it('a request can be taken back, and sent again a little later', async () => {
    const { join } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await huy.say({ t: 'ask', pub: PUB.minh });
    await minh.say({ t: 'unask', pub: PUB.huy }); // Not theirs to take back
    expect(minh.view.asks).toHaveLength(1);
    await huy.say({ t: 'unask', pub: PUB.minh });
    expect(huy.view.sent).toEqual([]);
    expect(minh.view.asks).toEqual([]);
    await huy.say({ t: 'ask', pub: PUB.minh });
    expect(huy.all('note')).toHaveLength(1);
    expect(minh.view.asks).toEqual([]);
    vi.setSystemTime(START + INVITE_GAP_MS);
    await huy.say({ t: 'ask', pub: PUB.minh });
    expect(minh.view.asks).toHaveLength(1);
  });

  it('taking back does not tell that they had said no, and does not let me ask them again', async () => {
    const { join } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await huy.say({ t: 'ask', pub: PUB.minh });
    await minh.say({ t: 'answer', pub: PUB.huy, yes: false });
    expect(huy.view.sent).toEqual([PUB.minh]);
    await huy.say({ t: 'unask', pub: PUB.minh });
    expect(huy.view.sent).toEqual([]);
    vi.setSystemTime(START + INVITE_GAP_MS);
    await huy.say({ t: 'ask', pub: PUB.minh });
    expect(huy.view.sent).toEqual([PUB.minh]);
    expect(minh.view.asks).toEqual([]);
    await huy.say({ t: 'unask', pub: PUB.minh });
    await minh.say({ t: 'ask', pub: PUB.huy }); // They changed their mind: a request like any other
    expect(huy.view.asks).toHaveLength(1);
    expect(minh.view.friends).toEqual([]);
  });

  it('are friends at once when both have asked', async () => {
    const { join } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await huy.say({ t: 'ask', pub: PUB.minh });
    await minh.say({ t: 'ask', pub: PUB.huy });
    expect(huy.view.friends).toHaveLength(1);
  });

  it('nobody can answer their own request, or a request that does not exist', async () => {
    const { join } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await minh.say({ t: 'answer', pub: PUB.huy, yes: true });
    await huy.say({ t: 'ask', pub: PUB.minh });
    await huy.say({ t: 'answer', pub: PUB.minh, yes: true });
    expect(huy.view.friends).toEqual([]);
    expect(minh.view.friends).toEqual([]);
  });

  it('turning somebody down stays between me and the server, and asking again does not reach me', async () => {
    const { join } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await huy.say({ t: 'ask', pub: PUB.minh });
    await minh.say({ t: 'answer', pub: PUB.huy, yes: false });
    expect(huy.view.sent).toEqual([PUB.minh]);
    await huy.say({ t: 'ask', pub: PUB.minh });
    expect(minh.view.asks).toEqual([]);
    await minh.say({ t: 'ask', pub: PUB.huy }); // But I may change my mind
    expect(minh.view.friends).toHaveLength(1);
  });

  it('can part again', async () => {
    const { join, befriend } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await befriend(huy, minh, ['huy', 'minh']);
    await minh.say({ t: 'drop', pub: PUB.huy });
    expect(huy.view.friends).toEqual([]);
    expect(minh.view.friends).toEqual([]);
  });

  it('are still there after the server restarted', async () => {
    const first = createHub();
    await first.befriend(await first.join('huy'), await first.join('minh'), ['huy', 'minh']);
    const second = createHub(first.db);
    expect((await second.join('huy')).view.friends).toMatchObject([{ pub: PUB.minh, on: false }]);
  });
});

describe('Online', () => {
  it('shows who comes and goes, except those who hide it', async () => {
    const { join, befriend } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await befriend(huy, minh, ['huy', 'minh']);
    minh.drop();
    expect(huy.view.friends[0].on).toBe(false);
    const again = await join('minh');
    expect(huy.view.friends[0].on).toBe(true);
    await again.say({ t: 'hide', on: true });
    expect(huy.view.friends[0].on).toBe(false);
    expect(again.view.hidden).toBe(true);
    await again.say({ t: 'hide', on: false });
    expect(huy.view.friends[0].on).toBe(true);
  });

  it('stays online while a second page is open, and not when the pings stop', async () => {
    const { join, befriend } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await befriend(huy, minh, ['huy', 'minh']);
    const second = await join('minh');
    minh.drop();
    expect(huy.view.friends[0].on).toBe(true);
    vi.setSystemTime(START + 200_000);
    huy.pinged = second.pinged = new Date();
    await huy.say({ t: 'look' });
    expect(huy.view.friends[0].on).toBe(true);
    vi.setSystemTime(START + 400_000);
    huy.pinged = new Date();
    await huy.say({ t: 'look' });
    expect(huy.view.friends[0].on).toBe(false);
  });
});

describe('Invites', () => {
  it('reach a friend who is online, not too often, and only into an open room', async () => {
    const { rooms, join, befriend } = createHub();
    const [huy, minh, lan] = [await join('huy', 'Huy'), await join('minh'), await join('lan')];
    await befriend(huy, minh, ['huy', 'minh']);
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    expect(huy.last('note').text).toContain('đóng');
    rooms.ABC234 = { locked: true, game: null };
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    expect(huy.last('note').text).toContain('khóa');
    expect(minh.all('invite')).toEqual([]);

    rooms.ABC234 = { locked: false, game: GAME_TYPES.CARO };
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    expect(minh.all('invite')).toMatchObject([{ from: { name: 'Huy' }, room: 'ABC234', game: GAME_TYPES.CARO }]);
    vi.setSystemTime(START + INVITE_GAP_MS + 1);
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    expect(minh.all('invite')).toHaveLength(2);

    await huy.say({ t: 'invite', pub: PUB.lan, room: 'ABC234' }); // Not a friend
    expect(lan.all('invite')).toEqual([]);
  });

  it('do not reach somebody who hides, and say the same as for somebody who is away', async () => {
    const { rooms, join, befriend } = createHub();
    const [huy, minh] = [await join('huy'), await join('minh')];
    await befriend(huy, minh, ['huy', 'minh']);
    rooms.ABC234 = { locked: false };
    await minh.say({ t: 'hide', on: true });
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    const hidden = huy.last('note').text;
    minh.drop();
    await huy.say({ t: 'invite', pub: PUB.minh, room: 'ABC234' });
    expect(huy.last('note').text).toBe(hidden);
    expect(minh.all('invite')).toEqual([]);
  });
});

describe('Dates to play', () => {
  const at = START + 3_600_000;
  async function three() {
    const all = createHub();
    const [huy, minh, lan] = [await all.join('huy'), await all.join('minh'), await all.join('lan')];
    await all.befriend(huy, minh, ['huy', 'minh']);
    await all.befriend(huy, lan, ['huy', 'lan']);
    return { ...all, huy, minh, lan };
  }

  it('are seen by whoever is asked, and carry everybody\'s answer', async () => {
    const { huy, minh, lan } = await three();
    await huy.say({ t: 'plan', game: GAME_TYPES.UNO, at, who: [PUB.minh, PUB.lan, 'nobody______'] });
    const [plan] = minh.view.plans;
    expect(huy.last('planned').id).toBe(plan.id);
    expect(plan).toMatchObject({ by: PUB.huy, game: GAME_TYPES.UNO, at, room: '' });
    expect(plan.who.map((w) => w.say)).toEqual(['yes', 'ask', 'ask']);
    await minh.say({ t: 'say', id: plan.id, yes: true });
    await lan.say({ t: 'say', id: plan.id, yes: false });
    expect(huy.view.plans[0].who.map((w) => w.say)).toEqual(['yes', 'yes', 'no']);
  });

  it('refuses times that make no sense, strangers, and too many', async () => {
    const { huy, minh } = await three();
    for (const bad of [{ at: START - 3_600_000 }, { at: START + PLAN_AHEAD_MS + 60_000 }, { at: 'soon' }, { who: [] }, { who: ['nobody______'] }]) {
      await huy.say({ t: 'plan', game: '', at, who: [PUB.minh], ...bad });
    }
    expect(huy.view.plans).toEqual([]);
    expect(huy.all('note')).toHaveLength(5);
    for (let i = 0; i <= MAX_PLANS; i++) await huy.say({ t: 'plan', game: 'not a game', at, who: [PUB.minh] });
    expect(minh.view.plans).toHaveLength(MAX_PLANS);
    expect(minh.view.plans[0].game).toBe('');
  });

  it('can only be cancelled by whoever made it', async () => {
    const { huy, minh } = await three();
    await huy.say({ t: 'plan', game: '', at, who: [PUB.minh] });
    const { id } = huy.view.plans[0];
    await minh.say({ t: 'cancel', id });
    expect(huy.view.plans).toHaveLength(1);
    await huy.say({ t: 'cancel', id });
    expect(minh.view.plans).toEqual([]);
  });

  it('the first one opens the room, the others are called and follow', async () => {
    const { rooms, huy, minh, lan } = await three();
    await huy.say({ t: 'plan', game: '', at, who: [PUB.minh, PUB.lan] });
    const { id } = huy.view.plans[0];
    await lan.say({ t: 'say', id, yes: false });
    await minh.say({ t: 'meet', id });
    expect(minh.last('meet')).toEqual({ t: 'meet', id, open: true });
    await huy.say({ t: 'meet', id }); // A moment later
    expect(huy.last('meet')).toBeUndefined();
    expect(huy.last('note').text).toContain('đang mở phòng');

    rooms.ABC234 = { locked: false };
    await huy.say({ t: 'room', id, room: 'ABC234' }); // Not the one who opens it
    expect(huy.view.plans[0].room).toBe('');
    await minh.say({ t: 'room', id, room: 'ABC234' });
    expect(huy.last('invite')).toMatchObject({ room: 'ABC234', plan: id });
    expect(lan.all('invite')).toEqual([]); // Has said no
    await huy.say({ t: 'meet', id });
    expect(huy.last('meet')).toEqual({ t: 'meet', id, room: 'ABC234' });

    delete rooms.ABC234; // Everybody left, somebody comes late
    await huy.say({ t: 'meet', id });
    expect(huy.last('meet').open).toBe(true);
  });

  it('somebody else may open it when the first one never does', async () => {
    const { huy, minh } = await three();
    await huy.say({ t: 'plan', game: '', at, who: [PUB.minh] });
    const { id } = huy.view.plans[0];
    await minh.say({ t: 'meet', id });
    vi.setSystemTime(START + 25_000);
    await huy.say({ t: 'meet', id });
    expect(huy.last('meet').open).toBe(true);
  });

  it('go away by themselves some hours later, also after a restart', async () => {
    const { huy, storage, db } = await three();
    await huy.say({ t: 'plan', game: '', at, who: [PUB.minh] });
    expect(storage.alarmAt).toBe(at + PLAN_KEEP_MS);
    const later = createHub(db);
    const again = await later.join('huy');
    expect(again.view.plans).toHaveLength(1);
    vi.setSystemTime(at + PLAN_KEEP_MS + 1);
    await later.hub.alarm();
    expect(again.view.plans).toEqual([]);
    expect(later.storage.alarmAt).toBeNull();
  });
});

describe('A deleted account', () => {
  it('leaves nothing behind', async () => {
    const { hub, db, join, befriend } = createHub();
    const [huy, minh, lan] = [await join('huy', 'Huy'), await join('minh'), await join('lan')];
    await befriend(huy, minh, ['huy', 'minh']);
    await befriend(minh, lan, ['minh', 'lan']);
    await huy.say({ t: 'plan', game: '', at: START + 60_000, who: [PUB.minh] });
    await hub.forget(PUB.huy);
    expect(huy.closed).toBe(4003);
    expect(minh.view).toMatchObject({ friends: [{ pub: PUB.lan }], plans: [] });
    const everything = ['people', 'ties', 'plans'].flatMap((t) => db.prepare(`SELECT * FROM ${t}`).all());
    expect(JSON.stringify(everything)).not.toContain(PUB.huy);
  });
});

it('somebody who sends far too much is not listened to for a while', async () => {
  const { join } = createHub();
  const huy = await join('huy');
  for (let i = 0; i < 100; i++) await huy.say({ t: 'look' });
  expect(huy.all('all').length).toBeLessThan(60);
  vi.setSystemTime(START + 11_000);
  const before = huy.log.length;
  await huy.say({ t: 'look' });
  expect(huy.log.length).toBe(before + 1);
});

describe('For the owner of the site', () => {
  it('sees who is here and what they do, also those who hide it from friends', async () => {
    const { hub, join } = createHub();
    const huy = await join('huy');
    await huy.say({ t: 'hide', on: true });
    await huy.say({ t: 'at', doing: 'uno' });
    const tab = await join('huy'); // A second tab, in the lobby
    expect(hub.whoIsHere()).toEqual([{ pub: PUB.huy, name: 'huy', avatar: 'fox', doing: 'uno', came: START }]);
    await huy.say({ t: 'at', doing: '<b>' });
    expect(hub.whoIsHere()[0].doing).toBe('');

    vi.setSystemTime(START + 60_000);
    huy.drop();
    expect(hub.visitsOf(PUB.huy)).toEqual([{ came: START, gone: null }]);
    tab.drop();
    expect(hub.visitsOf(PUB.huy)).toEqual([{ came: START, gone: START + 60_000 }]);
    expect(hub.lastVisits()).toEqual({ [PUB.huy]: { came: START, seen: START + 60_000, here: false } });
  });

  it('lets a phone that lost its network leave when it was last heard', async () => {
    const { hub, join } = createHub();
    const huy = await join('huy');
    huy.pinged = new Date(START + 600_000);
    vi.setSystemTime(START + 7_200_000);
    expect(hub.visitsOf(PUB.huy)).toEqual([{ came: START, gone: START + 600_000 }]);
    huy.drop();
    expect(hub.visitsOf(PUB.huy)).toEqual([{ came: START, gone: START + 600_000 }]);
  });

  it('keeps nothing longer than 30 days, and nothing of a deleted account', async () => {
    const { hub, storage, join } = createHub();
    const huy = await join('huy');
    huy.close(1001);
    await hub.webSocketClose(huy);
    expect(storage.alarmAt).toBe(START + 30 * 86_400_000);
    vi.setSystemTime(storage.alarmAt);
    await hub.alarm();
    expect([hub.visitsOf(PUB.huy), storage.alarmAt]).toEqual([[], null]);

    await join('minh');
    await hub.forget(PUB.minh);
    expect(hub.visitsOf(PUB.minh)).toEqual([]);
  });
});
