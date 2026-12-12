import { Test, type TestingModule } from '@nestjs/testing';

import { OVERPASS_FETCH } from '../../src/airport-layouts/airport-layouts.service.js';
import type { Fetcher } from '../../src/airport-layouts/overpass.js';
import { AppModule } from '../../src/app.module.js';
import { Clock } from '../../src/clock.js';
import { POLL_SCHEDULE, scheduleFrom } from '../../src/flights/poll-schedule.js';

// The app's module for startApp (app.ts): as production builds it, on the
// test's clock, and on a poll schedule a file asks for.

export interface StartOptions {
  /** A partial poll schedule over the shipped one, as POLL_SCHEDULE_JSON gives it. */
  schedule?: Record<string, unknown>;
  /** What the airport layouts' fetch reaches instead of Overpass (src/airport-layouts/). */
  overpass?: Fetcher;
}

/**
 * The shipped poll schedule with airports' conditions switched on (they ship
 * off: AIRPORT_CONDITIONS_ENABLED), for the tests of fetching them: as a
 * server with POLL_SCHEDULE_JSON `{"conditions":{"enabled":true}}` runs.
 */
export const CONDITIONS_ON: StartOptions = { schedule: { conditions: { enabled: true } } };

/** The app's module, compiled with `clock` and `options`' schedule. */
export function appModule(clock: Clock, options: StartOptions): Promise<TestingModule> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock)
    .useValue(clock);
  if (options.schedule !== undefined) {
    builder = builder
      .overrideProvider(POLL_SCHEDULE)
      .useValue(scheduleFrom(JSON.stringify(options.schedule)));
  }
  if (options.overpass !== undefined) {
    builder = builder.overrideProvider(OVERPASS_FETCH).useValue(options.overpass);
  }
  return builder.compile();
}
