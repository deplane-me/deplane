import { join } from 'node:path';

import {
  API_VERSION,
  apiVersionInfo,
  isAppTooOld,
  OLDEST_API_VERSION,
  parseAppHeader,
  releaseOf,
} from './api-version.js';

describe('the API version', () => {
  it('is pinned: a bump is deliberate, with docs/api-versioning.md’s history', () => {
    // Change these only with a change that breaks today's apps (API_VERSION),
    // or that stops answering an older API (OLDEST_API_VERSION).
    expect(API_VERSION).toBe(1);
    expect(OLDEST_API_VERSION).toBe(1);
    expect(OLDEST_API_VERSION).toBeLessThanOrEqual(API_VERSION);
  });

  it('names the release from backend/package.json', () => {
    expect(releaseOf()).toMatch(/^\d+\.\d+\.\d+/u);
    expect(apiVersionInfo()).toEqual({ apiVersion: 1, oldestApiVersion: 1, release: releaseOf() });
  });

  it('is the image’s RELEASE when it has one: a release’s X.Y.Z, main’s X.Y.Z-dev', () => {
    const missing = join(import.meta.dirname, 'no-such-package.json');
    expect(releaseOf(missing, '0.2.0')).toBe('0.2.0');
    expect(releaseOf(undefined, '0.2.1-dev')).toBe('0.2.1-dev');
    // An empty RELEASE (a build by hand) is package.json's.
    expect(releaseOf(undefined, '')).toMatch(/^\d+\.\d+\.\d+$/u);
  });

  it('says unknown for a release it can’t read', () => {
    expect(releaseOf(join(import.meta.dirname, 'no-such-package.json'))).toBe('unknown');
    // A file that isn't JSON: this one.
    expect(releaseOf(new URL(import.meta.url))).toBe('unknown');
  });
});

describe('parseAppHeader', () => {
  it('reads the version and the API', () => {
    expect(parseAppHeader('1.0.0 (202612060018); api=1')).toEqual({
      version: '1.0.0 (202612060018)',
      api: 1,
    });
  });

  it('is lenient about spacing, case, order and other parts', () => {
    expect(parseAppHeader('  2.3 ;  API = 4 ; os=iOS 27.1')).toEqual({ version: '2.3', api: 4 });
    expect(parseAppHeader('2.3; os=iOS; api=2')).toEqual({ version: '2.3', api: 2 });
    expect(parseAppHeader(['1.0; api=1', '9.9; api=9'])).toEqual({ version: '1.0', api: 1 });
  });

  it('reads what it can of a header that only says part', () => {
    expect(parseAppHeader('1.0.0')).toEqual({ version: '1.0.0', api: null });
    expect(parseAppHeader('api=3')).toEqual({ version: null, api: 3 });
    expect(parseAppHeader('1.0; api=one')).toEqual({ version: '1.0', api: null });
    expect(parseAppHeader('1.0; api=-1')).toEqual({ version: '1.0', api: null });
    expect(parseAppHeader('1.0; api=1.5')).toEqual({ version: '1.0', api: null });
  });

  it('is null for no header, or one with nothing in it', () => {
    expect(parseAppHeader()).toBeNull();
    expect(parseAppHeader('')).toBeNull();
    expect(parseAppHeader(' ; ; ')).toBeNull();
    expect(parseAppHeader([])).toBeNull();
  });

  it('reads no further than 200 characters', () => {
    expect(parseAppHeader(`${'x'.repeat(250)}; api=1`)).toEqual({
      version: 'x'.repeat(200),
      api: null,
    });
  });
});

describe('isAppTooOld', () => {
  it('is true only for an app that said an API below the oldest served', () => {
    expect(isAppTooOld({ version: '0.9', api: 0 })).toBe(true);
    expect(isAppTooOld({ version: '1.0', api: 1 })).toBe(false);
    expect(isAppTooOld({ version: '9.0', api: 9 })).toBe(false);
    expect(isAppTooOld({ version: '1.0', api: 2 }, 3)).toBe(true);
  });

  it('never refuses an app that didn’t say', () => {
    expect(isAppTooOld(null)).toBe(false);
    expect(isAppTooOld({ version: '1.0', api: null })).toBe(false);
  });
});
