// My account on this page: who is signed in, and keeping progress on this device and in the account the same.
// Everything works without one; an account only takes progress along to other devices and remembers matches.
import { useSyncExternalStore } from 'react';
import { bringBack, clearPersonal, progressMark, readProgress, writeProgress } from './progress';
import { loadProfile, storeProfile } from './profile';

const OWNER = 'dtm_owner'; // Whose progress lies on this device; empty: nobody's yet
const CHECK_MS = 60_000;

// status: off (no accounts here, or not known yet) | guest | in. rev goes up when the account changed something on this device
let state = { status: 'off', user: null, google: false, savedAt: null, trouble: '', paused: false, rev: 0 };
const listeners = new Set();
const update = (change) => {
  state = { ...state, ...change };
  for (const fn of listeners) fn();
};
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const useAccount = () => useSyncExternalStore(subscribe, () => state);

const getOwner = () => {
  try {
    return localStorage.getItem(OWNER) || '';
  } catch {
    return '';
  }
};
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
let sentMark = null; // What the account has, as far as this page knows
let running = null;

const markNow = () => `${progressMark()}|${loadProfile().at}`;

async function runSync(options) {
  const before = state.user;
  const profile = loadProfile();
  const answer = await call('sync', { progress: readProgress(), profile: { name: profile.name, avatar: profile.avatar.id, at: profile.at } }, options);
  if (!before || state.user !== before) return; // Signed out meanwhile
  let changed = writeProgress(answer.progress);
  const newer = answer.profile;
  if (newer.at > profile.at) {
    storeProfile(newer.name, newer.avatar, newer.at);
    changed = true;
  }
  if (!answer.paused) sentMark = markNow();
  const shown = loadProfile();
  update({
    user: { ...before, name: shown.name, avatar: shown.avatar.id },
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
  if (state.status === 'in' && markNow() !== sentMark) syncNow(options);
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

let started = false;
export function startAccount() {
  if (started) return;
  started = true;
  refresh();
  setInterval(() => document.visibilityState === 'visible' && syncIfChanged(), CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') syncIfChanged({ keepalive: true });
  });
}

async function refresh() {
  try {
    const me = await call('me');
    if (!me.enabled) return;
    if (!me.user) {
      update({ status: 'guest', google: me.google });
      return;
    }
    adopt(me.user);
    update({ status: 'in', user: me.user });
    await syncNow();
  } catch {
    // Offline, or a server without accounts: the games do not need them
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
    return result === 'ok' ? { ok: true, text: 'Đăng nhập rồi, từ giờ tiến trình được lưu lại.' } : { ok: false, text: LOGIN_NOTES[result] || LOGIN_NOTES.failed };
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

export const fetchProfile = () => call('profile');
export const fetchVersus = (pubs) => call(`versus?with=${pubs.join(',')}`);
export const fetchTicket = async (room, client) => (await call('ticket', { room, client })).ticket;
