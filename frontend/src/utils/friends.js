// Friends, invites and dates to play on this page: one connection to the friends hub while somebody is signed in.
import { useSyncExternalStore } from 'react';
import { FRIENDS_ROOM, INVITE_GAP_MS, INVITE_LIFE_MS, PLAN_SOON_MS } from '../../shared/friends.js';
import { sanitizeAvatar } from '../../shared/protocol.js';
import { wsOrigin } from '../socket';
import { fetchTicket } from './account';

const AWAY_KEY = 'dtm_calls'; // What was put away, so that it does not come back with every reload
const PING_MS = 30_000;
const DEAD_MS = 130_000; // Hidden tabs may only ping once a minute
const RETRY_MS = 2_000;
const RETRY_MAX_MS = 5 * 60_000;
const LATE_MS = 30 * 60_000; // So long after its time a date still calls

function loadAway() {
  try {
    const saved = JSON.parse(localStorage.getItem(AWAY_KEY));
    return Array.isArray(saved) ? saved.map(String).slice(-60) : [];
  } catch {
    return [];
  }
}

// invites: into a room, newest last. called: whom I have just invited. goal: the room of a date I want to get into.
// planned: the date that was just made. note: one line from the hub
const nothing = { on: false, hidden: false, friends: [], asks: [], sent: [], plans: [], invites: [], called: {}, goal: null, planned: '', note: null };
let state = { ...nothing, away: loadAway() };
const listeners = new Set();
const update = (change) => {
  state = { ...state, ...change };
  for (const fn of listeners) fn();
};
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const useFriends = () => useSyncExternalStore(subscribe, () => state);

let skew = 0; // The clock of the server minus mine
export const serverNow = () => Date.now() + skew;

// ── The connection ───────────────────────────────────────────────
const client = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
let wanted = false;
let ws = null;
let attempt = 0;
let tries = 0;
let retry = 0;
let heardAt = 0;
let shown = ''; // My name and character as the account has them...
let brought = ''; // ...and as the hub got them last
let doing = ''; // What I am doing, see shared/activity.js...
let toldDoing = ''; // ...and as the hub knows it
let metAt = 0; // When the hub last said anything

function hear(raw) {
  heardAt = Date.now();
  metAt = heardAt;
  if (raw === 'pong') return;
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return;
  }
  if (m.t === 'all') {
    tries = 0;
    skew = m.now - Date.now();
    const { hidden, friends, asks, sent, plans } = m;
    update({ on: true, hidden, friends, asks, sent, plans });
    if (brought !== shown) introduceAgain(shown); // It changed while the connection was being made
    tellDoing(doing);
  }
  if (m.t === 'invite') {
    const others = state.invites.filter((i) => i.room !== m.room && serverNow() - i.at < INVITE_LIFE_MS);
    update({ invites: [...others, { from: m.from, room: m.room, game: m.game, plan: m.plan || '', at: serverNow() }].slice(-5) });
  }
  if (m.t === 'note') say(m.text);
  if (m.t === 'meet') update({ goal: { id: m.id, room: m.room || '' } });
  if (m.t === 'planned') update({ planned: m.id });
}

function later() {
  clearTimeout(retry);
  if (!wanted) return;
  retry = setTimeout(connect, Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** tries) * (0.7 + Math.random() * 0.6));
  tries += 1;
}

function hangUp() {
  const old = ws;
  ws = null;
  old?.close();
  if (state.on) update({ on: false, called: {} });
}

/** gap: a short break in the connection is not a new visit. */
function hello(ticket) {
  toldDoing = doing;
  return { t: 'hi', ticket, client, doing, ...(metAt ? { gap: Date.now() - metAt } : {}) };
}

async function connect() {
  clearTimeout(retry);
  if (!wanted || ws) return;
  const mine = ++attempt;
  const isMine = () => wanted && !ws && mine === attempt;
  let ticket;
  brought = shown;
  try {
    ticket = await fetchTicket(FRIENDS_ROOM, client);
  } catch {
    if (isMine()) later();
    return;
  }
  if (!isMine()) return;
  const next = new WebSocket(`${wsOrigin()}/ws/friends`);
  ws = next;
  heardAt = Date.now();
  next.onopen = () => next.send(JSON.stringify(hello(ticket)));
  next.onmessage = (e) => ws === next && hear(e.data);
  next.onclose = () => {
    if (ws !== next) return;
    hangUp();
    later();
  };
}

function beat() {
  if (!ws) return;
  if (Date.now() - heardAt > DEAD_MS) {
    hangUp();
    later();
  } else if (ws.readyState === WebSocket.OPEN) ws.send('ping');
}

/** Open as long as somebody is signed in. Returns how to stop. */
export function openFriends() {
  wanted = true;
  tries = 0;
  connect();
  const timer = setInterval(beat, PING_MS);
  const back = () => {
    if (document.visibilityState !== 'visible') return;
    tries = 0;
    if (ws) beat();
    else connect();
  };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('online', back);
  return () => {
    wanted = false;
    clearInterval(timer);
    clearTimeout(retry);
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('online', back);
    hangUp();
    update(nothing);
  };
}

/** My name or character, once the account has it: the ticket carries what is saved there. */
export async function introduceAgain(as) {
  shown = as;
  if (!state.on || brought === as) return; // The next connection brings it
  brought = as;
  try {
    const ticket = await fetchTicket(FRIENDS_ROOM, client);
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(hello(ticket)));
    else brought = '';
  } catch {
    brought = ''; // Tried again with the next news from the hub
  }
}

/** Which game I am in. Friends are not told; the owner of the site can see it. */
export function tellDoing(code) {
  doing = code;
  if (!state.on || toldDoing === code || ws?.readyState !== WebSocket.OPEN) return; // The next connection brings it
  toldDoing = code;
  ws.send(JSON.stringify({ t: 'at', doing: code }));
}

// ── What I can do ────────────────────────────────────────────────
function say(text) {
  update({ note: { text, at: Date.now() }, called: {} });
}
export const clearNote = () => update({ note: null });

function send(message) {
  if (state.on && ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
    return true;
  }
  say('Đang mất kết nối, bạn thử lại sau vài giây nha.');
  return false;
}

/** Somebody without a name is called like their character. */
export const nameOf = (p) => p.name || sanitizeAvatar({ id: p.avatar }).name;

export const askFriend = (pub) => send({ t: 'ask', pub });
export const takeBackAsk = (pub) => send({ t: 'unask', pub });
export const answerFriend = (pub, yes) => send({ t: 'answer', pub, yes });
export const dropFriend = (pub) => send({ t: 'drop', pub });
export const hideOnline = (on) => send({ t: 'hide', on });
export const lookAgain = () => state.on && send({ t: 'look' });

export function inviteFriend(pub, room) {
  if (!send({ t: 'invite', pub, room })) return;
  update({ called: { ...state.called, [pub]: true } });
  setTimeout(() => {
    const { [pub]: _, ...rest } = state.called;
    update({ called: rest });
  }, INVITE_GAP_MS);
}

export const makePlan = (plan) => send({ t: 'plan', ...plan });
export const answerPlan = (id, yes) => send({ t: 'say', id, yes });
export const cancelPlan = (id) => send({ t: 'cancel', id });
export const meetForPlan = (id) => send({ t: 'meet', id });
export const tellPlanRoom = (id, room) => send({ t: 'room', id, room });
export const clearGoal = () => update({ goal: null });
export const clearPlanned = () => state.planned && update({ planned: '' });

// ── What wants my attention ──────────────────────────────────────
export const dropInvite = (room) => update({ invites: state.invites.filter((i) => i.room !== room) });

export function putAway(...keys) {
  const away = [...new Set([...state.away, ...keys])].slice(-60);
  try {
    localStorage.setItem(AWAY_KEY, JSON.stringify(away));
  } catch {
    // Then it is only forgotten with the next reload
  }
  update({ away });
}

export const myAnswer = (plan, me) => plan.who.find((w) => w.pub === me)?.say;

/** How many things wait for an answer: for the number on the button. */
export const openQuestions = ({ asks, plans }, me) => asks.length + plans.filter((p) => myAnswer(p, me) === 'ask').length;

/** The one thing to say right now, or null: an invite, a date that is due, a new date, somebody who wants to be friends. */
export function nextCall({ invites, asks, plans, away }, { now, room, me }) {
  const invite = invites.filter((i) => i.room !== room && now - i.at < INVITE_LIFE_MS).at(-1);
  if (invite) return { ...invite, kind: 'invite', key: `invite:${invite.room}` };
  const fresh = (key) => !away.includes(key);
  const byTime = [...plans].sort((a, b) => a.at - b.at);
  for (const plan of byTime) {
    if (myAnswer(plan, me) === 'no' || (plan.room && plan.room === room)) continue;
    const left = plan.at - now;
    if (left <= 0 && left > -LATE_MS && fresh(`now:${plan.id}`)) return { kind: 'now', key: `now:${plan.id}`, plan };
    if (left > 0 && left <= PLAN_SOON_MS && fresh(`soon:${plan.id}`)) return { kind: 'soon', key: `soon:${plan.id}`, plan };
  }
  const plan = byTime.find((p) => p.at > now && myAnswer(p, me) === 'ask' && fresh(`plan:${p.id}`));
  if (plan) return { kind: 'plan', key: `plan:${plan.id}`, plan };
  const from = asks.find((p) => fresh(`ask:${p.pub}`));
  return from ? { kind: 'friend', key: `ask:${from.pub}`, from } : null;
}
