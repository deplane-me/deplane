import { LIVE } from '../data-source.js';
import { savedLegs } from '../sourced/gate.js';
import type { Counts, Writer } from './batch.js';
import {
  clearAircraft,
  clearChanges,
  clearCodeshares,
  clearLogDetails,
  clearObservations,
  clearRefs,
  clearStatuses,
  clearUsualTerminals,
} from './flight-steps.js';
import {
  clearActivities,
  clearAudit,
  clearCallErrors,
  clearOutbox,
  clearPositions,
  clearSearchCache,
} from './other-steps.js';
import { expireReference, type Refresh } from './reference.js';

// The retention job's work, as plain functions over the pool or a
// transaction (retention.service.ts runs them; a dry run runs them in a
// transaction it rolls back). Only the live data source holds FlightAware's
// data: Preview's flights are made up, and the mock's are the AeroAPI mock's
// (src/aeroapi-mock/), never FlightAware's, so neither is touched.
// docs/flightaware-data.md says what each step clears and why.

export type { Counts, Writer } from './batch.js';
export { deleteLiveFlights } from './other-steps.js';
export type { Refresh } from './reference.js';

/** What a sweep clears before, and what it may do instead of clearing an airport or airline. */
export interface Sweep {
  /** Raw data received before this goes. */
  before: Date;
  /** The time written on what's refreshed or reduced. */
  now: Date;
  /**
   * Whether the flights somebody has saved keep their gates, terminals, belt,
   * tail number, type and seats, as part of that user's flight log: the
   * sweep's do, a purge's don't. A flight nobody has saved never keeps them.
   */
  keepLog: boolean;
  /**
   * An airport or airline that a flight still being tracked needs: asked of
   * FlightAware again (a new receipt, with its own clock), else reduced. Not
   * given (a purge, a dry run), nothing is asked: it's reduced.
   */
  refresh?: Refresh;
}

/** Every step of a sweep, in order, and how many rows each did. */
export async function sweep(db: Writer, options: Sweep): Promise<Counts> {
  const { before } = options;
  const kept = options.keepLog ? await savedLegs(db, LIVE) : [];
  return {
    observations: await clearObservations(db, before),
    flightStatuses: await clearStatuses(db, before),
    flightState: await clearLogDetails(db, before, kept),
    flightChanges: await clearChanges(db, before, kept),
    codeshares: await clearCodeshares(db, before),
    providerRefs: await clearRefs(db, before),
    aircraft: await clearAircraft(db, before),
    usualTerminals: await clearUsualTerminals(db, before),
    positions: await clearPositions(db, before),
    searchCache: await clearSearchCache(db, before),
    pushOutbox: await clearOutbox(db, before),
    liveActivities: await clearActivities(db, before),
    auditEvents: await clearAudit(db, before),
    providerCallErrors: await clearCallErrors(db, before),
    ...(await expireReference(db, options)),
  };
}
