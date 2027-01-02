import { type Observation, pickTimes, type Seats } from '../providers/observation.js';
import { type ChangeContext, diff, project, type Projectable, type Projection } from './changes.js';
import { splitIdent } from './flight-id.js';
import { phaseOf } from './phase.js';
import type { Placed } from './placement.service.js';
import type { StateRow } from './record.js';

// How an observation moves a leg's state, as a plain function
// (state.spec.ts). The ingest writes what this returns.

// The leg's data source never changes: it's written with the leg (ingest.service.ts).
export type NextState = Omit<
  StateRow,
  'legId' | 'dataSource' | 'reported' | 'updatedAt' | 'version'
>;

/**
 * The numbers a leg is sold under: its own, and its codeshares' (ICAO
 * idents), each once (an upsert can't touch a row twice), its own first.
 */
export function designatorsOf(legId: string, observation: Observation) {
  const codeshares = observation.codeshares.flatMap((codeshare) => {
    const parts = splitIdent(codeshare);
    return parts === undefined
      ? []
      : [{ legId, airlineIcao: parts.airline, flightNumber: parts.number, isOperating: false }];
  });
  const own = {
    legId,
    airlineIcao: observation.airlineIcao,
    flightNumber: observation.flightNumber,
    isOperating: true,
  };
  const seen = new Set<string>();
  return [own, ...codeshares].filter((row) => {
    const key = `${row.airlineIcao} ${row.flightNumber}`;
    const first = !seen.has(key);
    seen.add(key);
    return first;
  });
}

/** The fields changes are diffed over. */
const projectable = (state: NextState): Projectable => ({
  phase: state.phase,
  actualDestIcao: state.actualDestIcao,
  times: pickTimes(state),
  depTerminal: state.depTerminal,
  depGate: state.depGate,
  arrTerminal: state.arrTerminal,
  arrGate: state.arrGate,
  baggage: state.baggage,
  aircraftRegistration: state.aircraftRegistration,
  aircraftTypeCode: state.aircraftTypeCode,
});

/** What's reported of a state when it's first written: its projection (changes.ts). */
export const reportedOf = (state: NextState): Projection => project(projectable(state));

/** What changed from what was last reported to a new state, and what's reported now (changes.ts). */
export const changesOf = (reported: Projection, state: NextState, context: ChangeContext) =>
  diff(reported, reportedOf(state), context);

/** A value the provider stopped carrying: the last one known, until it gives another. */
const kept = (now: string | null, was: string | null | undefined): string | null =>
  now ?? was ?? null;

type SeatColumns = Pick<NextState, 'seatsFirst' | 'seatsBusiness' | 'seatsEconomy'>;

const seatColumns = (seats: Seats | null): SeatColumns => ({
  seatsFirst: seats?.first ?? null,
  seatsBusiness: seats?.business ?? null,
  seatsEconomy: seats?.economy ?? null,
});

/**
 * The seat counts. The timetable's are the layout the airline files; a live
 * record's can be some seats short of it, so they only fill a gap. The last
 * known are kept when an answer has none, but not onto another type of
 * aircraft: they were the other one's.
 */
function seatsKept(observation: Observation, state: StateRow | undefined): SeatColumns {
  const given = observation.seats;
  const sameType =
    observation.aircraftType === null || observation.aircraftType === state?.aircraftTypeCode;
  const known = state !== undefined && state.seatsEconomy !== null && sameType ? state : undefined;
  if (known === undefined || (given !== null && observation.kind === 'schedule')) {
    return seatColumns(given);
  }
  const { seatsFirst, seatsBusiness, seatsEconomy } = known;
  return { seatsFirst, seatsBusiness, seatsEconomy };
}

/**
 * The state after an observation. A live one replaces what the provider
 * tracks; a timetable one (far out, or a search's /schedules) only moves the
 * scheduled times and type, so it can't blank out live data. The planned
 * destination is kept from the first sight: a diversion goes in
 * actualDestIcao.
 *
 * Gates, terminals and the belt are kept when an answer leaves them out:
 * FlightAware drops them between answers (an arrival gate gone once the
 * flight leaves, back later), and a gate that stops being given hasn't
 * moved. A new value still replaces the old. Arrival's are kept only while
 * it's still going where it was: after a diversion they were the other
 * airport's. The seat counts are kept too, by their own rule (seatsKept).
 * Times, flags and the aircraft aren't kept: null means something there (an
 * estimate withdrawn, a cancellation lifted).
 */
export function nextState(
  state: StateRow | undefined,
  placed: Placed,
  observation: Observation,
  inboundLegId: string | null,
  now: Date,
): NextState {
  const plannedDestIcao = state?.plannedDestIcao ?? placed.plannedDestinationIcao;
  if (state !== undefined && state.kind === 'live' && observation.kind === 'schedule') {
    return {
      ...state,
      scheduledOut: observation.times.scheduledOut ?? state.scheduledOut,
      scheduledIn: observation.times.scheduledIn ?? state.scheduledIn,
      aircraftTypeCode: observation.aircraftType ?? state.aircraftTypeCode,
      ...seatsKept(observation, state),
      observedAt: now,
    };
  }
  const actualDestIcao =
    observation.diverted && placed.destinationIcao !== plannedDestIcao
      ? placed.destinationIcao
      : null;
  const arriving = state?.actualDestIcao === actualDestIcao ? state : undefined;
  return {
    ...pickTimes(observation.times),
    phase: phaseOf(observation),
    plannedDestIcao,
    actualDestIcao,
    depGate: kept(observation.departureGate, state?.depGate),
    depTerminal: kept(observation.departureTerminal, state?.depTerminal),
    arrGate: kept(observation.arrivalGate, arriving?.arrGate),
    arrTerminal: kept(observation.arrivalTerminal, arriving?.arrTerminal),
    baggage: kept(observation.baggage, arriving?.baggage),
    arrRunway: kept(observation.arrivalRunway, arriving?.arrRunway),
    aircraftRegistration: observation.registration,
    aircraftTypeCode: observation.aircraftType,
    ...seatsKept(observation, state),
    inboundLegId,
    inboundExternalId: observation.inboundExternalId,
    distanceMiles: observation.distanceMiles,
    progressPercent: observation.progressPercent,
    providerStatus: observation.status,
    provider: observation.provider,
    kind: observation.kind,
    observedAt: now,
  };
}
