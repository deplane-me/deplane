import { CUSTOMERS, PLANES, type RegisteredPlane } from './aircraft-files.js';

// What a plane's own details say of its past: who it was built for, and
// where it came on the line.

export interface BuiltFor {
  customer: string;
  code: string;
  model: string;
  /** The year the customer became part of the flight's airline. */
  joinedYear: number | null;
}

/** Who Boeing built a plane for, when that's another airline than the one it flies for. */
export function builtFor(
  { customerModel }: Pick<RegisteredPlane, 'customerModel'>,
  airlineIcao: string,
): BuiltFor | null {
  const code = customerModel?.slice(5, 7);
  const customer = code === undefined ? undefined : CUSTOMERS[code];
  if (
    customerModel === null ||
    code === undefined ||
    customer === undefined ||
    customer.airline === airlineIcao
  ) {
    return null;
  }
  const { name, joined } = customer;
  return {
    customer: name,
    code,
    model: customerModel,
    joinedYear: joined?.airline === airlineIcao ? joined.year : null,
  };
}

// Airbus numbers the A318 to the A321, the neos among them, as one line.
const A320_FAMILY = /^A(3(18|19|20|21)|(19|20|21)N)$/u;

const A320_SERIALS = new Map<number, number[]>();
for (const { typeCode, built, serialNumber } of PLANES.values()) {
  if (A320_FAMILY.test(typeCode) && built !== null && /^\d+$/u.test(serialNumber ?? '')) {
    A320_SERIALS.set(built, [...(A320_SERIALS.get(built) ?? []), Number(serialNumber)]);
  }
}
for (const serials of A320_SERIALS.values()) {
  serials.sort((a, b) => a - b);
}
const NEWEST_A320 = Math.max(...[...A320_SERIALS.values()].flat());

/** The serial in the middle of a year's. */
function middleOf(year: number): number | undefined {
  const serials = A320_SERIALS.get(year);
  return serials?.[Math.floor(serials.length / 2)];
}

const toHundred = (count: number) => Math.round(count / 100) * 100;

export interface LinePlace {
  /** To the nearest hundred: numbers go to planes before they're built, and a few never were. */
  about: number;
  /** The newest US-registered plane's, as roughly. */
  newest: number;
}

/**
 * About how many A320-family jets came before this one, by its serial number.
 * Null for another type, and when the number doesn't fit the year it was
 * built: the registry has a few wrong.
 */
export function placeOnLine({
  typeCode,
  built,
  serialNumber,
}: Pick<RegisteredPlane, 'typeCode' | 'built' | 'serialNumber'>): LinePlace | null {
  if (!A320_FAMILY.test(typeCode) || built === null || !/^\d+$/u.test(serialNumber ?? '')) {
    return null;
  }
  const serial = Number(serialNumber);
  const fits = serial > (middleOf(built - 2) ?? 0) && serial < (middleOf(built + 2) ?? Infinity);
  return fits && serial >= 100
    ? { about: toHundred(serial), newest: toHundred(NEWEST_A320) }
    : null;
}
