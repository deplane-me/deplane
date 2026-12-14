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
