import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLS, KEY_JUMP, KEY_RIGHT, ROWS } from '../shared/alleyRules.js';
import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../shared/protocol.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { RemoteAlley } from '../src/utils/alleySource.js';
import { sanitizeSettings } from '../worker/validators.js';
import { createRoom } from './roomHarness.js';

const TYPE = GAME_TYPES.TRAP_ALLEY;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubGlobal('performance', { now: () => Date.now() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A page: the same reducer and the same source as in the browser, without the canvas. */
function openPage(ws, id, lag) {
  const page = { id, state: createInitialState(), jumps: 0, events: [], out: [], seen: ws.log.length, synced: -1 };
  const later = (event, payload) => page.out.push({ at: Date.now() + lag, event, payload });
  page.source = new RemoteAlley(id, { sendKeys: (m) => later(EVENTS.ALLEY_INPUT, m), sendAction: (a) => later(EVENTS.ALLEY_ACTION, a) });
  page.inbox = [];
  page.read = () => {
    for (; page.seen < ws.log.length; page.seen++) page.inbox.push({ at: Date.now() + lag, ...structuredClone(ws.log[page.seen]) });
    while (page.inbox[0]?.at <= Date.now()) {
      const { event, payload } = page.inbox.shift();
      if (event === EVENTS.ALLEY_STATE) {
        const me = page.source._me();
        const before = me && { x: me.x, y: me.y };
        page.source.receive(payload);
        if (me && Math.hypot(me.x - before.x, me.y - before.y) > 0.02) page.jumps++;
      }
      const type = { [EVENTS.ALLEY_VIEW]: 'ALLEY_VIEW', [EVENTS.GAME_STARTED]: 'GAME_STARTED', [EVENTS.ROOM_STATE_SYNC]: 'ROOM_STATE_SYNC' }[event];
      if (!type) continue;
      page.state = gameReducer(page.state, { type, payload, myId: id });
      const { view, heard, syncToken } = page.state.alley;
      if (!view) continue;
      page.source.apply(view, { startAt: view.startAt - lag, deadline: view.deadline, heard, fresh: page.synced !== syncToken });
      page.synced = syncToken;
    }
  };
  page.send = async () => {
    while (page.out[0]?.at <= Date.now()) {
      const { event, payload } = page.out.shift();
      await ws.emit(event, payload);
    }
  };
  return page;
}

async function play(ids, settings = {}, lag = 0) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  await ws[ids[0]].emit(EVENTS.SELECT_GAME, { gameType: TYPE });
  await ws[ids[0]].emit(EVENTS.UPDATE_SETTINGS, { gameType: TYPE, settings: { level: 0, targetScore: 12, pace: 'quick', ...settings } });
  const pages = Object.fromEntries(ids.map((id) => [id, openPage(ws[id], id, lag)]));
  for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const room = () => env.room.loadRoom();
  const match = () => env.room.alleyRuntime?.match;
  /** Lets `s` seconds go by at most. */
  const run = async (s, { stop = () => false, idle = [], keys = () => 0 } = {}) => {
    for (let i = 0; i < s * 60 && !stop(); i++) {
      vi.setSystemTime(Date.now() + 17);
      if (i % 2 && room().status === 'playing') env.room.tick();
      for (const page of Object.values(pages)) {
        page.read();
        const { source, id } = page;
        source.advance(0.017, { [id]: keys(page) });
        page.events.push(...source.drain());
        if (!idle.includes(id)) build(source, id);
        await page.send();
      }
    }
  };
  return { ...env, ws, pages, room, match, run };
}

/** Takes the first thing there is and puts it wherever it fits. */
function build(source, id) {
  if (source.mayPick(id)) source.pick(id, source.pile.findIndex((s) => !s.taken));
  if (!source.holding(id)) return;
  for (let y = 1; y < ROWS; y++) for (let x = 6 + id.charCodeAt(0) % 4; x < COLS; x++) if (source.place(id, x, y, 0)) return;
  source.skip(id);
}

const hop = ({ source }) => KEY_RIGHT | (Math.floor(source.time * 3) % 2 ? KEY_JUMP : 0);

describe('Hẻm Lắm Bẫy trong phòng', () => {
  it('cài đặt lạ được đưa về mặc định', () => {
    expect(sanitizeSettings(TYPE, { level: 9, targetScore: 5, pace: 'x' })).toEqual(DEFAULT_SETTINGS[TYPE]);
    expect(sanitizeSettings(TYPE, { level: 2, targetScore: 30, pace: 'slow' })).toEqual({ level: 2, targetScore: 30, pace: 'slow' });
  });

  it.each([0, 90])('ba người chơi trọn trận, mạng trễ %i ms mỗi chiều: mọi trang giống máy chủ', async (lag) => {
    const { pages, match, run, room } = await play(['a', 'b', 'c'], {}, lag);
    const phases = new Set();
    await run(60, {
      keys: hop,
      stop: () => {
        phases.add(match()?.phase);
        return match()?.phase === 'score';
      },
    });
    expect(phases).toContain('run');
    await run(1);
    const server = match();
    for (const { source, jumps, events } of Object.values(pages)) {
      expect(source.stage).toBe('score');
      expect(source.pieces.map((p) => [p.id, p.x, p.y])).toEqual(server.pieces.map((p) => [p.id, p.x, p.y]));
      expect(source.runners.map((r) => [r.id, r.state, r.place])).toEqual(server.runners.map((r) => [r.id, r.state, r.place]));
      expect(jumps).toBeLessThan(6); // My own runner is hardly ever pulled back
      expect(events.filter((e) => e.k === 'go')).toHaveLength(1);
    }
    await run(600, { keys: hop, stop: () => room().status !== 'playing' });
    expect(room().status).toBe('finished');
    expect(room().gameState.phase).toBe('game_over');
  }, 60_000);

  it('người không chọn, không đặt thì hết giờ máy làm giúp, trận vẫn đi tiếp', async () => {
    const { match, run, pages } = await play(['a', 'b']);
    await run(70, { idle: ['b'], stop: () => match()?.phase === 'run' });
    expect(match().phase).toBe('run');
    expect(pages.b.events.some((e) => e.k === 'slow' && e.id === 'b')).toBe(true);
  }, 30_000);

  it('tải lại trang giữa lúc chạy thì thấy đúng chỗ mọi người đang đứng', async () => {
    const { ws, match, run } = await play(['a', 'b']);
    await run(70, { stop: () => match()?.phase === 'run' });
    await run(1, { keys: hop });
    const token = ws.b.log.filter((m) => m.payload?.sessionToken).at(-1).payload.sessionToken;
    await ws.b.emit(EVENTS.RESUME_ROOM, { sessionToken: token });
    const page = openPage(ws.b, 'b', 0);
    page.seen = ws.b.log.findLastIndex((m) => m.event === EVENTS.ROOM_STATE_SYNC);
    page.read();
    expect(page.state.screen).toBe(TYPE);
    expect(page.source.stage).toBe('run');
    expect(page.source.pieces).toHaveLength(match().pieces.length);
    for (const r of match().runners) expect(page.source.base[r.id].x).toBeCloseTo(r.x, 1);
  }, 30_000);

  it('một trong ba người bỏ cuộc thì hai người kia chơi tiếp, còn một người thì hết trận', async () => {
    const { ws, match, run, room } = await play(['a', 'b', 'c']);
    await run(60, { stop: () => match()?.phase === 'place' });
    await ws.b.emit(EVENTS.FORFEIT_GAME);
    expect(room().status).toBe('playing');
    await run(70, { keys: hop, stop: () => match()?.phase === 'score' });
    expect(match().runners.map((r) => r.id).sort()).toEqual(['a', 'c']);
    await ws.c.emit(EVENTS.FORFEIT_GAME);
    expect(room().status).toBe('finished');
    const over = ws.a.last(EVENTS.ALLEY_GAME_OVER);
    expect(over).toMatchObject({ winnerId: 'a', reason: 'forfeit' });
    const modal = (id) => buildResultModal({ ...over, gameType: TYPE, myId: id });
    expect(modal('a')?.type).toBe('win');
    expect(modal('b')?.title).toBe('Đã bỏ cuộc');
  }, 30_000);
});
