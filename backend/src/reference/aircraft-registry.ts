import { type FleetBasis, FLEETS, PLANES, type RegisteredPlane } from './aircraft-files.js';

// A flight's plane in the FAA's registry, and the others of its type
// (aircraft-files.ts says where they're from).

/** The code a type is filed under here: an E175's own say which wing it has, which the registry doesn't. */
const filedAs = (typeCode: string): string => (/^E75[LS]$/u.test(typeCode) ? 'E175' : typeCode);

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
      counts.set(key, {
        maker,
        name,
        registered: (counts.get(key)?.registered ?? 0) + 1,
      });
    }
  }
  return [...counts.values()].toSorted((a, b) => b.registered - a.registered);
}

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
  return typeCode === null || plane?.typeCode === filedAs(typeCode) ? plane : undefined;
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
  years: {
    year: number;
    registered: number;
    airlineRegistered: number | null;
  }[];
  engines: { maker: string; name: string; registered: number }[];
  delivered: {
    count: number;
    by: string;
    asOf: string;
    airlines: {
      basis: FleetBasis;
      asOf: string;
      most: { name: string; count: number; color: string }[];
    } | null;
  } | null;
}

const inYear = (among: readonly RegisteredPlane[], year: number) =>
  among.filter((each) => each.built === year).length;

/** The planes of a type, and where `plane` comes among them; undefined for a type neither file has. */
export function typeFleet(
  typeCode: string,
  airlineIcao: string,
  plane?: RegisteredPlane,
): TypeFleet | undefined {
  const type = filedAs(typeCode);
  const planes = BY_TYPE.get(type) ?? [];
  const delivered = FLEETS.types[type];
  if (planes.length === 0 && delivered === undefined) {
    return undefined;
  }
  const checked = FLEETS.checkedFleets[airlineIcao]?.includes(type) ?? false;
  const airlines = checked ? planes.filter((each) => each.airline === airlineIcao) : null;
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
        : {
            count: delivered.delivered,
            by: delivered.by,
            asOf: delivered.asOf,
            airlines: delivered.airlines ?? null,
          },
  };
}
