import { committedUsd, FOLLOW_COST_USD, flightLimit, roomToFollow, trialFull } from './rules.js';

describe('what the flights being followed may still cost', () => {
  it('is the whole of following each, less what it has cost, and never less than nothing', () => {
    expect(committedUsd([])).toBe(0);
    expect(committedUsd([0, 0])).toBeCloseTo(2 * FOLLOW_COST_USD);
    expect(committedUsd([0.1])).toBeCloseTo(FOLLOW_COST_USD - 0.1);
    expect(committedUsd([FOLLOW_COST_USD + 1, 0])).toBeCloseTo(FOLLOW_COST_USD);
  });
});

describe('room to follow one more flight', () => {
  it('is there up to the cap exactly', () => {
    expect(roomToFollow({ spentUsd: 0, followedUsd: [] }, FOLLOW_COST_USD)).toBe(true);
    expect(roomToFollow({ spentUsd: 0.01, followedUsd: [] }, FOLLOW_COST_USD)).toBe(false);
    expect(roomToFollow({ spentUsd: 0, followedUsd: [] }, 0)).toBe(false);
  });

  it('counts a followed flight’s money once: spent, or still to spend', () => {
    // One flight, 0.10 in: 0.10 spent and 0.15 to come, so 0.25 in all.
    const month = { spentUsd: 0.1, followedUsd: [0.1] };
    expect(roomToFollow(month, 2 * FOLLOW_COST_USD)).toBe(true);
    expect(roomToFollow(month, 2 * FOLLOW_COST_USD - 0.01)).toBe(false);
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
