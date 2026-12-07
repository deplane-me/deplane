import { compareVersions, parseVersion, standingOf, type Version } from './versions.js';

const v = (text: string): Version => {
  const parsed = parseVersion(text);
  if (parsed === null) {
    throw new Error(`not a version: ${text}`);
  }
  return parsed;
};

describe('parseVersion', () => {
  it('reads a release, a tag and a build of main', () => {
    expect(parseVersion('0.2.0')).toEqual({ major: 0, minor: 2, patch: 0, pre: [] });
    expect(parseVersion('v0.2.0')).toEqual({ major: 0, minor: 2, patch: 0, pre: [] });
    expect(parseVersion('0.2.1-dev')).toEqual({ major: 0, minor: 2, patch: 1, pre: ['dev'] });
    expect(parseVersion('1.0.0-rc.1+build.5')).toEqual({
      major: 1,
      minor: 0,
      patch: 0,
      pre: ['rc', '1'],
    });
  });

  it('is null for anything that isn’t a version', () => {
    for (const text of ['unknown', '', '0.2', '95-81a4937', '01.2.3', '0.1.0 (202612062221)']) {
      expect(parseVersion(text)).toBeNull();
    }
  });
});

describe('compareVersions', () => {
  it('orders by major, minor, then patch, by value', () => {
    expect(compareVersions(v('0.10.0'), v('0.9.9'))).toBe(1);
    expect(compareVersions(v('1.0.0'), v('0.99.99'))).toBe(1);
    expect(compareVersions(v('0.1.2'), v('0.1.10'))).toBe(-1);
    expect(compareVersions(v('0.2.0'), v('v0.2.0'))).toBe(0);
  });

  it('puts a pre-release before its release, and after the one before', () => {
    expect(compareVersions(v('0.2.1-dev'), v('0.2.1'))).toBe(-1);
    expect(compareVersions(v('0.2.1'), v('0.2.1-dev'))).toBe(1);
    expect(compareVersions(v('0.2.1-dev'), v('0.2.0'))).toBe(1);
  });

  it('orders pre-releases part by part: numbers by value, below words, fewer parts first', () => {
    expect(compareVersions(v('1.0.0-rc.2'), v('1.0.0-rc.10'))).toBe(-1);
    expect(compareVersions(v('1.0.0-1'), v('1.0.0-alpha'))).toBe(-1);
    expect(compareVersions(v('1.0.0-alpha'), v('1.0.0-beta'))).toBe(-1);
    expect(compareVersions(v('1.0.0-alpha'), v('1.0.0-alpha.1'))).toBe(-1);
    expect(compareVersions(v('1.0.0-dev'), v('1.0.0-dev'))).toBe(0);
    // Build metadata doesn't count.
    expect(compareVersions(v('1.0.0+a'), v('1.0.0+b'))).toBe(0);
  });
});

describe('standingOf', () => {
  it('is up to date on the latest release', () => {
    expect(standingOf('0.2.0', '0.2.0')).toBe('UP_TO_DATE');
  });

  it('has an update available on an older release, or a build of main from before it', () => {
    expect(standingOf('0.1.0', '0.2.0')).toBe('AVAILABLE');
    expect(standingOf('0.1.9', '0.2.0')).toBe('AVAILABLE');
    // Main before v0.2.0 was tagged: 0.2.0-dev, now out as 0.2.0.
    expect(standingOf('0.2.0-dev', '0.2.0')).toBe('AVAILABLE');
  });

  it('is ahead on a build of main after the latest release, or a newer release', () => {
    expect(standingOf('0.2.1-dev', '0.2.0')).toBe('AHEAD');
    expect(standingOf('0.3.0', '0.2.0')).toBe('AHEAD');
  });

  it('is null for a release it can’t read', () => {
    expect(standingOf('unknown', '0.2.0')).toBeNull();
    expect(standingOf('0.2.0', 'mac-0.2.0-202612062221')).toBeNull();
  });
});
