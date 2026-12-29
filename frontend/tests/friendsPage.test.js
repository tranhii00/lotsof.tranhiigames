import { describe, expect, it, vi } from 'vitest';
import { INVITE_LIFE_MS } from '../shared/friends.js';
import { GAME_TYPES } from '../shared/protocol.js';

vi.mock('../src/socket.js', () => ({ wsOrigin: () => 'ws://test' }));
vi.mock('../src/utils/account.js', () => ({ fetchTicket: async () => 'ticket' }));
const { nextCall, openQuestions } = await import('../src/utils/friends.js');
const { planIcs, planText, planTime, quickTimes, toInput } = await import('../src/utils/plans.js');

const NOW = new Date(2027, 0, 5, 18, 0).getTime();
const MIN = 60_000;
const plan = (id, minutes, say = 'yes', more = {}) => ({ id, by: 'huy', game: GAME_TYPES.CARO, at: NOW + minutes * MIN, room: '', who: [{ pub: 'huy', name: 'Huy', say: 'yes' }, { pub: 'me', name: 'Tui', say }], ...more });
const ask = (change = {}, where = {}) => nextCall({ invites: [], asks: [], plans: [], away: [], ...change }, { now: NOW, room: '', me: 'me', ...where });

describe('What calls me', () => {
  it('nothing, when nothing is there', () => {
    expect(ask()).toBeNull();
    expect(ask({ plans: [plan('a', 120)] })).toBeNull();
  });

  it('an invite comes first, until it is old or I am already there', () => {
    const invites = [{ room: 'ABC234', at: NOW - MIN, from: { pub: 'huy' } }];
    const plans = [plan('a', 5)];
    expect(ask({ invites, plans }).kind).toBe('invite');
    expect(ask({ invites, plans }, { room: 'ABC234' }).kind).toBe('soon');
    expect(ask({ invites, plans }, { now: NOW - MIN + INVITE_LIFE_MS }).kind).not.toBe('invite');
  });

  it('a date calls ten minutes before and once more when it is time', () => {
    expect(ask({ plans: [plan('a', 10)] })).toMatchObject({ kind: 'soon', key: 'soon:a' });
    expect(ask({ plans: [plan('a', 10)], away: ['soon:a'] })).toBeNull();
    expect(ask({ plans: [plan('a', 0)], away: ['soon:a'] })).toMatchObject({ kind: 'now' });
    expect(ask({ plans: [plan('a', -40)] })).toBeNull();
  });

  it('a date I said no to, or whose room I am in, leaves me alone', () => {
    expect(ask({ plans: [plan('a', 0, 'no')] })).toBeNull();
    expect(ask({ plans: [plan('a', 0, 'yes', { room: 'ABC234' })] }, { room: 'ABC234' })).toBeNull();
  });

  it('new dates and new friends ask once', () => {
    expect(ask({ plans: [plan('a', 300, 'ask')] })).toMatchObject({ kind: 'plan' });
    expect(ask({ plans: [plan('a', 300, 'ask')], away: ['plan:a'], asks: [{ pub: 'lan' }] })).toMatchObject({ kind: 'friend', key: 'ask:lan' });
    expect(openQuestions({ plans: [plan('a', 300, 'ask'), plan('b', 300)], asks: [{ pub: 'lan' }] }, 'me')).toBe(2);
  });
});

describe('Dates in words', () => {
  it('names the day', () => {
    expect(planTime(NOW + 60 * MIN, NOW)).toMatch(/19:00 hôm nay/);
    expect(planTime(NOW + 26 * 60 * MIN, NOW)).toMatch(/20:00 ngày mai/);
    expect(planTime(new Date(2027, 0, 9, 20, 0).getTime(), NOW)).toMatch(/20:00 thứ 7 9\/1/);
    expect(planText(plan('a', 60), 'https://x.test/')).toContain('ngày 5/1');
  });

  it('offers only times that are still to come', () => {
    expect(quickTimes(NOW).map((q) => q.label)).toEqual(['30 phút nữa', '20:00 tối nay', '20:00 tối mai']);
    const late = new Date(2027, 0, 5, 21, 0).getTime();
    expect(quickTimes(late).map((q) => q.label)).toEqual(['30 phút nữa', '20:00 tối mai']);
    expect(quickTimes(late).every((q) => q.at > late)).toBe(true);
  });

  it('fills the field with the time of this device', () => {
    expect(toInput(NOW)).toBe('2027-01-05T18:00');
    expect(new Date(toInput(NOW)).getTime()).toBe(NOW);
  });

  it('writes a calendar file with an alarm', () => {
    const file = planIcs(plan('a', 60), 'https://x.test/?room=ABC234', NOW);
    expect(file).toMatch(/DTSTART:\d{8}T\d{6}Z\r\n/);
    expect(file).toContain('TRIGGER:-PT10M');
    expect(file.split('\r\n').every((line) => !line.includes('\n'))).toBe(true);
  });
});
