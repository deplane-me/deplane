import { readFileSync } from 'node:fs';

import { z } from 'zod';

// US-registered airliners, from the FAA's registry (reference/data/aircraft.json,
// built by scripts/build-aircraft.ts, which says what's kept), and how many of
// each type were delivered worldwide (reference/data/aircraft-fleets.json,
// kept by hand). Bundled, so nothing here asks the provider.

const PlanesFile = z.strictObject({
  asOf: z.iso.date(),
  columns: z.array(z.string()),
  rows: z.array(
    z.tuple([
      z.string(),
      z.string(),
      z.number().int().nullable(),
      z.iso.date().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.string().nullable(),
      z.number().int().nullable(),
      z.string().nullable(),
    ]),
  ),
});

const FleetsFile = z.strictObject({
  /** Airlines' types whose count here agrees with the fleet the airline publishes. */
  checkedFleets: z.record(z.string(), z.array(z.string())),
  types: z.record(
    z.string(),
    z.strictObject({
      delivered: z.number().int().positive(),
      by: z.string(),
      asOf: z.iso.date(),
      source: z.url(),
    }),
  ),
});

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`data/${name}`, import.meta.url), 'utf8'));

export interface RegisteredPlane {
  registration: string;
  typeCode: string;
  built: number | null;
  /** The day the FAA certified it as airworthy: about when it was delivered, for one bought new. */
  certifiedOn: string | null;
  serialNumber: string | null;
  /** Its Mode S address, in hex. */
  transponderCode: string | null;
  engine: { maker: string; name: string; thrustPounds: number | null } | null;
  /** The US airline it flies for (ICAO), where that's known. */
  airline: string | null;
}

const planesFile = PlanesFile.parse(read('aircraft.json'));
const fleetsFile = FleetsFile.parse(read('aircraft-fleets.json'));

const PLANES = new Map<string, RegisteredPlane>(
  planesFile.rows.map(
    ([
      registration,
      typeCode,
      built,
      certifiedOn,
      serialNumber,
      transponderCode,
      maker,
      name,
      thrustPounds,
      airline,
    ]) => [
      registration,
      {
        registration,
        typeCode,
        built,
        certifiedOn,
        serialNumber,
        transponderCode,
        engine: maker === null || name === null ? null : { maker, name, thrustPounds },
        airline,
      },
    ],
  ),
);

const BY_TYPE = new Map<string, RegisteredPlane[]>();
for (const plane of PLANES.values()) {
  const same = BY_TYPE.get(plane.typeCode);
  if (same === undefined) {
    BY_TYPE.set(plane.typeCode, [plane]);
  } else {
    same.push(plane);
  }
}

/** The engines fitted to `planes`, the most fitted first. */
function enginesOf(planes: readonly RegisteredPlane[]): TypeFleet['engines'] {
  const counts = new Map<string, TypeFleet['engines'][number]>();
  for (const { engine } of planes) {
    if (engine !== null) {
      const { maker, name } = engine;
      const key = `${maker} ${name}`;
      counts.set(key, { maker, name, registered: (counts.get(key)?.registered ?? 0) + 1 });
    }
  }
  return [...counts.values()].toSorted((a, b) => b.registered - a.registered);
}

/** The day the registry was read. */
export const REGISTRY_AS_OF: string = planesFile.asOf;

/**
 * The plane with this tail number. Undefined when it isn't US-registered, or
 * when the registry has another type on it: a tail number is used again, so
 * that's another plane.
 */
export function registeredPlane(
  registration: string,
  typeCode: string | null,
): RegisteredPlane | undefined {
  const plane = PLANES.get(registration);
  return typeCode === null || plane?.typeCode === typeCode ? plane : undefined;
}

/**
 * The day a plane was certified, when that was as new. One bought secondhand
 * is certified again, years after it was built.
 */
const certifiedNewOn = ({ built, certifiedOn }: RegisteredPlane): string | null =>
  built !== null && certifiedOn !== null && Number(certifiedOn.slice(0, 4)) - built <= 1
    ? certifiedOn
    : null;

/** Whether `a` came before `b`: by the year each was built, then the day certified; undefined when that can't tell. */
function isOlder(a: RegisteredPlane, b: RegisteredPlane): boolean | undefined {
  if (a.built !== null && b.built !== null && a.built !== b.built) {
    return a.built < b.built;
  }
  const [first, second] = [certifiedNewOn(a), certifiedNewOn(b)];
  return first === null || second === null ? undefined : first < second;
}

/** 16 for the 16th oldest of `planes`; null when a date that's missing could change it. */
export function rankByAge(
  plane: RegisteredPlane,
  planes: readonly RegisteredPlane[],
): number | null {
  let older = 0;
  for (const other of planes) {
    if (other.registration !== plane.registration) {
      const before = isOlder(other, plane);
      if (before === undefined) {
        return null;
      }
      older += before ? 1 : 0;
    }
  }
  return older + 1;
}

export interface TypeFleet {
  /** US-registered planes of the type. */
  registered: number;
  /** The airline's of those; null when its count isn't one to trust. */
  airlineRegistered: number | null;
  /** Where the plane comes among the airline's by age, oldest first. */
  airlineRank: number | null;
  /** By the year they were built, every year from the first to the last. Planes with no year aren't in it. */
  years: { year: number; registered: number; airlineRegistered: number | null }[];
  engines: { maker: string; name: string; registered: number }[];
  delivered: { count: number; by: string; asOf: string } | null;
}

/** The planes of a type, and where `plane` comes among them; undefined for a type neither file has. */
export function typeFleet(
  typeCode: string,
  airlineIcao: string,
  plane?: RegisteredPlane,
): TypeFleet | undefined {
  const planes = BY_TYPE.get(typeCode) ?? [];
  const delivered = fleetsFile.types[typeCode];
  if (planes.length === 0 && delivered === undefined) {
    return undefined;
  }
  const checked = fleetsFile.checkedFleets[airlineIcao]?.includes(typeCode) ?? false;
  const airlines = checked ? planes.filter((each) => each.airline === airlineIcao) : null;
  const inYear = (among: readonly RegisteredPlane[], year: number) =>
    among.filter((each) => each.built === year).length;
  const built = planes.flatMap((each) => each.built ?? []);
  const first = Math.min(...built);
  return {
    registered: planes.length,
    airlineRegistered: airlines?.length ?? null,
    airlineRank:
      airlines !== null && plane?.airline === airlineIcao ? rankByAge(plane, airlines) : null,
    years:
      built.length === 0
        ? []
        : Array.from({ length: Math.max(...built) - first + 1 }, (_, index) => ({
            year: first + index,
            registered: inYear(planes, first + index),
            airlineRegistered: airlines === null ? null : inYear(airlines, first + index),
          })),
    engines: enginesOf(planes),
    delivered:
      delivered === undefined
        ? null
        : { count: delivered.delivered, by: delivered.by, asOf: delivered.asOf },
  };
}
