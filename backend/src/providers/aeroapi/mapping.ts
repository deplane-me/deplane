import { splitIdent } from '../../flights/flight-id.js';
import {
  type AirportRef,
  emptyTimes,
  type Observed,
  type Seats,
  type Times,
} from '../observation.js';
import type { Position } from '../provider.js';
import type { AeroFlight, AeroScheduled, AeroTrackPosition } from './schemas.js';

// AeroAPI's flights and timetable entries, read into our observations. The
// only place (with aeroapi.provider.ts) that knows AeroAPI's field names.

const date = (value: string | null | undefined): Date | null =>
  value === null || value === undefined ? null : new Date(value);
const orNull = (value: string | null | undefined): string | null =>
  value === undefined || value === null || value === '' ? null : value;
const ICAO = /^[A-Z0-9]{4}$/u;

function endpoint(value: AeroFlight['origin']): AirportRef {
  const code = orNull(value?.code);
  return {
    // A position-only flight's "code" can be a place, not an airport: only a
    // four-character code stands in for a missing ICAO.
    icao: orNull(value?.code_icao) ?? (code !== null && ICAO.test(code) ? code : null),
    iata: orNull(value?.code_iata),
    lid: orNull(value?.code_lid),
    timeZone: orNull(value?.timezone),
    name: orNull(value?.name),
    city: orNull(value?.city),
  };
}

const MPH_PER_KNOT = 1.15078;

/** A track's position: its altitude from hundreds of feet, its speed from knots. */
export const fromTrack = (position: AeroTrackPosition): Position => ({
  at: new Date(position.timestamp),
  latitude: position.latitude,
  longitude: position.longitude,
  altitudeFeet: typeof position.altitude === 'number' ? Math.round(position.altitude * 100) : null,
  groundSpeedMph:
    typeof position.groundspeed === 'number'
      ? Math.round(position.groundspeed * MPH_PER_KNOT)
      : null,
  heading: position.heading ?? null,
});

const timesOf = (flight: AeroFlight): Times => ({
  scheduledOut: date(flight.scheduled_out),
  estimatedOut: date(flight.estimated_out),
  actualOut: date(flight.actual_out),
  scheduledOff: date(flight.scheduled_off),
  estimatedOff: date(flight.estimated_off),
  actualOff: date(flight.actual_off),
  scheduledOn: date(flight.scheduled_on),
  estimatedOn: date(flight.estimated_on),
  actualOn: date(flight.actual_on),
  scheduledIn: date(flight.scheduled_in),
  estimatedIn: date(flight.estimated_in),
  actualIn: date(flight.actual_in),
});

/**
 * A record's cabins, or null when it gives none (all three 0 or missing:
 * unknown). US carriers file domestic first in the business column, and
 * premium economy is usually in coach.
 */
function seatsOf(record: AeroFlight | AeroScheduled): Seats | null {
  const seats = {
    first: record.seats_cabin_first ?? 0,
    business: record.seats_cabin_business ?? 0,
    economy: record.seats_cabin_coach ?? 0,
  };
  return seats.first + seats.business + seats.economy > 0 ? seats : null;
}

/**
 * A live record's cabins: null unless it gives coach. Some airlines' live
 * records carry one cabin and leave the others out, which isn't a layout.
 */
const liveSeatsOf = (flight: AeroFlight): Seats | null =>
  typeof flight.seats_cabin_coach === 'number' ? seatsOf(flight) : null;

/** A flight as we read it, or undefined for one that isn't an airline's (general aviation). */
export function fromFlight(flight: AeroFlight): Observed | undefined {
  const ident = splitIdent(flight.ident_icao ?? flight.ident);
  const airlineIcao = orNull(flight.operator_icao) ?? ident?.airline ?? null;
  const flightNumber = orNull(flight.flight_number) ?? ident?.number ?? null;
  if (flight.type === 'General_Aviation' || airlineIcao === null || flightNumber === null) {
    return undefined;
  }
  const times = timesOf(flight);
  return {
    raw: flight,
    observation: {
      provider: 'aeroapi',
      externalId: flight.fa_flight_id,
      kind: 'live',
      airlineIcao,
      airlineIata: orNull(flight.operator_iata),
      flightNumber,
      origin: endpoint(flight.origin),
      destination: endpoint(flight.destination),
      // Set for a diversion by withPlannedDestinations, from its original record.
      plannedDestination: null,
      cancelled: flight.cancelled ?? false,
      diverted: flight.diverted ?? false,
      times,
      departureGate: orNull(flight.gate_origin),
      departureTerminal: orNull(flight.terminal_origin),
      arrivalGate: orNull(flight.gate_destination),
      arrivalTerminal: orNull(flight.terminal_destination),
      baggage: orNull(flight.baggage_claim),
      departureRunway: orNull(flight.actual_runway_off),
      arrivalRunway: orNull(flight.actual_runway_on),
      registration: orNull(flight.registration),
      aircraftType: orNull(flight.aircraft_type),
      seats: liveSeatsOf(flight),
      inboundExternalId: orNull(flight.inbound_fa_flight_id),
      codeshares: flight.codeshares ?? [],
      distanceMiles: flight.route_distance ?? null,
      progressPercent: flight.progress_percent ?? null,
      status: orNull(flight.status),
    },
  };
}

/** How far a record got: the diversion's leg lands, the original's never does. */
const progressOf = (item: Observed): number => {
  const { times } = item.observation;
  return [times.actualOut, times.actualOff, times.actualOn, times.actualIn].filter(
    (time) => time !== null,
  ).length;
};

/**
 * A diverted flight comes back as two records with the same fa_flight_id
 * (AeroAPI's docs): the original, to where it was going, and the
 * diversion's, to where it's going instead. Each id's records become one:
 * the one that got furthest (the first listed, AeroAPI's newest, on a tie),
 * with the other's destination as where it was planned to go. Not yet seen
 * against a real diverted flight (docs/status.md).
 */
export function withPlannedDestinations(items: Observed[]): Observed[] {
  const byId = new Map<string, Observed[]>();
  for (const item of items) {
    const id = item.observation.externalId ?? '';
    byId.set(id, [...(byId.get(id) ?? []), item]);
  }
  return items.filter((item) => {
    const group = byId.get(item.observation.externalId ?? '') ?? [item];
    if (group.length < 2 || item.observation.externalId === null) {
      return true;
    }
    // A stable sort: on a tie, the first listed stays first.
    const latest = group.toSorted((a, b) => progressOf(b) - progressOf(a))[0];
    if (item !== latest) {
      return false;
    }
    const original = group.find((other) => other !== item);
    const planned = original?.observation.destination ?? null;
    item.observation.plannedDestination =
      planned?.icao === item.observation.destination.icao ? null : planned;
    return true;
  });
}

function timetableEnd(
  icao: string | null | undefined,
  code: string | null | undefined,
  iata: string | null | undefined,
  lid: string | null | undefined,
): AirportRef {
  const fallback = orNull(code);
  return {
    icao: orNull(icao) ?? (fallback !== null && ICAO.test(fallback) ? fallback : null),
    iata: orNull(iata),
    lid: orNull(lid),
    timeZone: null,
    name: null,
    city: null,
  };
}

/**
 * Timetable entries as flights: each operated flight once, with the
 * marketing numbers it's sold under (entries whose actual_ident names it)
 * as its codeshares. A codeshare's entry alone stands for the flight it
 * names, so a marketing number finds the operated flight.
 */
export function fromTimetable(entries: AeroScheduled[]): Observed[] {
  const flights = new Map<string, Observed>();
  for (const entry of entries) {
    const marketing = orNull(entry.ident_icao) ?? entry.ident;
    const operated = orNull(entry.actual_ident_icao) ?? marketing;
    const ident = splitIdent(operated);
    if (ident === undefined) {
      continue;
    }
    const key = `${operated}|${entry.origin_icao ?? entry.origin ?? ''}|${entry.scheduled_out ?? ''}`;
    const codeshare = operated === marketing ? null : marketing;
    const existing = flights.get(key);
    if (existing === undefined) {
      flights.set(key, timetableFlight(entry, ident, codeshare));
    } else if (codeshare !== null && !existing.observation.codeshares.includes(codeshare)) {
      existing.observation.codeshares.push(codeshare);
    }
  }
  return [...flights.values()];
}

/** One timetable entry as the operated flight's observation: scheduled times only. */
function timetableFlight(
  entry: AeroScheduled,
  ident: { airline: string; number: string },
  codeshare: string | null,
): Observed {
  const operatedIata =
    orNull(entry.actual_ident_icao) === null ? entry.ident_iata : entry.actual_ident_iata;
  const times = emptyTimes();
  times.scheduledOut = date(entry.scheduled_out);
  times.scheduledIn = date(entry.scheduled_in);
  return {
    raw: entry,
    observation: {
      provider: 'aeroapi',
      externalId: orNull(entry.fa_flight_id),
      kind: 'schedule',
      airlineIcao: ident.airline,
      airlineIata: /^([A-Z0-9]{2})\d/u.exec(operatedIata ?? '')?.[1] ?? null,
      flightNumber: ident.number,
      origin: timetableEnd(entry.origin_icao, entry.origin, entry.origin_iata, entry.origin_lid),
      destination: timetableEnd(
        entry.destination_icao,
        entry.destination,
        entry.destination_iata,
        entry.destination_lid,
      ),
      plannedDestination: null,
      cancelled: false,
      diverted: false,
      times,
      departureGate: null,
      departureTerminal: null,
      arrivalGate: null,
      arrivalTerminal: null,
      baggage: null,
      departureRunway: null,
      arrivalRunway: null,
      registration: null,
      aircraftType: orNull(entry.aircraft_type),
      seats: seatsOf(entry),
      inboundExternalId: null,
      codeshares: codeshare === null ? [] : [codeshare],
      distanceMiles: null,
      progressPercent: null,
      status: null,
    },
  };
}
