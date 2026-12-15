import type { LonLat } from './layout.js';

// Plane geometry over an airport's few kilometres: points as [longitude,
// latitude], measured in metres on a flat projection about each point's
// latitude (near enough at an airport's scale). Plain functions (geometry.spec.ts).

const METRES_PER_DEGREE_LATITUDE = 110_540;
const METRES_PER_DEGREE_LONGITUDE = 111_320;

/** How near a point may be to an outline's edge to count as on it: shared corners, rounding. */
const ON_EDGE_METRES = 0.5;

const same = (a: LonLat, b: LonLat): boolean => a[0] === b[0] && a[1] === b[1];

/** A ring: at least a triangle, ending where it starts. */
export const isClosed = (ring: LonLat[]): boolean =>
  ring.length >= 4 && same(ring[0] ?? [0, 0], ring.at(-1) ?? [1, 1]);

/** `from` → `to` in metres, east and north. */
function offset(from: LonLat, to: LonLat): [number, number] {
  const scale = Math.cos((from[1] * Math.PI) / 180) * METRES_PER_DEGREE_LONGITUDE;
  return [(to[0] - from[0]) * scale, (to[1] - from[1]) * METRES_PER_DEGREE_LATITUDE];
}

/**
 * Ways stitched end to end into closed rings, as a multipolygon's members
 * make its outlines: a way may run either way round. What can't be closed
 * is dropped.
 */
export function stitch(ways: LonLat[][]): LonLat[][] {
  const parts = ways.filter((way) => way.length > 1).map((way) => [...way]);
  const rings: LonLat[][] = [];
  for (let ring = parts.shift(); ring !== undefined; ring = parts.shift()) {
    let joined = true;
    while (!isClosed(ring) && joined) {
      joined = false;
      const start = ring[0];
      const end = ring.at(-1);
      if (start === undefined || end === undefined) {
        break;
      }
      for (const [index, part] of parts.entries()) {
        const first = part[0] ?? start;
        const last = part.at(-1) ?? start;
        let next: LonLat[] | undefined;
        if (same(first, end)) {
          next = [...ring, ...part.slice(1)];
        } else if (same(last, end)) {
          next = [...ring, ...part.toReversed().slice(1)];
        } else if (same(last, start)) {
          next = [...part.slice(0, -1), ...ring];
        } else if (same(first, start)) {
          next = [...part.toReversed().slice(0, -1), ...ring];
        }
        if (next !== undefined) {
          ring = next;
          parts.splice(index, 1);
          joined = true;
          break;
        }
      }
    }
    if (isClosed(ring)) {
      rings.push(ring);
    }
  }
  return rings;
}

/** Whether the point is inside the ring (its edge undecided: see `within`). */
function inside(point: LonLat, ring: LonLat[]): boolean {
  const [x, y] = point;
  let crossings = false;
  for (let index = 1; index < ring.length; index += 1) {
    const [x1, y1] = ring[index - 1] ?? point;
    const [x2, y2] = ring[index] ?? point;
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) {
      crossings = !crossings;
    }
  }
  return crossings;
}

/** Metres from the point to the nearest edge of the ring (or line). */
export function distanceTo(point: LonLat, ring: LonLat[]): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (let index = 1; index < ring.length; index += 1) {
    const [ax, ay] = offset(point, ring[index - 1] ?? point);
    const [bx, by] = offset(point, ring[index] ?? point);
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const along = length === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length));
    nearest = Math.min(nearest, Math.hypot(ax + along * dx, ay + along * dy));
  }
  return nearest;
}

/** Whether the point is inside the ring or on its edge. */
export const within = (point: LonLat, ring: LonLat[]): boolean =>
  inside(point, ring) || distanceTo(point, ring) <= ON_EDGE_METRES;

/** Whether every corner of `ring` is inside `outline` or on its edge. */
export const ringWithin = (ring: LonLat[], outline: LonLat[]): boolean =>
  ring.every((point) => within(point, outline));

/** Which way p → q → r turns: 1 left, -1 right, 0 straight on. */
const turn = (p: LonLat, q: LonLat, r: LonLat): number =>
  Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));

/** Whether segments a–b and c–d cross (or touch). */
function crosses(a: LonLat, b: LonLat, c: LonLat, d: LonLat): boolean {
  return turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b);
}

/** Metres between two outlines: 0 when they touch or overlap, else their nearest corner to edge. */
export function gapBetween(a: LonLat[], b: LonLat[]): number {
  if (a.some((point) => within(point, b)) || b.some((point) => within(point, a))) {
    return 0;
  }
  for (let i = 1; i < a.length; i += 1) {
    for (let j = 1; j < b.length; j += 1) {
      if (crosses(a[i - 1] ?? [0, 0], a[i] ?? [0, 0], b[j - 1] ?? [0, 0], b[j] ?? [0, 0])) {
        return 0;
      }
    }
  }
  return Math.min(
    ...a.map((point) => distanceTo(point, b)),
    ...b.map((point) => distanceTo(point, a)),
  );
}

/** How far a step along an edge goes when measuring what it shares, in metres. */
const STEP_METRES = 1;

/** Metres of `ring`'s edge that run inside `outline` or within `metres` of its edge. */
export function sharedEdge(ring: LonLat[], outline: LonLat[], metres: number): number {
  let shared = 0;
  for (let index = 1; index < ring.length; index += 1) {
    const from = ring[index - 1] ?? [0, 0];
    const to = ring[index] ?? from;
    const [dx, dy] = offset(from, to);
    const length = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(length / STEP_METRES));
    for (let step = 0; step < steps; step += 1) {
      const along = (step + 0.5) / steps;
      const point: LonLat = [
        from[0] + (to[0] - from[0]) * along,
        from[1] + (to[1] - from[1]) * along,
      ];
      if (within(point, outline) || distanceTo(point, outline) <= metres) {
        shared += length / steps;
      }
    }
  }
  return shared;
}

/** The middle of a ring's corners (its closing point counted once). */
export function centreOf(ring: LonLat[]): LonLat {
  const corners = isClosed(ring) ? ring.slice(1) : ring;
  const sum = corners.reduce<LonLat>((total, [x, y]) => [total[0] + x, total[1] + y], [0, 0]);
  return corners.length === 0 ? [0, 0] : [sum[0] / corners.length, sum[1] / corners.length];
}

/** Metres between two points. */
export const metresBetween = (a: LonLat, b: LonLat): number => Math.hypot(...offset(a, b));

/** A ring's area in square metres. */
export function areaOf(ring: LonLat[]): number {
  const origin = ring[0];
  if (origin === undefined) {
    return 0;
  }
  let twice = 0;
  for (let index = 1; index < ring.length; index += 1) {
    const [x1, y1] = offset(origin, ring[index - 1] ?? origin);
    const [x2, y2] = offset(origin, ring[index] ?? origin);
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}
