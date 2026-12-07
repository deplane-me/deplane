import { RateLimiter } from './rate-limit.js';

describe('RateLimiter', () => {
  it('allows a minute’s worth at once, then refills at the rate', () => {
    let now = 0;
    const limiter = new RateLimiter(6, () => now);
    expect(Array.from({ length: 7 }, () => limiter.take('a'))).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
    now += 9_999;
    expect(limiter.take('a')).toBe(false);
    now += 1;
    expect(limiter.take('a')).toBe(true);
    // A clock that goes back refills nothing.
    now -= 60_000;
    expect(limiter.take('a')).toBe(false);
  });

  it('forgets the least recently used past its size', () => {
    const limiter = new RateLimiter(1, () => 0, 2);
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('b')).toBe(true);
    expect(limiter.take('a')).toBe(false);
    expect(limiter.take('c')).toBe(true);
    expect(limiter.size).toBe(2);
    // b was forgotten (a was used since): it starts full again.
    expect(limiter.take('b')).toBe(true);
    expect(limiter.take('c')).toBe(false);
  });
});
