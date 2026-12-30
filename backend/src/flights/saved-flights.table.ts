import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from '../users/users.table.js';
import { sameSourceLeg } from './flights.table.js';

/**
 * The flights each user saved (docs/DESIGN.md, "Users"): a row per user and
 * leg. The leg and everything known about it (flights.table.ts) are shared,
 * so one poll serves every user who saved it; it's tracked while any row for
 * it is left. Read and written only with the user, through the gate's
 * `owned` builder (src/sourced/), or one of its named functions across users.
 */
export const savedFlights = pgTable(
  'saved_flights',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id),
    legId: uuid().notNull(),
    /** Which data source the row is in (src/data-source.ts), the leg's. */
    dataSource: text().notNull(),
    savedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /**
     * The preview day (flights/preview-seed.service.ts) that saved it, for a
     * flight the user's preview seed put there; null for one the user saved.
     * The next day's seed takes the old seeded ones off, never the user's.
     */
    seededOn: date({ mode: 'string' }),
    /**
     * Tracked for a friend, not the user's own travel (setFlightForFriend):
     * the app lists it with friends'
     * flights, and its pushes are a friend's flight's (no Live Activity of
     * its own, alerts only for taking off, landing and the big changes).
     */
    forFriend: boolean().notNull().default(false),
    /** Whose flight it is, as the user calls them ("Mum"); only for one tracked for a friend. */
    friendName: text(),
    /**
     * When to leave for the airport (setLeaveBy, docs/api.md "Leave by"), as
     * the phone worked it out: all four set together, or all null with no
     * plan. Only numbers: never where the user is, or starts from. On the
     * save's own row, so taking the flight off takes the plan with it.
     */
    leaveMinutesBefore: integer(),
    /** The travel part of leaveMinutesBefore. */
    leaveTravelMinutes: integer(),
    /** driving or transit (sourced/leave-by.ts). */
    leaveTravelMode: text(),
    /** When the phone worked the travel time out. */
    leaveCheckedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.legId] }),
    index().on(table.legId),
    index().on(table.dataSource),
    sameSourceLeg(table),
  ],
);
