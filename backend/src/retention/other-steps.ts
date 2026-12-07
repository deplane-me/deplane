import { and, eq, inArray, isNotNull, lt, ne, notInArray } from 'drizzle-orm';

import { LIVE } from '../data-source.js';
import {
  airportConditions,
  auditEvents,
  flightLegs,
  flightPositions,
  liveActivities,
  providerCalls,
  pushOutbox,
  searchCache,
  sourced,
} from '../sourced/gate.js';
import { type Counts, inBatches, type Writer } from './batch.js';
import { KINDS_WITHOUT_FLIGHT_DATA } from './rules.js';

// The retention job's steps over what hangs off the flights, in the live
// data source only: positions, airports' delays, searches, pushes, Live
// Activities, the audit trail and the ledger's messages. And the purge's
// --flights. docs/flightaware-data.md, "What is stored".

/** Positions fetched before `before` (none are fetched now: the apps work a plane's place out from its times). */
export function clearPositions(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ provider: flightPositions.provider, externalId: flightPositions.externalId })
        .from(flightPositions)
        .where(lt(flightPositions.fetchedAt, before))
        .limit(limit),
    async (rows) => {
      for (const row of rows) {
        await live
          .delete(flightPositions)
          .where(
            and(
              eq(flightPositions.provider, row.provider),
              eq(flightPositions.externalId, row.externalId),
            ),
          );
      }
    },
  );
}

/** Airports' delays fetched before `before`. */
export function clearConditions(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ icao: airportConditions.icao })
        .from(airportConditions)
        .where(lt(airportConditions.fetchedAt, before))
        .limit(limit),
    (rows) =>
      live.delete(airportConditions).where(
        inArray(
          airportConditions.icao,
          rows.map((row) => row.icao),
        ),
      ),
  );
}

/** Search answers fetched before `before` (the minute's tidy already drops them at 6 hours: this is the backstop). */
export function clearSearchCache(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ key: searchCache.key })
        .from(searchCache)
        .where(lt(searchCache.fetchedAt, before))
        .limit(limit),
    (rows) =>
      live.delete(searchCache).where(
        inArray(
          searchCache.key,
          rows.map((row) => row.key),
        ),
      ),
  );
}

/** Pushes written before `before` and done with (done ones are kept a week: this is the backstop). Their payloads told gates and times. */
export function clearOutbox(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ id: pushOutbox.id })
        .from(pushOutbox)
        .where(and(lt(pushOutbox.createdAt, before), ne(pushOutbox.status, 'pending')))
        .limit(limit),
    (rows) =>
      live.delete(pushOutbox).where(
        inArray(
          pushOutbox.id,
          rows.map((row) => row.id),
        ),
      ),
  );
}

/** The content a Live Activity was last sent (its gate, its times), for one not updated since `before`. */
export function clearActivities(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ deviceId: liveActivities.deviceId, legId: liveActivities.legId })
        .from(liveActivities)
        .where(and(lt(liveActivities.updatedAt, before), isNotNull(liveActivities.lastState)))
        .limit(limit),
    async (rows) => {
      for (const row of rows) {
        await live
          .update(liveActivities)
          .set({ lastState: null })
          .where(
            and(eq(liveActivities.deviceId, row.deviceId), eq(liveActivities.legId, row.legId)),
          );
      }
    },
  );
}

/** The trail's events that may hold flight data: every kind but rules.ts' KINDS_WITHOUT_FLIGHT_DATA. */
const withFlightData = notInArray(auditEvents.kind, [...KINDS_WITHOUT_FLIGHT_DATA]);

/** Deletes the live trail's events with flight data that `which` picks. */
function deleteEvents(db: Writer, which: ReturnType<typeof and>): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) => live.select({ id: auditEvents.id }).from(auditEvents).where(which).limit(limit),
    (rows) =>
      live.delete(auditEvents).where(
        inArray(
          auditEvents.id,
          rows.map((row) => row.id),
        ),
      ),
  );
}

/**
 * The audit trail's events from before `before` that may hold FlightAware's
 * data. The rest keep the trail's own 90 days (audit/trail.service.ts).
 */
export function clearAudit(db: Writer, before: Date): Promise<number> {
  return deleteEvents(db, and(lt(auditEvents.at, before), withFlightData));
}

/** The ledger's calls keep what they cost; a failed one's message (which may quote FlightAware's answer) goes. */
export function clearCallErrors(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ id: providerCalls.id })
        .from(providerCalls)
        .where(and(lt(providerCalls.calledAt, before), isNotNull(providerCalls.error)))
        .limit(limit),
    (rows) =>
      live
        .update(providerCalls)
        .set({ error: null })
        .where(
          inArray(
            providerCalls.id,
            rows.map((row) => row.id),
          ),
        ),
  );
}

/**
 * Every flight in the live data source, gone: legs and all that hangs off
 * them (state, observations, changes, saves, follows, tracking, Live
 * Activities), and the trail's events about them. For `cli flightaware purge
 * --flights`, when no FlightAware data at all is to stay, not even the
 * flights' own record.
 */
export async function deleteLiveFlights(db: Writer): Promise<Counts> {
  const live = sourced(db, LIVE);
  const legs = await inBatches(
    (limit) => live.select({ id: flightLegs.id }).from(flightLegs).limit(limit),
    (rows) =>
      live.delete(flightLegs).where(
        inArray(
          flightLegs.id,
          rows.map((row) => row.id),
        ),
      ),
  );
  return { flightLegs: legs, flightEvents: await deleteEvents(db, and(withFlightData)) };
}
