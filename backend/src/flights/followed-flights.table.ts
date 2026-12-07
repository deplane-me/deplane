import { index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { invites } from '../invites/invites.table.js';
import { users } from '../users/users.table.js';
import { sameSourceLeg } from './flights.table.js';

/**
 * The flights each user follows (docs/DESIGN.md, "Friends' flights"): a
 * friend's flight shared with them (invites/, kind `share`), kept apart from
 * their own saved flights: never in myFlights or its past, only in
 * friendsFlights. A follow is a reason to track the leg, as a save is, so
 * one poll serves its savers and followers alike, and its pushes go to
 * them all, a follower's marked as a friend's. Owned, like saved_flights:
 * read and written only through the gate's `owned` builder, or its named
 * functions across users.
 */
export const followedFlights = pgTable(
  'followed_flights',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id),
    legId: uuid().notNull(),
    /** Which data source the row is in (src/data-source.ts), the leg's. */
    dataSource: text().notNull(),
    /** Whose flight it is: who shared it. */
    sharedBy: uuid()
      .notNull()
      .references(() => users.id),
    /** The share it came from; its revoke takes the follow with it. */
    inviteId: uuid().references(() => invites.id, { onDelete: 'set null' }),
    followedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.legId] }),
    index().on(table.legId),
    index().on(table.inviteId),
    sameSourceLeg(table),
  ],
);
