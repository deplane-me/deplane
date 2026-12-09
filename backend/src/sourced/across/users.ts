import { and, eq, ne } from 'drizzle-orm';

import { followedFlights } from '../../flights/followed-flights.table.js';
import { previewSeeds } from '../../flights/preview-seeds.table.js';
import { savedFlights } from '../../flights/saved-flights.table.js';
import type { Executor } from '../sourced.js';

// One user folded into another (`cli users make-owner --merge`,
// users/admin.service.ts): their saved and followed flights and their
// preview seeds, in every data source at once, because who's who is the
// server's, not a data source's.

/** How many of one kind of row moved, and how many the other user had already. */
interface Moved {
  moved: number;
  skipped: number;
}

/** What a fold moved, and what it left because the other user had it already. */
export interface Fold {
  saved: Moved;
  followed: Moved;
  seeds: Moved;
  /** Others' follows of the folded user's shares, now shared by the user it went into. */
  sharesRepointed: number;
}

const key = (dataSource: string, legId: string) => `${dataSource} ${legId}`;

const moved = (all: number, inserted: number): Moved => ({
  moved: inserted,
  skipped: all - inserted,
});

/** Each saved flight `into` hasn't saved moves as it was (when, for a friend, seeded); `from`'s go. */
async function foldSaved(tx: Executor, from: string, into: string): Promise<Moved> {
  const rows = await tx.select().from(savedFlights).where(eq(savedFlights.userId, from));
  const inserted =
    rows.length === 0
      ? []
      : await tx
          .insert(savedFlights)
          .values(rows.map((row) => ({ ...row, userId: into })))
          .onConflictDoNothing()
          .returning({ legId: savedFlights.legId });
  await tx.delete(savedFlights).where(eq(savedFlights.userId, from));
  return moved(rows.length, inserted.length);
}

/**
 * Each follow `into` doesn't have moves, with whoever shared it, unless it's
 * `into`'s own flight or one `into` has saved; `from`'s go. Others' follows
 * of `from`'s shares are `into`'s shares now, since the flights are.
 */
async function foldFollows(
  tx: Executor,
  from: string,
  into: string,
): Promise<Moved & { repointed: number }> {
  const intoSaved = new Set(
    (
      await tx
        .select({ dataSource: savedFlights.dataSource, legId: savedFlights.legId })
        .from(savedFlights)
        .where(eq(savedFlights.userId, into))
    ).map((row) => key(row.dataSource, row.legId)),
  );
  const rows = await tx.select().from(followedFlights).where(eq(followedFlights.userId, from));
  const wanted = rows.filter(
    (row) => row.sharedBy !== into && !intoSaved.has(key(row.dataSource, row.legId)),
  );
  const inserted =
    wanted.length === 0
      ? []
      : await tx
          .insert(followedFlights)
          .values(wanted.map((row) => ({ ...row, userId: into })))
          .onConflictDoNothing()
          .returning({ legId: followedFlights.legId });
  await tx.delete(followedFlights).where(eq(followedFlights.userId, from));
  const repointed = await tx
    .update(followedFlights)
    .set({ sharedBy: into })
    .where(and(eq(followedFlights.sharedBy, from), ne(followedFlights.userId, into)))
    .returning({ legId: followedFlights.legId });
  return { ...moved(rows.length, inserted.length), repointed: repointed.length };
}

/** Each preview seed day `into` doesn't have moves; `from`'s go. */
async function foldSeeds(tx: Executor, from: string, into: string): Promise<Moved> {
  const rows = await tx.select().from(previewSeeds).where(eq(previewSeeds.userId, from));
  const inserted =
    rows.length === 0
      ? []
      : await tx
          .insert(previewSeeds)
          .values(rows.map((row) => ({ ...row, userId: into })))
          .onConflictDoNothing()
          .returning({ day: previewSeeds.day });
  await tx.delete(previewSeeds).where(eq(previewSeeds.userId, from));
  return moved(rows.length, inserted.length);
}

/** Folds `from`'s flights into `into`'s, in the transaction: saved, then followed, then preview seeds. */
export async function foldUserFlights(tx: Executor, from: string, into: string): Promise<Fold> {
  const saved = await foldSaved(tx, from, into);
  const { repointed, ...followed } = await foldFollows(tx, from, into);
  const seeds = await foldSeeds(tx, from, into);
  return { saved, followed, seeds, sharesRepointed: repointed };
}
