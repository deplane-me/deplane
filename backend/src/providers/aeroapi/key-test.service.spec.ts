import { ConfigService } from '@nestjs/config';

import { Clock } from '../../clock.js';
import type { Env } from '../../env.js';
import { keyToTest } from '../settings/settings.js';
import type { ServerSettings } from '../settings/settings.service.js';
import type { Ledger } from '../usage/ledger.js';
import { KeyTestService } from './key-test.service.js';

// The key test's refusals before anything is sent. (The calls themselves:
// test/key-test.e2e-spec.ts, against the stub.)
const FLIGHTAWARE = 'https://aeroapi.flightaware.com/aeroapi';

function service(env: Partial<Env>) {
  const ledger = {
    for: () => ({
      call: () => {
        throw new Error('no call expected');
      },
    }),
  };
  // Only `for` is used.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const asLedger = ledger as unknown as Ledger;
  // The key in use: Settings' would be over AEROAPI_KEY; here, AEROAPI_KEY.
  const settings = {
    keyToTest: (given: string | null) => keyToTest(given, env.AEROAPI_KEY),
    keyTested: () => Promise.resolve(),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const asSettings = settings as unknown as ServerSettings;
  return new KeyTestService(new ConfigService<Env, true>(env), asLedger, new Clock(), asSettings);
}

describe('the key test', () => {
  const fetching = vi.spyOn(globalThis, 'fetch');

  afterEach(() => {
    vi.unstubAllEnvs();
    fetching.mockClear();
  });

  afterAll(() => {
    fetching.mockRestore();
  });

  it('needs a key to test', async () => {
    const keys = service({ AEROAPI_BASE_URL: 'http://127.0.0.1:1/aeroapi', NODE_ENV: 'test' });
    await expect(keys.test(null)).rejects.toMatchObject({
      code: 'BAD_INPUT',
      message: 'No FlightAware key is set. Type one in to test it.',
    });
    await expect(keys.test('x'.repeat(201))).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });

  it('never reaches FlightAware from a test', async () => {
    const keys = service({ AEROAPI_BASE_URL: FLIGHTAWARE, NODE_ENV: 'test' });
    await expect(keys.test('a-key')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      message: 'Tests never call FlightAware: point AEROAPI_BASE_URL at a stub.',
    });
    expect(fetching).not.toHaveBeenCalled();
  });

  it('reaches FlightAware outside production only with AEROAPI_ALLOW_LOCAL=1', async () => {
    // As a developer's machine: not under the test runner or CI.
    // Unset (stubEnv's undefined deletes it; unstubAllEnvs puts it back).
    // oxlint-disable-next-line unicorn/no-useless-undefined
    vi.stubEnv('VITEST', undefined);
    vi.stubEnv('CI', 'false');
    vi.stubEnv('NODE_ENV', 'development');
    const keys = service({ AEROAPI_BASE_URL: FLIGHTAWARE, NODE_ENV: 'development' });
    await expect(keys.test('a-key')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      message: 'This server calls FlightAware only in production, or with AEROAPI_ALLOW_LOCAL=1.',
    });
    expect(fetching).not.toHaveBeenCalled();
  });
});
