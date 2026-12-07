import {
  along,
  boundsOf,
  drawRoute,
  greatCircle,
  type LngLat,
  near,
  project,
  unwrap,
} from './route-geo.ts';

const EWR: LngLat = [-74.1687, 40.6925];
const SFO: LngLat = [-122.375, 37.619];
const SYD: LngLat = [151.177, -33.9461];
const HNL: LngLat = [-157.922, 21.3187];

const rounded = ([lng, lat]: LngLat): LngLat => [
  Math.round(lng * 10) / 10,
  Math.round(lat * 10) / 10,
];

describe('a route on a map', () => {
  it('goes along the great circle', () => {
    expect(rounded(along(EWR, SFO, 0))).toEqual(rounded(EWR));
    expect(rounded(along(EWR, SFO, 1))).toEqual(rounded(SFO));
    // Halfway from Newark to San Francisco is north of both: the great circle bows to the pole.
    const [lng, lat] = along(EWR, SFO, 0.5);
    expect(lng).toBeGreaterThan(-100);
    expect(lng).toBeLessThan(-96);
    expect(lat).toBeGreaterThan(40.7);
    // The same point both ends: there.
    expect(along(EWR, EWR, 0.5)).toEqual(EWR);
  });

  it('draws the short way across the antimeridian, without a jump', () => {
    const line = greatCircle(SYD, HNL, 16);
    expect(line).toHaveLength(17);
    // Eastward all the way, from Sydney's 151° to Honolulu as 202°, not -158°.
    const lngs = line.map(([lng]) => Math.round(lng));
    expect(lngs).toEqual(lngs.toSorted((a, b) => a - b));
    expect([lngs.at(0), lngs.at(-1)]).toEqual([151, 202]);
    expect(
      unwrap([
        [170, 0],
        [-170, 0],
        [175, 0],
      ]),
    ).toEqual([
      [170, 0],
      [190, 0],
      [175, 0],
    ]);
    expect(
      unwrap([
        [-170, 0],
        [170, 0],
      ]),
    ).toEqual([
      [-170, 0],
      [-190, 0],
    ]);
    expect(near(-158, 151)).toBe(202);
    expect(near(10, 20)).toBe(10);
  });

  it('frames the points on a flat map, north up and degrees square', () => {
    expect(
      boundsOf([
        [0, 0],
        [10, -5],
        [4, 8],
      ]),
    ).toEqual([
      [0, -5],
      [10, 8],
    ]);
    const frame: LngLat[] = [
      [0, 0],
      [20, 10],
    ];
    // 20° wide by 10° high in 200 × 200 with no pad: 10 px a degree, centred up and down.
    expect(
      project(
        [
          [0, 10],
          [20, 0],
          [10, 5],
        ],
        frame,
        { width: 200, height: 200, pad: 0 },
      ),
    ).toEqual([
      [0, 50],
      [200, 150],
      [100, 100],
    ]);
  });

  it('puts the plane where it was seen, or along the line, and counts what was flown', () => {
    const from = { code: 'SYD', at: SYD };
    const to = { code: 'HNL', at: HNL };
    const before = drawRoute(from, to, null, 0);
    expect(before.plane).toBeNull();
    expect(before.flownTo).toBe(0);
    expect(Math.round(before.to.at[0])).toBe(202);
    const half = drawRoute(from, to, 'along', 0.5);
    expect(half.flownTo).toBe(32);
    // Seen past the antimeridian (-170°): moved to the line's side of it, 190°.
    const seen = drawRoute(from, to, [-170, 0], 0.5);
    expect(seen.plane?.[0]).toBe(190);
    expect(seen.flownTo).toBeGreaterThan(32);
    // A share past the ends is clamped.
    expect(drawRoute(from, to, 'along', 2).flownTo).toBe(64);
  });
});
