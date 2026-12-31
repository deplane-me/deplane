import type { Seats } from '../observation.js';

// Made-up but typical cabins for the fakes' aircraft types (the fake
// provider and the AeroAPI mock), as an airline would file them: US-style
// domestic first in business, premium economy in economy. A type not here
// has none, as FlightAware answers when it doesn't know.

const CABINS: Record<string, readonly [first: number, business: number, economy: number]> = {
  A320: [0, 12, 138],
  A321: [0, 20, 171],
  A339: [0, 29, 252],
  A388: [14, 76, 399],
  B737: [0, 12, 114],
  B738: [0, 16, 150],
  B739: [0, 16, 162],
  B38M: [0, 16, 150],
  B39M: [0, 20, 159],
  B748: [8, 80, 276],
  B772: [0, 50, 226],
  B77W: [8, 42, 304],
  B789: [0, 48, 209],
  E75L: [0, 12, 64],
};

/** A type's typical cabins, or null for one the fakes don't know. */
export function typicalSeats(typeCode: string): Seats | null {
  const cabins = CABINS[typeCode];
  return cabins === undefined
    ? null
    : { first: cabins[0], business: cabins[1], economy: cabins[2] };
}
