import {
  allows,
  DAY_MS,
  HOUR_MS,
  limitFor,
  memberCapOf,
  monthOf,
  monthStart,
  roomIn,
  shortWindowRefusal,
  spentWithin,
  waitFor,
} from './budget.js';
import { priceOf } from './prices.js';

const trial = { flights: 2, searchCapUsd: 0.15 };
const config = {
  capUsd: 5,
  searchShare: 0.8,
  perMinute: 10,
  hourCapUsd: 0,
  dayCapUsd: 0,
  trial,
};

describe('the budget', () => {
  it('lets tracking spend the whole cap, and everything else 80% of it', () => {
    expect(limitFor('track', config)).toBe(5);
    expect(limitFor('search', config)).toBe(4);
    expect(limitFor('position', config)).toBe(4);
  });

  it('stops a search at the search share, while tracking goes on', () => {
    expect(allows(3.99, 0.005, 'search', config)).toBe(true);
    expect(allows(4, 0.005, 'search', config)).toBe(false);
    expect(allows(4, 0.005, 'track', config)).toBe(true);
    expect(allows(5, 0.005, 'track', config)).toBe(false);
  });

  it('counts a call that exactly reaches the cap as fitting', () => {
    expect(allows(4.995, 0.005, 'track', config)).toBe(true);
  });

  it('bills by UTC month', () => {
    const at = new Date('2026-11-30T23:59:00-05:00');
    expect(monthOf(at)).toBe('2026-12');
    expect(monthStart(at).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('prices by result set', () => {
    expect(priceOf('/flights/{ident}', 1)).toBe(0.005);
    expect(priceOf('/schedules/{date_start}/{date_end}', 2)).toBe(0.04);
    expect(priceOf('/flights/{id}/position', 0)).toBe(0);
  });
});

describe('the hourly and daily caps', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  const windows = { ...config, hourCapUsd: 0.5, dayCapUsd: 2 };
  const ago = (minutes: number, costUsd: number) => ({
    at: new Date(now.getTime() - minutes * 60_000),
    costUsd,
  });

  it('counts what the window spent, pending calls at their estimate included', () => {
    const charges = [ago(10, 0.1), ago(59, 0.2), ago(61, 0.4), ago(25 * 60, 1)];
    expect(spentWithin(charges, HOUR_MS, now)).toBeCloseTo(0.3);
    expect(spentWithin(charges, DAY_MS, now)).toBeCloseTo(0.7);
  });

  it('lets a call through while both windows have room', () => {
    expect(shortWindowRefusal([ago(10, 0.3), ago(120, 1)], 0.2, windows, now)).toBeUndefined();
  });

  it('stops every purpose at the hour’s cap, until enough of it is an hour old', () => {
    // 0.5 spent this hour: the call fits once the 0.2 from 50 minutes ago leaves, in 10.
    expect(shortWindowRefusal([ago(5, 0.3), ago(50, 0.2)], 0.01, windows, now)).toEqual({
      window: 'hour',
      retryInMs: 10 * 60_000,
    });
  });

  it('names the day when both are spent, the longer wait', () => {
    const charges = [ago(5, 0.5), ago(23 * 60, 1.5)];
    expect(shortWindowRefusal(charges, 0.01, windows, now)).toEqual({
      window: 'day',
      retryInMs: HOUR_MS,
    });
  });

  it('turns a cap off at 0', () => {
    const off = { ...windows, hourCapUsd: 0, dayCapUsd: 0 };
    expect(shortWindowRefusal([ago(1, 100)], 1, off, now)).toBeUndefined();
    expect(roomIn([ago(1, 100)], 1, 0, HOUR_MS, now)).toBe(0);
  });

  it('waits a whole window for a call that costs more than the cap alone', () => {
    expect(roomIn([], 1, 0.5, HOUR_MS, now)).toBe(HOUR_MS);
  });
});

describe('the per-minute limit', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  const ago = (seconds: number, pages = 1) => ({
    at: new Date(now.getTime() - seconds * 1000),
    pages,
  });

  it('lets a call through while there is room', () => {
    expect(waitFor([ago(10, 3), ago(30, 6)], 1, 10, now)).toBe(0);
  });

  it('waits until enough of the last minute’s result sets leave the window', () => {
    // 10 used: the oldest (50 s ago, 4 pages) leaves in 10 s.
    expect(waitFor([ago(5, 6), ago(50, 4)], 2, 10, now)).toBe(10_000);
  });

  it('ignores calls older than a minute', () => {
    expect(waitFor([ago(61, 10)], 10, 10, now)).toBe(0);
  });

  it('never fits more than the limit in one call', () => {
    expect(waitFor([], 11, 10, now)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('a member’s cap', () => {
  const budget = { ...config, capUsd: 10 };

  it('is the owner’s, else the search share split evenly among the users', () => {
    expect(memberCapOf(budget, 4)).toBe(2);
    expect(memberCapOf(budget, 0)).toBe(8);
    expect(memberCapOf({ ...budget, memberCapUsd: 0.5 }, 4)).toBe(0.5);
    expect(memberCapOf({ ...budget, memberCapUsd: null }, 2)).toBe(4);
  });
});
