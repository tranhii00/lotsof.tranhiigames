import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES, SOCCER_CONFIG as C } from '../shared/protocol.js';
import {
  KEY_JUMP,
  KEY_KICK,
  KEY_LEFT,
  KEY_RIGHT,
  KEY_SKILL,
  SKILL_IDS,
  attackDir,
  createSoccerState,
  goalLine,
  normalizePicks,
  packSoccer,
  setKeys,
  sizeOf,
  stepSoccer,
  switchTeam,
  unpackSoccer,
  usesBots,
} from '../shared/soccerRules.js';
import { botKeys } from '../shared/soccerBot.js';
import {
  applySoccerPick,
  buildRoster,
  eliminateSoccerPlayer,
  forfeitHeadSoccer,
  handleSoccerEvent,
  initHeadSoccer,
} from '../worker/games/headSoccer.js';
import { sanitizeSettings, validateSoccerInput } from '../worker/validators.js';
import { SoccerPredictor } from '../src/utils/soccerPredictor.js';

const DUEL = [
  { id: 'a', team: 'A', skill: 'fire' },
  { id: 'b', team: 'B', skill: 'fire' },
];

function seededRng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** A match already in play, with everybody far away from the ball unless moved. */
function playing(roster = DUEL, options) {
  const s = createSoccerState(roster, options);
  s.phase = 'play';
  s.phaseT = 0;
  return s;
}

function run(state, seconds, options, onStep = () => {}) {
  const events = [];
  for (let i = 0; i < seconds * C.STEPS_PER_S; i++) {
    onStep(i);
    events.push(...stepSoccer(state, options));
  }
  return events;
}

const types = (events) => events.map((e) => e.type);

describe('Teams', () => {
  it('always fills both sides and gives everybody a skill', () => {
    for (const ids of [['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd']]) {
      const greedy = Object.fromEntries(ids.map((id) => [id, { team: 'A', skill: 'nope' }]));
      const picks = normalizePicks(ids, greedy);
      const a = ids.filter((id) => picks[id].team === 'A').length;
      expect(a).toBeGreaterThan(0);
      expect(a).toBeLessThan(ids.length);
      expect(Math.max(a, ids.length - a)).toBeLessThanOrEqual(2);
      expect(ids.every((id) => SKILL_IDS.includes(picks[id].skill))).toBe(true);
    }
  });

  it('moves to the free seat, or trades places when the other side is full', () => {
    const three = ['a', 'b', 'c'];
    const p3 = normalizePicks(three, { a: { team: 'A' }, b: { team: 'B' }, c: { team: 'A' } });
    expect(switchTeam(three, p3, 'c')).toMatchObject({ a: { team: 'A' }, b: { team: 'B' }, c: { team: 'B' } });
    expect(switchTeam(three, p3, 'b')).toMatchObject({ b: { team: 'A' } });
    for (const id of three) expect(normalizePicks(three, switchTeam(three, p3, id))).toEqual(switchTeam(three, p3, id));
    const duo = switchTeam(['a', 'b'], normalizePicks(['a', 'b']), 'a');
    expect(duo).toMatchObject({ a: { team: 'B' }, b: { team: 'A' } });
  });

  it('adds computer players only when wanted', () => {
    expect(usesBots('auto', 2)).toBe(false);
    expect(usesBots('auto', 3)).toBe(true);
    expect(usesBots('on', 2)).toBe(true);
    expect(usesBots('on', 4)).toBe(false);
    expect(usesBots('off', 3)).toBe(false);
  });
});

describe('Ball and kicks', () => {
  it('scores on the right side and starts again from the middle', () => {
    const s = playing();
    Object.assign(s.players.b, { x: 9 });
    Object.assign(s.ball, { x: 15, y: 0.6, vx: 14, vy: 1 });
    s.touch = ['a', null];
    const events = run(s, C.GOAL_PAUSE_S + 0.5, { targetScore: 5 });
    expect(events.find((e) => e.type === 'goal')).toMatchObject({ team: 'A', by: 'a', own: false });
    expect(s.scores).toEqual({ A: 1, B: 0 });
    expect(s.phase).toBe('ready');
    expect(s.ball.x).toBe(C.WIDTH / 2);
  });

  it('counts a ball over the crossbar as no goal and brings it back', () => {
    const s = playing();
    Object.assign(s.players.b, { x: 9 });
    Object.assign(s.ball, { x: 14, y: 4.6, vx: 9, vy: 0 });
    const events = run(s, 4, { targetScore: 5 });
    expect(types(events)).not.toContain('goal');
    expect(s.ball.x).toBeLessThan(goalLine('B'));
  });

  it('shoots low while running, higher when standing and over the top when leaning back', () => {
    const shoot = (keys) => {
      const s = playing();
      Object.assign(s.players.a, { x: 6 });
      Object.assign(s.players.b, { x: 14 });
      Object.assign(s.ball, { x: 7, y: 0.5, vx: 0, vy: 0 });
      setKeys(s.players.a, keys | KEY_KICK);
      expect(types(run(s, 0.05))).toContain('kick');
      return Math.atan2(s.ball.vy, s.ball.vx);
    };
    const [drive, lift, lob] = [shoot(KEY_RIGHT), shoot(0), shoot(KEY_LEFT)];
    expect(drive).toBeGreaterThan(0);
    expect(lift).toBeGreaterThan(drive + 0.2);
    expect(lob).toBeGreaterThan(lift + 0.2);
  });

  it('pops the ball up when both kick it at once, whoever comes first in the list', () => {
    for (const roster of [DUEL, [...DUEL].reverse()]) {
      const s = playing(roster);
      Object.assign(s.players.a, { x: 8 });
      Object.assign(s.players.b, { x: 10 });
      Object.assign(s.ball, { x: 9, y: 0.6, vx: 0, vy: 0 });
      setKeys(s.players.a, KEY_KICK);
      setKeys(s.players.b, KEY_KICK);
      expect(types(run(s, 0.05))).toContain('duel');
      expect(s.ball.vx).toBeCloseTo(0, 1);
    }
  });

  it('keeps a quick tap that starts and ends between two steps', () => {
    const s = playing();
    setKeys(s.players.a, KEY_KICK);
    setKeys(s.players.a, 0);
    expect(types(run(s, 0.05))).toContain('swing');
  });

  it('gives a deflected shot to the shooter, and an own goal to the defender who did it alone', () => {
    const goalAfter = (touch, touchTick) => {
      const s = playing();
      s.tick = 1000;
      Object.assign(s.players.b, { x: 9 });
      Object.assign(s, { touch, touchTick });
      Object.assign(s.ball, { x: goalLine('B') + 0.1, y: 0.5, vx: 8 });
      return run(s, 0.2).find((e) => e.type === 'goal');
    };
    expect(goalAfter(['b', 'a'], [995, 980])).toMatchObject({ by: 'a', own: false });
    expect(goalAfter(['b', 'a'], [995, 200])).toMatchObject({ by: 'b', own: true });
  });

  it('never leaves the pitch, never breaks and never gets stuck', () => {
    for (const size of [2, 3, 4]) {
      const rng = seededRng(size * 77);
      const roster = ['a', 'b', 'c', 'd'].slice(0, size).map((id, i) => ({
        id,
        team: i % 2 ? 'B' : 'A',
        skill: SKILL_IDS[(i + size) % 6],
      }));
      const s = createSoccerState(roster);
      const memos = {};
      let still = 0;
      let last = { x: 0, y: 0 };
      for (let i = 0; i < 60 * 200 && s.phase !== 'over'; i++) {
        for (const p of Object.values(s.players)) setKeys(p, botKeys(s, p, (memos[p.id] ??= {}), rng));
        stepSoccer(s, { targetScore: 7 });
        const { x, y } = s.ball;
        expect(x >= 0 && x <= C.WIDTH && y >= 0 && y <= C.CEILING).toBe(true);
        if (s.phase !== 'play') continue;
        still = Math.hypot(x - last.x, y - last.y) < 0.25 ? still + 1 : 0;
        if (still === 0) last = { x, y };
        expect(still).toBeLessThan(60 * 6);
      }
      expect(s.phase).toBe('over');
    }
  });
});

describe('Skills', () => {
  const cast = (skill, setup = () => {}) => {
    const s = playing([{ id: 'a', team: 'A', skill }, { id: 'b', team: 'B', skill: 'fire' }]);
    s.players.a.energy = 100;
    setup(s);
    setKeys(s.players.a, KEY_SKILL);
    const events = run(s, 1 / 60);
    setKeys(s.players.a, 0);
    expect(types(events)).toContain('skill');
    expect(s.players.a.energy).toBeLessThan(5);
    return s;
  };

  it('needs a full bar and works only while the ball is in play', () => {
    const s = playing();
    s.players.a.energy = 90;
    setKeys(s.players.a, KEY_SKILL);
    expect(types(run(s, 0.05))).not.toContain('skill');
    s.players.a.energy = 100;
    s.phase = 'goal';
    s.phaseT = 1;
    setKeys(s.players.a, 0);
    setKeys(s.players.a, KEY_SKILL);
    expect(types(run(s, 0.05))).not.toContain('skill');
    expect(s.players.a.energy).toBe(100);
  });

  it('fire: the next kick flies at the goal and knocks a defender over', () => {
    const s = cast('fire', (st) => {
      Object.assign(st.players.a, { x: 5 });
      Object.assign(st.players.b, { x: 9 });
      Object.assign(st.ball, { x: 6, y: 0.5, vx: 0, vy: 0 });
    });
    setKeys(s.players.a, KEY_KICK);
    const events = run(s, 0.4);
    expect(types(events)).toEqual(expect.arrayContaining(['fire', 'blast']));
    expect(s.players.b.stun).toBeGreaterThan(0);
  });

  it('ice: the opponent cannot move, then can again', () => {
    const s = cast('ice');
    const x = s.players.b.x;
    setKeys(s.players.b, KEY_LEFT);
    run(s, C.FREEZE_S - 0.1);
    expect(s.players.b.x).toBeCloseTo(x, 1);
    run(s, 0.5);
    expect(s.players.b.x).toBeLessThan(x - 0.5);
  });

  it('ice: a second shot freezes the other opponent instead of the same one again', () => {
    const four = [
      { id: 'a', team: 'A', skill: 'ice' },
      { id: 'c', team: 'A', skill: 'ice' },
      { id: 'b', team: 'B', skill: 'fire' },
      { id: 'd', team: 'B', skill: 'fire' },
    ];
    const s = playing(four);
    s.players.b.x = 10;
    s.players.d.x = 14;
    const cast2 = (id) => {
      s.players[id].energy = 100;
      setKeys(s.players[id], KEY_SKILL);
      const evt = stepSoccer(s).find((e) => e.type === 'skill');
      setKeys(s.players[id], 0);
      return evt.target;
    };
    expect(cast2('a')).toBe('b');
    expect(cast2('c')).toBe('d');
    expect(s.players.b.frozen).toBeGreaterThan(0);
    expect(s.players.d.frozen).toBeGreaterThan(0);
    expect(cast2('a')).toBe('b'); // Both frozen: the nearest one again
  });

  it('giant: never gets pushed into the side wall', () => {
    const s = playing();
    const r = C.PLAYER_R * C.GIANT_SIZE;
    Object.assign(s.players.a, { x: r, giant: 5 });
    Object.assign(s.players.b, { x: r + 0.8 });
    setKeys(s.players.b, KEY_LEFT);
    run(s, 0.6, {}, () => expect(s.players.a.x).toBeGreaterThanOrEqual(r - 1e-9));
    stepSoccer(s);
    expect(s.players.a.x).toBeGreaterThanOrEqual(r - 1e-9);
  });

  it('fire: forgets its team as soon as the flame is out', () => {
    const post = playing();
    Object.assign(post.ball, { x: goalLine('B') - 0.6, y: C.GOAL_HEIGHT, vx: 20, vy: 0, fire: 1, fireTeam: 'A' });
    run(post, 0.1);
    expect(post.ball).toMatchObject({ fire: 0, fireTeam: null });
    const edge = playing();
    Object.assign(edge.ball, { x: C.WIDTH - 0.6, y: 7, vx: 20, vy: 0, fire: 1, fireTeam: 'A' });
    run(edge, 0.1);
    expect(edge.ball).toMatchObject({ fire: 0, fireTeam: null });
  });

  it('giant, magnet, blink and wall do what they promise', () => {
    expect(sizeOf(cast('giant').players.a)).toBe(C.GIANT_SIZE);

    const m = cast('magnet', (st) => Object.assign(st.ball, { x: 9, y: 0.4 }));
    run(m, 1.2);
    expect(Math.abs(m.ball.x - m.players.a.x)).toBeLessThan(2);

    const b = cast('blink', (st) => Object.assign(st.ball, { x: 14, y: 2, vx: 0, vy: 0 }));
    expect(b.players.a.x).toBeGreaterThan(12.5);
    expect(b.players.a.x).toBeLessThan(14);

    const w = cast('wall', (st) => Object.assign(st.players.a, { x: 9 }));
    Object.assign(w.ball, { x: 4, y: 0.6, vx: -14, vy: 0 });
    expect(types(run(w, 1, { targetScore: 5 }))).toContain('wall');
    expect(w.scores.B).toBe(0);
  });
});

describe('End of the match', () => {
  it('ends at the target score', () => {
    const s = playing(DUEL, { scores: { A: 2, B: 0 } });
    Object.assign(s.ball, { x: goalLine('B') + 0.3, y: 0.5, vx: 5 });
    run(s, C.GOAL_PAUSE_S + 0.3, { targetScore: 3 });
    expect(s).toMatchObject({ phase: 'over', scores: { A: 3, B: 0 } });
  });

  it('ends when time is up, or adds extra time that can end in a draw', () => {
    const lead = playing(DUEL, { scores: { A: 1, B: 0 }, clock: 0.1 });
    run(lead, 0.3);
    expect(lead.phase).toBe('over');

    const level = playing(DUEL, { clock: 0.1 });
    expect(types(run(level, 0.3))).toContain('golden');
    expect(level).toMatchObject({ phase: 'ready', golden: true });
    run(level, C.GOLDEN_S + C.FIRST_READY_S + 1); // Nobody touches a key
    expect(level.phase).toBe('over');
  });
});

describe('Server', () => {
  function mockRoom(ids, settings = {}) {
    const room = {
      status: 'playing',
      selectedGame: GAME_TYPES.HEAD_SOCCER,
      players: Object.fromEntries(ids.map((id, i) => [id, { id, name: id.toUpperCase(), slotIndex: i, avatar: { id: 'fox' } }])),
      settings: { [GAME_TYPES.HEAD_SOCCER]: { ...DEFAULT_SETTINGS.head_soccer, ...settings } },
    };
    const ctx = {
      sent: [],
      wins: [],
      soccerRuntime: null,
      tick: null,
      loadRoom: () => room,
      saveRoom() {},
      clearAlarm: async () => {},
      startTankLoop(fn) { ctx.tick = fn; },
      stopTankLoop() { ctx.tick = null; },
      broadcast: (event, payload) => ctx.sent.push({ event, payload: structuredClone(payload) }),
      sysMsg: (m) => m,
      recordWin: (_, id) => ctx.wins.push(id),
      last: (event) => ctx.sent.filter((m) => m.event === event).at(-1)?.payload,
      /** One broadcast worth of simulated time. */
      advance: (ms = 34) => {
        ctx.soccerRuntime.lastAt = Date.now() - ms;
        ctx.tick();
      },
    };
    return { room, ctx };
  }

  it('fills three people up to 2v2 with a computer player', async () => {
    const { room } = mockRoom(['a', 'b', 'c']);
    const roster = buildRoster(room, { ...DEFAULT_SETTINGS.head_soccer });
    expect(roster.map((r) => r.team).sort()).toEqual(['A', 'A', 'B', 'B']);
    expect(roster.filter((r) => r.bot)).toHaveLength(1);
    expect(new Set(roster.map((r) => r.id)).size).toBe(4);
    expect(buildRoster(room, { ...DEFAULT_SETTINGS.head_soccer, bots: 'off' })).toHaveLength(3);
  });

  it('lets everybody change only their own pick', () => {
    const { room } = mockRoom(['a', 'b', 'c']);
    expect(applySoccerPick(room, 'b', { skill: 'wall' })).toBe(false);
    expect(applySoccerPick(room, 'c', { skill: 'hack' })).toBe(false);
    const { picks } = room.settings.head_soccer;
    expect(picks.b.skill).toBe('wall');
    expect(SKILL_IDS).toContain(picks.c.skill);
    expect(applySoccerPick(room, 'a', { switchTeam: true })).toBe(true);
    expect(DEFAULT_SETTINGS.head_soccer.picks).toEqual({});
    expect(sanitizeSettings(GAME_TYPES.HEAD_SOCCER, { targetScore: 7, bots: 'x', picks: { a: 1 } })).toEqual({
      targetScore: 7,
      matchS: 120,
      bots: 'auto',
      picks: {},
    });
  });

  it('scores, announces and gives the win to every member of the team', async () => {
    const { room, ctx } = mockRoom(['a', 'b', 'c', 'd'], { targetScore: 3 });
    await initHeadSoccer(ctx, room);
    const { state } = ctx.soccerRuntime;
    state.scores.A = 2;
    state.phase = 'play';
    Object.assign(state.ball, { x: goalLine('B') + 0.3, y: 0.5, vx: 5 });
    state.touch = ['a', 'c'];
    for (let i = 0; i < 90 && ctx.tick; i++) ctx.advance();
    expect(ctx.last(EVENTS.SOCCER_GOAL)).toMatchObject({ team: 'A', by: 'a', assist: 'c', goals: { a: 1 } });
    expect(ctx.last(EVENTS.SOCCER_GAME_OVER)).toMatchObject({ winnerTeam: 'A', reason: 'win', scores: { A: 3, B: 0 } });
    expect(ctx.wins.sort()).toEqual(['a', 'c']);
    expect(room.status).toBe('finished');
  });

  it('goes on with a stand-in when one of two leaves, and ends when a whole team is gone', async () => {
    const { room, ctx } = mockRoom(['a', 'b', 'c', 'd']);
    await initHeadSoccer(ctx, room);
    await forfeitHeadSoccer(ctx, room, 'a');
    await forfeitHeadSoccer(ctx, room, 'a'); // Pressing twice changes nothing
    expect(room.status).toBe('playing');
    await handleSoccerEvent(ctx, room, 'a', EVENTS.SOCCER_INPUT, { k: KEY_JUMP });
    expect(ctx.soccerRuntime.state.players.a.held).toBe(0);
    delete room.players.c;
    await eliminateSoccerPlayer(ctx, room, 'c', 'left');
    expect(ctx.last(EVENTS.SOCCER_GAME_OVER)).toMatchObject({ winnerTeam: 'B', reason: 'left' });
    expect(ctx.wins.sort()).toEqual(['b', 'd']);
  });

  it('does not credit somebody who gave up when their team wins', async () => {
    const { room, ctx } = mockRoom(['a', 'b', 'c', 'd']);
    await initHeadSoccer(ctx, room);
    await forfeitHeadSoccer(ctx, room, 'a');
    await forfeitHeadSoccer(ctx, room, 'b');
    await forfeitHeadSoccer(ctx, room, 'd');
    expect(ctx.wins).toEqual(['c']);
  });

  it('lets the computer play for someone offline and hands the controls back', async () => {
    const { room, ctx } = mockRoom(['a', 'b']);
    await initHeadSoccer(ctx, room);
    const { state } = ctx.soccerRuntime;
    state.phase = 'play';
    room.disconnectedPlayers = { a: 1 };
    const x = state.players.a.x;
    for (let i = 0; i < 30; i++) ctx.advance();
    expect(state.players.a.x).not.toBe(x);
    room.disconnectedPlayers = {};
    ctx.advance();
    expect(state.players.a.held).toBe(0);
  });

  it('continues with the same score and clock after the server lost its memory', async () => {
    const { room, ctx } = mockRoom(['a', 'b']);
    await initHeadSoccer(ctx, room);
    Object.assign(room.gameState, { scores: { A: 2, B: 1 }, clock: 44 });
    ctx.soccerRuntime = null;
    await handleSoccerEvent(ctx, room, 'a', EVENTS.SOCCER_INPUT, { k: 0 });
    expect(ctx.soccerRuntime.state).toMatchObject({ scores: { A: 2, B: 1 }, clock: 44, phase: 'ready' });
  });

  it('saves the clock now and then, so a restart costs only a few seconds', async () => {
    const { room, ctx } = mockRoom(['a', 'b']);
    await initHeadSoccer(ctx, room);
    const { state } = ctx.soccerRuntime;
    Object.assign(state, { phase: 'play', phaseT: 0, clock: 80 });
    Object.assign(state.ball, { x: 9, y: 0.4 });
    ctx.tick();
    expect(room.gameState.clock).toBeCloseTo(80, 0);
    const saved = room.gameState.clock;
    state.clock = 75;
    ctx.tick();
    expect(room.gameState.clock).toBe(saved); // Not on every tick
  });

  it('rejects malformed input', () => {
    expect(validateSoccerInput({ k: 31 }).ok).toBe(true);
    for (const bad of [null, {}, { k: 32 }, { k: -1 }, { k: 1.5 }, { k: '1' }]) expect(validateSoccerInput(bad).ok).toBe(false);
  });
});

describe('Client prediction', () => {
  it('survives packing for the network', () => {
    const s = playing();
    run(s, 0.7, {}, (i) => setKeys(s.players.a, i % 20 < 10 ? KEY_RIGHT | KEY_JUMP : KEY_KICK));
    const copy = unpackSoccer(JSON.parse(JSON.stringify(packSoccer(s))), DUEL);
    for (let i = 0; i < 30; i++) {
      stepSoccer(s);
      stepSoccer(copy);
    }
    expect(copy.ball.x).toBeCloseTo(s.ball.x, 1);
    expect(copy.players.a.x).toBeCloseTo(s.players.a.x, 1);
  });

  // 120 ms round trip with jitter: my own player and the ball must neither lag nor shake
  it('stays smooth, reacts at once and agrees with the server', () => {
    const rng = seededRng(5);
    const server = playing();
    server.players.a.energy = 0;
    server.players.b.x = 16;
    Object.assign(server.ball, { x: 8, y: 0.4, vx: 0, vy: 0 });
    const predictor = new SoccerPredictor('a');
    predictor.reset(DUEL, packSoccer(server));
    const toServer = [];
    const toClient = [];
    const plan = (t) =>
      t < 400 ? 0 : t < 900 ? KEY_RIGHT : t < 1000 ? KEY_RIGHT | KEY_KICK : t < 1900 ? KEY_LEFT | (t < 1300 ? KEY_JUMP : 0) : 0;
    let held = 0;
    let last = null;
    let maxJump = 0;
    let movedAt = 0;
    let serverTicks = 0;
    let kicks = 0;
    for (let t = 1; t <= 2600; t++) {
      while (toServer[0]?.at <= t) setKeys(server.players.a, toServer.shift().k);
      if (t % 33 === 0) {
        const events = [];
        while (serverTicks < (t * C.STEPS_PER_S) / 1000 - 1) {
          serverTicks++;
          events.push(...stepSoccer(server).map((e) => ({ ...e, tick: server.tick })));
        }
        toClient.push({ at: t + 55 + rng() * 10, s: JSON.parse(JSON.stringify(packSoccer(server))), e: events });
      }
      if (t % 16 !== 0) continue;
      while (toClient[0]?.at <= t) {
        const m = toClient.shift();
        kicks += predictor.onServerState(m.s, m.e, 120).filter((e) => e.type === 'kick').length;
      }
      const k = plan(t);
      if (k !== held) {
        held = k;
        toServer.push({ at: t + 60, k });
      }
      predictor.setKeys(k);
      kicks += predictor.step(0.016).filter((e) => e.type === 'kick').length;
      const me = predictor.getView().players.a;
      if (last && t > 200) maxJump = Math.max(maxJump, Math.hypot(me.x - last.x, me.y - last.y));
      if (!movedAt && last && t > 400 && me.x > 5.65) movedAt = t;
      last = { x: me.x, y: me.y };
    }
    expect(movedAt).toBeLessThan(400 + 90);
    expect(maxJump).toBeLessThan(0.3);
    expect(kicks).toBe(1); // Shown once, not again when the server confirms it
    expect(last.x).toBeCloseTo(server.players.a.x, 1);
  });
});

it('points both teams at each other', () => {
  expect(attackDir('A')).toBe(1);
  expect(goalLine('A')).toBeLessThan(goalLine('B'));
});
