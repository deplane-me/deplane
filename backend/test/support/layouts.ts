import { airportLayouts } from '../../src/airport-layouts/airport-layouts.table.js';
import type { Layout } from '../../src/airport-layouts/layout.js';
import { normalizeLayout } from '../../src/airport-layouts/normalize.js';
import { Database } from '../../src/core/database/index.js';
import type { TestApp } from './app.js';
import { OVERPASS_FIXTURE } from './overpass-fixture.js';

// The airport layouts' e2e tests' helpers: the made-up layout as a fetch
// would store it, and the table as it is.

export type { Fetcher } from '../../src/airport-layouts/overpass.js';

/** The made-up layout (overpass-fixture.ts), normalized. */
const FIXTURE = normalizeLayout(OVERPASS_FIXTURE);

/** Stores a layout for an airport, as a fetch would (usable unless a why is given). */
export const storeLayout = (
  t: TestApp,
  icao = 'KJFK',
  layout: Layout = FIXTURE.layout,
  why: string | null = null,
) =>
  t.app
    .get(Database)
    .db.insert(airportLayouts)
    .values({
      icao,
      layout,
      dataAsOf: FIXTURE.dataAsOf,
      fetchedAt: t.clock.now(),
      usable: why === null,
      why,
    });

/** Every stored layout's row. */
export const storedLayouts = (t: TestApp) => t.app.get(Database).db.select().from(airportLayouts);
