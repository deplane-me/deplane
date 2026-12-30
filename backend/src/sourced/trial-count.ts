import { and, count, eq, gte, isNotNull, sql, sum } from 'drizzle-orm';

import type { DataSource } from '../data-source.js';
import { flightLegs, tracking } from '../flights/flights.table.js';
import { monthOf, monthStart } from '../providers/usage/budget.js';
import { providerCalls } from '../providers/usage/provider-calls.table.js';
import type { Money } from '../trial/rules.js';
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
 * The money at `now`: what the data source's calls cost this month, and each
 * tracked flight that isn't finished (it has a next poll), whoever follows
 * it: when it leaves, and what following it has cost so far.
 */
export async function moneyAt(db: Executor, dataSource: DataSource, now: Date): Promise<Money> {
  const mine = sourced(db, dataSource);
  const [month] = await mine
    .select({ spent: sum(providerCalls.costUsd).mapWith(Number) })
    .from(providerCalls)
    .where(gte(providerCalls.calledAt, monthStart(now)));
  const followed = await mine
    .select({
      departs: flightLegs.localDepartureDate,
      spentUsd: sql`coalesce(sum(${providerCalls.costUsd}), 0)`.mapWith(Number),
    })
    .from(tracking)
    .innerJoin(flightLegs, eq(flightLegs.id, tracking.legId))
    .leftJoin(
      providerCalls,
      and(eq(providerCalls.legId, tracking.legId), eq(providerCalls.purpose, 'track')),
    )
    .where(isNotNull(tracking.nextPollAt))
    .groupBy(flightLegs.id);
  return { month: monthOf(now), spentUsd: month?.spent ?? 0, followed };
}

/** Whether anyone has a leg tracked, and what following it has cost, ever. */
export async function followingOf(
  db: Executor,
  dataSource: DataSource,
  legId: string,
): Promise<{ tracked: boolean; spentUsd: number }> {
  const mine = sourced(db, dataSource);
  const rows = await mine
    .select({ legId: tracking.legId })
    .from(tracking)
    .where(eq(tracking.legId, legId));
  const [calls] = await mine
    .select({ spent: sum(providerCalls.costUsd).mapWith(Number) })
    .from(providerCalls)
    .where(and(eq(providerCalls.legId, legId), eq(providerCalls.purpose, 'track')));
  return { tracked: rows.length > 0, spentUsd: calls?.spent ?? 0 };
}
