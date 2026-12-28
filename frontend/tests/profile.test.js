import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATARS } from '../shared/protocol.js';
import { loadProfile, saveProfile } from '../src/utils/profile.js';

describe('Remembered name and character', () => {
  let rows;
  beforeEach(() => {
    rows = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k) => rows.get(k) ?? null,
      setItem: (k, v) => rows.set(k, String(v)),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts empty and gives back what was saved', () => {
    expect(loadProfile()).toEqual({ name: '', avatar: AVATARS[0], at: 0 });
    const panda = AVATARS.find((a) => a.id === 'panda');
    saveProfile('Bé Na', panda);
    const saved = loadProfile();
    expect(saved).toMatchObject({ name: 'Bé Na', avatar: panda });
    expect(saved.at).toBeGreaterThan(0);
    rows.set('dtm_profile', JSON.stringify({ name: 'Bé Na', avatarId: 'panda', at: 5 }));
    saveProfile('Bé Na', panda); // Entering a room without changing anything is not a newer name
    expect(loadProfile().at).toBe(5);
  });

  it('survives broken data', () => {
    for (const bad of ['{oops', 'null', '7', '{"name":5,"avatarId":"ghost"}']) {
      rows.set('dtm_profile', bad);
      expect(loadProfile()).toEqual({ name: '', avatar: AVATARS[0], at: 0 });
    }
    rows.set('dtm_profile', JSON.stringify({ name: 'x'.repeat(50), avatarId: 'cat' }));
    expect(loadProfile().name).toHaveLength(20);
  });

  it('works when the browser blocks storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(() => saveProfile('An', AVATARS[1])).not.toThrow();
    expect(loadProfile().name).toBe('');
  });
});
