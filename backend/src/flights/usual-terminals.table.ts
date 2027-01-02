import { integer, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { sameSourceLeg } from './flights.table.js';

/**
 * A saved leg's one look for the terminals and runways its number usually uses
 * (flights/usual-terminal.service.ts): the row is the record that it was
 * decided, so a leg is looked for at most once. The terminals and runways
 * come from FlightAware's answers (in the live data source): the retention
 * job clears them 25 days after `received_at`, or once the flight is done
 * (retention/flight-steps.ts, docs/flightaware-data.md).
 */
export const usualTerminals = pgTable(
  'usual_terminals',
  {
    legId: uuid().notNull(),
    /** Which data source the row is in (src/data-source.ts). No default. */
    dataSource: text().notNull(),
    /** looking (its job is queued or retrying), found, none (no clear usual one), or skipped (not worth a look). */
    status: text().notNull(),
    /** Why it looked, or why not, as the audit trail has it. */
    why: text().notNull(),
    decidedAt: timestamp({ withTimezone: true }).notNull(),
    /** The usual departure terminal, as the provider names terminals: 4, I, B. */
    departure: text(),
    arrival: text(),
    /** The runway it usually takes off from, as the provider names runways: 4L, 26R. */
    departureRunway: text(),
    arrivalRunway: text(),
    /** How many legs the look found. */
    legs: integer(),
    /** When the provider's answer came: what the retention job counts from. */
    receivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.legId, table.dataSource] }), sameSourceLeg(table)],
);
