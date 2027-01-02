import { milesBetween } from '../../geo.js';
import { addDays, hours, localDateOf, minutes, zonedToUtc } from '../../time.js';
import type { Observation, Times } from '../observation.js';
import type { Position } from '../provider.js';
import { typicalSeats } from './seats.js';
import { taxiTrack } from './taxi.js';
import {
  DELAY_MINUTES,
  DIVERSION_AIRPORT,
  fakeAirport,
  fakeRunways,
  ident,
  type Template,
  TEMPLATES,
} from './templates.js';

// The fake provider's data source: the flights in templates.ts on any day, each
// worked out at "now" from the clock. So at any moment some of today's are
// scheduled, some in the air, some arrived, and a flight goes through its
// phases as the clock moves. Deterministic: the same date and clock always
// give the same answer. What it reveals and when mirrors AeroAPI: the
// timetable only until 48 hours before, then live data with an id;
// the aircraft a day before; a gate 3 hours before.

interface Instants {
  out: Date;
  off: Date;
  on: Date;
  in: Date;
}

export interface FakeFlight {
  template: Template;
  localDate: string;
  externalId: string;
  scheduled: Instants;
  /** As it happens on the day: a delay included. */
  events: Instants;
  /** For a diversion: when it turns away, and lands and reaches the gate there. */
  diversion: { at: Date; on: Date; in: Date } | null;
}

const at = (base: Date, offset: number) => new Date(base.getTime() + offset);
const passed = (now: Date, time: Date) => (now >= time ? time : null);

/** A template's flight on a local date. */
export function flightOn(template: Template, localDate: string): FakeFlight {
  const out = zonedToUtc(localDate, template.departs, fakeAirport(template.origin).timeZone);
  const block = minutes(template.blockMinutes);
  const scheduled = {
    out,
    off: at(out, minutes(15)),
    on: at(out, block - minutes(8)),
    in: at(out, block),
  };
  const delay = template.scenario === 'delayed' ? minutes(DELAY_MINUTES) : 0;
  const events = {
    out: at(scheduled.out, delay),
    off: at(scheduled.off, delay),
    on: at(scheduled.on, delay),
    in: at(scheduled.in, delay),
  };
  const turn =
    template.scenario === 'diverted'
      ? at(events.off, (events.on.getTime() - events.off.getTime()) * 0.6)
      : null;
  return {
    template,
    localDate,
    externalId: `FAKE-${ident(template)}-${template.origin}-${localDate}`,
    scheduled,
    events,
    diversion:
      turn === null ? null : { at: turn, on: at(turn, minutes(25)), in: at(turn, minutes(33)) },
  };
}

/** The flights on a local date (each in its origin's zone). */
export const flightsOn = (localDate: string): FakeFlight[] =>
  TEMPLATES.map((template) => flightOn(template, localDate));

/** The flights around an instant: the local dates it could be anywhere. */
export function flightsAround(instant: Date): FakeFlight[] {
  const today = instant.toISOString().slice(0, 10);
  return [-1, 0, 1].flatMap((offset) => flightsOn(addDays(today, offset)));
}

/** When it really lands and reaches the gate: at the diversion airport, once it turned away. */
function landing(flight: FakeFlight, now: Date): { on: Date; in: Date; diverted: boolean } {
  const { diversion, events } = flight;
  return diversion !== null && now >= diversion.at
    ? { on: diversion.on, in: diversion.in, diverted: true }
    : { on: events.on, in: events.in, diverted: false };
}

interface Moment {
  now: Date;
  live: boolean;
  flying: boolean;
  cancelled: boolean;
  ends: { on: Date; in: Date; diverted: boolean };
}

function momentOf(flight: FakeFlight, now: Date): Moment {
  const out = flight.scheduled.out.getTime();
  const live = now.getTime() >= out - hours(48);
  const cancelled = flight.template.scenario === 'cancelled' && now.getTime() >= out - hours(5);
  return { now, live, cancelled, flying: live && !cancelled, ends: landing(flight, now) };
}

function timesOf(flight: FakeFlight, moment: Moment): Times {
  const { scheduled, events, template } = flight;
  const { now, live, flying, ends } = moment;
  const delayKnown = now.getTime() >= scheduled.out.getTime() - hours(3);
  const expected = template.scenario === 'delayed' && !delayKnown ? scheduled : events;
  const estimate = (time: Date) => (flying ? time : null);
  const actual = (time: Date) => (flying ? passed(now, time) : null);
  return {
    scheduledOut: scheduled.out,
    scheduledOff: live ? scheduled.off : null,
    scheduledOn: live ? scheduled.on : null,
    scheduledIn: scheduled.in,
    estimatedOut: estimate(expected.out),
    estimatedOff: estimate(expected.off),
    estimatedOn: estimate(ends.diverted ? ends.on : expected.on),
    estimatedIn: estimate(ends.diverted ? ends.in : expected.in),
    actualOut: actual(events.out),
    actualOff: actual(events.off),
    actualOn: actual(ends.on),
    actualIn: actual(ends.in),
  };
}

function gatesOf(flight: FakeFlight, moment: Moment, times: Times) {
  const { template, scheduled, events } = flight;
  const { now, live, flying, ends } = moment;
  const untilOut = scheduled.out.getTime() - now.getTime();
  const departureGate =
    !flying || untilOut > hours(3)
      ? null
      : template.gateChange !== undefined && untilOut <= hours(1)
        ? template.gateChange
        : template.gate;
  const arrivalKnown = flying && !ends.diverted && now.getTime() >= events.in.getTime() - hours(1);
  return {
    departureGate,
    departureTerminal: live ? (template.terminal ?? null) : null,
    arrivalGate: arrivalKnown ? template.arrivalGate : null,
    arrivalTerminal: live && !ends.diverted ? (template.arrivalTerminal ?? null) : null,
    baggage: times.actualOn !== null && !ends.diverted ? template.baggage : null,
  };
}

/** What a provider would say about a flight at `now`. */
export function observe(flight: FakeFlight, now: Date): Observation {
  const { template, scheduled, events } = flight;
  const moment = momentOf(flight, now);
  const times = timesOf(flight, moment);
  const origin = fakeAirport(template.origin);
  const destinationIcao = moment.ends.diverted ? DIVERSION_AIRPORT : template.destination;
  const soon = now.getTime() >= scheduled.out.getTime() - hours(24);
  const airborne = times.actualOff !== null && times.actualOn === null;
  const flown =
    (now.getTime() - events.off.getTime()) / (moment.ends.on.getTime() - events.off.getTime());
  return {
    provider: 'fake',
    externalId: moment.live ? flight.externalId : null,
    kind: moment.live ? 'live' : 'schedule',
    airlineIcao: template.airline,
    airlineIata: template.airlineIata,
    flightNumber: template.number,
    origin: airportRef(template.origin),
    destination: airportRef(destinationIcao),
    plannedDestination: moment.ends.diverted ? airportRef(template.destination) : null,
    cancelled: moment.cancelled,
    diverted: moment.ends.diverted,
    times,
    ...gatesOf(flight, moment, times),
    departureRunway: times.actualOff === null ? null : fakeRunways(template.origin).off,
    arrivalRunway: times.actualOn === null ? null : fakeRunways(destinationIcao).on,
    registration: soon ? template.registration : null,
    aircraftType: template.aircraft,
    // Always given, unlike AeroAPI's (its timetable only), so the fake shows them.
    seats: typicalSeats(template.aircraft),
    inboundExternalId:
      soon && template.inbound !== undefined
        ? `FAKE-${template.inbound}-${inboundOrigin(template)}-${localDateOf(scheduled.out, origin.timeZone)}`
        : null,
    codeshares: template.codeshares ?? [],
    distanceMiles: milesBetween(origin, fakeAirport(template.destination)),
    progressPercent: airborne ? Math.round(flown * 100) : null,
    status: statusWords(moment, times),
  };
}

/**
 * A flight's timetable entry, as a route's /schedules gives it at any time:
 * what it says further out than live data reaches.
 */
export const timetableOf = (flight: FakeFlight): Observation =>
  observe(flight, new Date(flight.scheduled.out.getTime() - hours(72)));

/** Where a flight has been seen on the ground by `now`: taxiing out, then in, where it lands. */
export function taxiingOf(flight: FakeFlight, now: Date): Position[] {
  const { template, events } = flight;
  const { cancelled, ends } = momentOf(flight, now);
  if (cancelled) {
    return [];
  }
  const landsAt = fakeAirport(ends.diverted ? DIVERSION_AIRPORT : template.destination);
  return [
    ...taxiTrack(fakeAirport(template.origin), 'out', { from: events.out, to: events.off }, now),
    ...taxiTrack(landsAt, 'in', { from: ends.on, to: ends.in }, now),
  ];
}

/** One of the catalog's airports, as a provider names it. */
function airportRef(icao: string) {
  const airport = fakeAirport(icao);
  return {
    icao,
    iata: airport.iata,
    lid: null,
    timeZone: airport.timeZone,
    name: null,
    city: airport.city,
  };
}

/** The inbound flight's origin: the template flying in to this one's origin. */
function inboundOrigin(template: Template): string {
  return (
    TEMPLATES.find(
      (other) => ident(other) === template.inbound && other.destination === template.origin,
    )?.origin ?? template.origin
  );
}

function statusWords(moment: Moment, times: Times): string {
  if (moment.cancelled) {
    return 'Cancelled';
  }
  if (moment.ends.diverted) {
    return 'Diverted';
  }
  if (times.actualIn !== null) {
    return 'Arrived / Gate Arrival';
  }
  if (times.actualOn !== null) {
    return 'Landed / Taxiing';
  }
  if (times.actualOff !== null) {
    return 'En Route / On Time';
  }
  return moment.live ? 'Scheduled' : 'Scheduled (timetable)';
}
