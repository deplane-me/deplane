import { fakeRunways } from '../providers/fake/templates.js';
import { type Airport, knownAirport, milesBetween } from './airports.js';
import { airlineOf, iataIdent } from './catalog.js';
import type { Timeline } from './lifecycle.js';
import type { Announcement, Flight } from './model.js';
import { rngFrom } from './rng.js';
import { HOUR, iso, isoOrNull, MINUTE, minutes } from './time.js';

// One of a flight's records at `now`, as /flights/{ident} lists it
// (lifecycle.ts's recordsAt asks for one, or a diversion's two): what
// FlightAware has seen by then, its estimates from what's known, the status
// and the gates.

const GATES_BEFORE = 2 * HOUR;
const BAGGAGE_BEFORE = 30 * MINUTE;
/** FlightAware's progress stays 0 for a few minutes after take-off. */
const PROGRESS_LAG = 3 * MINUTE;
const DELAYED = 15 * MINUTE;

/** The minutes of delay in some announcements. */
export const delayOf = (announcements: Announcement[]): number =>
  announcements
    .filter((a) => a.kind === 'delay')
    .map((a) => a.minutes ?? 0)
    .reduce((total, value) => total + value, 0);

/** The landing estimate in the air: the real one, wandering less as it nears. */
function landingEstimate(flight: Flight, on: number, now: number): number {
  const { drift } = flight.physical;
  if (drift === 0) {
    return on;
  }
  const left = Math.max(0, (on - now) / MINUTE);
  const reach = Math.min(drift, left / 10);
  const bucket = Math.floor(now / (5 * MINUTE));
  const wander = Math.round(
    (rngFrom(`${flight.faFlightId}|drift|${bucket}`).next() * 2 - 1) * reach,
  );
  return on + minutes(wander);
}

function progressAt(off: number, on: number, now: number): number {
  if (now < off + PROGRESS_LAG) {
    return 0;
  }
  if (now >= on) {
    return 100;
  }
  return Math.min(99, Math.max(1, Math.floor(((now - off) / (on - off)) * 100)));
}

const endpoint = (airport: Airport) => ({
  code: airport.icao,
  code_icao: airport.icao,
  code_iata: airport.iata,
  code_lid: airport.lid,
  timezone: airport.timeZone,
  name: airport.name,
  city: airport.city,
  airport_info_url: `/airports/${airport.icao}`,
});

const iataOf = (icao: string) => iataIdent(icao) ?? icao;

/** The latest announced value of a kind at `now`, or the fallback. */
function latest(
  announcements: Announcement[],
  kind: Announcement['kind'],
  now: number,
  fallback: string | null,
) {
  const known = announcements.filter((a) => a.kind === kind && a.at <= now && a.gate !== undefined);
  return known.at(-1)?.gate ?? fallback;
}

export interface Leg {
  destination: Airport;
  on: number;
  in: number;
  /** The original record of a diverted flight: stops in the air. */
  abandoned: boolean;
}

/** What FlightAware has seen of a flight by `now`. */
interface Seen {
  /** The announcements made by `now`. */
  known: Announcement[];
  cancelled: boolean;
  diverted: boolean;
  hasOut: boolean;
  hasOff: boolean;
  hasOn: boolean;
  hasIn: boolean;
}

const seenAfter = (seconds: number) => seconds * 1000;

function seenAt(
  flight: Flight,
  announcements: Announcement[],
  t: Timeline,
  leg: Leg,
  now: number,
): Seen {
  const cancelled = t.cancelAt !== null && t.cancelAt <= now;
  // Take-off and landing show at once; the gate times a little later.
  return {
    known: announcements.filter((a) => a.at <= now),
    cancelled,
    diverted: t.divert !== null && t.divert.at <= now,
    hasOut: !cancelled && now >= t.out + seenAfter(flight.physical.outSeenAfter),
    hasOff: !cancelled && now >= t.off,
    hasOn: !cancelled && !leg.abandoned && now >= leg.on,
    hasIn: !cancelled && !leg.abandoned && now >= leg.in + seenAfter(flight.physical.inSeenAfter),
  };
}

interface Times {
  out: number;
  off: number;
  on: number;
  in: number;
}

type Actuals = { [K in keyof Times]: number | null };

function actualsOf(flight: Flight, t: Timeline, leg: Leg, seen: Seen): Actuals {
  const { runwayOnly } = flight.physical;
  return {
    out: seen.hasOut && !runwayOnly ? t.out : null,
    off: seen.hasOff ? t.off : null,
    on: seen.hasOn ? leg.on : null,
    in: seen.hasIn && !runwayOnly ? leg.in : null,
  };
}

/** The estimates, from what's known at `now`. */
function estimatesAt(flight: Flight, t: Timeline, leg: Leg, now: number, seen: Seen): Times {
  const plannedAir = flight.scheduledOn - flight.scheduledOff;
  const plannedTaxiOut = flight.scheduledOff - flight.scheduledOut;
  // FlightAware's taxi-in estimate is the real taxi (give or take), not the timetable's.
  const taxiInEstimate = minutes(flight.physical.taxiIn + flight.physical.inEstimateError);
  const out = flight.scheduledOut + minutes(delayOf(seen.known));
  const off = seen.hasOff ? t.off : (seen.hasOut ? t.out : out) + plannedTaxiOut;
  let on: number;
  if (seen.hasOn) {
    on = leg.on;
  } else if (seen.hasOff && !leg.abandoned) {
    on = landingEstimate(flight, leg.on, now);
  } else if (seen.hasOff) {
    // The original record of a diversion: the estimate it had when it turned.
    on = landingEstimate(flight, t.on, t.divert?.at ?? now);
  } else {
    on = off + plannedAir + minutes(flight.physical.estimateBias);
  }
  // From landing, FlightAware keeps that estimate of gate arrival, even once it's there.
  return { out, off, on, in: on + taxiInEstimate };
}

function statusOf(flight: Flight, leg: Leg, seen: Seen, estimated: Times): string {
  if (seen.cancelled) {
    return 'Cancelled';
  }
  if (leg.abandoned && seen.diverted) {
    return 'Diverted';
  }
  if (seen.hasIn) {
    return 'Arrived / Gate Arrival';
  }
  if (seen.hasOn) {
    return 'Landed / Taxiing';
  }
  if (seen.hasOff) {
    return estimated.in - flight.scheduledIn >= DELAYED
      ? 'En Route / Delayed'
      : 'En Route / On Time';
  }
  if (seen.hasOut && !flight.physical.runwayOnly) {
    return 'Taxiing / Left Gate';
  }
  return estimated.out - flight.scheduledOut >= DELAYED ? 'Scheduled / Delayed' : 'Scheduled';
}

function progressOf(t: Timeline, leg: Leg, seen: Seen, now: number): number {
  if (seen.cancelled) {
    return 0;
  }
  return leg.abandoned && seen.diverted
    ? progressAt(t.off, t.on, t.divert?.at ?? now)
    : progressAt(t.off, leg.on, now);
}

/** The belt, from 30 minutes before landing, if the flight gets one. */
function baggageOf(flight: Flight, leg: Leg, seen: Seen, now: number): string | null {
  return flight.physical.baggage &&
    !seen.cancelled &&
    !leg.abandoned &&
    !seen.diverted &&
    now >= leg.on - BAGGAGE_BEFORE
    ? flight.baggageClaim
    : null;
}

/** Gates from 2 hours before it leaves, as last announced; a diversion's record has no arrival gate or terminal. */
function gatesOf(flight: Flight, leg: Leg, seen: Seen, now: number) {
  const gatesKnown = now >= flight.scheduledOut - GATES_BEFORE;
  const atDiversion = seen.diverted && !leg.abandoned;
  return {
    gate_origin: gatesKnown ? latest(seen.known, 'gate_origin', now, flight.gateOrigin) : null,
    gate_destination:
      gatesKnown && !atDiversion
        ? latest(seen.known, 'gate_destination', now, flight.gateDestination)
        : null,
    terminal_origin: flight.terminalOrigin,
    terminal_destination: atDiversion ? null : flight.terminalDestination,
  };
}

const identityOf = (flight: Flight) => ({
  ident: flight.ident,
  ident_icao: flight.ident,
  ident_iata: iataIdent(flight.ident),
  fa_flight_id: flight.faFlightId,
  operator: flight.airlineIcao,
  operator_icao: flight.airlineIcao,
  operator_iata: airlineOf(flight.airlineIcao)?.iata ?? null,
  flight_number: flight.flightNumber,
  registration: flight.registration,
  atc_ident: null,
  inbound_fa_flight_id: flight.inboundFaFlightId,
  codeshares: flight.codeshares,
  codeshares_iata: flight.codeshares.map(iataOf),
});

const instant = (ms: number) => iso(new Date(ms));
const instantOrNull = (ms: number | null) => isoOrNull(ms === null ? null : new Date(ms));

const timesOf = (flight: Flight, actual: Actuals, estimated: Times) => ({
  scheduled_out: instant(flight.scheduledOut),
  estimated_out: instant(estimated.out),
  actual_out: instantOrNull(actual.out),
  scheduled_off: instant(flight.scheduledOff),
  estimated_off: instant(estimated.off),
  actual_off: instantOrNull(actual.off),
  scheduled_on: instant(flight.scheduledOn),
  estimated_on: instant(estimated.on),
  actual_on: instantOrNull(actual.on),
  scheduled_in: instant(flight.scheduledIn),
  estimated_in: instant(estimated.in),
  actual_in: instantOrNull(actual.in),
});

/** A flight's record on a leg at `now`. */
export function record(
  flight: Flight,
  announcements: Announcement[],
  t: Timeline,
  leg: Leg,
  now: number,
) {
  const seen = seenAt(flight, announcements, t, leg, now);
  const actual = actualsOf(flight, t, leg, seen);
  const estimated = estimatesAt(flight, t, leg, now, seen);
  const origin = knownAirport(flight.origin);
  return {
    ...identityOf(flight),
    actual_runway_off: seen.hasOff ? fakeRunways(flight.origin).off : null,
    actual_runway_on: seen.hasOn ? fakeRunways(leg.destination.icao).on : null,
    blocked: false,
    diverted: seen.diverted && !seen.cancelled,
    cancelled: seen.cancelled,
    position_only: false,
    origin: endpoint(origin),
    destination: endpoint(leg.destination),
    departure_delay: Math.round(((actual.out ?? estimated.out) - flight.scheduledOut) / 1000),
    arrival_delay: Math.round(((actual.in ?? estimated.in) - flight.scheduledIn) / 1000),
    filed_ete: Math.round((flight.scheduledOn - flight.scheduledOff) / 1000),
    foresight_predictions_available: false,
    ...timesOf(flight, actual, estimated),
    progress_percent: progressOf(t, leg, seen, now),
    status: statusOf(flight, leg, seen, estimated),
    aircraft_type: flight.aircraftType,
    // A route's filed distance: a little longer than the great circle.
    route_distance: Math.round(milesBetween(origin, leg.destination) * 1.03),
    filed_airspeed: 470,
    filed_altitude: 370,
    route: null,
    baggage_claim: baggageOf(flight, leg, seen, now),
    seats_cabin_business: null,
    seats_cabin_coach: null,
    seats_cabin_first: null,
    ...gatesOf(flight, leg, seen, now),
    type: 'Airline',
  };
}

export type AeroFlightRecord = ReturnType<typeof record>;
