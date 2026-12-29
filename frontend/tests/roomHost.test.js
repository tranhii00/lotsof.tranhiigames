// What only the host may do, and the voice chat of a room
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES, RECONNECT_GRACE_MS } from '../shared/protocol.js';
import { meet } from '../shared/voiceRules.js';
import { createRoom } from './roomHarness.js';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

async function lobby(ids) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  return { ...env, ws, state: () => env.room.loadRoom() };
}
const pick = (ws, gameType = GAME_TYPES.CARO) => ws.emit(EVENTS.SELECT_GAME, { gameType });

describe('Chỉ chủ phòng chọn game', () => {
  it('khách chọn thì không có gì xảy ra, chủ phòng chọn thì cả phòng vào luật', async () => {
    const { ws, state } = await lobby(['a', 'b']);
    await pick(ws.b);
    expect(state().status).toBe('lobby');
    await pick(ws.a, GAME_TYPES.UNO);
    expect(state()).toMatchObject({ status: 'rules_ready', selectedGame: 'uno' });
  });

  it('khách cũng không bỏ được game chủ phòng đã chọn', async () => {
    const { ws, state } = await lobby(['a', 'b']);
    await pick(ws.a);
    await ws.b.emit(EVENTS.CANCEL_GAME_SELECT);
    expect(state().status).toBe('rules_ready');
    await ws.a.emit(EVENTS.CANCEL_GAME_SELECT);
    expect(state().status).toBe('lobby');
  });

  it('đổi chủ phòng thì quyền chọn đi theo', async () => {
    const { ws, state } = await lobby(['a', 'b']);
    await ws.a.emit(EVENTS.TRANSFER_HOST, { id: 'b' });
    await pick(ws.a);
    expect(state().status).toBe('lobby');
    await pick(ws.b);
    expect(state().status).toBe('rules_ready');
  });

  it('chủ phòng rời đi hoặc mất mạng luôn thì người còn lại chọn được, phòng không bị kẹt', async () => {
    const one = await lobby(['a', 'b', 'c']);
    await one.ws.a.emit(EVENTS.LEAVE_ROOM);
    await pick(one.ws.b);
    expect(one.state().status).toBe('rules_ready');

    const two = await lobby(['a', 'b', 'c']);
    await two.ws.a.drop();
    await two.advance(RECONNECT_GRACE_MS + 100);
    await pick(two.ws.b);
    expect(two.state().status).toBe('rules_ready');
  });

  it('không giao phòng cho người đang mất mạng', async () => {
    const { ws, state } = await lobby(['a', 'b', 'c']);
    await ws.b.drop();
    await ws.a.emit(EVENTS.TRANSFER_HOST, { id: 'b' });
    expect(state().players.a.role).toBe('host');
  });
});

describe('Trò chuyện bằng giọng nói', () => {
  const voiceOf = (ws) => ws.last(EVENTS.ROOM_MEMBERS)?.voice;
  const offer = { k: 'offer', s: 1, sdp: 'v=0' };

  it('ai mở mic, mở loa thì cả phòng biết; tắt hết hoặc rớt mạng thì thôi', async () => {
    const { ws, connect } = await lobby(['a', 'b']);
    await ws.a.emit(EVENTS.VOICE_STATE, { mic: true, ear: true, hack: 1 });
    expect(voiceOf(ws.b)).toEqual({ a: { mic: true, ear: true } });
    await ws.b.emit(EVENTS.VOICE_STATE, { mic: false, ear: true });
    await ws.b.emit(EVENTS.VOICE_STATE, { mic: 'x', ear: 0 });
    expect(voiceOf(ws.a)).toEqual({ a: { mic: true, ear: true } });
    await ws.a.drop();
    expect(voiceOf(ws.b)).toEqual({});
    void connect;
  });

  it('người mới vào thấy ngay ai đang mở mic, người bị mời ra thì mất tiếng', async () => {
    const { ws, connect } = await lobby(['a', 'b']);
    await ws.b.emit(EVENTS.VOICE_STATE, { mic: true, ear: true });
    const c = await connect('c', EVENTS.JOIN_ROOM, { playerName: 'C' });
    expect(c.last(EVENTS.ROOM_READY).voice).toEqual({ b: { mic: true, ear: true } });
    await ws.a.emit(EVENTS.KICK_MEMBER, { id: 'b' });
    expect(ws.a.last(EVENTS.PLAYER_LEFT).voice).toEqual({});
  });

  it('lời nối máy chỉ tới đúng người, và chỉ giữa những người đang mở', async () => {
    const { ws } = await lobby(['a', 'b', 'c']);
    await ws.a.emit(EVENTS.VOICE_SIGNAL, { to: 'b', data: offer });
    expect(ws.b.last(EVENTS.VOICE_SIGNAL)).toBeUndefined();
    for (const id of ['a', 'b']) await ws[id].emit(EVENTS.VOICE_STATE, { mic: id === 'a', ear: true });
    await ws.a.emit(EVENTS.VOICE_SIGNAL, { to: 'b', data: { ...offer, extra: 'x' } });
    expect(ws.b.last(EVENTS.VOICE_SIGNAL)).toEqual({ from: 'a', data: offer });
    expect(ws.c.last(EVENTS.VOICE_SIGNAL)).toBeUndefined();
    await ws.c.emit(EVENTS.VOICE_SIGNAL, { to: 'a', data: offer });
    expect(ws.a.last(EVENTS.VOICE_SIGNAL)).toBeUndefined();
  });

  it('gói rác không được chuyển đi', async () => {
    const { ws } = await lobby(['a', 'b']);
    for (const id of ['a', 'b']) await ws[id].emit(EVENTS.VOICE_STATE, { mic: true, ear: true });
    const bad = [null, 'x', {}, { k: 'offer', s: 1 }, { k: 'offer', s: 'x', sdp: 'v' }, { k: 'offer', s: 1, sdp: 'v'.repeat(20_001) }, { k: 'ice', s: 1, c: { candidate: 7 } }, { k: 'boom', s: 1 }];
    for (const data of bad) await ws.a.emit(EVENTS.VOICE_SIGNAL, { to: 'b', data });
    await ws.a.emit(EVENTS.VOICE_SIGNAL, { to: '__proto__', data: offer });
    expect(ws.b.last(EVENTS.VOICE_SIGNAL)).toBeUndefined();
    await ws.a.emit(EVENTS.VOICE_SIGNAL, { to: 'b', data: { k: 'ice', s: 3, c: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0, z: 1 } } });
    expect(ws.b.last(EVENTS.VOICE_SIGNAL).data).toEqual({ k: 'ice', s: 3, c: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } });
  });

  it('hai máy chỉ nối thẳng với nhau khi có người nói và có người nghe', () => {
    const [talk, hear, both] = [{ mic: true, ear: false }, { mic: false, ear: true }, { mic: true, ear: true }];
    const linked = (a, b) => meet({ a, b }, null, 'a', 'b');
    expect(linked(talk, hear)).toBe(true);
    expect(linked(hear, both)).toBe(true);
    expect(linked(hear, hear)).toBe(false);
    expect(linked(talk, talk)).toBe(false);
    expect(linked(both, undefined)).toBe(false);
  });
});
