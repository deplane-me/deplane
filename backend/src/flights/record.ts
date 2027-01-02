import type { DataSource } from '../data-source.js';
import { departureOf, pickTimes, type Seats, type Times } from '../providers/observation.js';
import type { flightLegs, flightState } from '../sourced/gate.js';
import { flightId } from './flight-id.js';
import { type Phase, phaseOf } from './phase.js';
import type { Placed } from './placement.service.js';

/**
 * A flight as the API shows it, from a stored leg or (for a search result
 * nobody saved) straight from an observation. The GraphQL layer renders
 * these; nothing in it knows where one came from.
 */
export interface FlightRecord {
  /** The data source it's from (src/data-source.ts): whatever is done with it next is done there. */
  dataSource: DataSource;
  id: string;
  /** null for a search result: not stored. */
  legId: string | null;
  airlineIcao: string;
  flightNumber: string;
  localDepartureDate: string;
  originIcao: string;
  destinationIcao: string;
  divertedToIcao: string | null;
  phase: Phase;
  /** Other numbers it's sold under, as ICAO idents. */
  codeshares: string[];
  distanceMiles: number | null;
  aircraftTypeCode: string | null;
  /** The airline's scheduled seats per cabin, when the provider gave them. */
  seats: Seats | null;
  registration: string | null;
  times: Times;
  depGate: string | null;
  depTerminal: string | null;
  arrGate: string | null;
  arrTerminal: string | null;
  baggage: string | null;
  arrRunway: string | null;
  progressPercent: number | null;
  inboundLegId: string | null;
  externalId: string | null;
  /** live: the provider's own record of it; schedule: only the published timetable. */
  kind: 'live' | 'schedule';
  observedAt: Date | null;
  provider: string;
  saved: boolean;
  /** When the poller asks next, for a saved flight (the status page). */
  nextPollAt: Date | null;
}

export type LegRow = typeof flightLegs.$inferSelect;
export type StateRow = typeof flightState.$inferSelect;

export const timesOf = (state: StateRow): Times => pickTimes(state);

/** A state's seat counts, or null when it has none. */
const seatsOf = (state: StateRow): Seats | null =>
  state.seatsFirst === null || state.seatsBusiness === null || state.seatsEconomy === null
    ? null
    : { first: state.seatsFirst, business: state.seatsBusiness, economy: state.seatsEconomy };

/** A stored leg as a record. */
export function fromState(
  leg: LegRow,
  state: StateRow,
  extra: {
    codeshares: string[];
    externalId: string | null;
    saved: boolean;
    nextPollAt: Date | null;
  },
): FlightRecord {
  return {
    dataSource: leg.dataSource,
    id: flightId({
      airlineIcao: leg.operatingAirlineIcao,
      flightNumber: leg.flightNumber,
      originIcao: leg.originIcao,
      localDepartureDate: leg.localDepartureDate,
    }),
    legId: leg.id,
    airlineIcao: leg.operatingAirlineIcao,
    flightNumber: leg.flightNumber,
    localDepartureDate: leg.localDepartureDate,
    originIcao: leg.originIcao,
    destinationIcao: state.plannedDestIcao,
    divertedToIcao: state.actualDestIcao,
    phase: state.phase,
    codeshares: extra.codeshares,
    distanceMiles: state.distanceMiles,
    aircraftTypeCode: state.aircraftTypeCode,
    seats: seatsOf(state),
    registration: state.aircraftRegistration,
    times: timesOf(state),
    depGate: state.depGate,
    depTerminal: state.depTerminal,
    arrGate: state.arrGate,
    arrTerminal: state.arrTerminal,
    baggage: state.baggage,
    arrRunway: state.arrRunway,
    progressPercent: state.progressPercent,
    inboundLegId: state.inboundLegId,
    externalId: extra.externalId,
    kind: state.kind === 'schedule' ? 'schedule' : 'live',
    observedAt: state.observedAt,
    provider: state.provider,
    saved: extra.saved,
    nextPollAt: extra.nextPollAt,
  };
}

/** A search result nobody has saved, as a record. */
export function fromPlaced(placed: Placed, observedAt: Date): FlightRecord {
  const { observation } = placed.observed;
  return {
    dataSource: placed.dataSource,
    id: placed.id,
    legId: null,
    airlineIcao: placed.key.airlineIcao,
    flightNumber: placed.key.flightNumber,
    localDepartureDate: placed.key.localDepartureDate,
    originIcao: placed.key.originIcao,
    destinationIcao: placed.plannedDestinationIcao,
    divertedToIcao:
      observation.diverted && placed.destinationIcao !== placed.plannedDestinationIcao
        ? placed.destinationIcao
        : null,
    phase: phaseOf(observation),
    codeshares: observation.codeshares.toSorted(),
    distanceMiles: observation.distanceMiles,
    aircraftTypeCode: observation.aircraftType,
    seats: observation.seats,
    registration: observation.registration,
    times: observation.times,
    depGate: observation.departureGate,
    depTerminal: observation.departureTerminal,
    arrGate: observation.arrivalGate,
    arrTerminal: observation.arrivalTerminal,
    baggage: observation.baggage,
    arrRunway: observation.arrivalRunway,
    progressPercent: observation.progressPercent,
    inboundLegId: null,
    externalId: observation.externalId,
    kind: observation.kind,
    observedAt,
    provider: observation.provider,
    saved: false,
    nextPollAt: null,
  };
}

/** Soonest first, by scheduled departure. */
export const bySchedule = (a: FlightRecord, b: FlightRecord): number =>
  (a.times.scheduledOut ?? departureOf(a.times) ?? new Date(0)).getTime() -
  (b.times.scheduledOut ?? departureOf(b.times) ?? new Date(0)).getTime();
