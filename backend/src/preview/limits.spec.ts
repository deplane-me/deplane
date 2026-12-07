import { LIMIT_MESSAGES, SandboxLimits } from './limits.js';
import { NewSandboxes } from './new-sandboxes.js';
import { RateLimiter } from './rate-limit.js';

const MINUTE = 60_000;

/** A clock the test moves: `at` milliseconds. */
const clock = () => {
  const time = { at: 0 };
  return { time, now: () => time.at };
};

/** How many of `count` takes the limiter allowed. */
const allowed = (limiter: RateLimiter, key: string, count: number) =>
  Array.from({ length: count }, () => limiter.take(key)).filter(Boolean).length;

describe('a token bucket', () => {
  it('allows a minute’s worth at once, then refills with time', () => {
    const { time, now } = clock();
    const limiter = new RateLimiter(3, now);
    expect(allowed(limiter, 'a', 5)).toBe(3);
    // Another key has its own.
    expect(limiter.take('b')).toBe(true);
    time.at += MINUTE / 3;
    expect(allowed(limiter, 'a', 2)).toBe(1);
    time.at += MINUTE;
    expect(allowed(limiter, 'a', 5)).toBe(3);
  });

  it('forgets the least recently used past its size, which start full again', () => {
    const { now } = clock();
    const limiter = new RateLimiter(1, now, 2);
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('b')).toBe(true);
    expect(limiter.take('c')).toBe(true);
    // a was forgotten, so it has a full bucket; c hasn't.
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('c')).toBe(false);
  });
});

describe('new sandboxes a day', () => {
  it('counts devices not seen before, per address, for a day from the first', () => {
    const { time, now } = clock();
    const sandboxes = new NewSandboxes(2, now);
    for (const device of ['d1', 'd2']) {
      expect(sandboxes.admits(device, 'ip1')).toBe(true);
      sandboxes.note(device, 'ip1');
    }
    expect(sandboxes.admits('d3', 'ip1')).toBe(false);
    // Seen ones still work, from anywhere, and another address has its own.
    expect(sandboxes.admits('d1', 'ip1')).toBe(true);
    expect(sandboxes.admits('d2', 'ip2')).toBe(true);
    expect(sandboxes.admits('d3', 'ip2')).toBe(true);
    time.at += 24 * 60 * MINUTE;
    expect(sandboxes.admits('d3', 'ip1')).toBe(true);
  });
});

describe('a Preview Server’s sandbox limits', () => {
  const settings = { perDevicePerMinute: 2, perIpPerMinute: 3, newSandboxesPerIpPerDay: 2 };

  it('limits a device a minute', () => {
    const limits = new SandboxLimits(settings, clock().now);
    expect([limits.admit('d1', 'ip1'), limits.admit('d1', 'ip2')]).toEqual([undefined, undefined]);
    expect(limits.admit('d1', 'ip3')).toBe(LIMIT_MESSAGES.device);
  });

  it('limits an address a minute, all its devices together', () => {
    const limits = new SandboxLimits({ ...settings, newSandboxesPerIpPerDay: 10 }, clock().now);
    const answers = ['d1', 'd2', 'd3', 'd4'].map((device) => limits.admit(device, 'ip1'));
    expect(answers).toEqual([undefined, undefined, undefined, LIMIT_MESSAGES.ip]);
  });

  it('limits the new sandboxes an address starts a day', () => {
    const { time, now } = clock();
    const limits = new SandboxLimits(settings, now);
    expect([limits.admit('d1', 'ip1'), limits.admit('d2', 'ip1')]).toEqual([undefined, undefined]);
    time.at += MINUTE;
    expect(limits.admit('d3', 'ip1')).toBe(LIMIT_MESSAGES.sandboxes);
    expect(limits.admit('d1', 'ip1')).toBeUndefined();
  });

  it('doesn’t count a refused device as started', () => {
    const limits = new SandboxLimits({ ...settings, perIpPerMinute: 1 }, clock().now);
    expect(limits.admit('d1', 'ip1')).toBeUndefined();
    expect(limits.admit('d2', 'ip1')).toBe(LIMIT_MESSAGES.ip);
    // d2 never got in, and its own minute is untouched.
    expect(limits.admit('d2', 'ip2')).toBeUndefined();
    expect(limits.admit('d2', 'ip3')).toBeUndefined();
  });
});
