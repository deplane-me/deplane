import { pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from '../users/users.table.js';

/**
 * Every different flight a trial has ever added (src/trial/), one row each:
 * how many of its TRIAL_FLIGHTS are used. Written with the save, in its
 * transaction, and never deleted: taking a flight off, or the daily clean-up
 * of legs nobody has saved, leaves the row. So it holds the flight's id
 * (flights/flight-id.ts), not a reference to the leg, which would go with it.
 * Owned, like saved_flights: read and written only through the gate's `owned`.
 */
export const trialFlights = pgTable(
  'trial_flights',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** The flight's own id, whichever codeshare it was added by. */
    flightId: text().notNull(),
    /** Which data source the flight is in (src/data-source.ts). */
    dataSource: text().notNull(),
    addedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.dataSource, table.flightId] })],
);
