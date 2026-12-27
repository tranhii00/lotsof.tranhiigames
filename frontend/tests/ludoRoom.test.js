import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES } from '../shared/protocol.js';
import { createRoom } from './roomHarness.js';

const LONG = 60_000;
const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;

async function play(ids, settings = {}) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) {
    ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  }
  await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.LUDO });
  await ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.LUDO, settings });
  for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const state = () => env.room.loadRoom();
  expect(state().status).toBe('playing');
  return { ...env, ws, state, match: () => state().gameState.match, act: (id, a) => ws[id].emit(EVENTS.LUDO_ACTION, a) };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('Cờ cá ngựa in a room', () => {
  it('rolls on the server, tells players and spectators, and refuses everybody else', async () => {
    const env = await play(['a', 'b']);
    env.ws.z = await env.connect('z', EVENTS.JOIN_ROOM, { playerName: 'Z' });
    const { turn, n } = env.match();
    const other = turn === 'a' ? 'b' : 'a';
    for (const bad of [{ t: 'roll' }, { t: 'move' }, { t: 'skill', skill: 'choose', die: 6 }, null, { t: '__proto__' }]) {
      await env.act(other, bad);
      expect(env.ws[other].last(EVENTS.LUDO_STATE).error).toBeTruthy();
    }
    await env.act('z', { t: 'roll' });
    expect(env.match().n).toBe(n);
    await env.act(turn, { t: 'roll', die: 6 }); // The wish is ignored
    expect(env.match().n).toBe(n + 1);
    for (const id of ['a', 'b', 'z']) expect(env.ws[id].last(EVENTS.LUDO_STATE).events[0]).toMatchObject({ t: 'roll', by: turn });
  });

  it('gives the board back after a reload', async () => {
    const env = await play(['a', 'b']);
    const token = tokenOf(env.ws.a);
    await env.ws.a.drop();
    const back = await env.connect('a', EVENTS.RESUME_ROOM, { sessionToken: token });
    const sync = back.last(EVENTS.ROOM_STATE_SYNC);
    const snap = sync.gameState ?? sync.gameSnapshot ?? sync.snapshot?.gameState;
    expect(snap.view.horses).toEqual(env.match().horses);
    expect(snap.msLeft).toBeGreaterThan(0);
  });

  it('plays for absent people, puts them out and ends', async () => {
    const env = await play(['a', 'b', 'c']);
    for (let i = 0; i < 40 && env.state().status === 'playing'; i++) await env.advance(LONG);
    expect(env.state().status).toBe('finished');
    expect(Object.values(env.match().quit)).toEqual(['idle', 'idle']);
    const { stats, winnerId } = env.ws.a.last(EVENTS.LUDO_GAME_OVER);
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

  it('two in, one leaves: over, and a rematch starts a fresh board with the other one first', async () => {
    const env = await play(['a', 'b']);
    const first = env.match().turn;
    await env.ws.b.emit(EVENTS.FORFEIT_GAME);
    expect(env.ws.a.last(EVENTS.LUDO_GAME_OVER)).toMatchObject({ winnerId: 'a', reason: 'forfeit' });
    await env.ws.a.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.advance(3_000);
    expect(env.state().status).toBe('playing');
    expect(env.match()).toMatchObject({ quit: {}, winners: null });
    expect(env.match().turn).not.toBe(first);
  });

  it('2v2: whoever gave up gets no point when the partner wins, and keeps name and colour on the board', async () => {
    const env = await play(['a', 'b', 'c', 'd'], { teamMode: '2v2' });
    const { teams } = env.match();
    const partner = ['b', 'c', 'd'].find((id) => teams[id] === teams.a);
    await env.ws[partner].emit(EVENTS.LEAVE_ROOM);
    expect(env.state().players[partner]).toBeUndefined();
    expect(env.state().status).toBe('playing');
    const packet = env.ws.a.last(EVENTS.LUDO_STATE);
    expect(packet.people[partner]).toMatchObject({ name: partner.toUpperCase(), slotIndex: expect.any(Number) });

    const room = env.state();
    const { match } = room.gameState;
    Object.assign(match, { turn: 'a', phase: 'roll', die: 0, tries: 0 });
    match.horses.a = [61, 60];
    match.horses[partner] = [61, 55];
    match.settings.quick = true;
    env.room.saveRoom(room);
    const random = vi.spyOn(Math, 'random').mockReturnValue(4 / 6 + 0.01); // Always a 5
    await env.act('a', { t: 'roll' });
    random.mockRestore();
    expect(env.ws.a.last(EVENTS.LUDO_GAME_OVER)).toMatchObject({ winnerTeam: teams.a, winnerName: 'A', stats: { winners: ['a'] } });
  });

  it('seats partners across in 2v2, and drops teams with three', async () => {
    const four = (await play(['a', 'b', 'c', 'd'], { teamMode: '2v2' })).match();
    expect(four.teams[four.order[0]]).toBe(four.teams[four.order[2]]);
    expect(four.teams[four.order[0]]).not.toBe(four.teams[four.order[1]]);
    expect((await play(['a', 'b', 'c'], { teamMode: '2v2' })).match().teams).toBe(null);
  });
});
