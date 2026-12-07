import { Module } from '@nestjs/common';

import { AeroApiMockModule } from '../aeroapi-mock/aeroapi-mock.module.js';
import { MockJourneys } from '../aeroapi-mock/journeys.service.js';
import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { FlightsModule } from '../flights/flights.module.js';
import { SandboxCleanup } from './cleanup.service.js';
import { SandboxControls } from './controls.service.js';

/**
 * The mock's controls that save flights (the mock data source's journeys,
 * and a sandbox's controls: the API's) and the idle sandboxes' cleanup (the
 * jobs'): what needs both the flights and the AeroAPI mock's clock.
 */
@Module({
  imports: [DatabaseModule, FlightsModule, AeroApiMockModule],
  providers: [Clock, MockJourneys, SandboxControls, SandboxCleanup],
  exports: [MockJourneys, SandboxControls, SandboxCleanup],
})
export class SandboxesModule {}
