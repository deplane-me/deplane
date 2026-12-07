import { type Airport, airportOf, knownAirport, milesBetween } from './airports.js';
import { airlineOf, TEMPLATES } from './catalog.js';
import type { Announcement, Flight } from './model.js';
import { hash } from './rng.js';
import { isScenario, planFor, type Scenario } from './scenarios.js';
import type { MockStore } from './store.js';
import { addDays, DAY, localDateOf, minutes, weekdayOf, zonedToUtc } from './time.js';
import type { Template } from './timetable.js';

// Making flights: the timetable's, a local date at a time and only when a
// question touches that date, and the admin API's, one at a time.

/** fa_flight_id in FlightAware's form (ident-epoch-source-n), marked as the mock's. */
function faFlightIdOf(ident: string, scheduledOut: number, tag = 'mock'): string {
  const n = String(hash(`${ident}|${scheduledOut}|${tag}`) % 10_000).padStart(4, '0');
  return `${ident}-${Math.floor(scheduledOut / 1000)}-${tag}-${n}`;
}

const identOf = (template: Template) => `${template.airline}${template.number}`;

const departureOf = (template: Template, localDate: string): number =>
  zonedToUtc(localDate, template.departs, knownAirport(template.origin).timeZone).getTime();

export interface Made {
  flight: Flight;
  announcements: Announcement[];
}

interface Shape {
  faFlightId: string;
  ident: string;
  airlineIcao: string;
  flightNumber: string;
  origin: string;
  destination: string;
  localDate: string;
  scheduledOut: number;
  taxiOutMinutes: number;
  airMinutes: number;
  taxiInMinutes: number;
  aircraftType: string;
  registration: string;
  codeshares: string[];
  inboundFaFlightId: string | null;
  scenario: Scenario | 'random';
  jitter: boolean;
  source: Flight['source'];
}

function make(shape: Shape, seed: string): Made {
  const scheduledOff = shape.scheduledOut + minutes(shape.taxiOutMinutes);
  const scheduledOn = scheduledOff + minutes(shape.airMinutes);
  const scheduledIn = scheduledOn + minutes(shape.taxiInMinutes);
  const plan = planFor(
    {
      faFlightId: shape.faFlightId,
      scheduledOut: shape.scheduledOut,
      scheduledOff,
      scheduledOn,
      scheduledIn,
      origin: knownAirport(shape.origin),
      destination: knownAirport(shape.destination),
    },
    shape.scenario,
    shape.jitter,
    seed,
  );
  return {
    flight: {
      faFlightId: shape.faFlightId,
      ident: shape.ident,
      airlineIcao: shape.airlineIcao,
      flightNumber: shape.flightNumber,
      origin: shape.origin,
      destination: shape.destination,
      localDate: shape.localDate,
      scheduledOut: shape.scheduledOut,
      scheduledOff,
      scheduledOn,
      scheduledIn,
      aircraftType: shape.aircraftType,
      registration: shape.registration,
      codeshares: shape.codeshares,
      inboundFaFlightId: shape.inboundFaFlightId,
      ...plan.gates,
      scenario: plan.scenario,
      jitter: shape.jitter,
      physical: plan.physical,
      source: shape.source,
    },
    announcements: plan.announcements,
  };
}

/** A timetable line's flight on a local date. */
function fromTemplate(template: Template, localDate: string, seed: string): Made {
  const ident = identOf(template);
  const scheduledOut = departureOf(template, localDate);
  const inbound = TEMPLATES.find((item) => identOf(item) === template.inboundFrom);
  return make(
    {
      faFlightId: faFlightIdOf(ident, scheduledOut),
      ident,
      airlineIcao: template.airline,
      flightNumber: template.number,
      origin: template.origin,
      destination: template.destination,
      localDate,
      scheduledOut,
      taxiOutMinutes: template.taxiOutMinutes,
      airMinutes: template.blockMinutes - template.taxiOutMinutes - template.taxiInMinutes,
      taxiInMinutes: template.taxiInMinutes,
      aircraftType: template.aircraftType,
      registration: template.registration,
      codeshares: template.codeshares ?? [],
      inboundFaFlightId:
        inbound === undefined
          ? null
          : faFlightIdOf(identOf(inbound), departureOf(inbound, localDate)),
      scenario:
        template.scenario !== undefined && isScenario(template.scenario)
          ? template.scenario
          : 'random',
      jitter: true,
      source: 'timetable',
    },
    seed,
  );
}

/** The most days one question makes the timetable for (a year of /schedules is 365). */
const MOST_DAYS = 400;

/** The local dates a question between two instants may touch, a day either side for the zones. */
function datesBetween(from: number, to: number): string[] {
  const first = addDays(new Date(from).toISOString().slice(0, 10), -1);
  const days = Math.min(MOST_DAYS, Math.ceil((to - from) / DAY) + 2);
  return Array.from({ length: days + 1 }, (_, index) => addDays(first, index));
}

/** The timetable's flights on a local date. */
function timetableOn(localDate: string, seed: string): Made[] {
  return TEMPLATES.filter(
    (template) => template.days === undefined || template.days.includes(weekdayOf(localDate)),
  ).map((template) => fromTemplate(template, localDate, seed));
}

/** The timetable's flights leaving between two instants, in the database: each local date once. */
export async function ensureTimetable(
  store: MockStore,
  seed: string,
  from: number,
  to: number,
): Promise<void> {
  await store.makeDates(datesBetween(from, to), (localDate) => timetableOn(localDate, seed));
}

/** What the admin API takes to make a flight (README, "The admin API"). */
export interface NewFlight {
  airline?: string;
  number?: string;
  origin?: string;
  destination?: string;
  /** Scheduled gate out, an instant. */
  departure?: string;
  /** …or this many minutes after `now`. */
  departInMinutes?: number;
  taxiOutMinutes?: number;
  airMinutes?: number;
  taxiInMinutes?: number;
  scenario?: string;
  jitter?: boolean;
  aircraftType?: string;
  registration?: string;
  codeshares?: string[];
}

export class BadRequest extends Error {}

/** The airports the admin API asks for: two different ones from the catalogue. */
function airportsFrom(input: NewFlight): { origin: Airport; destination: Airport } {
  const origin = airportOf(input.origin ?? 'KSFO');
  const destination = airportOf(input.destination ?? 'KLAX');
  if (origin === undefined || destination === undefined || origin.icao === destination.icao) {
    throw new BadRequest('origin and destination: two different airports from the catalogue');
  }
  return { origin, destination };
}

function scenarioFrom(input: NewFlight): Scenario | 'random' {
  const scenario = input.scenario ?? 'on-time';
  if (scenario === 'random' || isScenario(scenario)) {
    return scenario;
  }
  throw new BadRequest(`No scenario ${scenario} (GET /_mock/scenarios)`);
}

/** The scheduled gate out the admin API asks for: an instant, or some minutes after `now`. */
function departureFrom(input: NewFlight, now: number): number {
  let scheduledOut: number;
  if (input.departure === undefined) {
    scheduledOut = now + minutes(input.departInMinutes ?? 60);
  } else {
    scheduledOut = new Date(input.departure).getTime();
    if (Number.isNaN(scheduledOut)) {
      throw new BadRequest('departure: an ISO instant');
    }
  }
  // Whole minutes, as timetables are.
  return Math.round(scheduledOut / 60_000) * 60_000;
}

/** A flight the admin API asks for (not yet stored). */
export function newFlight(seed: string, input: NewFlight, now: number): Made {
  const airline = airlineOf(input.airline ?? 'UAL');
  if (airline === undefined) {
    throw new BadRequest(`No airline ${String(input.airline)} in the catalogue`);
  }
  const number = input.number ?? String(9000 + (hash(String(now)) % 999));
  if (!/^\d{1,4}[A-Z]?$/u.test(number)) {
    throw new BadRequest('number: 1 to 4 digits, perhaps a letter');
  }
  const { origin, destination } = airportsFrom(input);
  const scenario = scenarioFrom(input);
  const scheduledOut = departureFrom(input, now);
  const ident = `${airline.icao}${number}`;
  return make(
    {
      faFlightId: faFlightIdOf(ident, scheduledOut, 'mock-admin'),
      ident,
      airlineIcao: airline.icao,
      flightNumber: number,
      origin: origin.icao,
      destination: destination.icao,
      localDate: localDateOf(new Date(scheduledOut), origin.timeZone),
      scheduledOut,
      taxiOutMinutes: input.taxiOutMinutes ?? 15,
      airMinutes:
        input.airMinutes ??
        Math.max(30, Math.round((milesBetween(origin, destination) / 480) * 60 + 20)),
      taxiInMinutes: input.taxiInMinutes ?? 10,
      aircraftType: input.aircraftType ?? 'B738',
      registration: input.registration ?? `N${String((hash(ident) % 900) + 100)}MK`,
      codeshares: input.codeshares ?? [],
      inboundFaFlightId: null,
      scenario,
      jitter: input.jitter ?? false,
      source: 'admin',
    },
    seed,
  );
}
