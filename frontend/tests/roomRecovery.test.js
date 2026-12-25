import { describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES } from '../shared/protocol.js';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
const { GameRoom } = await import('../worker/GameRoom.js');

function setup(selectedGame, phase = 'fighting') {
  const ctx = {
    room: null,
    sumoRuntime: null,
    tankRuntime: null,
    loops: 0,
    sent: [],
    saveRoom(room) { this.room = room; },
    loadRoom() { return this.room; },
    broadcast(event, payload) { this.sent.push({ event, payload }); },
    startTankLoop() { this.loops += 1; },
    stopTankLoop() {},
  };
  const players = {
    a: { id: 'a', name: 'A', slotIndex: 0 },
    b: { id: 'b', name: 'B', slotIndex: 1 },
  };
  const room = {
    status: 'playing',
    selectedGame,
    players,
    settings: {},
    gameState: {
      round: 2,
      targetScore: 3,
      phase,
      scores: { a: 1, b: 0 },
      eliminated: {},
      teamMap: null,
      settings: { targetScore: 3, teamMode: 'ffa' },
    },
  };
  return { ctx, room, restore: () => GameRoom.prototype.restoreLostActionRound.call(ctx, room) };
}

describe('Recovering a round after the Durable Object restarted', () => {
  it.each([
    [GAME_TYPES.SUMO_ARENA, 'sumoRuntime', EVENTS.SUMO_ROUND_STARTED, 'players'],
    [GAME_TYPES.RICOCHET_TANKS, 'tankRuntime', EVENTS.TANK_ROUND_STARTED, 'tanks'],
  ])('replays the lost %s round with everyone in it and keeps the score', async (game, runtime, event, actors) => {
    const { ctx, room, restore } = setup(game);
    await restore();
    expect(ctx[runtime]).not.toBeNull();
    expect(ctx.loops).toBe(1);
    expect(ctx.sent).toHaveLength(1);
    expect(ctx.sent[0].event).toBe(event);
    expect(Object.keys(ctx.sent[0].payload[actors])).toEqual(['a', 'b']);
    expect(room.gameState).toMatchObject({ round: 2, scores: { a: 1, b: 0 } });

    await restore(); // The second player to come back must not restart it again
    expect(ctx.sent).toHaveLength(1);
  });

  it('does nothing between rounds or for turn-based games', async () => {
    for (const { ctx, restore } of [setup(GAME_TYPES.SUMO_ARENA, 'round_end'), setup(GAME_TYPES.CARO)]) {
      await restore();
      expect(ctx.sent).toHaveLength(0);
    }
  });
});
