import type { ConfigService } from '@nestjs/config';

import { PREVIEW, isPreview, LIVE, MOCK, type DataSource } from '../data-source.js';
import type { Env } from '../env.js';
import { AeroApiProvider } from './aeroapi/aeroapi.provider.js';
import { AeroApiClient, type Transport } from './aeroapi/client.js';
import { FakeProvider } from './fake/fake.provider.js';
import { liveProvider, providerChoiceOf } from './live-provider.js';
import type { FlightProvider, Providers } from './provider.js';
import { switchedOffFor } from './switched-off.js';
import type { Ledger } from './usage/ledger.js';

/**
 * Each data source's provider. Live: the one FLIGHT_PROVIDER names, AeroAPI with
 * its key or the fake, or with auto whichever there's a key for, calling
 * through live's ledger. Preview: always a fake of
 * its own, calling through the preview's (free) ledger, whatever FLIGHT_PROVIDER
 * says, so nothing in a preview data source can reach AeroAPI: its provider has no
 * client to reach it with. `keyOf`: live's key at each call, Settings'
 * (settings/settings.service.ts) else AEROAPI_KEY.
 */
export function providersFrom(
  config: ConfigService<Env, true>,
  ledger: Pick<Ledger, 'for'>,
  clock: { at: (dataSource: DataSource) => Date },
  mock?: Transport,
  keyOf: () => string | undefined = () => config.get('AEROAPI_KEY', { infer: true }),
): Providers {
  // Each provider's flights move with its own data source's time.
  const nowIn = (dataSource: DataSource) => () => clock.at(dataSource);
  const now = nowIn(LIVE);
  // A Preview Server (preview/preview.ts): no AeroAPI at all, whatever
  // FLIGHT_PROVIDER and AEROAPI_KEY say, and no mock data source.
  const off = switchedOffFor(config);
  const live = off ?? liveProvider(providerChoiceOf(config), ledger.for(LIVE), now, keyOf);
  const previews = new Map<DataSource, FlightProvider>([
    [PREVIEW, new FakeProvider(ledger.for(PREVIEW), nowIn(PREVIEW))],
  ]);
  // The mock data source: AeroAPI's adapter against the AeroAPI mock in this
  // process (src/aeroapi-mock/), priced and capped as live is, on its own calls.
  const mocked =
    mock === undefined || off !== undefined
      ? undefined
      : new AeroApiProvider(
          new AeroApiClient('http://aeroapi-mock.invalid/aeroapi', 'mock', ledger.for(MOCK), mock),
          nowIn(MOCK),
        );
  return {
    for: (dataSource) => {
      if (dataSource === MOCK && mocked !== undefined) {
        return mocked;
      }
      if (!isPreview(dataSource)) {
        return live;
      }
      let preview = previews.get(dataSource);
      if (preview === undefined) {
        preview = new FakeProvider(ledger.for(dataSource), nowIn(dataSource));
        previews.set(dataSource, preview);
      }
      return preview;
    },
  };
}
