// A made-up airport layout in Overpass's JSON shape (`out geom meta`), for
// the layout tests: two terminals, a dozen gates and two stands, a jet
// bridge, an apron, a runway and two taxiways. Drawn by hand on a grid near
// JFK, not taken from OpenStreetMap. Its gates include those the fake
// provider's flights use at KJFK (B24 and 8: src/providers/fake/templates.ts).

type LonLat = [number, number];

const geometry = (points: LonLat[]) => points.map(([lon, lat]) => ({ lat, lon }));

const node = (
  id: number,
  tags: Record<string, string>,
  [lon, lat]: LonLat,
  timestamp?: string,
) => ({
  type: 'node' as const,
  id,
  lat,
  lon,
  ...(timestamp === undefined ? {} : { timestamp }),
  tags,
});

const way = (id: number, tags: Record<string, string>, points: LonLat[], timestamp?: string) => ({
  type: 'way' as const,
  id,
  ...(timestamp === undefined ? {} : { timestamp }),
  geometry: geometry(points),
  tags,
});

/** A box from its south-west to its north-east corner, closed. */
const box = ([west, south]: LonLat, [east, north]: LonLat): LonLat[] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];

/**
 * Terminal 4: a multipolygon whose outline is two ways (the second drawn
 * the other way round) with a courtyard. Terminal 8: a way, with a second,
 * misspelt outline ("Terminl 8") inside it.
 */
export const OVERPASS_FIXTURE = {
  version: 0.6,
  generator: 'made up for the tests',
  elements: [
    node(2001, { aeroway: 'gate', ref: 'B24' }, [-73.787, 40.6415], '2026-03-01T10:00:00Z'),
    node(2002, { aeroway: 'gate', ref: ' Gate b 22 ' }, [-73.7865, 40.6425]),
    node(2003, { aeroway: 'gate', ref: '31B' }, [-73.7765, 40.6475]),
    node(2004, { aeroway: 'gate', ref: '31A' }, [-73.777, 40.647]),
    node(2005, { aeroway: 'gate', ref: '8' }, [-73.7785, 40.6475]),
    // A second B24: the first by id is kept.
    node(2006, { aeroway: 'gate', ref: 'B24' }, [-73.7861, 40.6411]),
    // No ref: not a gate anyone can be sent to.
    node(2007, { aeroway: 'gate' }, [-73.787, 40.642]),
    // Outside Terminal 8, about 85 m east: it's put in Terminal 8.
    node(2008, { aeroway: 'gate', ref: 'C1' }, [-73.775, 40.6475]),
    // Far from either: no terminal.
    node(2009, { aeroway: 'gate', ref: 'Z9' }, [-73.76, 40.6475]),
    // More in each terminal: enough gates for a server to serve it (verdict.ts).
    node(2010, { aeroway: 'gate', ref: 'B26' }, [-73.7875, 40.6405]),
    node(2011, { aeroway: 'gate', ref: 'B28' }, [-73.7865, 40.6405]),
    node(2012, { aeroway: 'gate', ref: '32' }, [-73.7795, 40.6485]),
    node(2013, { aeroway: 'gate', ref: '33' }, [-73.7765, 40.6485]),
    node(2014, { aeroway: 'gate', ref: '10' }, [-73.7795, 40.6465]),
    node(3001, { aeroway: 'parking_position', ref: '40' }, [-73.785, 40.645]),
    way(3002, { aeroway: 'parking_position', ref: '41' }, [
      [-73.784, 40.645],
      [-73.7838, 40.6452],
    ]),
    way(
      1001,
      { aeroway: 'terminal', building: 'yes', name: 'Terminal 8' },
      box([-73.78, 40.646], [-73.776, 40.649]),
    ),
    way(
      1002,
      { aeroway: 'terminal', building: 'yes', name: 'Terminl 8' },
      box([-73.779, 40.647], [-73.778, 40.648]),
    ),
    {
      type: 'relation' as const,
      id: 9001,
      timestamp: '2026-05-01T09:30:00Z',
      members: [
        {
          type: 'way',
          ref: 1101,
          role: 'outer',
          geometry: geometry([
            [-73.79, 40.64],
            [-73.786, 40.64],
            [-73.786, 40.643],
          ]),
        },
        {
          type: 'way',
          ref: 1102,
          role: 'outer',
          geometry: geometry([
            [-73.79, 40.64],
            [-73.79, 40.643],
            [-73.786, 40.643],
          ]),
        },
        {
          type: 'way',
          ref: 1103,
          role: 'inner',
          geometry: geometry(box([-73.789, 40.641], [-73.788, 40.642])),
        },
      ],
      tags: { aeroway: 'terminal', name: 'Terminal 4', type: 'multipolygon' },
    },
    way(
      4001,
      { aeroway: 'jet_bridge' },
      [
        [-73.787, 40.6415],
        [-73.7868, 40.6435],
      ],
      '2026-06-15T12:00:00Z',
    ),
    // The street side: a door to each terminal, one onto the apron, a station and a taxi rank.
    node(7001, { entrance: 'yes' }, [-73.788, 40.64]),
    node(7002, { entrance: 'main' }, [-73.778, 40.649]),
    node(7003, { entrance: 'yes' }, [-73.789, 40.643]),
    node(
      7004,
      { railway: 'station', network: 'Airport Train', name: 'Terminal 4' },
      [-73.788, 40.6395],
    ),
    node(7005, { amenity: 'taxi' }, [-73.7875, 40.6397]),
    way(5001, { aeroway: 'apron', name: 'Apron A' }, box([-73.792, 40.643], [-73.774, 40.646])),
    way(6001, { aeroway: 'runway', ref: '4L/22R', width: '61' }, [
      [-73.8, 40.63],
      [-73.77, 40.635],
    ]),
    way(6002, { aeroway: 'taxiway', ref: 'A', width: '23 m' }, [
      [-73.795, 40.637],
      [-73.775, 40.639],
    ]),
    way(6003, { aeroway: 'taxiway', ref: 'B' }, [
      [-73.795, 40.6375],
      [-73.785, 40.6385],
    ]),
  ],
};
