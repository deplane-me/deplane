import {
  committedUsd,
  FOLLOW_COST_USD,
  flightLimit,
  type Money,
  roomToFollow,
  roomToSearch,
  trialFull,
} from './rules.js';

const NOVEMBER = '2026-11';
const TODAY = '2026-11-15';

/** November with this much spent, and flights followed on these days, `spentUsd` into each. */
const november = (
  spentUsd: number,
  ...followed: [departs: string, spentUsd?: number][]
): Money => ({
  month: NOVEMBER,
  spentUsd,
  followed: followed.map(([departs, spent = 0]) => ({ departs, spentUsd: spent })),
});

describe('what the flights being followed may still cost', () => {
  it('is the whole of following each, less what it has cost, and never less than nothing', () => {
    expect(committedUsd(november(0), NOVEMBER)).toBe(0);
    expect(committedUsd(november(0, [TODAY], [TODAY]), NOVEMBER)).toBeCloseTo(2 * FOLLOW_COST_USD);
    expect(committedUsd(november(0, [TODAY, 0.1]), NOVEMBER)).toBeCloseTo(FOLLOW_COST_USD - 0.1);
    expect(committedUsd(november(0, [TODAY, FOLLOW_COST_USD + 1], [TODAY]), NOVEMBER)).toBeCloseTo(
      FOLLOW_COST_USD,
    );
  });

  it('is the month’s it flies in, not every month’s until then', () => {
    const march = november(0, ['2027-03-10']);
    expect(committedUsd(march, NOVEMBER)).toBe(0);
    expect(committedUsd(march, '2027-03')).toBe(FOLLOW_COST_USD);
    expect(committedUsd(march, '2027-04')).toBe(0);
  });

  it('is both months’ around the turn of one: the polls start two days before', () => {
    for (const departs of ['2026-11-30', '2026-12-02']) {
      expect(committedUsd(november(0, [departs]), NOVEMBER)).toBe(FOLLOW_COST_USD);
      expect(committedUsd(november(0, [departs]), '2026-12')).toBe(FOLLOW_COST_USD);
    }
    expect(committedUsd(november(0, ['2026-12-03']), NOVEMBER)).toBe(0);
  });

  it('is this month’s for a flight still followed past its day', () => {
    expect(committedUsd(november(0, ['2026-10-20']), NOVEMBER)).toBe(FOLLOW_COST_USD);
    expect(committedUsd(november(0, ['2026-10-20']), '2026-12')).toBe(0);
  });
});

describe('room to follow one more flight', () => {
  it('is there up to the cap exactly', () => {
    expect(roomToFollow(november(0), TODAY, FOLLOW_COST_USD)).toBe(true);
    expect(roomToFollow(november(0.01), TODAY, FOLLOW_COST_USD)).toBe(false);
    expect(roomToFollow(november(0), TODAY, 0)).toBe(false);
  });

  it('counts a followed flight’s money once: spent, or still to spend', () => {
    // One flight, 0.10 in: 0.10 spent and 0.15 to come, so 0.25 in all.
    const month = november(0.1, [TODAY, 0.1]);
    expect(roomToFollow(month, TODAY, 2 * FOLLOW_COST_USD)).toBe(true);
    expect(roomToFollow(month, TODAY, 2 * FOLLOW_COST_USD - 0.01)).toBe(false);
  });

  it('is looked for in every month the flight is followed in', () => {
    // November is spent, March isn't; two are followed in March already.
    const money = november(1, ['2027-03-10'], ['2027-03-11']);
    expect(roomToFollow(money, TODAY, 1)).toBe(false);
    expect(roomToFollow(money, '2027-02-10', 1)).toBe(true);
    expect(roomToFollow(money, '2027-03-12', 3 * FOLLOW_COST_USD)).toBe(true);
    expect(roomToFollow(money, '2027-03-12', 3 * FOLLOW_COST_USD - 0.01)).toBe(false);
    expect(roomToFollow(money, '2026-12-01', 1)).toBe(false);
    // One that has left already is this month's.
    expect(roomToFollow(money, '2026-10-20', 1)).toBe(false);
  });
});

describe('room for a trial’s search', () => {
  it('is what’s left once the flights being followed have theirs', () => {
    const month = november(0.1, [TODAY, 0.1]);
    expect(roomToSearch(month, 0.05, 0.3)).toBe(true);
    expect(roomToSearch(month, 0.06, 0.3)).toBe(false);
    expect(roomToSearch(november(0, ['2027-03-10']), 0.05, 0.05)).toBe(true);
  });
});

describe('the refusals', () => {
  it('say what the app shows', () => {
    expect(flightLimit(2)).toMatchObject({
      code: 'FLIGHT_LIMIT',
      message: 'You’ve used your 2 flights.',
    });
    expect(flightLimit(1).message).toBe('You’ve used your 1 flight.');
    expect(trialFull()).toMatchObject({
      code: 'TRIAL_FULL',
      message: 'Real flights are full this month. Try again on the 1st.',
    });
  });
});
