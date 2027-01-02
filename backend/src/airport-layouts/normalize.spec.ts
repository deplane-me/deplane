import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { normalizeLayout, widthOf } from './normalize.js';
import { OverpassAnswer } from './overpass.js';

const normalized = () => normalizeLayout(OverpassAnswer.parse(OVERPASS_FIXTURE));

describe('normalizeLayout', () => {
  it('keeps the terminals, stitching a multipolygon’s ways and keeping its courtyard', () => {
    const { terminals } = normalized().layout;
    expect(terminals.map((terminal) => [terminal.id, terminal.name])).toEqual([
      ['way/1001', 'Terminal 8'],
      ['relation/9001', 'Terminal 4'],
    ]);
    const t4 = terminals[1];
    expect(t4?.rings).toHaveLength(2);
    expect(t4?.rings[0]).toHaveLength(5);
    expect(t4?.rings[0]?.[0]).toEqual(t4?.rings[0]?.at(-1));
    expect(t4?.rings[1]).toContainEqual([-73.789, 40.641]);
  });

  it('drops a terminal outline lying wholly inside another (the misspelt Terminl 8)', () => {
    const names = normalized().layout.terminals.map((terminal) => terminal.name);
    expect(names).not.toContain('Terminl 8');
  });

  it('keeps one outline of two the same: the relation, else the lower id', () => {
    const t8 = OVERPASS_FIXTURE.elements.find((element) => element.id === 1001);
    const copy = { ...t8, id: 999, tags: { aeroway: 'terminal', name: 'Copy' } };
    const answer = OverpassAnswer.parse({
      elements: [...OVERPASS_FIXTURE.elements, copy],
    });
    expect(normalizeLayout(answer).layout.terminals.map((terminal) => terminal.id)).toEqual([
      'relation/9001',
      'way/999',
    ]);
  });

  it('keeps gates with a ref, normalized, one per ref, each in its terminal', () => {
    const { gates } = normalized().layout;
    expect(gates.map((gate) => [gate.id, gate.ref, gate.terminal])).toEqual([
      ['node/2001', 'B24', 'Terminal 4'],
      ['node/2002', 'B22', 'Terminal 4'],
      ['node/2003', '31B', 'Terminal 8'],
      ['node/2004', '31A', 'Terminal 8'],
      ['node/2005', '8', 'Terminal 8'],
      ['node/2008', 'C1', 'Terminal 8'],
      ['node/2009', 'Z9', null],
      ['node/2010', 'B26', 'Terminal 4'],
      ['node/2011', 'B28', 'Terminal 4'],
      ['node/2012', '32', 'Terminal 8'],
      ['node/2013', '33', 'Terminal 8'],
      ['node/2014', '10', 'Terminal 8'],
    ]);
    expect(gates[0]?.coordinates).toEqual([-73.787, 40.6415]);
  });

  it('keeps stands from nodes and from a way’s first point', () => {
    expect(normalized().layout.stands.map((stand) => [stand.ref, stand.coordinates])).toEqual([
      ['40', [-73.785, 40.645]],
      ['41', [-73.784, 40.645]],
    ]);
  });

  it('keeps jet bridges, aprons, runways and taxiways, with widths in metres', () => {
    const { layout } = normalized();
    expect(layout.jetBridges.map((line) => line.id)).toEqual(['way/4001']);
    expect(layout.aprons.map((area) => [area.id, area.name])).toEqual([['way/5001', 'Apron A']]);
    expect(layout.runways.map((line) => line.widthMeters)).toEqual([61]);
    expect(layout.runways.map((line) => line.ref)).toEqual(['4L/22R']);
    expect(layout.taxiways.map((line) => line.ref)).toEqual(['A', 'B']);
    // Untagged is null, not left out: a layout without the key is one stored before it had names.
    expect(layout.jetBridges.map((line) => line.ref)).toEqual([null]);
    expect(layout.taxiways.map((line) => line.widthMeters)).toEqual([23, null]);
  });

  it('rounds to 6 decimals, as [longitude, latitude]', () => {
    const answer = OverpassAnswer.parse({
      elements: [
        {
          type: 'node',
          id: 1,
          lat: 40.123_456_789,
          lon: -73.987_654_321,
          tags: { aeroway: 'gate', ref: 'A1' },
        },
      ],
    });
    expect(normalizeLayout(answer).layout.gates[0]?.coordinates).toEqual([-73.987_654, 40.123_457]);
  });

  it('says the newest edit among the features used', () => {
    expect(normalized().dataAsOf).toEqual(new Date('2026-06-15T12:00:00Z'));
    const answer = OverpassAnswer.parse({
      elements: [{ type: 'node', id: 1, lat: 1, lon: 1, tags: { aeroway: 'gate', ref: 'A1' } }],
    });
    expect(normalizeLayout(answer).dataAsOf).toBeNull();
  });

  it('leaves out what it can’t draw: an open terminal outline, a one-point line, a node terminal', () => {
    const answer = OverpassAnswer.parse({
      elements: [
        { type: 'node', id: 1, lat: 1, lon: 1, tags: { aeroway: 'terminal', name: 'A point' } },
        {
          type: 'way',
          id: 2,
          tags: { aeroway: 'terminal', name: 'Open' },
          geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 2 }, null, { lat: 2, lon: 2 }],
        },
        { type: 'way', id: 3, tags: { aeroway: 'taxiway' }, geometry: [{ lat: 1, lon: 1 }] },
        {
          type: 'relation',
          id: 4,
          tags: { aeroway: 'terminal' },
          members: [
            {
              type: 'way',
              ref: 5,
              role: 'outer',
              geometry: [
                { lat: 1, lon: 1 },
                { lat: 1, lon: 2 },
              ],
            },
          ],
        },
      ],
    });
    const { layout } = normalizeLayout(answer);
    expect(layout.terminals).toEqual([]);
    expect(layout.taxiways).toEqual([]);
  });
});

// Made up near the equator, where 0.0001° is about 11 m either way.
type Corner = [number, number];
const box = ([west, south]: Corner, [east, north]: Corner) =>
  [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ].map(([lon, lat]) => ({ lat: lat ?? 0, lon: lon ?? 0 }));
const terminal = (id: number, name: string | null, from: Corner, to: Corner) => ({
  type: 'way' as const,
  id,
  geometry: box(from, to),
  tags: { aeroway: 'terminal', ...(name === null ? {} : { name }) },
});
const gateAt = (id: number, ref: string, [lon, lat]: Corner) => ({
  type: 'node' as const,
  id,
  lat,
  lon,
  tags: { aeroway: 'gate', ref },
});
const layoutOf = (elements: unknown[]) =>
  normalizeLayout(OverpassAnswer.parse({ elements })).layout;
const namesOf = (elements: unknown[]) =>
  layoutOf(elements).terminals.map((area) => [area.id, area.name]);

describe('unnamed terminals', () => {
  // A named hall, 111 m square, with a pier on each side sharing its edge.
  const hall = terminal(1, 'T2 - International', [0, 0], [0.001, 0.001]);
  const east = terminal(2, null, [0.001, 0.0004], [0.0015, 0.0006]);
  const west = terminal(3, null, [-0.0005, 0.0004], [0, 0.0006]);

  it('names the piers touching a named terminal after it, and puts their gates in it', () => {
    const layout = layoutOf([
      hall,
      east,
      west,
      gateAt(11, '11', [0.0013, 0.0005]),
      gateAt(12, '12', [-0.0003, 0.0005]),
    ]);
    expect(layout.terminals.map((area) => area.name)).toEqual([
      'T2 - International',
      'T2 - International',
      'T2 - International',
    ]);
    expect(layout.gates.map((gate) => [gate.ref, gate.terminal])).toEqual([
      ['11', 'T2 - International'],
      ['12', 'T2 - International'],
    ]);
  });

  it('counts within 10 m as touching, not further', () => {
    const near = terminal(4, null, [0.00105, 0.0004], [0.0015, 0.0006]);
    const far = terminal(5, null, [0.0012, 0.0004], [0.0015, 0.0006]);
    expect(namesOf([hall, near])).toContainEqual(['way/4', 'T2 - International']);
    expect(namesOf([hall, far])).toContainEqual(['way/5', null]);
  });

  it('names a chain: a pier touching only a pier that touches the terminal', () => {
    // The outer pier is 55 m from the hall, touching only the east pier; its gate is inside it.
    const outer = terminal(4, null, [0.0015, 0.0003], [0.002, 0.0007]);
    const layout = layoutOf([hall, east, outer, gateAt(20, '20', [0.0019, 0.0005])]);
    expect(layout.terminals.map((area) => [area.id, area.name])).toContainEqual([
      'way/4',
      'T2 - International',
    ]);
    expect(layout.gates.map((gate) => gate.terminal)).toEqual(['T2 - International']);
  });

  it('touching two: the one it shares more edge with', () => {
    const link = terminal(3, null, [0.002, 0], [0.003, 0.001]);
    const north = terminal(1, 'North', [0.002, 0.001], [0.003, 0.002]);
    const south = terminal(2, 'South', [0.002, -0.001], [0.0025, 0]);
    expect(namesOf([north, south, link])).toContainEqual(['way/3', 'North']);
  });

  it('touching two along the same edge: the nearer centre, then the lower id', () => {
    const link = terminal(3, null, [0.002, 0], [0.003, 0.001]);
    const north = terminal(2, 'North', [0.002, 0.001], [0.003, 0.002]);
    const deep = terminal(1, 'Deep south', [0.002, -0.003], [0.003, 0]);
    const south = terminal(1, 'South', [0.002, -0.001], [0.003, 0]);
    expect(namesOf([north, deep, link])).toContainEqual(['way/3', 'North']);
    expect(namesOf([north, south, link])).toContainEqual(['way/3', 'South']);
  });

  it('leaves an unnamed terminal touching nothing named unnamed', () => {
    const alone = terminal(4, null, [0.005, 0], [0.006, 0.001]);
    const beside = terminal(5, null, [0.006, 0], [0.007, 0.001]);
    expect(namesOf([hall, alone, beside])).toEqual([
      ['way/1', 'T2 - International'],
      ['way/4', null],
      ['way/5', null],
    ]);
  });
});

describe('widthOf', () => {
  it.each([
    ['61', 61],
    ['22.5 m', 22.5],
    ['23m', 23],
    ["200'", null],
    ['wide', null],
    [undefined, null],
  ])('%s → %s', (value, metres) => {
    expect(widthOf(value)).toBe(metres);
  });
});
