import { and, count, eq, gte, isNotNull, sql, sum } from 'drizzle-orm';

import type { DataSource } from '../data-source.js';
import { tracking } from '../flights/flights.table.js';
import { providerCalls } from '../providers/usage/provider-calls.table.js';
import { trialFlights } from '../trial/trial-flights.table.js';
import { type Executor, owned, sourced } from './sourced.js';

// What a trial's limits are read from (trial/allowance.service.ts): the
// flights it has added, and the month's money, spent and spoken for.

/** How many different flights a trial has added, ever. */
export async function trialFlightsUsed(
  db: Executor,
  dataSource: DataSource,
  userId: string,
): Promise<number> {
  const [row] = await owned(db, dataSource, userId).select({ n: count() }).from(trialFlights);
  return row?.n ?? 0;
}

/** Whether a flight is one of those a trial has added already. */
export async function trialHasFlight(
  db: Executor,
  dataSource: DataSource,
  userId: string,
  flightId: string,
): Promise<boolean> {
  const rows = await owned(db, dataSource, userId)
    .select({ flightId: trialFlights.flightId })
    .from(trialFlights)
    .where(eq(trialFlights.flightId, flightId));
  return rows.length > 0;
}

/** Counts a flight as one of a trial's, for good. */
export async function countTrialFlight(
  db: Executor,
  dataSource: DataSource,
  userId: string,
  flight: { flightId: string; addedAt: Date },
): Promise<void> {
  await owned(db, dataSource, userId).insert(trialFlights).values(flight).onConflictDoNothing();
}

/**
 * What the data source's calls cost since `since`, and what following each
 * tracked flight that isn't finished (it has a next poll) has cost so far,
 * whoever follows it: a flight without calls yet is a 0.
 */
export async function followingSpend(
  db: Executor,
  dataSource: DataSource,
  since: Date,
): Promise<{ spentUsd: number; followedUsd: number[] }> {
  const mine = sourced(db, dataSource);
  const [month] = await mine
    .select({ spent: sum(providerCalls.costUsd).mapWith(Number) })
    .from(providerCalls)
    .where(gte(providerCalls.calledAt, since));
  const legs = await mine
    .select({
      legId: tracking.legId,
      spent: sql`coalesce(sum(${providerCalls.costUsd}), 0)`.mapWith(Number),
    })
    .from(tracking)
    .leftJoin(
      providerCalls,
      and(eq(providerCalls.legId, tracking.legId), eq(providerCalls.purpose, 'track')),
    )
    .where(isNotNull(tracking.nextPollAt))
    .groupBy(tracking.legId);
  return { spentUsd: month?.spent ?? 0, followedUsd: legs.map((leg) => leg.spent) };
}
