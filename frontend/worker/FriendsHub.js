// Friends, who of them is online, invites into a room, and dates to play ("kèo"). One object for the whole site with its
// own storage, so none of it touches the accounts database and its daily quota. People are known here only by their
// public code, never by the id of their account.
import { DurableObject } from 'cloudflare:workers';
import { cleanDoing } from '../shared/activity.js';
import { GAME_META } from '../shared/protocol.js';
import {
  FRIENDS_ROOM,
  INVITE_GAP_MS,
  MAX_ASKS,
  MAX_FRIENDS,
  MAX_GUESTS,
  MAX_PLANS,
  PLAN_AHEAD_MS,
  PLAN_KEEP_MS,
  isPub,
  isRoomCode,
} from '../shared/friends.js';
import { readTicket } from './account/crypto.js';
import { Visits } from './visits.js';

const STALE_MS = 150_000; // No ping for this long: the connection is dead, whatever it says. Hidden tabs ping once a minute
const OPENING_MS = 20_000; // So long one person has to open the room of a date before somebody else may
const BURST = 40; // Messages one person may send...
const BURST_MS = 10_000; // ...in this time
const MAX_MESSAGE = 2_000;

const pairOf = (a, b) => (a < b ? [a, b] : [b, a]);

export class FriendsHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.invited = new Map(); // 'from to' -> when
    this.sent = new Map(); // pub -> { n, at }
    this.tookBack = new Map(); // 'from to' -> when a request was taken back
    this.sql('CREATE TABLE IF NOT EXISTS people (pub TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)');
    // One row for two people, x < y. state: 'asked' | 'friends' | 'no' (turned down; whoever asked is not told) | 'quiet'
    // (turned down, then taken back by whoever asked: asking once more looks as always and bothers nobody)
    this.sql('CREATE TABLE IF NOT EXISTS ties (x TEXT NOT NULL, y TEXT NOT NULL, state TEXT NOT NULL, asker TEXT NOT NULL, PRIMARY KEY (x, y))');
    this.sql('CREATE INDEX IF NOT EXISTS ties_y ON ties (y)');
    this.sql('CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.plans = new Map(this.sql('SELECT id, value FROM plans').map((r) => [r.id, JSON.parse(r.value)]));
    this.visits = new Visits((query, ...values) => this.sql(query, ...values));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // Answered without waking this object
  }

  sql(query, ...values) {
    return this.ctx.storage.sql.exec(query, ...values).toArray();
  }

  // ── People and what is between them ────────────────────────────
  person(pub) {
    return this.sql('SELECT pub, name, avatar, hidden FROM people WHERE pub = ?', pub)[0] || null;
  }

  face(pub) {
    const p = this.person(pub);
    return { pub, name: p?.name || '', avatar: p?.avatar || '' };
  }

  tie(a, b) {
    return this.sql('SELECT state, asker FROM ties WHERE x = ? AND y = ?', ...pairOf(a, b))[0] || null;
  }

  setTie(a, b, state, asker) {
    this.sql('INSERT OR REPLACE INTO ties (x, y, state, asker) VALUES (?, ?, ?, ?)', ...pairOf(a, b), state, asker);
  }

  tiesOf(me) {
    return this.sql('SELECT x, y, state, asker FROM ties WHERE x = ? OR y = ?', me, me).map(({ x, y, ...rest }) => ({ ...rest, pub: x === me ? y : x }));
  }

  friendsOf(me) {
    return this.tiesOf(me).filter((t) => t.state === 'friends').map((t) => t.pub);
  }

  // ── Connections ────────────────────────────────────────────────
  socketsOf(pub) {
    return this.ctx.getWebSockets().filter((ws) => ws.deserializeAttachment()?.pub === pub);
  }

  /** The last sign of life on this connection. */
  heardOn(ws) {
    return Math.max(ws.deserializeAttachment()?.at || 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0);
  }

  /** Everybody with a page open right now. Who hides that is left out where it is shown. */
  onlineNow() {
    const since = Date.now() - STALE_MS;
    const online = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const pub = ws.deserializeAttachment()?.pub;
      if (pub && this.heardOn(ws) > since) online.add(pub);
    }
    return online;
  }

  send(ws, message) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Already closed
    }
  }

  note(ws, text) {
    this.send(ws, { t: 'note', text });
  }

  tell(pub, message) {
    for (const ws of this.socketsOf(pub)) this.send(ws, message);
  }

  /** Everything one person may know. Sent whole after each change: the lists are short, and nothing can go out of step. */
  viewOf(me) {
    const online = this.onlineNow();
    const friends = [];
    const asks = [];
    const sent = [];
    for (const { pub, state, asker } of this.tiesOf(me)) {
      if (state === 'friends') {
        const p = this.person(pub);
        friends.push({ ...this.face(pub), on: online.has(pub) && !p?.hidden });
      } else if (asker === me) {
        if (state !== 'quiet') sent.push(pub); // Also when they said no
      } else if (state === 'asked') asks.push(this.face(pub));
    }
    const plans = [...this.plans.values()]
      .filter((p) => Object.hasOwn(p.say, me))
      .map(({ id, by, game, at, room, say }) => ({ id, by, game, at, room, who: Object.entries(say).map(([pub, answer]) => ({ ...this.face(pub), say: answer })) }));
    return { t: 'all', now: Date.now(), hidden: Boolean(this.person(me)?.hidden), friends, asks, sent, plans };
  }

  publish(...pubs) {
    for (const pub of new Set(pubs)) if (this.socketsOf(pub).length > 0) this.tell(pub, this.viewOf(pub));
  }

  tooFast(pub) {
    const now = Date.now();
    const count = this.sent.get(pub);
    if (!count || now - count.at > BURST_MS) {
      this.sent.set(pub, { n: 1, at: now });
      return false;
    }
    count.n += 1;
    return count.n > BURST;
  }

  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected Upgrade: websocket', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hi') {
      await this.hello(ws, m);
      return;
    }
    const me = ws.deserializeAttachment()?.pub;
    if (!me || this.tooFast(me)) return;
    if (m.t === 'at') ws.serializeAttachment({ ...ws.deserializeAttachment(), doing: cleanDoing(m.doing) });
    if (m.t === 'look') this.publish(me);
    if (m.t === 'hide') this.hide(me, m.on === true);
    if (isPub(m.pub) && m.pub !== me) {
      if (m.t === 'ask') this.ask(ws, me, m.pub);
      if (m.t === 'unask') this.takeBack(me, m.pub);
      if (m.t === 'answer') this.answer(ws, me, m.pub, m.yes === true);
      if (m.t === 'drop') this.drop(me, m.pub);
      if (m.t === 'invite') await this.invite(ws, me, m.pub, m.room);
    }
    if (m.t === 'plan') await this.makePlan(ws, me, m);
    if (typeof m.id === 'string') {
      if (m.t === 'say') this.sayToPlan(me, m.id, m.yes === true);
      if (m.t === 'cancel') await this.cancelPlan(me, m.id);
      if (m.t === 'meet') await this.meet(ws, me, m.id);
      if (m.t === 'room') await this.openedRoom(ws, me, m.id, m.room);
    }
  }

  /** The first message, and again whenever the name or the character changed. gap: so long ago the page last heard from here. */
  async hello(ws, { ticket, client, doing, gap }) {
    const who = await readTicket(this.env, ticket, { room: FRIENDS_ROOM, client: String(client || '') });
    if (!isPub(who?.p)) {
      ws.close(4001, 'ticket');
      return;
    }
    const pub = who.p;
    const [name, avatar] = [String(who.n || '').slice(0, 20), String(who.a || '').slice(0, 20)];
    const old = this.person(pub);
    if (!old || old.name !== name || old.avatar !== avatar) {
      this.sql('INSERT OR REPLACE INTO people (pub, name, avatar, hidden) VALUES (?, ?, ?, ?)', pub, name, avatar, old?.hidden || 0);
    }
    const now = Date.now();
    const heard = Number.isFinite(gap) && gap >= 0 ? now - gap : 0;
    this.visits.arrive(pub, now, Math.max(heard, ...this.socketsOf(pub).map((s) => this.heardOn(s))));
    ws.serializeAttachment({ pub, at: now, doing: cleanDoing(doing) });
    const asked = this.tiesOf(pub).filter((t) => t.state === 'asked' && t.asker === pub); // They see my name on the request
    this.publish(pub, ...this.friendsOf(pub), ...asked.map((t) => t.pub));
  }

  async webSocketClose(ws) {
    const pub = ws.deserializeAttachment()?.pub;
    const heard = this.heardOn(ws);
    ws.serializeAttachment({}); // Must not count any more in what the friends are told now
    if (pub) {
      const now = Date.now();
      // A phone that lost its network is only given up much later: it left when it was last heard
      if (!this.onlineNow().has(pub)) this.visits.leave(pub, now - heard > STALE_MS ? heard : now);
      this.publish(...this.friendsOf(pub));
    }
    try {
      ws.close(1000, 'closed');
    } catch {
      // Already closed
    }
    if (pub) await this.setNextAlarm(); // So that this visit is thrown away in time
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  // ── Friends ────────────────────────────────────────────────────
  hide(me, on) {
    this.sql('UPDATE people SET hidden = ? WHERE pub = ?', on ? 1 : 0, me);
    this.publish(me, ...this.friendsOf(me));
  }

  ask(ws, me, pub) {
    const tie = this.tie(me, pub);
    if (tie?.state === 'friends') return;
    if (tie && tie.asker !== me && tie.state !== 'quiet') {
      this.befriend(ws, me, pub); // They have asked me before
      return;
    }
    if (tie && tie.state !== 'quiet') return;
    if (Date.now() - (this.tookBack.get(`${me} ${pub}`) || 0) < INVITE_GAP_MS) {
      this.note(ws, 'Bạn vừa rút lời mời này. Chờ vài giây rồi gửi lại nha.');
      return;
    }
    if (tie?.asker === me) {
      this.setTie(me, pub, 'no', me);
      this.publish(me);
      return;
    }
    if (!this.person(pub)) {
      this.note(ws, 'Chưa gửi được. Nhờ bạn đó tải lại trang rồi bạn thử lại nha.');
      return;
    }
    if (this.tiesOf(me).filter((t) => t.state === 'asked' && t.asker === me).length >= MAX_ASKS) {
      this.note(ws, 'Bạn đã gửi nhiều lời mời quá rồi. Chờ mọi người trả lời đã nha.');
      return;
    }
    this.setTie(me, pub, 'asked', me);
    this.publish(me, pub);
  }

  /** A request of mine is taken back. Whether it had been turned down stays between them and the hub. */
  takeBack(me, pub) {
    const tie = this.tie(me, pub);
    if (tie?.asker !== me || !['asked', 'no'].includes(tie.state)) return;
    this.tookBack.set(`${me} ${pub}`, Date.now());
    if (tie.state === 'no') this.setTie(me, pub, 'quiet', me);
    else this.sql('DELETE FROM ties WHERE x = ? AND y = ?', ...pairOf(me, pub));
    this.publish(me, ...(tie.state === 'asked' ? [pub] : []));
  }

  befriend(ws, me, pub) {
    if (this.friendsOf(me).length >= MAX_FRIENDS || this.friendsOf(pub).length >= MAX_FRIENDS) {
      this.note(ws, `Danh sách bạn bè của một trong hai người đã đủ ${MAX_FRIENDS} người.`);
      return;
    }
    this.setTie(me, pub, 'friends', pub);
    this.publish(me, pub);
  }

  answer(ws, me, pub, yes) {
    const tie = this.tie(me, pub);
    if (tie?.state !== 'asked' || tie.asker !== pub) return;
    if (yes) this.befriend(ws, me, pub);
    else {
      this.setTie(me, pub, 'no', pub);
      this.publish(me);
    }
  }

  drop(me, pub) {
    if (this.tie(me, pub)?.state !== 'friends') return;
    this.sql('DELETE FROM ties WHERE x = ? AND y = ?', ...pairOf(me, pub));
    this.publish(me, pub);
  }

  // ── Invites ────────────────────────────────────────────────────
  /** What is going on in a room, or null when it is gone. */
  async look(room) {
    try {
      return await this.env.GAME_ROOMS.getByName(room).describe();
    } catch {
      return null;
    }
  }

  async invite(ws, me, pub, room) {
    if (!isRoomCode(room) || this.tie(me, pub)?.state !== 'friends') return;
    const friend = this.person(pub);
    if (!friend || friend.hidden || !this.onlineNow().has(pub)) {
      this.note(ws, 'Bạn đó vừa thoát ra rồi. Gửi link qua Zalo hay Messenger nha.');
      this.publish(me);
      return;
    }
    const [key, now] = [`${me} ${pub}`, Date.now()];
    if (now - (this.invited.get(key) || 0) < INVITE_GAP_MS) return;
    this.invited.set(key, now);
    const info = await this.look(room);
    if (!info || info.locked) {
      this.invited.delete(key);
      this.note(ws, info ? 'Phòng đang khóa. Mở khóa rồi mời lại nha.' : 'Phòng này đã đóng rồi.');
      return;
    }
    this.tell(pub, { t: 'invite', from: this.face(me), room, game: info.game || '' });
  }

  // ── Dates to play ──────────────────────────────────────────────
  savePlan(plan) {
    this.plans.set(plan.id, plan);
    this.sql('INSERT OR REPLACE INTO plans (id, value) VALUES (?, ?)', plan.id, JSON.stringify(plan));
  }

  removePlan(id) {
    this.plans.delete(id);
    this.sql('DELETE FROM plans WHERE id = ?', id);
  }

  async setNextAlarm() {
    const ends = [...this.plans.values()].map((p) => p.at + PLAN_KEEP_MS);
    const purge = this.visits.nextPurge();
    if (purge) ends.push(purge);
    if (ends.length === 0) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(Date.now() + 1_000, Math.min(...ends)));
  }

  /** Old dates go away. Reminders are up to the pages: they know the plans and have a clock. */
  async alarm() {
    const now = Date.now();
    this.visits.purge(now);
    for (const plan of [...this.plans.values()]) {
      if (plan.at + PLAN_KEEP_MS > now) continue;
      this.removePlan(plan.id);
      this.publish(...Object.keys(plan.say));
    }
    await this.setNextAlarm();
  }

  async makePlan(ws, me, { game, at, who }) {
    const friends = new Set(this.friendsOf(me));
    const guests = [...new Set(Array.isArray(who) ? who : [])].filter((p) => friends.has(p)).slice(0, MAX_GUESTS);
    const now = Date.now();
    const problem =
      guests.length === 0
        ? 'Chọn ít nhất một người bạn để rủ nha.'
        : !Number.isFinite(at) || at < now - 60_000 || at > now + PLAN_AHEAD_MS
          ? 'Giờ hẹn phải từ bây giờ tới 60 ngày nữa.'
          : [...this.plans.values()].filter((p) => p.by === me).length >= MAX_PLANS
            ? `Bạn đang có ${MAX_PLANS} kèo rồi, hủy bớt mới lên kèo mới được.`
            : '';
    if (problem) {
      this.note(ws, problem);
      return;
    }
    const known = typeof game === 'string' && Object.hasOwn(GAME_META, game);
    const say = Object.fromEntries([[me, 'yes'], ...guests.map((p) => [p, 'ask'])]);
    const id = crypto.randomUUID();
    this.savePlan({ id, by: me, game: known ? game : '', at: Math.round(at), room: '', say });
    this.publish(me, ...guests);
    this.send(ws, { t: 'planned', id });
    await this.setNextAlarm();
  }

  sayToPlan(me, id, yes) {
    const plan = this.plans.get(id);
    const answer = yes ? 'yes' : 'no';
    if (!plan || plan.by === me || !Object.hasOwn(plan.say, me) || plan.say[me] === answer) return;
    plan.say[me] = answer;
    this.savePlan(plan);
    this.publish(...Object.keys(plan.say));
  }

  async cancelPlan(me, id) {
    const plan = this.plans.get(id);
    if (plan?.by !== me) return;
    this.removePlan(id);
    this.publish(...Object.keys(plan.say));
    await this.setNextAlarm();
  }

  /** Somebody comes to a date: into its room when that is open, otherwise they are the one who opens it. */
  async meet(ws, me, id) {
    const plan = this.plans.get(id);
    if (!plan || !Object.hasOwn(plan.say, me)) return;
    const { room } = plan;
    const alive = room && (await this.look(room));
    if (this.plans.get(id) !== plan) return; // Cancelled while we looked
    if (alive) {
      this.send(ws, { t: 'meet', id, room });
      return;
    }
    const now = Date.now();
    if (plan.opener && plan.opener !== me && now - plan.openedAt < OPENING_MS) {
      this.note(ws, 'Có bạn đang mở phòng rồi, bấm lại sau vài giây nha.');
      return;
    }
    Object.assign(plan, { opener: me, openedAt: now });
    plan.say[me] = 'yes';
    this.savePlan(plan);
    this.publish(...Object.keys(plan.say));
    this.send(ws, { t: 'meet', id, open: true });
  }

  /** The room is there: everybody who has not said no is called in. */
  async openedRoom(ws, me, id, room) {
    const plan = this.plans.get(id);
    if (!plan || plan.opener !== me || !isRoomCode(room)) return;
    const info = await this.look(room);
    if (this.plans.get(id) !== plan || plan.opener !== me) return;
    plan.opener = '';
    if (!info || info.locked) {
      this.savePlan(plan);
      this.note(ws, info ? 'Phòng đang khóa. Mở khóa rồi bấm lại nha.' : 'Chưa mở được phòng, bạn bấm lại nha.');
      return;
    }
    plan.room = room;
    this.savePlan(plan);
    const members = Object.keys(plan.say);
    this.publish(...members);
    for (const pub of members) if (pub !== me && plan.say[pub] !== 'no') this.tell(pub, { t: 'invite', from: this.face(me), room, game: plan.game, plan: id });
  }

  // ── Called by the account API, for the owner of the site ───────
  /** Everybody with a page open, also those who hide it from their friends: [{ pub, name, avatar, doing, came }]. */
  whoIsHere() {
    const latest = this.visits.latest();
    return [...this.onlineNow()].map((pub) => {
      const doings = this.socketsOf(pub).map((ws) => ws.deserializeAttachment().doing || '');
      return { ...this.face(pub), doing: doings.find((d) => d && d !== 'room') || doings.find(Boolean) || '', came: latest[pub]?.came || null };
    });
  }

  lastVisits() {
    const here = this.onlineNow();
    return Object.fromEntries(Object.entries(this.visits.latest()).map(([pub, v]) => [pub, { ...v, here: here.has(pub) }]));
  }

  /** Newest first: [{ came, gone }]; gone is null while they are still here. */
  visitsOf(pub) {
    const here = this.onlineNow().has(pub);
    const heard = Math.max(0, ...this.socketsOf(pub).map((ws) => this.heardOn(ws)));
    return this.visits.of(pub).map(({ came, seen, open }) => ({ came, gone: !open ? seen : here ? null : Math.max(seen, heard) }));
  }

  // ── Called by the account API ──────────────────────────────────
  /** Signed out everywhere: the pages have to prove again who they are. */
  async disconnect(pub) {
    for (const ws of this.socketsOf(pub)) {
      ws.serializeAttachment({});
      ws.close(4003, 'signed_out');
    }
    this.visits.leave(pub, Date.now());
    this.publish(...this.friendsOf(pub));
  }

  /** The account is deleted: nothing of this person stays. */
  async forget(pub) {
    const touched = new Set(this.tiesOf(pub).map((t) => t.pub));
    for (const plan of [...this.plans.values()]) {
      if (!Object.hasOwn(plan.say, pub)) continue;
      for (const other of Object.keys(plan.say)) touched.add(other);
      delete plan.say[pub];
      if (plan.by === pub || Object.keys(plan.say).length < 2) this.removePlan(plan.id);
      else this.savePlan(plan);
    }
    this.sql('DELETE FROM ties WHERE x = ? OR y = ?', pub, pub);
    this.sql('DELETE FROM people WHERE pub = ?', pub);
    await this.disconnect(pub);
    this.visits.forget(pub);
    touched.delete(pub);
    this.publish(...touched);
    await this.setNextAlarm();
  }
}
