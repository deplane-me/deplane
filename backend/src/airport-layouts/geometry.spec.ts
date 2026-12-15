import {
  areaOf,
  centreOf,
  distanceTo,
  gapBetween,
  isClosed,
  metresBetween,
  ringWithin,
  sharedEdge,
  stitch,
  within,
} from './geometry.js';
import type { LonLat } from './layout.js';

const square: LonLat[] = [
  [0, 0],
  [0.001, 0],
  [0.001, 0.001],
  [0, 0.001],
  [0, 0],
];

describe('stitch', () => {
  it('joins ways end to end, whichever way round each runs', () => {
    const rings = stitch([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 1],
        [1, 0],
      ],
      [
        [0, 1],
        [0, 0],
      ],
      [
        [0, 1],
        [1, 1],
      ],
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
    expect(rings.map((ring) => isClosed(ring))).toEqual([true]);
  });

  it('joins a way onto the start too', () => {
    const rings = stitch([
      [
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [
        [0, 1],
        [0, 0],
      ],
      [
        [1, 0],
        [0, 0],
      ],
    ]);
    expect(rings.map((ring) => ring.length)).toEqual([5]);
  });

  it('keeps closed ways as they are and drops what can’t be closed', () => {
    expect(
      stitch([
        square,
        [
          [5, 5],
          [6, 6],
        ],
        [[7, 7]],
      ]),
    ).toEqual([square]);
  });
});

describe('measuring', () => {
  it('knows a point inside, on the edge, or outside', () => {
    expect(within([0.0005, 0.0005], square)).toBe(true);
    expect(within([0.001, 0.0005], square)).toBe(true);
    expect(within([0.002, 0.0005], square)).toBe(false);
  });

  it('measures to the nearest edge in metres', () => {
    // 0.001° of longitude at the equator is about 111 m.
    expect(distanceTo([0.002, 0.0005], square)).toBeCloseTo(111.3, 0);
    expect(distanceTo([0, 0], [[0, 0]])).toBe(Number.POSITIVE_INFINITY);
  });

  it('knows a ring inside another', () => {
    const inner: LonLat[] = [
      [0.0002, 0.0002],
      [0.0008, 0.0002],
      [0.0008, 0.0008],
      [0.0002, 0.0002],
    ];
    expect(ringWithin(inner, square)).toBe(true);
    expect(ringWithin(square, inner)).toBe(false);
    expect(ringWithin(square, square)).toBe(true);
  });

  it('measures the gap between two outlines: 0 touching, overlapping or crossing', () => {
    const beside: LonLat[] = square.map(([x, y]) => [x + 0.001, y]);
    const apart: LonLat[] = square.map(([x, y]) => [x + 0.0011, y]);
    expect(gapBetween(square, beside)).toBe(0);
    expect(gapBetween(square, apart)).toBeCloseTo(11.1, 0);
    // A cross: neither has a corner inside the other, but their edges cross.
    const wide: LonLat[] = [
      [-0.001, 0.0004],
      [0.002, 0.0004],
      [0.002, 0.0006],
      [-0.001, 0.0006],
      [-0.001, 0.0004],
    ];
    expect(gapBetween(square, wide)).toBe(0);
  });

  it('measures how much of an outline runs along another', () => {
    const beside: LonLat[] = square.map(([x, y]) => [x + 0.001, y]);
    // The shared side, 110.5 m, and 10 m of each side running off it.
    expect(sharedEdge(beside, square, 10)).toBeCloseTo(130.5, -1);
    expect(sharedEdge(beside, square, 0)).toBeCloseTo(110.5, -1);
    expect(
      sharedEdge(
        square.map(([x, y]) => [x + 0.005, y]),
        square,
        10,
      ),
    ).toBe(0);
  });

  it('finds a ring’s centre, and metres between points', () => {
    expect(centreOf(square)).toEqual([0.0005, 0.0005]);
    expect(centreOf([])).toEqual([0, 0]);
    expect(metresBetween([0, 0], [0, 0.001])).toBeCloseTo(110.54, 1);
  });

  it('measures an area in square metres', () => {
    expect(areaOf(square)).toBeCloseTo(111.32 * 110.54, -1);
    expect(areaOf([])).toBe(0);
  });
});
