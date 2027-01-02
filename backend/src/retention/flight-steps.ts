import { and, eq, inArray, isNotNull, lt, notInArray, or, sql } from 'drizzle-orm';

import { LIVE } from '../data-source.js';
import {
  aircraft,
  flightChanges,
  flightDesignators,
  flightObservations,
  flightState,
  providerRefs,
  sourced,
  tracking,
  usualTerminals,
} from '../sourced/gate.js';
import { inBatches, textArray, type Writer } from './batch.js';
import { RAW_CHANGE_FIELDS, reducedObservation } from './rules.js';

// The retention job's steps over a saved flight's own tables, in the live
// data source only: what FlightAware said about the flight, received before
// `before`. docs/flightaware-data.md, "What is stored".

/**
 * Each answer's payload (as FlightAware sent it) goes, and its reading
 * (normalized) keeps only what rules.ts' reducedObservation keeps. The row
 * stays: the changes it caused (flight_changes) point at it.
 */
export function clearObservations(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ id: flightObservations.id, normalized: flightObservations.normalized })
        .from(flightObservations)
        .where(
          and(lt(flightObservations.observedAt, before), isNotNull(flightObservations.payload)),
        )
        .limit(limit),
    async (rows) => {
      for (const row of rows) {
        await live
          .update(flightObservations)
          .set({ payload: null, normalized: reducedObservation(row.normalized) })
          .where(eq(flightObservations.id, row.id));
      }
    },
  );
}

/**
 * A leg's state, last written from an answer before `before`: the inbound
 * flight's fa_flight_id and FlightAware's status words go, from every leg.
 */
export function clearStatuses(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ legId: flightState.legId })
        .from(flightState)
        .where(
          and(
            lt(flightState.observedAt, before),
            or(isNotNull(flightState.inboundExternalId), isNotNull(flightState.providerStatus)),
          ),
        )
        .limit(limit),
    (rows) =>
      live
        .update(flightState)
        .set({
          inboundExternalId: null,
          providerStatus: null,
          version: sql`${flightState.version} + 1`,
        })
        .where(
          inArray(
            flightState.legId,
            rows.map((row) => row.legId),
          ),
        ),
  );
}

/** The state's columns that are part of a saved flight's log, but FlightAware's values as it gave them. */
const LOG_DETAILS = [
  flightState.depGate,
  flightState.depTerminal,
  flightState.arrGate,
  flightState.arrTerminal,
  flightState.baggage,
  flightState.aircraftRegistration,
  flightState.aircraftTypeCode,
  flightState.seatsFirst,
  flightState.seatsBusiness,
  flightState.seatsEconomy,
];

/**
 * The rest of that state: its gates, terminals, belt, tail number, aircraft
 * type and seat counts go, and so do their last reported values, but not from
 * the legs in `kept` (clear.ts). The times, phase, airports, distance and
 * progress stay on every leg.
 */
export function clearLogDetails(
  db: Writer,
  before: Date,
  kept: readonly string[],
): Promise<number> {
  const live = sourced(db, LIVE);
  const raw = textArray(RAW_CHANGE_FIELDS);
  return inBatches(
    (limit) =>
      live
        .select({ legId: flightState.legId })
        .from(flightState)
        .where(
          and(
            lt(flightState.observedAt, before),
            notInArray(flightState.legId, [...kept]),
            or(
              ...LOG_DETAILS.map((column) => isNotNull(column)),
              sql`jsonb_exists_any(${flightState.reported}, ${raw})`,
            ),
          ),
        )
        .limit(limit),
    (rows) =>
      live
        .update(flightState)
        .set({
          depGate: null,
          depTerminal: null,
          arrGate: null,
          arrTerminal: null,
          baggage: null,
          aircraftRegistration: null,
          aircraftTypeCode: null,
          seatsFirst: null,
          seatsBusiness: null,
          seatsEconomy: null,
          reported: sql`${flightState.reported} - ${raw}`,
          version: sql`${flightState.version} + 1`,
        })
        .where(
          inArray(
            flightState.legId,
            rows.map((row) => row.legId),
          ),
        ),
  );
}

/** The changes that told a gate, terminal, belt, tail number or aircraft type, but not those of the legs in `kept`. */
export function clearChanges(db: Writer, before: Date, kept: readonly string[]): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ id: flightChanges.id })
        .from(flightChanges)
        .where(
          and(
            lt(flightChanges.createdAt, before),
            notInArray(flightChanges.legId, [...kept]),
            inArray(flightChanges.field, [...RAW_CHANGE_FIELDS]),
          ),
        )
        .limit(limit),
    (rows) =>
      live.delete(flightChanges).where(
        inArray(
          flightChanges.id,
          rows.map((row) => row.id),
        ),
      ),
  );
}

/** Codeshares FlightAware named, not named again since `before`. A leg's own number is the user's flight, and stays. */
export async function clearCodeshares(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  const old = and(
    eq(flightDesignators.isOperating, false),
    lt(flightDesignators.receivedAt, before),
  );
  let deleted = 0;
  // A batch of legs at a time, each with any number of codeshares.
  await inBatches(
    (limit) =>
      live
        .selectDistinct({ legId: flightDesignators.legId })
        .from(flightDesignators)
        .where(old)
        .limit(limit),
    async (legs) => {
      const gone = await live
        .delete(flightDesignators)
        .where(
          and(
            old,
            inArray(
              flightDesignators.legId,
              legs.map((row) => row.legId),
            ),
          ),
        )
        .returning({ legId: flightDesignators.legId });
      deleted += gone.length;
    },
  );
  return deleted;
}

/** fa_flight_ids not given again since `before`. A leg still polled finds its flight by number instead, and gets its id back. */
export function clearRefs(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ provider: providerRefs.provider, externalId: providerRefs.externalId })
        .from(providerRefs)
        .where(lt(providerRefs.receivedAt, before))
        .limit(limit),
    async (rows) => {
      for (const row of rows) {
        await live
          .delete(providerRefs)
          .where(
            and(
              eq(providerRefs.provider, row.provider),
              eq(providerRefs.externalId, row.externalId),
            ),
          );
      }
    },
  );
}

/** Tail numbers and their types, not given again since `before`. */
export function clearAircraft(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  return inBatches(
    (limit) =>
      live
        .select({ registration: aircraft.registration })
        .from(aircraft)
        .where(lt(aircraft.updatedAt, before))
        .limit(limit),
    (rows) =>
      live.delete(aircraft).where(
        inArray(
          aircraft.registration,
          rows.map((row) => row.registration),
        ),
      ),
  );
}

/**
 * The usual terminals a leg's one look found (flights/usual-terminal.service.ts):
 * received before `before`, or for a leg no longer being polled (finished,
 * or taken off). The row stays, as the record that it was looked for, so
 * it's never looked for again.
 */
export function clearUsualTerminals(db: Writer, before: Date): Promise<number> {
  const live = sourced(db, LIVE);
  const polled = live
    .select({ legId: tracking.legId })
    .from(tracking)
    .where(isNotNull(tracking.nextPollAt));
  return inBatches(
    (limit) =>
      live
        .select({ legId: usualTerminals.legId })
        .from(usualTerminals)
        .where(
          and(
            or(isNotNull(usualTerminals.departure), isNotNull(usualTerminals.arrival)),
            or(lt(usualTerminals.receivedAt, before), notInArray(usualTerminals.legId, polled)),
          ),
        )
        .limit(limit),
    (rows) =>
      live
        .update(usualTerminals)
        .set({ departure: null, arrival: null })
        .where(
          inArray(
            usualTerminals.legId,
            rows.map((row) => row.legId),
          ),
        ),
  );
}
