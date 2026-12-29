import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The page side of an account, with a stand-in for the server that answers only when told to
let store;
let requests;
let account;
let profile;
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const syncs = () => requests.filter((r) => r.path === 'sync');
const answerSync = async (i) => {
  const { body, reply } = syncs()[i];
  reply({ progress: body.progress, profile: body.profile, savedAt: 1 });
  await settle();
};
const fox = { id: 'fox' };

beforeEach(async () => {
  vi.resetModules();
  store = new Map();
  requests = [];
  vi.stubGlobal('localStorage', {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {} });
  vi.stubGlobal('setInterval', () => 0);
  vi.stubGlobal('fetch', (url, init) => {
    const path = url.split('/').at(-1);
    if (path === 'me') return Promise.resolve(Response.json({ enabled: true, google: true, user: { pub: 'minh', name: 'Minh', avatar: 'fox' } }));
    return new Promise((done) => requests.push({ path, body: JSON.parse(init.body), reply: (data) => done(Response.json(data)) }));
  });
  profile = await import('../src/utils/profile.js');
  account = await import('../src/utils/account.js');
  profile.storeProfile('Minh', 'fox', 1);
  account.startAccount();
  await vi.waitFor(() => expect(syncs()).toHaveLength(1));
});
afterEach(() => vi.unstubAllGlobals());

describe('A new name', () => {
  it('goes to the account at once, and an unchanged one does not', async () => {
    await answerSync(0);
    await vi.waitFor(() => {
      account.syncIfChanged();
      expect(syncs()).toHaveLength(1);
    });
    profile.saveProfile('Minh Đổi Tên', fox);
    account.syncIfChanged();
    expect(syncs()).toHaveLength(2);
    expect(syncs()[1].body.profile.name).toBe('Minh Đổi Tên');
  });

  it('is not lost when it comes while something else is being saved', async () => {
    profile.saveProfile('Minh Đổi Tên', fox);
    account.syncIfChanged();
    expect(syncs()).toHaveLength(1);
    await answerSync(0);
    await vi.waitFor(() => expect(syncs()).toHaveLength(2));
    expect(syncs()[1].body.profile.name).toBe('Minh Đổi Tên');
    expect(profile.loadProfile().name).toBe('Minh Đổi Tên');
  });
});
