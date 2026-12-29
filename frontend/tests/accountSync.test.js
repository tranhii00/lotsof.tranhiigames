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
let serverUser;

beforeEach(({ task }) => {
  serverUser = { pub: 'minh', name: task.suite?.name === 'A new account' ? '' : 'Minh', avatar: 'fox' };
});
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
    if (path === 'me') return Promise.resolve(Response.json({ enabled: true, google: true, user: serverUser }));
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

describe('What friends may be told', () => {
  it('is the name the account has saved, not the one still on its way', async () => {
    await answerSync(0);
    expect(account.accountNow().told).toBe('Minh|fox');
    profile.saveProfile('Minh Mới', { id: 'cat' });
    await vi.waitFor(() => {
      account.introduceMe();
      expect(syncs()).toHaveLength(2);
    });
    expect(account.accountNow().user).toMatchObject({ name: 'Minh Mới', avatar: 'cat' }); // I see it at once
    expect(account.accountNow().told).toBe('Minh|fox');
    await answerSync(1);
    expect(account.accountNow().told).toBe('Minh Mới|cat');
  });
});

describe('A new account', () => {
  const answer = async (i, sent) => {
    syncs()[i].reply({ progress: syncs()[i].body.progress, profile: sent, savedAt: 1 });
    await settle();
  };
  const unnamed = { name: '', avatar: 'fox', at: 0 };
  const known = async () => {
    const { user } = await vi.waitFor(() => account.accountNow());
    return user.name;
  };

  it('waits for the person to choose, even when this device knows a name', async () => {
    expect(syncs()[0].body.profile).toBeNull();
    await answer(0, unnamed);
    expect(account.needsName(account.accountNow())).toBe(true);
    expect(profile.loadProfile().name).toBe('Minh'); // Still there to be offered
  });

  it('keeps the chosen name, also when it is the one already typed before', async () => {
    await answer(0, unnamed);
    await vi.waitFor(() => {
      account.introduceMe();
      expect(syncs()).toHaveLength(2);
    });
    expect(await known()).toBe('Minh');
    expect(syncs()[1].body.profile).toMatchObject({ name: 'Minh', avatar: 'fox' });
  });

  it('keeps a name chosen while the first save is still on its way', async () => {
    profile.saveProfile('Minh Mới', { id: 'cat' });
    account.introduceMe();
    await answer(0, unnamed);
    expect(await known()).toBe('Minh Mới');
    await vi.waitFor(() => expect(syncs()).toHaveLength(2));
    expect(syncs()[1].body.profile).toMatchObject({ name: 'Minh Mới', avatar: 'cat' });
  });

  it('takes the name that was chosen on another device meanwhile', async () => {
    await answer(0, { name: 'Minh Máy Kia', avatar: 'panda', at: 1 });
    expect(await known()).toBe('Minh Máy Kia');
    expect(profile.loadProfile()).toMatchObject({ name: 'Minh Máy Kia', avatar: { id: 'panda' } });
  });
});
