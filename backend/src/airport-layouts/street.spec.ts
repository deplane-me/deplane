import type { LonLat } from './layout.js';
import { normalizeLayout } from './normalize.js';
import { OverpassAnswer } from './overpass.js';

// Made-up airports near the equator, where 0.0001° is about 11 m.

let nextId = 1;
const at = ([lon, lat]: LonLat) => ({ lat, lon });

const node = (tags: Record<string, string>, point: LonLat) => ({
  type: 'node' as const,
  id: nextId++,
  ...at(point),
  tags,
});

const box = (tags: Record<string, string>, [west, south]: LonLat, [east, north]: LonLat) => ({
  type: 'way' as const,
  id: nextId++,
  geometry: [
    at([west, south]),
    at([east, south]),
    at([east, north]),
    at([west, north]),
    at([west, south]),
  ],
  tags,
});

const door = (point: LonLat, tags: Record<string, string> = {}) =>
  node({ entrance: 'yes', ...tags }, point);
const gate = (ref: string, point: LonLat) => node({ aeroway: 'gate', ref }, point);
const station = (name: string, point: LonLat, tags: Record<string, string> = {}) =>
  node({ railway: 'station', network: 'Airport Train', name, ...tags }, point);

/** Terminal 1, about 220 m by 110, its road to the south and its gate and apron to the north. */
const TERMINAL_1 = [
  box({ aeroway: 'terminal', name: 'Terminal 1' }, [0, 0], [0.002, 0.001]),
  gate('1', [0.001, 0.001]),
  box({ aeroway: 'apron' }, [0, 0.00105], [0.002, 0.002]),
];

const streetAt = (...elements: unknown[]) => {
  const { layout } = normalizeLayout(OverpassAnswer.parse({ elements }));
  return {
    doors: layout.doors?.map((each) => [each.terminal, each.coordinates]),
    stations: layout.stations?.map((each) => [each.name, each.network]),
    taxis: layout.taxis?.map((each) => [each.name, each.coordinates]),
  };
};

describe('the doors from the street', () => {
  it('keeps a door on a terminal’s outline or just outside it, with the terminal’s name', () => {
    const { doors } = streetAt(
      ...TERMINAL_1,
      door([0.0005, 0]),
      door([0.0015, -0.0001], { entrance: 'main' }),
      door([0.0005, -0.0003]),
    );
    expect(doors).toEqual([
      ['Terminal 1', [0.0005, 0]],
      ['Terminal 1', [0.0015, -0.0001]],
    ]);
  });

  it('drops one by a gate, a jet bridge or an apron: it opens on the airside', () => {
    const { doors } = streetAt(
      ...TERMINAL_1,
      door([0.0012, 0.0009]),
      door([0.0019, 0.001]),
      door([0, 0.0002]),
      {
        type: 'way',
        id: nextId++,
        geometry: [at([-0.0002, 0.0002]), at([-0.0004, 0.0002])],
        tags: { aeroway: 'jet_bridge' },
      },
    );
    expect(doors).toEqual([]);
  });

  it('drops a loading dock, a station’s way in and one closed to passengers', () => {
    const { doors } = streetAt(
      ...TERMINAL_1,
      door([0.0005, 0], { amenity: 'loading_dock' }),
      door([0.0006, 0], { network: 'Airport Train' }),
      door([0.0007, 0], { access: 'private' }),
      door([0.0008, 0], { entrance: 'emergency' }),
    );
    expect(doors).toEqual([]);
  });

  it('leaves out a building with no gates while a terminal with gates has doors', () => {
    const cargo = box({ aeroway: 'terminal', name: 'Cargo' }, [0.01, 0], [0.012, 0.001]);
    const { doors } = streetAt(...TERMINAL_1, cargo, door([0.0005, 0]), door([0.011, 0]));
    expect(doors).toEqual([['Terminal 1', [0.0005, 0]]]);
  });

  it('else has the buildings’ doors, and the station by them: the gates are in concourses', () => {
    const main = box({ aeroway: 'terminal', name: 'Main Hall' }, [0, -0.01], [0.002, -0.009]);
    const street = streetAt(
      ...TERMINAL_1,
      main,
      door([0.0005, -0.01]),
      node({ railway: 'station', network: 'City Rail', name: 'Airport' }, [0.001, -0.0101]),
    );
    expect(street.doors).toEqual([['Main Hall', [0.0005, -0.01]]]);
    expect(street.stations).toEqual([['Airport', 'City Rail']]);
  });
});

describe('the stations', () => {
  it('keeps each network’s nearest to the terminal, not a car park’s stop further along', () => {
    const { stations } = streetAt(
      ...TERMINAL_1,
      station('Parking P4', [0.001, -0.001]),
      station('Terminal 1', [0.001, -0.0003]),
      station('Airport', [0.001, -0.002], { network: 'City Rail' }),
    );
    expect(stations).toEqual([
      ['Terminal 1', 'Airport Train'],
      ['Airport', 'City Rail'],
    ]);
  });

  it('keeps one once when it’s the nearest to two terminals', () => {
    const { stations } = streetAt(
      ...TERMINAL_1,
      box({ aeroway: 'terminal', name: 'Terminal 2' }, [0.003, 0], [0.005, 0.001]),
      gate('2', [0.004, 0.001]),
      station('Terminals 1 2', [0.0025, 0]),
    );
    expect(stations).toEqual([['Terminals 1 2', 'Airport Train']]);
  });

  it('drops one with no network (a train between gates), for staff, or over 300 m away', () => {
    const { stations } = streetAt(
      ...TERMINAL_1,
      node({ railway: 'station', name: 'Gates B' }, [0.001, 0.0005]),
      station('Hangars', [0.001, -0.0003], { access: 'employees' }),
      station('Car hire', [0.001, -0.004]),
    );
    expect(stations).toEqual([]);
  });
});

describe('the taxi ranks', () => {
  it('keeps those by a terminal with gates, an outline’s at its middle', () => {
    const { taxis } = streetAt(
      ...TERMINAL_1,
      node({ amenity: 'taxi', name: 'Taxis' }, [0.0005, -0.0003]),
      box({ amenity: 'taxi' }, [0.001, -0.0006], [0.0012, -0.0004]),
      node({ amenity: 'taxi' }, [0.001, -0.004]),
      node({ amenity: 'taxi', access: 'no' }, [0.001, -0.0003]),
    );
    expect(taxis).toEqual([
      ['Taxis', [0.0005, -0.0003]],
      [null, [0.0011, -0.0005]],
    ]);
  });
});
