import type { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Env } from '../env.js';
import { providersFrom } from '../providers/factories.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { ServerSettings } from '../providers/settings/settings.service.js';
import { Ledger } from '../providers/usage/ledger.js';
import { AeroApiMockModule } from './aeroapi-mock.module.js';
import { MockService } from './mock.service.js';

/**
 * The mock data source's wiring, for ProvidersModule: the AeroAPI mock's module to
 * import, and PROVIDERS as providersFrom makes it, with the mock data source's
 * AeroAPI answered by this process's mock (its transport).
 */
export const MOCK_WORLD = {
  module: AeroApiMockModule,
  providers: {
    provide: PROVIDERS,
    inject: [ConfigService, Ledger, Clock, MockService, ServerSettings],
    useFactory: (
      config: ConfigService<Env, true>,
      ledger: Ledger,
      clock: Clock,
      mock: MockService,
      settings: ServerSettings,
    ): Providers =>
      providersFrom(config, ledger, clock, mock.transport, () => settings.aeroApiKey()),
  } satisfies FactoryProvider<Providers>,
};
