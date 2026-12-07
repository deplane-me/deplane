import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { hash } from '../../aeroapi-mock/rng.js';
import { milesBetween } from '../../geo.js';
import { type FakeFlight, flightOn } from './catalog.js';
import {
  DIVERSION_AIRPORT,
  FAKE_AIRPORTS,
  fakeAirport,
  ident as identOf,
  type Template,
  TEMPLATES,
} from './templates.js';

// Any flight number on any day, for preview flights: when no template
// (templates.ts) has an airline+number, one is made up from it, the same
// every time (no state, so the same across restarts). The route, time,
// aircraft and gates come from the airline+number, so it flies the same
// every day; how the day goes (on time, delayed, cancelled, diverted) comes
// from the date too. catalog.ts then works it out at "now" as it does a
// template's, with the same reveal rules. Only airlines the reference seed
// knows (reference/data/airlines.json), numbers 1 to 99999.

/** The seeded airlines' IATA codes, by ICAO code. */
let seeded: Map<string, string | null> | undefined;

function seedAirlines(): Map<string, string | null> {
  seeded ??= new Map(
    z
      .array(z.object({ icao: z.string(), iata: z.string().nullable() }))
      .parse(
        JSON.parse(
          readFileSync(new URL('../../reference/data/airlines.json', import.meta.url), 'utf8'),
        ),
      )
      .map((airline) => [airline.icao, airline.iata]),
  );
  return seeded;
}

/** Where a made-up flight may fly: every catalog airport but the diversion one. */
const AIRPORTS = Object.keys(FAKE_AIRPORTS)
  .filter((icao) => icao !== DIVERSION_AIRPORT)
  .toSorted();

/** Aircraft by how far: short, medium, long. */
const AIRCRAFT = {
  short: ['A320', 'B738', 'A321', 'E175', 'A20N', 'B39M'],
  medium: ['B752', 'A321', 'B739', 'A21N'],
  long: ['B789', 'B77W', 'A359', 'A333', 'B788'],
};

/** The made-up flights' registrations, so aircraftLegs can find them: registration → idents. */
const flown = new Map<string, Set<string>>();

/** The same number for the same text and purpose. */
const pick = (text: string, salt: string, size: number) => hash(`${text}|${salt}`) % size;

/** How a made-up flight's day goes: ~75 % on time, ~20 % delayed, ~4 % cancelled, ~1 % diverted. */
function scenarioOn(ident: string, localDate: string): Template['scenario'] {
  const roll = pick(ident, `day|${localDate}`, 100);
  if (roll < 75) {
    return 'normal';
  }
  if (roll < 95) {
    return 'delayed';
  }
  return roll < 99 ? 'cancelled' : 'diverted';
}

/** A made-up flight's template for an airline+number, or undefined for an airline the seed doesn't know or a number that isn't 1 to 99999. */
function templateOf(airlineIcao: string, flightNumber: string): Template | undefined {
  const airlineIata = seedAirlines().get(airlineIcao);
  const ident = `${airlineIcao}${flightNumber}`;
  if (
    airlineIata === undefined ||
    airlineIata === null ||
    !/^[1-9]\d{0,4}$/u.test(flightNumber) ||
    // A template's own (or its codeshare's) is never made up.
    TEMPLATES.some((each) => identOf(each) === ident || (each.codeshares ?? []).includes(ident))
  ) {
    return undefined;
  }
  const origin = AIRPORTS[pick(ident, 'origin', AIRPORTS.length)] ?? 'KSFO';
  const others = AIRPORTS.filter((icao) => icao !== origin);
  const destination = others[pick(ident, 'destination', others.length)] ?? 'KLAX';
  const miles = milesBetween(fakeAirport(origin), fakeAirport(destination));
  // 06:00 to 22:55 local, on 5-minute steps.
  const departing = 6 * 60 + 5 * pick(ident, 'departs', 204);
  // Gate to gate at about 480 mph, plus taxiing, to the nearest 5 minutes.
  const blockMinutes = Math.round((40 + miles / 8) / 5) * 5;
  const types = miles < 1500 ? AIRCRAFT.short : miles < 4000 ? AIRCRAFT.medium : AIRCRAFT.long;
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const letter = (salt: string) => letters[pick(ident, salt, letters.length)] ?? 'A';
  return {
    airline: airlineIcao,
    airlineIata,
    number: flightNumber,
    origin,
    destination,
    departs: `${String(Math.floor(departing / 60)).padStart(2, '0')}:${String(departing % 60).padStart(2, '0')}`,
    blockMinutes,
    aircraft: types[pick(ident, 'aircraft', types.length)] ?? 'A320',
    registration: `N${100 + pick(ident, 'tail', 900)}${letter('tail1')}${letter('tail2')}`,
    scenario: 'normal',
    gate: `${letter('gate')}${1 + pick(ident, 'gate', 40)}`,
    arrivalGate: `${letter('arrival')}${1 + pick(ident, 'arrival', 40)}`,
    baggage: String(1 + pick(ident, 'baggage', 12)),
  };
}

/**
 * A made-up flight for an airline+number on a local date (see above), the
 * same every time; undefined for an airline the seed doesn't know or a
 * number that isn't 1 to 99999. Its externalId is a template's shape
 * (`FAKE-<ident>-<origin>-<date>`), which synthesizedById reads back.
 */
export function synthesized(
  airlineIcao: string,
  flightNumber: string,
  localDate: string,
): FakeFlight | undefined {
  const template = templateOf(airlineIcao, flightNumber);
  if (template === undefined) {
    return undefined;
  }
  const ident = `${airlineIcao}${flightNumber}`;
  const idents = flown.get(template.registration) ?? new Set<string>();
  flown.set(template.registration, idents.add(ident));
  return flightOn({ ...template, scenario: scenarioOn(ident, localDate) }, localDate);
}

/** The made-up flight an externalId names, if it is one. */
export function synthesizedById(externalId: string): FakeFlight | undefined {
  const parts = /^FAKE-([A-Z]{3})(\d{1,5})-([A-Z]{4})-(\d{4}-\d{2}-\d{2})$/u.exec(externalId);
  if (parts === null) {
    return undefined;
  }
  const [, airline = '', number = '', origin, localDate = ''] = parts;
  const flight = synthesized(airline, number, localDate);
  return flight?.template.origin === origin ? flight : undefined;
}

/** The made-up flights a registration flies on a local date: those asked for since the start. */
export const synthesizedFlying = (registration: string, localDate: string): FakeFlight[] =>
  [...(flown.get(registration) ?? [])].flatMap((ident) => {
    const flight = synthesized(ident.slice(0, 3), ident.slice(3), localDate);
    return flight === undefined ? [] : [flight];
  });
