import { typicalSeats } from '../providers/fake/seats.js';
import { knownAirport } from './airports.js';
import { iataIdent } from './catalog.js';
import type { Announcement, Flight } from './model.js';
import { type AeroFlightRecord, delayOf, type Leg, record } from './record.js';
import { DAY, iso, minutes } from './time.js';

// A flight's answer at an instant: a pure function of the flight, its
// announcements and `now`. The same question at the same `now` always gets
// the same answer; an earlier `now`, the earlier answer. The rules are
// FlightAware's as seen on 2026-11-27/28 (TEST-PLAN.md, "The timeline"); a
// record's are in record.ts.

/** When a flight shows on /flights/{ident}: from 2 days before it leaves… */
const VISIBLE_BEFORE = 2 * DAY;
/** …until 10 days after it arrives. */
const VISIBLE_AFTER = 10 * DAY;

interface Divert {
  at: number;
  to: string;
  on: number;
  in: number;
}

/** What really happens, from the plan and every announcement (known or not yet). */
export interface Timeline {
  /** Gate out as finally planned: scheduled out plus every delay. */
  departure: number;
  out: number;
  off: number;
  on: number;
  in: number;
  cancelAt: number | null;
  divert: Divert | null;
}

export function timelineOf(flight: Flight, announcements: Announcement[]): Timeline {
  const { physical: p } = flight;
  const departure = flight.scheduledOut + minutes(delayOf(announcements));
  const out = departure + minutes(p.pushback);
  const off = out + minutes(p.taxiOut);
  const on = off + minutes(p.air);
  const inn = on + minutes(p.taxiIn);
  const cancel = announcements.find((a) => a.kind === 'cancel');
  const divert = announcements.find((a) => a.kind === 'divert');
  return {
    departure,
    out,
    off,
    on,
    in: inn,
    cancelAt: cancel?.at ?? null,
    divert:
      divert === undefined || divert.to === undefined
        ? null
        : {
            at: divert.at,
            to: divert.to,
            on: divert.at + minutes(p.divertAir),
            in: divert.at + minutes(p.divertAir + p.taxiIn),
          },
  };
}

/** Why an announcement can't be added now that the plan has gone past it, or null when it can. */
export function refusalOf(
  flight: Flight,
  announcements: Announcement[],
  next: Announcement,
): string | null {
  const t = timelineOf(flight, announcements);
  if (t.cancelAt !== null) {
    return 'the flight is already cancelled';
  }
  if (t.divert !== null && next.kind !== 'gate_destination') {
    return 'the flight has already diverted';
  }
  if (next.kind === 'divert') {
    return next.at > t.off && next.at < t.on
      ? null
      : `a diversion must be in the air, between ${iso(new Date(t.off))} and ${iso(new Date(t.on))}`;
  }
  if (next.kind === 'gate_destination') {
    return next.at < (t.divert?.in ?? t.in) ? null : 'it has reached the gate';
  }
  // A delay, a cancellation or a departure gate: only before it leaves the gate.
  return next.at < t.out ? null : `it has left the gate (${iso(new Date(t.out))})`;
}

/** Whether a flight is on /flights/{ident} at `now`. */
export function visibleAt(flight: Flight, now: number): boolean {
  return now >= flight.scheduledOut - VISIBLE_BEFORE && now <= flight.scheduledIn + VISIBLE_AFTER;
}

/**
 * A flight's records at `now`, as /flights/{ident} lists them, newest
 * first: one, or for a diversion two with the same fa_flight_id (the
 * diversion's, then the original's), as AeroAPI's docs say.
 */
export function recordsAt(
  flight: Flight,
  announcements: Announcement[],
  now: number,
): AeroFlightRecord[] {
  const t = timelineOf(flight, announcements);
  const destination = knownAirport(flight.destination);
  const planned: Leg = { destination, on: t.on, in: t.in, abandoned: false };
  if (t.divert === null || now < t.divert.at) {
    return [record(flight, announcements, t, planned, now)];
  }
  const diversion: Leg = {
    destination: knownAirport(t.divert.to),
    on: t.divert.on,
    in: t.divert.in,
    abandoned: false,
  };
  return [
    record(flight, announcements, t, diversion, now),
    record(flight, announcements, t, { ...planned, abandoned: true }, now),
  ];
}

/** /schedules' entry for a flight, as an operator's or as one of its codeshares. */
export function timetableEntry(flight: Flight, now: number, asCodeshare: string | null) {
  const origin = knownAirport(flight.origin);
  const destination = knownAirport(flight.destination);
  const ident = asCodeshare ?? flight.ident;
  const seats = typicalSeats(flight.aircraftType);
  return {
    ident,
    ident_icao: ident,
    ident_iata: iataIdent(ident),
    actual_ident: asCodeshare === null ? null : flight.ident,
    actual_ident_icao: asCodeshare === null ? null : flight.ident,
    actual_ident_iata: asCodeshare === null ? null : iataIdent(flight.ident),
    aircraft_type: flight.aircraftType,
    scheduled_in: iso(new Date(flight.scheduledIn)),
    scheduled_out: iso(new Date(flight.scheduledOut)),
    origin: origin.icao,
    origin_icao: origin.icao,
    origin_iata: origin.iata,
    origin_lid: origin.lid,
    destination: destination.icao,
    destination_icao: destination.icao,
    destination_iata: destination.iata,
    destination_lid: destination.lid,
    // FlightAware names the flight once it's tracking it.
    fa_flight_id: visibleAt(flight, now) ? flight.faFlightId : null,
    meal_service: '',
    // 0 / 0 / 0 is FlightAware's "not known".
    seats_cabin_business: seats?.business ?? 0,
    seats_cabin_coach: seats?.economy ?? 0,
    seats_cabin_first: seats?.first ?? 0,
  };
}
