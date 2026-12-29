// The name and character last used on this device, so nobody retypes them on every visit
import { sanitizeAvatar } from '../constants';

const KEY = 'dtm_profile';

/** at: when it was last changed, so an account knows which device has the newest one. */
export function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    return {
      name: typeof saved.name === 'string' ? saved.name.trim().slice(0, 20) : '',
      avatar: sanitizeAvatar({ id: saved.avatarId }),
      at: Number.isInteger(saved.at) ? saved.at : 0,
    };
  } catch {
    return { name: '', avatar: sanitizeAvatar(null), at: 0 };
  }
}

/** Nobody has to type a name: without one I am called like my character. */
export const displayName = (name, avatar) => String(name || '').trim().slice(0, 20) || sanitizeAvatar(avatar).name;

export function storeProfile(name, avatarId, at) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name, avatarId, at }));
  } catch {
    // Private mode or blocked storage: the game still works, it just won't remember
  }
}

export function saveProfile(name, avatar) {
  const old = loadProfile();
  const same = old.name === name && old.avatar.id === avatar.id;
  storeProfile(name, avatar.id, same ? old.at : Math.max(Date.now(), old.at + 1)); // A slow clock must not make the new name the older one
}
