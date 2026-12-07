import { Module } from '@nestjs/common';

import { ApiKeysModule } from '../api-keys/api-key.js';
import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { UsersModule } from '../users/users.module.js';
import { MockClockService } from './clock.service.js';
import { MockLog } from './log.js';
import { MockController } from './mock.controller.js';
import { MockService } from './mock.service.js';
import { MockStore } from './store.js';

/**
 * The AeroAPI mock (README.md beside this): the mock data source's AeroAPI, in this
 * process, its data in the aeroapi_mock schema, and its admin API at
 * /api/aeroapi-mock. ProvidersModule imports it for the mock data source's provider
 * (mock-world.ts).
 */
@Module({
  imports: [DatabaseModule, ApiKeysModule, UsersModule],
  providers: [Clock, MockStore, MockLog, MockService, MockClockService],
  controllers: [MockController],
  exports: [MockService, MockClockService],
})
export class AeroApiMockModule {}
