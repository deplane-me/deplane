import { z } from 'zod';

import { EnvSchema } from '../../env.js';
import { AeroApiClient } from './client.js';
import { isFlightAware, realProviderRefusal, underTest } from './guard.js';

const REAL = 'https://aeroapi.flightaware.com/aeroapi';
const STUB = 'http://127.0.0.1:4010/aeroapi';

describe('keeping the real AeroAPI out of tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('knows FlightAware’s host from a stub’s', () => {
    expect(isFlightAware(REAL)).toBe(true);
    expect(isFlightAware('https://FlightAware.com/x')).toBe(true);
    expect(isFlightAware(STUB)).toBe(false);
    expect(isFlightAware('https://aeroapi.test/aeroapi')).toBe(false);
    expect(isFlightAware('https://flightaware.com.example.org')).toBe(false);
    expect(isFlightAware('not a url')).toBe(false);
  });

  it('knows a test run or CI', () => {
    expect(underTest()).toBe(true);
    expect(underTest({ VITEST: 'true' })).toBe(true);
    expect(underTest({ NODE_ENV: 'test' })).toBe(true);
    expect(underTest({ CI: 'true' })).toBe(true);
    expect(underTest({ CI: 'false', NODE_ENV: 'development' })).toBe(false);
    expect(underTest({})).toBe(false);
  });

  it('won’t start on FlightAware under the test runner, whatever else is set', () => {
    const issues = EnvSchema.safeParse({
      FLIGHT_PROVIDER: 'aeroapi',
      AEROAPI_KEY: 'test-key-not-real',
      AEROAPI_ALLOW_LOCAL: '1',
      NODE_ENV: 'production',
    }).error?.issues;
    expect(issues?.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      [
        'FLIGHT_PROVIDER',
        'FLIGHT_PROVIDER=aeroapi is refused under tests and CI: FlightAware bills every call. Use the fake provider, or point AEROAPI_BASE_URL at a stub.',
      ],
    ]);
  });

  it('starts on a stub of AeroAPI, as the e2e tests run it', () => {
    expect(
      EnvSchema.parse({ FLIGHT_PROVIDER: 'aeroapi', AEROAPI_KEY: 'k', AEROAPI_BASE_URL: STUB })
        .AEROAPI_BASE_URL,
    ).toBe(STUB);
  });

  it('needs AEROAPI_ALLOW_LOCAL=1 for FlightAware outside production', () => {
    const local = {
      FLIGHT_PROVIDER: 'aeroapi',
      AEROAPI_BASE_URL: REAL,
      NODE_ENV: 'development',
    } as const;
    expect(realProviderRefusal(local, false)).toMatch(
      /^FLIGHT_PROVIDER=aeroapi outside production needs AEROAPI_ALLOW_LOCAL=1: .*a new one forgets what has been spent/u,
    );
    expect(realProviderRefusal({ ...local, AEROAPI_ALLOW_LOCAL: '0' }, false)).toBeDefined();
    expect(realProviderRefusal({ ...local, AEROAPI_ALLOW_LOCAL: '1' }, false)).toBeUndefined();
    expect(realProviderRefusal({ ...local, NODE_ENV: 'production' }, false)).toBeUndefined();
    expect(realProviderRefusal({ ...local, FLIGHT_PROVIDER: 'fake' }, true)).toBeUndefined();
    expect(realProviderRefusal({ ...local, AEROAPI_BASE_URL: STUB }, true)).toBeUndefined();
  });

  it('has the client refuse to send to FlightAware from a test, before the ledger', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const call = vi.fn<() => Promise<never>>();
    const client = new AeroApiClient(REAL, 'test-key-not-real', { call });
    await expect(
      client.get({
        endpoint: '/flights/{ident}',
        path: '/flights/UAL60',
        schema: z.object({}),
        context: { purpose: 'search' },
      }),
    ).rejects.toThrow('Refusing to call FlightAware from a test or CI: every call is billed.');
    expect(call).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
