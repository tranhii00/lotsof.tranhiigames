import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES, RECONNECT_GRACE_MS } from '../shared/protocol.js';
import { KEY_LEFT, KEY_RIGHT, unpackArchers } from '../shared/archerRules.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { sanitizeSettings, validateArcherInput, validateArcherShot } from '../worker/validators.js';
import { createRoom } from './roomHarness.js';

const TYPE = GAME_TYPES.PUPPET_ARCHERS;
const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

async function play(ids, settings = {}, before) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  await ws[ids[0]].emit(EVENTS.SELECT_GAME, { gameType: TYPE });
  await ws[ids[0]].emit(EVENTS.UPDATE_SETTINGS, { gameType: TYPE, settings: { gifts: false, wind: false, perch: 'plank', ...settings } });
  await before?.(ws);
  for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const gs = () => env.room.loadRoom().gameState;
  const world = () => env.room.archerRuntime?.state;
  /** Runs the server loop, at most `s` seconds long. */
  const run = (s, stop = () => false) => {
    for (let i = 0; i < s * 30 && !stop(); i++) {
      vi.setSystemTime(Date.now() + 33);
      env.room.tick();
    }
  };
  const kill = (id) => {
    // One more dip in the water is too much
    const p = world().puppets.find((x) => x.id === id);
    Object.assign(p, { hp: 0.01, safe: 0, state: 'down' });
    for (const points of [p.p, p.q]) for (let i = 1; i < points.length; i += 2) points[i] -= 12;
  };
  const killFoes = () => world().puppets.filter((p) => p.team === 'E').forEach((p) => kill(p.id));

  return { ...env, ws, gs, world, run, kill, killFoes, puppet: (id) => world().puppets.find((x) => x.id === id) };
}

const sync = (ws, id) => gameReducer(createInitialState(), { type: 'ROOM_STATE_SYNC', myId: id, payload: ws.last(EVENTS.ROOM_STATE_SYNC) });

describe('Rối Gỗ Bắn Cung trong phòng', () => {
  it('mỗi người vào trận với đúng thế và tên mình chọn, đổi cài đặt không làm mất lựa chọn', async () => {
    const { gs, ws } = await play(['a', 'b'], {}, async (w) => {
      await w.b.emit(EVENTS.ARCHER_PICK, { stance: 6 });
      await w.b.emit(EVENTS.ARCHER_PICK, { special: 'loc' });
      await w.a.emit(EVENTS.ARCHER_PICK, { stance: 99 });
      await w.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: TYPE, settings: { targetScore: 5, picks: { b: { stance: 1 } } } });
    });
    expect(gs().roster.find((r) => r.id === 'b')).toMatchObject({ stance: 6, special: 'loc' });
    expect(gs().roster.find((r) => r.id === 'a')).toMatchObject({ stance: 0 });
    expect(gs().targetScore).toBe(5);
    expect(DEFAULT_SETTINGS[TYPE].picks).toEqual({});
    const match = ws.a.last(EVENTS.ARCHER_MATCH);
    expect(match.setup.roster.map((r) => r.id)).toEqual(['a', 'b']);
    expect(unpackArchers(match.state).puppets).toHaveLength(2);
  });

  it('bấm phím và bắn: tên bay ra, cung hạ xuống dù phát bắn bị từ chối', async () => {
    const { ws, world, run, puppet } = await play(['a', 'b']);
    run(6, () => world().phase === 'fight');
    await ws.a.emit(EVENTS.ARCHER_INPUT, { k: KEY_RIGHT, a: 300, p: 100, d: true });
    expect(puppet('a')).toMatchObject({ keys: KEY_RIGHT, drawing: true });
    run(0.9);
    await ws.a.emit(EVENTS.ARCHER_SHOOT, { a: 300, p: 100 });
    expect(world().arrows).toHaveLength(1);
    await ws.a.emit(EVENTS.ARCHER_INPUT, { d: true, p: 100 });
    await ws.a.emit(EVENTS.ARCHER_SHOOT, { a: 300, p: 100 }); // Too early: the next arrow is not on the string
    expect(world().arrows).toHaveLength(1);
    expect(puppet('a').drawing).toBe(false);
  });

  it('chỉ nhận dữ liệu điều khiển hợp lệ', () => {
    expect(validateArcherInput({ k: 99, a: 'x', p: 900, s: 7, d: 1, x: true })).toEqual({ ok: true, input: { x: true } });
    expect(validateArcherInput(null).ok).toBe(false);
    expect(validateArcherShot({ a: 1.5, p: 50 }).ok).toBe(false);
    expect(validateArcherShot({ a: 1500, p: 50 })).toEqual({ ok: true, a: 1.5, p: 0.5 });
    expect(sanitizeSettings(TYPE, { teamMode: 'x', targetScore: 99, perch: 'nha', wind: 0 })).toEqual(DEFAULT_SETTINGS[TYPE]);
    expect(sanitizeSettings(TYPE, { teamMode: 'coop', targetScore: 5, perch: 'random', wind: false })).toMatchObject({ teamMode: 'coop', targetScore: 5, wind: false });
  });

  it('thắng đủ round thì hết trận, mỗi người thấy đúng câu của mình', async () => {
    const { ws, gs, world, run, kill, room } = await play(['a', 'b', 'c']);
    for (let n = 1; n <= 3; n++) {
      run(8, () => world().phase === 'fight');
      kill('b');
      kill('c');
      run(8, () => !world() || world().scores.a === n);
      if (n < 3) {
        run(8, () => world().round === n + 1);
        expect(gs().scores.a).toBe(n);
      }
    }
    run(8, () => room.loadRoom().status === 'finished');
    const over = ws.a.last(EVENTS.ARCHER_GAME_OVER);
    expect(over).toMatchObject({ winnerId: 'a', winnerTeam: null, reason: 'win' });
    expect(room.loadRoom().players.a.score).toBe(1);
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'a' })).toMatchObject({ title: 'Vô địch!', type: 'win' });
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'b' })).toMatchObject({ type: 'lose' });
  });

  it('F5: thả phím, trả lại sân, điểm và quà đang chọn', async () => {
    const { ws, world, run, puppet, connect, killFoes } = await play(['a', 'b'], { teamMode: 'coop' });
    run(8, () => world().phase === 'fight');
    await ws.b.emit(EVENTS.ARCHER_INPUT, { k: KEY_LEFT, d: true, p: 100 });
    const back = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(ws.b) });
    expect(puppet('b')).toMatchObject({ keys: 0, drawing: false });
    const after = sync(back, 'b');
    expect(after.screen).toBe(TYPE);
    expect(after.archers.setup.roster.length).toBeGreaterThan(2);
    expect(after.archers.offers).toBeNull();

    killFoes();
    run(10, () => world().phase === 'bless');
    const again = await connect('a', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(ws.a) });
    const { offers } = sync(again, 'a').archers;
    expect(offers.a.options).toHaveLength(3);
    await again.emit(EVENTS.ARCHER_BLESS, { id: offers.a.options[1] });
    await back.emit(EVENTS.ARCHER_BLESS, { id: offers.b.options[0] });
    run(8, () => world().wave === 2);
    expect(world().wave).toBe(2);
    expect(puppet('a').blessings[offers.a.options[1]]).toBe(1);
  });

  it('máy chủ khởi động lại: chơi tiếp đúng đợt, giữ quà và điểm', async () => {
    const { ws, world, gs, run, room, killFoes } = await play(['a', 'b'], { teamMode: 'coop' });
    for (let n = 1; n < 6; n++) {
      run(10, () => world().phase === 'fight');
      killFoes();
      run(10, () => world().phase === 'bless');
      for (const id of ['a', 'b']) await ws[id].emit(EVENTS.ARCHER_BLESS, { id: ws.a.log.findLast((m) => m.payload?.e?.some?.((e) => e.k === 'offers')).payload.e.find((e) => e.k === 'offers').offers[id].options[0] });
      run(10, () => world().wave === n + 1);
    }
    const had = { ...world().puppets.find((p) => p.id === 'a').blessings };
    const { map } = world();
    expect(Object.values(had).reduce((x, y) => x + y, 0)).toBe(5);
    room.archerRuntime = null;
    await ws.a.emit(EVENTS.ARCHER_INPUT, { k: 0 });
    expect(world().wave).toBe(6);
    expect(world().map).toBe(map);
    expect(world().points).toBe(gs().points);
    expect(world().puppets.find((p) => p.id === 'a').blessings).toEqual(had);
  });

  it('một trong ba người rời: chơi tiếp sang round sau; còn một người thì thắng', async () => {
    const { ws, world, gs, run, kill, room } = await play(['a', 'b', 'c']);
    run(8, () => world().phase === 'fight');
    await ws.b.emit(EVENTS.FORFEIT_GAME);
    expect(ws.a.last(EVENTS.ARCHER_QUIT).quit).toEqual({ b: true });
    kill('c');
    run(12, () => world().round === 2);
    run(8, () => world().phase === 'fight');
    expect(world().puppets.filter((p) => p.state !== 'dead' && p.state !== 'gone').map((p) => p.id)).not.toContain('b');
    await ws.c.emit(EVENTS.LEAVE_ROOM);
    expect(room.loadRoom().status).toBe('finished');
    expect(gs()).toMatchObject({ lastWinnerId: 'a', phase: 'game_over' });
    expect(buildResultModal({ ...ws.b.last(EVENTS.ARCHER_GAME_OVER), gameType: TYPE, myId: 'b' }).title).toBe('Đã bỏ cuộc');
  });

  it('người rớt mạng thì đứng yên, hết giờ chờ thì bị loại', async () => {
    const { ws, world, run, puppet, advance, gs } = await play(['a', 'b', 'c']);
    run(8, () => world().phase === 'fight');
    await ws.c.emit(EVENTS.ARCHER_INPUT, { k: KEY_LEFT, d: true, p: 100 });
    await ws.c.drop();
    run(0.1);
    expect(puppet('c')).toMatchObject({ keys: 0, drawing: false });
    await advance(RECONNECT_GRACE_MS + 500);
    expect(gs().quit).toEqual({ c: true });
  });

  it('chơi cùng nhau: một người bỏ cuộc thì người kia vẫn đánh tiếp, tất cả gục là hết', async () => {
    const { ws, world, run, kill, room } = await play(['a', 'b'], { teamMode: 'coop' });
    run(8, () => world().phase === 'fight');
    await ws.b.emit(EVENTS.FORFEIT_GAME);
    expect(room.loadRoom().status).toBe('playing');
    kill('a');
    run(15, () => room.loadRoom().status === 'finished');
    const over = ws.a.last(EVENTS.ARCHER_GAME_OVER);
    expect(over.stats).toMatchObject({ coop: true, waves: 0 });
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'a' }).title).toBe('Gục ngay đợt đầu');
    expect(room.loadRoom().players.a.score).toBe(0);
  });

  it('đấu lại: điểm về 0', async () => {
    const { ws, gs, advance, world } = await play(['a', 'b']);
    await ws.a.emit(EVENTS.FORFEIT_GAME);
    await ws.a.emit(EVENTS.REQUEST_REMATCH);
    await ws.b.emit(EVENTS.REQUEST_REMATCH);
    await advance(2_500);
    expect(gs()).toMatchObject({ phase: 'fighting', quit: {}, scores: {} });
    expect(world().puppets).toHaveLength(2);
  });
});
