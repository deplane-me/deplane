import { readFileSync } from 'node:fs';

import { z } from 'zod';

// The usual minimum time to connect, in minutes: how long airlines allow
// between two flights at an airport. Four worldwide defaults, by whether each
// flight is domestic, and what an airline's own page gives for its flights at
// an airport (reference/data/connection-minimums.json; docs/connections.md
// says where each comes from and how to add one). The app carries a copy of
// the same file and the same rule (deplane-ios, UsualMinimum.swift).

/**
 * Where a flight comes from or goes: "domestic" or "international" as seen
 * from the airport between the two, a country ("US") or an airport ("LGA").
 */
const End = z.union([
  z.enum(['domestic', 'international']),
  z.string().regex(/^[A-Z]{2,3}$/u, 'a country or an airport'),
]);
/** From, to, minutes. The first that fits counts. */
const Minimum = z.tuple([End, End, z.number().int().positive()]);
const MinimumsFile = z.strictObject({
  /** Countries a flight between which is a domestic one. */
  areas: z.array(z.array(z.string().length(2)).nonempty()),
  defaults: z.array(Minimum),
  airports: z.array(
    z.strictObject({
      at: z.array(z.string().length(3)).nonempty(),
      /** Both flights have to be one of these (IATA codes). */
      airlines: z.array(z.string().length(2)).nonempty(),
      scope: z.string(),
      source: z.url(),
      checked: z.iso.date(),
      minimums: z.array(Minimum).nonempty(),
    }),
  ),
});

const FILE = MinimumsFile.parse(
  JSON.parse(
    readFileSync(new URL('../reference/data/connection-minimums.json', import.meta.url), 'utf8'),
  ),
);

/** Every usual minimum there is, null (not known) included: what a verdict may have gone by. */
export const EVERY_MINIMUM: (number | null)[] = [
  null,
  ...new Set(
    [...FILE.defaults, ...FILE.airports.flatMap((entry) => entry.minimums)].map(
      ([, , least]) => least,
    ),
  ),
];

/** An airport as the rule needs it: its IATA code and country (ISO 3166). */
export interface Place {
  iata: string | null;
  countryCode: string | null;
}

/** The country, or the first of the area it's in: "AT" for all of Schengen. */
const areaOf = (country: string): string =>
  FILE.areas.find((area) => area.includes(country))?.[0] ?? country;

/**
 * The usual minimum between a flight from `from` landing at `at` and one
 * leaving there for `to`, on these airlines (IATA codes). Null when a country
 * isn't known.
 */
export function usualMinimum(
  { from, at, to }: { from: Place; at: Place; to: Place },
  airlines: (string | null)[],
): number | null {
  if (from.countryCode === null || at.countryCode === null || to.countryCode === null) {
    return null;
  }
  const home = areaOf(at.countryCode);
  const fits = (end: string, place: Place): boolean => {
    const area = areaOf(place.countryCode ?? '');
    if (end === 'domestic' || end === 'international') {
      return (area === home) === (end === 'domestic');
    }
    return end.length === 2 ? area === areaOf(end) : end === place.iata;
  };
  const own = FILE.airports
    .filter((entry) => at.iata !== null && entry.at.includes(at.iata))
    .filter((entry) => airlines.every((code) => code !== null && entry.airlines.includes(code)))
    .flatMap((entry) => entry.minimums);
  const minimum = [...own, ...FILE.defaults].find(
    ([start, end]) => fits(start, from) && fits(end, to),
  );
  return minimum?.[2] ?? null;
}
