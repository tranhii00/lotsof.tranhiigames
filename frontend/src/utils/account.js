// My account on this page: who is signed in, and keeping progress on this device and in the account the same.
// Everything works without one; an account only takes progress along to other devices and remembers matches.
import { useSyncExternalStore } from 'react';
import { bringBack, clearPersonal, progressMark, readProgress, writeProgress } from './progress';
import { loadProfile, storeProfile } from './profile';

const OWNER = 'dtm_owner'; // Whose progress lies on this device; empty: nobody's yet
const CHECK_MS = 60_000;

// status: off (no accounts here, or not known yet) | guest | in. known: the server has answered, or cannot. rev goes up when the account changed something on this device
// told: the name and character the account itself has. user may be ahead of it while a change is still being saved
let state = { status: 'off', known: false, user: null, told: '', google: false, savedAt: null, trouble: '', paused: false, rev: 0 };
const listeners = new Set();
const update = (change) => {
  state = { ...state, ...change };
  for (const fn of listeners) fn();
};
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const accountNow = () => state;
export const useAccount = () => useSyncExternalStore(subscribe, accountNow);

const getOwner = () => {
  try {
    return localStorage.getItem(OWNER) || '';
  } catch {
    return '';
  }
};
/** Somebody signed in on this device and never signed out. The login itself may have run out. */
export const wasSignedIn = () => Boolean(getOwner());
const setOwner = (pub) => {
  try {
    if (pub) localStorage.setItem(OWNER, pub);
    else localStorage.removeItem(OWNER);
  } catch {
    // ignore
  }
};

async function call(path, body, { keepalive = false } = {}) {
  const res = await fetch(`/api/account/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    keepalive,
    signal: !keepalive && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(10_000) : undefined,
  });
  if (res.status === 401) {
    update({ status: 'guest', user: null }); // The login ran out. Progress keeps waiting for its owner
    throw new Error('login');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── Saving ───────────────────────────────────────────────────────
const faceKey = (name, avatarId) => (name ? `${name}|${avatarId}` : '');
let sentMark = null; // What the account has, as far as this page knows
let running = null;

const markNow = () => `${progressMark()}|${loadProfile().at}`;

async function runSync(options) {
  const before = state.user;
  const unnamed = !before.name; // Still to be asked at the door. What this device happens to know is not an answer yet
  const profile = loadProfile();
  const sent = markNow();
  const answer = await call('sync', { progress: readProgress(), profile: unnamed ? null : { name: profile.name, avatar: profile.avatar.id, at: profile.at } }, options);
  if (!before || state.user !== before) return; // Signed out meanwhile
  const moved = markNow() !== sent; // Changed while this was on its way: the account does not have that yet
  let changed = writeProgress(answer.progress);
  const newer = answer.profile;
  if (newer.name && (unnamed || newer.at > loadProfile().at)) {
    storeProfile(newer.name, newer.avatar, newer.at);
    changed = true;
  }
  if (!answer.paused && !moved) sentMark = markNow();
  const shown = loadProfile();
  update({
    user: moved || !shown.name || (unnamed && !newer.name) ? before : { ...before, name: shown.name, avatar: shown.avatar.id },
    told: answer.paused || !newer.name ? state.told : faceKey(newer.name, newer.avatar), // Now the friends may be told
    savedAt: answer.savedAt,
    paused: Boolean(answer.paused),
    trouble: '',
    rev: state.rev + (changed ? 1 : 0),
  });
}

/** Brings account and device to the same state. Several calls at once share one request. */
export function syncNow(options) {
  if (state.status !== 'in') return Promise.resolve(false);
  running ||= runSync(options)
    .then(() => true)
    .catch(() => {
      update({ trouble: 'Chưa lưu được, có mạng lại sẽ tự lưu.' });
      return false;
    })
    .finally(() => (running = null));
  return running;
}

export function syncIfChanged(options) {
  if (state.status !== 'in' || markNow() === sentMark) return;
  if (running && !options) running.then((ok) => ok && syncIfChanged()); // It may have left without the newest change
  else syncNow(options);
}

/** Signed in, but the account has no name yet: a new one. */
export const needsName = ({ status, user }) => status === 'in' && !user.name;

/** People with an account and a name belong in the lobby, also while the account cannot be reached. */
export const livesInLobby = ({ status, user }) => (status === 'in' ? Boolean(user.name) : status === 'off' && wasSignedIn() && Boolean(loadProfile().name));

/** This is me from now on: shown at once, and saved. For a new account that is the answer it waited for. */
export function introduceMe({ name, avatar } = loadProfile()) {
  if (needsName(state) && name) storeProfile(name, avatar.id, Date.now()); // Typed before signing in, it could look older than the account
  if (state.status === 'in' && name && (state.user.name !== name || state.user.avatar !== avatar.id)) {
    update({ user: { ...state.user, name, avatar: avatar.id } });
  }
  syncIfChanged();
}

// ── Signing in and out ───────────────────────────────────────────
/** Progress on this device is somebody's: it never mixes with another person's account. */
function adopt(user) {
  const owner = getOwner();
  if (owner && owner !== user.pub) {
    clearPersonal(owner);
    bringBack(user.pub);
    update({ rev: state.rev + 1 });
  }
  setOwner(user.pub);
}

const ASK_AGAIN_MS = [1500, 6000]; // After that once a minute
let answered = false; // The server has said who I am
let started = false;
export function startAccount() {
  if (started) return;
  started = true;
  refresh();
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (answered) syncIfChanged();
    else refresh(ASK_AGAIN_MS.length);
  }, CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') syncIfChanged({ keepalive: true });
  });
}

/** One lost answer must not leave a whole evening unsaved, so it asks again. */
async function refresh(tries = 0) {
  try {
    const me = await call('me');
    answered = true;
    if (!me.enabled) return;
    if (!me.user) {
      update({ status: 'guest', google: me.google });
      return;
    }
    adopt(me.user);
    update({ status: 'in', user: me.user, told: faceKey(me.user.name, me.user.avatar) });
    await syncNow();
  } catch {
    // Offline: the games do not need an account
    if (tries < ASK_AGAIN_MS.length) setTimeout(() => refresh(tries + 1), ASK_AGAIN_MS[tries]);
  } finally {
    if (answered || tries > 0) update({ known: true });
  }
}

export function loginUrl() {
  const { pathname, search, hash } = window.location;
  const back = encodeURIComponent(pathname + search + hash);
  return `/api/account/google/start?back=${back}`;
}

const LOGIN_NOTES = {
  failed: 'Đăng nhập chưa được. Bạn thử lại nha.',
  cancelled: 'Bạn chưa đăng nhập. Chơi tiếp không cần tài khoản cũng được.',
  busy: 'Hôm nay đông quá, mai bạn đăng nhập lại nha.',
};

/** What the login that just came back has to say: { ok, text }, or null. Asked once, then gone from the address. */
export function takeLoginNote() {
  try {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('login');
    if (!result) return null;
    url.searchParams.delete('login');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    return result === 'ok' ? { ok: true, text: 'Đăng nhập rồi nha!' } : { ok: false, text: LOGIN_NOTES[result] || LOGIN_NOTES.failed };
  } catch {
    return null;
  }
}

/** The next person at this device starts clean. Whatever could not be saved is put aside for its owner. */
export async function logout(everywhere = false) {
  const saved = await syncNow();
  await call(everywhere ? 'logout-all' : 'logout', {});
  clearPersonal(saved && !state.paused ? '' : getOwner());
  setOwner('');
  window.location.reload();
}

/** The account is gone for good; this device keeps its own progress, as before signing in. */
export async function deleteAccount() {
  await call('delete', { sure: true });
  setOwner('');
  window.location.reload();
}

/** The owner's page. Anybody else gets an error with HTTP 403. */
export const fetchAdmin = (what, query = {}) => call(`admin/${what}?${new URLSearchParams(query)}`);
export const fetchProfile = () => call('profile');
export const fetchVersus = (pubs) => call(`versus?with=${pubs.join(',')}`);
export const fetchTicket = async (room, client) => (await call('ticket', { room, client })).ticket;
