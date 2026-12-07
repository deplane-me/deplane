import { delayBefore } from './updates.service.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('delayBefore', () => {
  it('checks a minute after the start, then every hour, so a release shows within the hour', () => {
    expect(delayBefore(0)).toBe(MINUTE);
    expect(delayBefore(1)).toBe(HOUR);
    expect(delayBefore(24)).toBe(HOUR);
  });

  it('asks 24 times a day: one request an hour, far under GitHub’s 60 an hour for an address', () => {
    // Each check is one request (a 304 still counts without a sign-in); a
    // release's tag costs one or two more, once.
    let elapsed = 0;
    let checks = 0;
    while (elapsed + delayBefore(checks) <= 24 * HOUR) {
      elapsed += delayBefore(checks);
      checks += 1;
    }
    expect(checks).toBe(24);
  });
});
