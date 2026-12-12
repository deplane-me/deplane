import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { airports } from '../reference/reference.table.js';
import type { Layout } from './layout.js';

/**
 * Each airport's layout from OpenStreetMap (airport-layouts/): server-wide
 * reference data, like `airports`, so no data source. OpenStreetMap's data
 * only, reshaped by normalize.ts; a flight's gate (FlightAware's) is joined
 * to it when answering, never stored here, so it needs no retention step.
 */
export const airportLayouts = pgTable('airport_layouts', {
  icao: text()
    .primaryKey()
    .references(() => airports.icao),
  /** The normalized layout (layout.ts's Layout). */
  layout: jsonb().$type<Layout>().notNull(),
  /** The newest OpenStreetMap edit among its features, from Overpass's `out meta`; null when none said. */
  dataAsOf: timestamp({ withTimezone: true }),
  fetchedAt: timestamp({ withTimezone: true }).notNull(),
});
