import { underTest } from '../providers/aeroapi/guard.js';
import type { Fetcher } from './overpass.js';

// What keeps Overpass, a shared public service run by volunteers, out of
// tests: under the test runner or in CI (providers/aeroapi/guard.ts's
// `underTest`), the app's fetch for layouts only ever reaches this machine (a
// stub), and anything else fails, loudly, before a request is made. Tests
// hand the layout service a fetch of their own (test/support/app-module.ts).

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Why this URL mustn't be fetched, or undefined when it may. */
export function overpassRefusal(url: string, testing: boolean): string | undefined {
  if (!testing) {
    return undefined;
  }
  const host = URL.canParse(url) ? new URL(url).hostname.toLowerCase() : '';
  return LOOPBACK.has(host)
    ? undefined
    : `Overpass (${url}) is refused under tests and CI: hand the layout service a fetch of its own, or point OVERPASS_URL at a stub on this machine.`;
}

/** The app's fetch for layouts: `fetch`, refusing Overpass itself under tests and CI. */
export const overpassFetch =
  (testing: boolean = underTest()): Fetcher =>
  (url, init) => {
    const refusal = overpassRefusal(url, testing);
    return refusal === undefined ? fetch(url, init) : Promise.reject(new Error(refusal));
  };
