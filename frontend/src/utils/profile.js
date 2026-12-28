// The name and character last used on this device, so nobody retypes them on every visit
import { sanitizeAvatar } from '../constants';

const KEY = 'dtm_profile';

export function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    return {
      name: typeof saved.name === 'string' ? saved.name.trim().slice(0, 20) : '',
      avatar: sanitizeAvatar({ id: saved.avatarId }),
    };
  } catch {
    return { name: '', avatar: sanitizeAvatar(null) };
  }
}

/** Nobody has to type a name: without one I am called like my character. */
export const displayName = (name, avatar) => String(name || '').trim().slice(0, 20) || sanitizeAvatar(avatar).name;

export function saveProfile(name, avatar) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name, avatarId: avatar.id }));
  } catch {
    // Private mode or blocked storage: the game still works, it just won't remember
  }
}
