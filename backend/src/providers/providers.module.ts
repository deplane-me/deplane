import { Module } from '@nestjs/common';

import { MOCK_WORLD } from '../aeroapi-mock/mock-world.js';
import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { SETTINGS_PROVIDERS } from './settings/providers.js';
import { Ledger } from './usage/ledger.js';
import { SpendService } from './usage/spend.service.js';
import { UsageService } from './usage/usage.service.js';

/**
 * Each data source's flight data provider (PROVIDERS: live's is FLIGHT_PROVIDER's (auto: whichever there's a key for),
 * mock's the AeroAPI mock, wired in mock-world.ts), the ledger every call
 * goes through, and the budget with Settings' key and caps over it.
 */
@Module({
  imports: [DatabaseModule, MOCK_WORLD.module],
  providers: [
    Clock,
    Ledger,
    UsageService,
    SpendService,
    ...SETTINGS_PROVIDERS,
    MOCK_WORLD.providers,
  ],
  // The ledger for the key test's call (aeroapi/key-test.module.ts), and
  // ServerSettings for it and Settings' resolver.
  // MOCK_WORLD.providers.provide is PROVIDERS.
  exports: [
    Clock,
    UsageService,
    SpendService,
    MOCK_WORLD.providers.provide,
    Ledger,
    ...SETTINGS_PROVIDERS,
  ],
})
export class ProvidersModule {}
