import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES } from '../shared/protocol.js';
import { lazyAction } from '../shared/wallRules.js';
import { createRoom } from './roomHarness.js';

const LONG = 120_000;
const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;

async function play(ids, settings = {}) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) {
    ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  }
  await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.WALL_CHESS });
  await ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.WALL_CHESS, settings });
  for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const state = () => env.room.loadRoom();
  expect(state().status).toBe('playing');
  return { ...env, ws, state, match: () => state().gameState.match, act: (id, a) => ws[id].emit(EVENTS.WALL_ACTION, a) };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('Cờ Chặn Tường in a room', () => {
  it('moves on the server, tells players and spectators, and refuses everybody else', async () => {
    const env = await play(['a', 'b']);
    env.ws.z = await env.connect('z', EVENTS.JOIN_ROOM, { playerName: 'Z' });
    const { turn, n } = env.match();
    const other = turn === 'a' ? 'b' : 'a';
    await env.act(other, lazyAction(env.match(), other));
    expect(env.ws[other].last(EVENTS.WALL_STATE).error).toBeTruthy();
    for (const bad of [null, {}, { t: 'move' }, { t: 'move', to: -1 }, { t: 'move', to: 1e9 }, { t: 'fence', id: 1.5 }, { t: 'fence', id: 'x' }, { t: 'smash', id: 3 }, { t: '__proto__' }]) {
      await env.act(turn, bad);
      expect(env.ws[turn].last(EVENTS.WALL_STATE).error).toBeTruthy();
    }
    await env.act('z', lazyAction(env.match()));
    expect(env.match().n).toBe(n);
    await env.act(turn, { t: 'fence', id: 12 });
    expect(env.match().fences).toEqual([{ id: 12, by: turn }]);
    for (const id of ['a', 'b', 'z']) expect(env.ws[id].last(EVENTS.WALL_STATE).events[0]).toMatchObject({ t: 'fence', by: turn, id: 12 });
  });

  it('refuses a fence outside a small board', async () => {
    const env = await play(['a', 'b'], { size: 7 });
    expect(env.match().settings.size).toBe(7);
    await env.act(env.match().turn, { t: 'fence', id: 100 });
    expect(env.ws[env.match().turn].last(EVENTS.WALL_STATE).error).toBeTruthy();
    expect(env.match().fences).toEqual([]);
  });

  it('gives the board back after a reload', async () => {
    const env = await play(['a', 'b']);
    await env.act(env.match().turn, { t: 'fence', id: 30 });
    const token = tokenOf(env.ws.a);
    await env.ws.a.drop();
    const back = await env.connect('a', EVENTS.RESUME_ROOM, { sessionToken: token });
    const sync = back.last(EVENTS.ROOM_STATE_SYNC);
    const snap = sync.gameState ?? sync.gameSnapshot ?? sync.snapshot?.gameState;
    expect(snap.view.fences).toEqual(env.match().fences);
    expect(snap.msLeft).toBeGreaterThan(0);
  });

  it('walks for absent people, puts them out and ends', async () => {
    const env = await play(['a', 'b', 'c']);
    for (let i = 0; i < 40 && env.state().status === 'playing'; i++) await env.advance(LONG);
    expect(env.state().status).toBe('finished');
    expect(Object.values(env.match().quit)).toEqual(['idle', 'idle']);
    const { stats, winnerId } = env.ws.a.last(EVENTS.WALL_GAME_OVER);
    expect(stats.winners).toEqual([winnerId]);
  });

  it('does not give the running turn more time when somebody else leaves', async () => {
    const env = await play(['a', 'b', 'c']);
    const { turn } = env.match();
    const other = ['a', 'b', 'c'].find((id) => id !== turn);
    vi.setSystemTime(Date.now() + 5_000);
    const { deadline } = env.state().gameState;
    await env.ws[other].emit(EVENTS.FORFEIT_GAME);
    await env.ws[other].emit(EVENTS.FORFEIT_GAME);
    expect(env.state().gameState.deadline).toBe(deadline);
    expect(env.match()).toMatchObject({ turn, quit: { [other]: 'forfeit' } });
  });

  it('three in, one leaves on the turn: the others play to the end, then a rematch with two', async () => {
    const env = await play(['a', 'b', 'c']);
    const gone = env.match().turn;
    await env.ws[gone].emit(EVENTS.LEAVE_ROOM);
    const rest = ['a', 'b', 'c'].filter((id) => id !== gone);
    for (let i = 0; i < 80 && env.state().status === 'playing'; i++) await env.act(env.match().turn, lazyAction(env.match()));
    expect(env.state().status).toBe('finished');
    const { players, winnerId } = env.ws[rest[0]].last(EVENTS.WALL_GAME_OVER);
    expect(rest).toContain(winnerId);
    expect(players[winnerId].score).toBe(1);
    for (const id of rest) await env.ws[id].emit(EVENTS.REQUEST_REMATCH);
    await env.advance(3_000);
    expect(env.state().status).toBe('playing');
    expect(env.match().order).toHaveLength(2);
    expect(env.match()).toMatchObject({ fences: [], quit: {}, winners: null });
  });

  it('two in, one leaves: over, and in the rematch the other one begins', async () => {
    const env = await play(['a', 'b']);
    const first = env.match().turn;
    await env.ws.b.emit(EVENTS.FORFEIT_GAME);
    expect(env.ws.a.last(EVENTS.WALL_GAME_OVER)).toMatchObject({ winnerId: 'a', reason: 'forfeit' });
    await env.ws.a.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.advance(3_000);
    expect(env.match().turn).not.toBe(first);
  });

  it('seats partners across in 2v2, gives no point to one who left, and drops teams with three', async () => {
    const env = await play(['a', 'b', 'c', 'd'], { teamMode: '2v2' });
    const { teams, order } = env.match();
    expect(teams[order[0]]).toBe(teams[order[2]]);
    expect(teams[order[0]]).not.toBe(teams[order[1]]);
    const partner = ['b', 'c', 'd'].find((id) => teams[id] === teams.a);
    await env.ws[partner].emit(EVENTS.LEAVE_ROOM);
    expect(env.state().status).toBe('playing');
    expect(env.ws.a.last(EVENTS.WALL_STATE).people[partner]).toMatchObject({ name: partner.toUpperCase(), slotIndex: expect.any(Number) });
    for (const id of ['b', 'c', 'd'].filter((x) => x !== partner)) await env.ws[id].emit(EVENTS.FORFEIT_GAME);
    expect(env.ws.a.last(EVENTS.WALL_GAME_OVER)).toMatchObject({ winnerTeam: teams.a, winnerName: 'A', stats: { winners: ['a'] } });
    expect((await play(['a', 'b', 'c'], { teamMode: '2v2' })).match().teams).toBe(null);
  });
});
