import type { Point } from '../../geo.js';
import type { Position } from '../provider.js';

// Made-up positions for a plane taxiing, for the fake provider and the
// AeroAPI mock: a bent path of about 2 km from the airport's own coordinates
// out to where a runway might start, or back in along it. It doesn't follow
// the airport's real taxiways. Deterministic: a pure function of its times.

/** Metres east and north of the airport's coordinates. */
interface Spot {
  east: number;
  north: number;
}

/** The path out. */
const PATH: readonly Spot[] = [
  { east: 0, north: 0 },
  { east: 0, north: -300 },
  { east: 1100, north: -300 },
  { east: 1400, north: 200 },
];

/** How often FlightAware has a point for a plane on the ground, near enough. */
const EVERY_MS = 15_000;
const METRES_PER_DEGREE = 111_320;
const MPH_PER_METRE_A_SECOND = 2.237;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const lengthOf = (from: Spot, to: Spot) => Math.hypot(to.east - from.east, to.north - from.north);

/** The place `metres` along a path, and which way it's going there, in degrees from north. */
function along(path: readonly Spot[], metres: number) {
  let left = metres;
  let place = { east: 0, north: 0, heading: 0 };
  for (const [index, to] of path.entries()) {
    const from = path[index - 1];
    if (from === undefined) {
      continue;
    }
    const length = lengthOf(from, to);
    const share = Math.min(1, left / length);
    const heading = (Math.atan2(to.east - from.east, to.north - from.north) * 180) / Math.PI;
    place = {
      east: from.east + (to.east - from.east) * share,
      north: from.north + (to.north - from.north) * share,
      heading: Math.round((heading + 360) % 360),
    };
    if (left <= length) {
      break;
    }
    left -= length;
  }
  return place;
}

/**
 * Where a plane taxiing at `airport` from `from` to `to` has been seen by
 * `now`, oldest first: `out` to the runway, or `in` from it.
 */
export function taxiTrack(
  airport: Point,
  way: 'out' | 'in',
  span: { from: Date; to: Date },
  now: Date,
): Position[] {
  const path = way === 'out' ? PATH : PATH.toReversed();
  const whole = path.reduce((sum, spot, index) => sum + lengthOf(path[index - 1] ?? spot, spot), 0);
  const start = span.from.getTime();
  const taxi = span.to.getTime() - start;
  const seen = Math.min(now.getTime(), span.to.getTime()) - start;
  if (seen < 0 || taxi <= 0) {
    return [];
  }
  const metresPerLongitude = METRES_PER_DEGREE * Math.cos(radians(airport.latitude));
  return Array.from({ length: Math.floor(seen / EVERY_MS) + 1 }, (_, index) => {
    const after = index * EVERY_MS;
    const { east, north, heading } = along(path, (whole * after) / taxi);
    return {
      at: new Date(start + after),
      latitude: airport.latitude + north / METRES_PER_DEGREE,
      longitude: airport.longitude + east / metresPerLongitude,
      altitudeFeet: 0,
      groundSpeedMph: Math.round((whole / (taxi / 1000)) * MPH_PER_METRE_A_SECOND),
      heading,
    };
  });
}
