import type { ConfigService } from '@nestjs/config';

import type { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import type { PairingAddress } from '../pairing/address.service.js';
import type { Providers } from '../providers/provider.js';
import { API_VERSION, apiVersionInfo, OLDEST_API_VERSION } from './api-version.js';
import { ServerId } from './server-id.service.js';
import { ServerInfoService } from './server-info.service.js';

const ID = '0b7d4c1e-2f3a-4b5c-8d6e-7f8a9b0c1d2e';

/**
 * The service over an environment, a database that has its id, Iroh's
 * ticket, and live's provider now (with FLIGHT_PROVIDER=auto, AeroAPI only
 * while there's a key: factories.spec.ts).
 */
function service(env: Partial<Env>, ticket: string | null = null, live = 'fake') {
  const config = {
    get: (key: keyof Env) =>
      ({ IMAGE: 'unknown', PLATFORM: 'other', ROUTE_LABEL: 'Local network', ...env })[key],
  };
  const chain = {
    insert: () => ({ values: () => ({ onConflictDoNothing: () => Promise.resolve() }) }),
    select: () => ({ from: () => ({ where: () => Promise.resolve([{ serverId: ID }]) }) }),
  };
  return new ServerInfoService(
    // Only what the service calls, standing in for the real ones.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    new ServerId({ db: chain } as unknown as Database),
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    config as unknown as ConfigService<Env, true>,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    { ticket: () => Promise.resolve(ticket) } as unknown as PairingAddress,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    { for: () => ({ name: live }) } as unknown as Providers,
  );
}

describe('ServerInfoService', () => {
  it('offers live only while live’s provider is FlightAware', async () => {
    expect((await service({}).describe()).dataSources).toEqual(['PREVIEW', 'MOCK']);
    expect((await service({}, null, 'aeroapi').describe()).dataSources).toEqual([
      'LIVE',
      'PREVIEW',
      'MOCK',
    ]);
  });

  it('offers the preview only on a Preview Server, even with FlightAware and its key', async () => {
    expect(
      (await service({ PREVIEW_ONLY: 'on', AEROAPI_KEY: 'k' }, null, 'aeroapi').describe())
        .dataSources,
    ).toEqual(['PREVIEW']);
  });

  it('adds the Iroh ticket with IROH on, and names the build, API version and platform', async () => {
    const described = await service(
      { FLIGHT_PROVIDER: 'fake', IMAGE: '31-689a4f3', PLATFORM: 'macos', SERVER_NAME: 'Studio' },
      'endpointabc',
    ).describe();
    expect(described).toEqual({
      id: ID,
      name: 'Studio',
      platform: 'macos',
      build: '31-689a4f3',
      version: '31-689a4f3',
      apiVersion: API_VERSION,
      oldestApiVersion: OLDEST_API_VERSION,
      release: apiVersionInfo().release,
      dataSources: ['PREVIEW', 'MOCK'],
      routes: [{ kind: 'IROH', address: 'endpointabc', label: 'Pairing' }],
    });
  });
});
