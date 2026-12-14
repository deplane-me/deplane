import { boolean, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { airports } from '../reference/reference.table.js';
import type { Layout } from './layout.js';

/**
 * Each airport's layout from OpenStreetMap (airport-layouts/): server-wide
 * reference data, like `airports`, so no data source. OpenStreetMap's data
 * only, reshaped by normalize.ts; a flight's gate (FlightAware's) is joined
 * to it when answering, never stored here, so it needs no retention step.
 * Served only while `usable` (verdict.ts); one that isn't is kept as
 * checked, with why, so it isn't fetched again for 30 days.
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
  /** Whether it's good enough to serve (verdict.ts). Rows from before the check were all served. */
  usable: boolean().notNull().default(true),
  /** Why it isn't, in words; null when it is. */
  why: text(),
});

/**
 * When each airport's fetch was last queued (layout-queue.service.ts): so a
 * queued one isn't queued again while it waits, and the airports a saved
 * flight brings in are counted against the day's cap.
 */
export const airportLayoutRequests = pgTable('airport_layout_requests', {
  icao: text()
    .primaryKey()
    .references(() => airports.icao, { onDelete: 'cascade' }),
  queuedAt: timestamp({ withTimezone: true }).notNull(),
  /** Whether it's in LAYOUT_AIRPORTS (always fetched, not counted against the cap). */
  listed: boolean().notNull(),
});
