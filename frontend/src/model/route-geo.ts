// A flight's route on a map: the great circle between its airports, where
// along it the plane is, and the box to frame. Plain spherical geometry on
// [longitude, latitude] pairs, as GeoJSON and MapLibre take them. A route
// that crosses the antimeridian keeps going past ±180° rather than jumping
// back, so the line is drawn the short way round.

/** [longitude, latitude], in degrees. */
export type LngLat = [number, number];

const RADIANS = Math.PI / 180;

const toVector = ([lng, lat]: LngLat): [number, number, number] => [
  Math.cos(lat * RADIANS) * Math.cos(lng * RADIANS),
  Math.cos(lat * RADIANS) * Math.sin(lng * RADIANS),
  Math.sin(lat * RADIANS),
];

const fromVector = ([x, y, z]: [number, number, number]): LngLat => [
  Math.atan2(y, x) / RADIANS,
  Math.atan2(z, Math.hypot(x, y)) / RADIANS,
];

/** The angle between two points at the earth's centre, in radians. */
function arc(from: LngLat, to: LngLat): number {
  const [a, b] = [toVector(from), toVector(to)];
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.acos(Math.min(1, Math.max(-1, dot)));
}

/** The point a share (0–1) of the way along the great circle from one point to another. */
export function along(from: LngLat, to: LngLat, share: number): LngLat {
  const angle = arc(from, to);
  if (angle === 0) {
    return from;
  }
  const [a, b] = [toVector(from), toVector(to)];
  const k1 = Math.sin((1 - share) * angle) / Math.sin(angle);
  const k2 = Math.sin(share * angle) / Math.sin(angle);
  return fromVector([k1 * a[0] + k2 * b[0], k1 * a[1] + k2 * b[1], k1 * a[2] + k2 * b[2]]);
}

/**
 * Longitudes made continuous: each within 180° of the one before, so a line
 * across the antimeridian runs on to 190° instead of jumping to -170°.
 */
export function unwrap(points: readonly LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (const [lng, lat] of points) {
    const before = out.at(-1)?.[0];
    let next = lng;
    if (before !== undefined) {
      while (next - before > 180) {
        next -= 360;
      }
      while (next - before < -180) {
        next += 360;
      }
    }
    out.push([next, lat]);
  }
  return out;
}

/** The great circle from one point to another as `steps` + 1 points, continuous in longitude. */
export function greatCircle(from: LngLat, to: LngLat, steps = 64): LngLat[] {
  const points = Array.from({ length: steps + 1 }, (_, index) => along(from, to, index / steps));
  return unwrap(points);
}

/** A longitude moved by whole turns to within 180° of another (to sit on an unwrapped line). */
export function near(lng: number, to: number): number {
  return (
    unwrap([
      [to, 0],
      [lng, 0],
    ])[1]?.[0] ?? lng
  );
}

/**
 * Points on a flat map `width` × `height` (equirectangular, north up),
 * framing them with `pad` on every side and keeping degrees square: SVG
 * coordinates for a map drawn without tiles.
 */
export function project(
  points: readonly LngLat[],
  frame: readonly LngLat[],
  { width, height, pad }: { width: number; height: number; pad: number },
): [number, number][] {
  const [[west, south], [east, north]] = boundsOf(frame);
  const spanX = Math.max(east - west, 1);
  const spanY = Math.max(north - south, 1);
  const scale = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  return points.map(([lng, lat]) => [
    Math.round((offsetX + (lng - west) * scale) * 10) / 10,
    Math.round((offsetY + (north - lat) * scale) * 10) / 10,
  ]);
}

/** The box around some points, [[west, south], [east, north]]. */
export function boundsOf(points: readonly LngLat[]): [LngLat, LngLat] {
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/** An airport on a map: its code and where it is. */
export interface MapPlace {
  code: string;
  at: LngLat;
}

/** A route as a map draws it. */
export interface Drawn {
  /** The great circle, continuous in longitude. */
  line: LngLat[];
  /** The index of the line's last point flown (0 before it leaves). */
  flownTo: number;
  from: MapPlace;
  /** Where it lands, on the line's side of the antimeridian. */
  to: MapPlace;
  plane: LngLat | null;
}

/** The index of the line's point nearest a point. */
function nearest(line: readonly LngLat[], point: LngLat): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [index, [lng, lat]] of line.entries()) {
    const distance = Math.hypot(lng - point[0], lat - point[1]);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * A route to draw: the great circle between the airports, the plane where it
 * was seen (or `share` of the way along, for 'along'), moved to the line's
 * side of the antimeridian, and how much of the line it has flown.
 */
export function drawRoute(
  from: MapPlace,
  to: MapPlace,
  plane: LngLat | 'along' | null,
  share: number,
): Drawn {
  const line = greatCircle(from.at, to.at);
  const at = plane === 'along' ? along(from.at, to.at, Math.min(1, Math.max(0, share))) : plane;
  const here: LngLat | null = at === null ? null : [near(at[0], from.at[0]), at[1]];
  return {
    line,
    flownTo: here === null ? 0 : nearest(line, here),
    from,
    to: { ...to, at: line.at(-1) ?? to.at },
    plane: here,
  };
}
