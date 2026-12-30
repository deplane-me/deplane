import { DAY, TrialsByAddress } from './new-trials.js';

describe('new trials by address', () => {
  it('are so many in 24 hours, each address its own', () => {
    let now = 0;
    const trials = new TrialsByAddress(2, () => now);
    expect(trials.take('a')).toBe(true);
    now = DAY / 2;
    expect(trials.take('a')).toBe(true);
    expect(trials.take('a')).toBe(false);
    expect(trials.take('b')).toBe(true);
    // The first is a day old: one more, not two. A refusal didn't count.
    now = DAY;
    expect(trials.take('a')).toBe(true);
    expect(trials.take('a')).toBe(false);
  });

  it('give a place back when no trial was made', () => {
    const trials = new TrialsByAddress(1, () => 0);
    expect(trials.take('a')).toBe(true);
    trials.giveBack('a');
    expect(trials.take('a')).toBe(true);
    expect(trials.take('a')).toBe(false);
  });

  it('forget the address seen longest ago past so many', () => {
    const trials = new TrialsByAddress(1, () => 0, 1);
    expect(trials.take('a')).toBe(true);
    expect(trials.take('b')).toBe(true);
    expect(trials.take('a')).toBe(true);
  });
});
