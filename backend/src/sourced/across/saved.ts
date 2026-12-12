import { and, eq, inArray } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import type { DataSource } from '../../data-source.js';
import { followedFlights } from '../../flights/followed-flights.table.js';
import { savedFlights } from '../../flights/saved-flights.table.js';
import { users } from '../../users/users.table.js';

// Saved and followed flights across users, in one data source: a leg is
// shared, so whether anyone has it (saved or followed) decides whether it's
// tracked and polled (flights/tracking.service.ts), and who has it decides
// whose devices its pushes go to (push/). Each answers who, never what else
// they have.

type Reader = Pick<Db, 'select' | 'selectDistinct'>;

/** Who has each of these legs saved as their own, in the data source: a row per user and leg. */
export function saversOf(
  db: Reader,
  dataSource: DataSource,
  legIds: readonly string[],
): Promise<
  {
    legId: string;
    userId: string;
    forFriend: boolean;
    friendName: string | null;
  }[]
> {
  if (legIds.length === 0) {
    return Promise.resolve([]);
  }
  return db
    .select({
      legId: savedFlights.legId,
      userId: savedFlights.userId,
      forFriend: savedFlights.forFriend,
      friendName: savedFlights.friendName,
    })
    .from(savedFlights)
    .where(and(eq(savedFlights.dataSource, dataSource), inArray(savedFlights.legId, [...legIds])));
}

/** A leg's watcher: a user who saved it, or follows it (with whose it is). */
export interface Watcher {
  legId: string;
  userId: string;
  /** For a follower: who shared it with them (id and name); null for their own save. */
  sharedBy: { id: string; name: string } | null;
  /** A save they track for a friend (saved_flights.for_friend): a friend's flight's pushes, not their own travel's. */
  forFriend: boolean;
}

/**
 * Who has each of these legs, saved or followed: a row per user and leg, a
 * user who has both once, as its saver (their own save comes first).
 */
export async function watchersOf(
  db: Reader,
  dataSource: DataSource,
  legIds: readonly string[],
): Promise<Watcher[]> {
  if (legIds.length === 0) {
    return [];
  }
  const saved = await saversOf(db, dataSource, legIds);
  const followed = await db
    .select({
      legId: followedFlights.legId,
      userId: followedFlights.userId,
      sharedById: followedFlights.sharedBy,
      sharedByName: users.name,
    })
    .from(followedFlights)
    .innerJoin(users, eq(users.id, followedFlights.sharedBy))
    .where(
      and(eq(followedFlights.dataSource, dataSource), inArray(followedFlights.legId, [...legIds])),
    );
  const own = new Set(saved.map((row) => `${row.legId} ${row.userId}`));
  return [
    ...saved.map((row) => ({ ...row, sharedBy: null })),
    ...followed
      .filter((row) => !own.has(`${row.legId} ${row.userId}`))
      .map((row) => ({
        legId: row.legId,
        userId: row.userId,
        sharedBy: { id: row.sharedById, name: row.sharedByName },
        forFriend: false,
      })),
  ];
}

/** The legs anyone has saved in the data source (the owner's setup panel counts them). */
export async function savedLegs(db: Reader, dataSource: DataSource): Promise<string[]> {
  const rows = await db
    .selectDistinct({ legId: savedFlights.legId })
    .from(savedFlights)
    .where(eq(savedFlights.dataSource, dataSource));
  return rows.map((row) => row.legId);
}

/** Whether anyone has the leg, saved or followed: tracking stops only when no one has. */
export async function watchedByAnyone(
  db: Reader,
  dataSource: DataSource,
  legId: string,
): Promise<boolean> {
  return (await watchersOf(db, dataSource, [legId])).length > 0;
}

/** Everything a user has, saved and followed, in every data source: what removing them takes off. */
export async function legsOfUser(
  db: Reader,
  userId: string,
): Promise<{ dataSource: DataSource; legId: string; followed: boolean }[]> {
  const saved = await db
    .select({ dataSource: savedFlights.dataSource, legId: savedFlights.legId })
    .from(savedFlights)
    .where(eq(savedFlights.userId, userId));
  const followed = await db
    .select({
      dataSource: followedFlights.dataSource,
      legId: followedFlights.legId,
    })
    .from(followedFlights)
    .where(eq(followedFlights.userId, userId));
  return [
    ...saved.map((row) => ({ ...row, followed: false })),
    ...followed.map((row) => ({ ...row, followed: true })),
  ];
}

/** The follows a share made (its revoke takes them off), in whichever data source. */
export function followsOfShare(
  db: Reader,
  inviteId: string,
): Promise<{ dataSource: DataSource; legId: string; userId: string }[]> {
  return db
    .select({
      dataSource: followedFlights.dataSource,
      legId: followedFlights.legId,
      userId: followedFlights.userId,
    })
    .from(followedFlights)
    .where(eq(followedFlights.inviteId, inviteId));
}
