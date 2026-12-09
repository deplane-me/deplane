import { and, count, eq, inArray } from 'drizzle-orm';

import type { Db } from '../core/database/index.js';
import { type DataSource, LIVE } from '../data-source.js';
import { savedFlights } from '../flights/saved-flights.table.js';
import { owned } from './sourced.js';

// A user's saves as theirs or a friend's (saved_flights.for_friend,
// docs/api.md "Tracked for a friend"), through the user's own builder; and
// how many Live flights each user has saved, a count for the owner's People.

/** How a save is marked: the user's own, or tracked for a friend and whose. */
export interface ForFriend {
  forFriend: boolean;
  friendName: string | null;
}

/** Marks a user's saved flight; false when they haven't saved it. The name is kept only for a friend's, trimmed to 60. */
export async function markForFriend(
  db: Db,
  dataSource: DataSource,
  userId: string,
  legId: string,
  mark: ForFriend,
): Promise<boolean> {
  const name = mark.friendName?.trim().slice(0, 60).trim() ?? '';
  const rows = await owned(db, dataSource, userId)
    .update(savedFlights)
    .set({ forFriend: mark.forFriend, friendName: mark.forFriend && name !== '' ? name : null })
    .where(eq(savedFlights.legId, legId))
    .returning({ legId: savedFlights.legId });
  return rows.length > 0;
}

/** Which of these legs the user tracks for a friend, and whose each is (null when they didn't say). */
export async function forFriendLegs(
  db: Db,
  dataSource: DataSource,
  userId: string,
  among: readonly string[],
): Promise<Map<string, string | null>> {
  if (among.length === 0) {
    return new Map();
  }
  const rows = await owned(db, dataSource, userId)
    .select({ legId: savedFlights.legId, friendName: savedFlights.friendName })
    .from(savedFlights)
    .where(and(inArray(savedFlights.legId, [...among]), eq(savedFlights.forFriend, true)));
  return new Map(rows.map((row) => [row.legId, row.friendName]));
}

/** How many Live flights each user has saved (across users: the owner's People counts, never which). */
export async function liveSavedCounts(db: Pick<Db, 'select'>): Promise<Map<string, number>> {
  const rows = await db
    .select({ userId: savedFlights.userId, n: count() })
    .from(savedFlights)
    .where(eq(savedFlights.dataSource, LIVE))
    .groupBy(savedFlights.userId);
  return new Map(rows.map((row) => [row.userId, row.n]));
}
