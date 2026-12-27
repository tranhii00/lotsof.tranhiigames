import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_META, GAME_TYPES } from '../shared/protocol.js';
import { CAT, DOG, RAT, SQUARES, at, createBoard, createMatch, eventMs, legalMoves, piece } from '../shared/jungleRules.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { createRoom } from './roomHarness.js';

const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;

async function play(settings = {}) {
  const env = createRoom();
  const ws = {};
  for (const id of ['a', 'b']) {
    ws[id] = await env.connect(id, id === 'a' ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  }
  await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.JUNGLE });
  await ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.JUNGLE, settings });
  for (const id of ['a', 'b']) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const state = () => env.room.loadRoom();
  expect(state().status).toBe('playing');
  const setBoard = (pieces, turn = 0) => {
    const room = state();
    const board = new Array(SQUARES).fill(0);
    for (const [r, c, side, rank] of pieces) board[at(r, c)] = piece(side, rank);
    room.gameState.match = createMatch({ board, turn });
    env.room.saveRoom(room);
  };
  return { ...env, ws, state, setBoard, match: () => state().gameState.match, move: (id, from, to) => ws[id].emit(EVENTS.JUNGLE_MOVE, { from, to }) };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('Cờ Thú in a room', () => {
  it('takes moves only from the player whose turn it is', async () => {
    const env = await play();
    env.ws.z = await env.connect('z', EVENTS.JOIN_ROOM, { playerName: 'Z' });
    const [from, to] = [at(6, 0), at(5, 0)];
    for (const bad of [null, {}, { from }, { from: -1, to }, { from, to: 63 }, { from: '42', to }, { from: at(2, 0), to: at(3, 0) }]) {
      await env.ws.a.emit(EVENTS.JUNGLE_MOVE, bad);
      expect(env.ws.a.last(EVENTS.JUNGLE_STATE).error).toBeTruthy();
    }
    await env.move('b', at(2, 0), at(3, 0));
    expect(env.ws.b.last(EVENTS.JUNGLE_STATE).error).toMatch(/lượt/);
    await env.move('z', from, to);
    expect(env.match().n).toBe(0);
    await env.move('a', from, to);
    expect(env.match()).toMatchObject({ n: 1, turn: 1 });
    for (const id of ['a', 'b', 'z']) {
      const packet = env.ws[id].last(EVENTS.JUNGLE_STATE);
      expect(packet.events).toMatchObject([{ t: 'move', from, to }]);
      expect(packet.view.seen).toBeUndefined();
      expect(packet.sides).toEqual(['a', 'b']);
      expect(packet.msLeft).toBe(30_000 + eventMs(packet.events[0]));
    }
  });

  it('gives the board back after a reload', async () => {
    const env = await play({ turnMs: 60_000 });
    await env.move('a', at(6, 0), at(5, 0));
    const token = tokenOf(env.ws.a);
    await env.ws.a.drop();
    const back = await env.connect('a', EVENTS.RESUME_ROOM, { sessionToken: token });
    const state = gameReducer(createInitialState(), { type: 'ROOM_STATE_SYNC', payload: back.last(EVENTS.ROOM_STATE_SYNC), myId: 'a' });
    expect(state.screen).toBe('jungle');
    expect(state.jungle.packets).toHaveLength(1);
    expect(state.jungle.packets[0]).toMatchObject({ view: { board: env.match().board, turn: 1 }, turnMs: 60_000, events: [] });
  });

  it('moves for whoever is absent, and ends the game after three times in a row', async () => {
    const env = await play();
    for (let i = 0; i < 12 && env.state().status === 'playing'; i++) {
      if (env.match().turn === 1) await env.move('b', ...legalMoves(env.match())[0]);
      else await env.advance(32_000);
    }
    expect(env.state().status).toBe('finished');
    const over = env.ws.a.last(EVENTS.JUNGLE_GAME_OVER);
    expect(over).toMatchObject({ winnerId: 'b', reason: 'idle' });
    const said = (myId) => buildResultModal({ ...over, gameType: GAME_TYPES.JUNGLE, myId });
    expect(said('a')).toMatchObject({ type: 'lose', msg: 'Bạn để hết giờ 3 lần liên tiếp.' });
    expect(said('b')).toMatchObject({ type: 'win' });
  });

  it('a move resets the idle count, and an old alarm does nothing to a new turn', async () => {
    const env = await play();
    await env.advance(32_000);
    expect(env.state().gameState.idle).toEqual([1, 0]);
    await env.move('b', ...legalMoves(env.match())[0]);
    await env.move('a', ...legalMoves(env.match())[0]);
    expect(env.state().gameState.idle).toEqual([0, 0]);
    const { n } = env.match();
    await env.advance(20_000);
    expect(env.match().n).toBe(n);
  });

  it('into the den: over, counted once, and the other one begins the rematch', async () => {
    const env = await play();
    env.setBoard([[1, 3, 0, CAT], [5, 0, 1, DOG], [2, 3, 1, RAT]]);
    await env.move('a', at(1, 3), at(0, 3));
    const over = env.ws.b.last(EVENTS.JUNGLE_GAME_OVER);
    expect(over).toMatchObject({ winnerId: 'a', winnerName: 'A', reason: 'den', stats: { sides: ['a', 'b'] } });
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.JUNGLE, myId: 'b' })).toMatchObject({ type: 'lose', msg: 'A đã đưa thú vào hang của bạn.' });
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.JUNGLE, myId: 'z', spectating: true }).type).not.toBe('lose');
    await env.ws.b.emit(EVENTS.FORFEIT_GAME);
    expect(env.state().gameState.lastWinnerId).toBe('a');

    await env.ws.a.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.advance(3_000);
    expect(env.state().status).toBe('playing');
    expect(env.state().gameState.sides).toEqual(['b', 'a']);
    expect(env.match().board).toEqual(createBoard());
  });

  it('giving up tells each of them the right thing', async () => {
    const env = await play();
    await env.ws.a.emit(EVENTS.FORFEIT_GAME);
    const over = env.ws.a.last(EVENTS.JUNGLE_GAME_OVER);
    expect(over).toMatchObject({ winnerId: 'b', reason: 'forfeit' });
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.JUNGLE, myId: 'a' }).msg).toBe('Bạn đã đầu hàng ván này.');
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.JUNGLE, myId: 'b' }).msg).toBe('Đối thủ đã đầu hàng.');
  });

  it('refuses odd settings and keeps the rules short', async () => {
    const env = await play({ turnMs: 5 });
    expect(env.state().gameState.settings).toEqual({ turnMs: 30_000 });
    expect(GAME_META[GAME_TYPES.JUNGLE].getRules({})).toHaveLength(2);
  });
});
