import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES, RECONNECT_GRACE_MS } from '../shared/protocol.js';
import { KEY_RIGHT, ROW, unpackRunner } from '../shared/tunnelRules.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { sanitizeSettings } from '../worker/validators.js';
import { createRoom } from './roomHarness.js';

const TYPE = GAME_TYPES.LANTERN_RUN;
const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

async function play(ids, settings = {}, before) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  await ws[ids[0]].emit(EVENTS.SELECT_GAME, { gameType: TYPE });
  await ws[ids[0]].emit(EVENTS.UPDATE_SETTINGS, { gameType: TYPE, settings: { items: false, length: 8, ...settings } });
  await before?.(ws);
  for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const gs = () => env.room.loadRoom().gameState;
  const rt = () => env.room.tunnelRuntime;
  /** Runs the server loop, at most `s` seconds long. */
  const run = (s, stop = () => false) => {
    for (let i = 0; i < s * 30 && !stop(); i++) {
      vi.setSystemTime(Date.now() + 33);
      env.room.tick();
    }
  };
  const runner = (id) => rt().race.runners.find((r) => r.id === id);
  const clock = () => Math.floor((Date.now() - rt().startAt) * 0.06);
  /** Puts somebody right in front of the finish line. */
  const bringHome = (id) => {
    const { course } = rt().race;
    Object.assign(runner(id), { s: course.end * ROW - 0.5, section: course.starts.length - 1, h: 0, ground: 1, state: 'run', vs: 11 });
  };
  return { ...env, ws, gs, rt, run, runner, clock, bringHome };
}

const sync = (ws, id) => gameReducer(createInitialState(), { type: 'ROOM_STATE_SYNC', myId: id, payload: ws.last(EVENTS.ROOM_STATE_SYNC) });

describe('Đèn Kéo Quân trong phòng', () => {
  it('mỗi người vào đua với đúng đôi hài đã chọn, đổi cài đặt không làm mất lựa chọn', async () => {
    const { gs, ws, rt } = await play(['a', 'b'], {}, async (w) => {
      await w.b.emit(EVENTS.TUNNEL_PICK, { shoe: 2 });
      await w.a.emit(EVENTS.TUNNEL_PICK, { shoe: 99 });
      await w.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: TYPE, settings: { targetScore: 5, items: false, picks: { b: { shoe: 1 } } } });
    });
    expect(gs().roster.map((r) => r.shoe)).toEqual([0, 2]);
    expect(rt().race.runners.map((r) => r.shoe)).toEqual([0, 2]);
    expect(gs().rounds).toBe(5);
    expect(DEFAULT_SETTINGS[TYPE].picks).toEqual({});
    expect(ws.b.last(EVENTS.TUNNEL_RACE)).toMatchObject({ round: 1, runners: ['a', 'b'], options: { items: false, last: false } });
    expect(sanitizeSettings(TYPE, { mode: 'x', targetScore: 2, shape: 9, length: 1, level: 7, items: 1 })).toEqual(DEFAULT_SETTINGS[TYPE]);
    expect(sanitizeSettings(TYPE, { mode: 'last', targetScore: 5, shape: 2, length: 18, level: 2, items: false })).toMatchObject({ mode: 'last', shape: 2, length: 18, level: 2, items: false });
  });

  it('mỗi người chạy đúng số bước trang mình báo; trang im lặng quá lâu thì máy chủ chạy tiếp', async () => {
    const { ws, run, runner, clock } = await play(['a', 'b']);
    run(4, () => clock() >= 20);
    expect(runner('a').tick).toBe(0); // Still waiting to hear
    await ws.a.emit(EVENTS.TUNNEL_INPUT, { n: 18, e: [5, KEY_RIGHT, 12, 0] });
    run(0.05);
    expect(runner('a').tick).toBe(18);
    expect(runner('a').vx).toBeLessThan(6);
    expect(runner('a').x).toBeGreaterThan(runner('b').x - 99);
    run(2);
    expect(clock() - runner('b').tick).toBeLessThan(50);
    expect(clock() - runner('b').tick).toBeGreaterThan(30);
    await ws.a.emit(EVENTS.TUNNEL_INPUT, { n: 1e6, e: [] }); // Running ahead of the clock is not possible
    run(0.2);
    expect(runner('a').tick).toBeLessThanOrEqual(clock() + 13);
  });

  it('hết mỗi đường thì cộng điểm theo hạng, hết các đường thì có người vô địch', async () => {
    const { ws, gs, run, runner, bringHome, rt, room } = await play(['a', 'b', 'c']);
    for (let n = 1; n <= 3; n++) {
      run(10, () => rt() && !rt().standing && runner('a')?.tick > 5);
      bringHome('a');
      run(0.6);
      bringHome('b');
      run(0.6);
      bringHome('c');
      run(3, () => rt().standing);
      expect(ws.b.last(EVENTS.TUNNEL_RACE_END)).toMatchObject({ standing: [{ id: 'a', points: 10 }, { id: 'b', points: 6 }, { id: 'c', points: 3 }], round: n + 1 });
      run(8, () => !rt() || !rt().standing);
    }
    expect(room.loadRoom().status).toBe('finished');
    expect(gs().scores).toEqual({ a: 30, b: 18, c: 9 });
    const over = ws.a.last(EVENTS.TUNNEL_GAME_OVER);
    expect(over.winnerId).toBe('a');
    const text = (id) => buildResultModal({ gameType: TYPE, myId: id, ...over });
    expect(text('a')).toMatchObject({ type: 'win', title: 'Vô địch!' });
    expect(text('b')).toMatchObject({ type: 'lose', detail: 'Bạn được 18 điểm' });
  });

  it('người cuối không bắt cả phòng chờ mãi', async () => {
    const { run, runner, bringHome, rt } = await play(['a', 'b']);
    run(8, () => runner('a').tick > 5);
    bringHome('a');
    const hold = rt().race.course.starts.length - 1;
    for (let i = 0; i < 40 && !rt().standing; i++) {
      Object.assign(runner('b'), { s: 8, section: 0 });
      run(1);
    }
    expect(hold).toBeGreaterThan(3);
    expect(rt().standing.map((s) => s.id)).toEqual(['a', 'b']);
    expect(rt().standing[1].time).toBe(0);
  });

  it('kiểu trụ lâu: rơi là bị loại, người còn lại thắng vòng', async () => {
    const { run, runner, rt } = await play(['a', 'b'], { mode: 'last', targetScore: 1 });
    run(8, () => runner('a').tick > 5);
    for (let i = 0; i < 90; i++) rt().race.course.row(i).fill(1); // No holes for the one who stays
    Object.assign(runner('b'), { state: 'lost', timer: 5, ground: 0, finish: runner('b').tick });
    run(6, () => rt().standing);
    expect(rt().standing[0].id).toBe('a');
  });

  it('F5 giữa đường: quay lại đúng chỗ, đúng điểm, không giữ phím; lúc xem bảng hạng cũng vậy', async () => {
    const env = await play(['a', 'b']);
    const { ws, run, runner, gs, bringHome, rt, clock } = env;
    run(6, () => clock() > 60);
    await ws.b.emit(EVENTS.TUNNEL_INPUT, { n: 60, e: [40, KEY_RIGHT] });
    run(0.1);
    const token = tokenOf(ws.b);
    ws.b.drop?.();
    const again = await env.connect('b', EVENTS.RESUME_ROOM, { roomId: env.room.loadRoom().roomId, sessionToken: token });
    const state = sync(again, 'b');
    expect(state.screen).toBe(TYPE);
    expect(state.tunnel.race).toMatchObject({ runners: ['a', 'b'] });
    expect(unpackRunner(state.tunnel.race.packs.b, {}).tick).toBe(runner('b').tick);
    expect(rt().seats.b.keys).toBe(0);
    bringHome('a');
    bringHome('b');
    run(4, () => rt().standing);
    const third = await env.connect('b', EVENTS.RESUME_ROOM, { roomId: env.room.loadRoom().roomId, sessionToken: again.log.some((m) => m.payload?.sessionToken) ? tokenOf(again) : token });
    expect(sync(third, 'b').tunnel).toMatchObject({ round: 2, scores: gs().scores });
    expect(sync(third, 'b').tunnel.standing).toHaveLength(2);
  });

  it('máy chủ mất trí nhớ thì chạy lại đường đang dở, điểm vẫn còn', async () => {
    const { ws, run, runner, bringHome, rt, room, gs } = await play(['a', 'b']);
    run(8, () => runner('a').tick > 5);
    bringHome('b');
    run(0.4);
    bringHome('a');
    run(4, () => rt().standing);
    run(8, () => !rt().standing);
    room.tunnelRuntime = null;
    await ws.a.emit(EVENTS.TUNNEL_INPUT, { n: 3, e: [] });
    expect(rt().race.runners).toHaveLength(2);
    expect(gs()).toMatchObject({ round: 2, scores: { b: 10, a: 6 } });
  });

  it('một người bỏ cuộc thì những người khác chạy tiếp; còn một người thì hết trận', async () => {
    const { ws, run, runner, room, gs, advance } = await play(['a', 'b', 'c']);
    run(8, () => runner('a').tick > 5);
    await ws.c.emit(EVENTS.FORFEIT_GAME);
    expect(gs().quit).toEqual({ c: true });
    expect(room.loadRoom().status).toBe('playing');
    run(1);
    expect(Object.keys(ws.a.last(EVENTS.TUNNEL_STATE).r)).toEqual(['a', 'b']);
    await ws.b.emit(EVENTS.LEAVE_ROOM);
    await advance(RECONNECT_GRACE_MS + 100);
    expect(room.loadRoom().status).not.toBe('playing');
    const over = ws.a.last(EVENTS.TUNNEL_GAME_OVER);
    expect(over.winnerId).toBe('a');
    expect(buildResultModal({ gameType: TYPE, myId: 'c', ...over }).msg).toContain('Bạn đã bỏ cuộc');
  });
});
