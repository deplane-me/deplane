// What keeps the real AeroAPI, which bills per call, out of tests and
// throwaway databases. The caps are counted from provider_calls, so they only
// mean something against the database that has every call in it: production's.
// env.ts applies `realProviderRefusal` at startup; the client (client.ts)
// checks `isFlightAware` again before every call.

type Vars = Record<string, string | undefined>;

/** Whether a base URL is FlightAware's own (a stub on this machine isn't). */
export function isFlightAware(baseUrl: string): boolean {
  const host = URL.canParse(baseUrl) ? new URL(baseUrl).hostname.toLowerCase() : '';
  return host === 'flightaware.com' || host.endsWith('.flightaware.com');
}

/** Whether this process is under the test runner or in CI. */
export const underTest = (vars: Vars = process.env): boolean =>
  vars.VITEST !== undefined ||
  vars.NODE_ENV === 'test' ||
  (vars.CI !== undefined && vars.CI !== '' && vars.CI !== 'false');

export interface ProviderChoice {
  FLIGHT_PROVIDER: 'auto' | 'fake' | 'aeroapi';
  AEROAPI_BASE_URL: string;
  NODE_ENV: 'development' | 'test' | 'production';
  AEROAPI_ALLOW_LOCAL?: '0' | '1' | undefined;
}

/**
 * Why the app mustn't start with this provider, or undefined when it may.
 * Only FlightAware's own host counts as the real provider: the tests' stub
 * costs nothing. Under a test or CI it's never allowed; outside production
 * only with AEROAPI_ALLOW_LOCAL=1.
 */
export function realProviderRefusal(env: ProviderChoice, testing: boolean): string | undefined {
  if (env.FLIGHT_PROVIDER !== 'aeroapi' || !isFlightAware(env.AEROAPI_BASE_URL)) {
    return undefined;
  }
  if (testing) {
    return 'FLIGHT_PROVIDER=aeroapi is refused under tests and CI: FlightAware bills every call. Use the fake provider, or point AEROAPI_BASE_URL at a stub.';
  }
  if (env.NODE_ENV !== 'production' && env.AEROAPI_ALLOW_LOCAL !== '1') {
    return 'FLIGHT_PROVIDER=aeroapi outside production needs AEROAPI_ALLOW_LOCAL=1: the spend caps are counted from this database, and a new one forgets what has been spent. Test with the fake provider, or against the deployed backend.';
  }
  return undefined;
}
