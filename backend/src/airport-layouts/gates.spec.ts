import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { matchGate, namesOf, normalizeRef } from './gates.js';
import type { Layout } from './layout.js';
import { normalizeLayout } from './normalize.js';
import { OverpassAnswer } from './overpass.js';

const { layout } = normalizeLayout(OverpassAnswer.parse(OVERPASS_FIXTURE));

describe('normalizeRef', () => {
  it.each([
    [' B24 ', 'B24'],
    ['Gate b 22', 'B22'],
    ['gate  31', '31'],
    ['31 A,B,C,D', '31A,B,C,D'],
    ['Gateway 1', 'GATEWAY1'],
  ])('%s → %s', (ref, normalized) => {
    expect(normalizeRef(ref)).toBe(normalized);
  });
});

describe('namesOf', () => {
  it.each([
    ['B24', ['B24']],
    ['31A,B,C,D', ['31A', '31B', '31C', '31D']],
    ['3A-B', ['3A', '3B']],
    ['6A/B', ['6A', '6B']],
    ['B18A', ['B18A']],
    ['H15-10', ['H15-10']],
    ['3B-A', ['3B-A']],
  ])('%s stands for %j', (ref, names) => {
    expect(namesOf(ref)).toEqual(names);
  });
});

describe('matchGate', () => {
  it('finds a gate of that ref, as the flight names it', () => {
    expect(matchGate(layout, 'B24')).toEqual({
      ref: 'B24',
      terminal: 'Terminal 4',
      coordinates: [-73.787, 40.6415],
      match: 'EXACT',
    });
    expect(matchGate(layout, 'gate b22')?.match).toBe('EXACT');
  });

  it('finds a lettered gate for its number, the lowest letter (SPLIT)', () => {
    expect(matchGate(layout, '31')).toEqual({
      ref: '31A',
      terminal: 'Terminal 8',
      coordinates: [-73.777, 40.647],
      match: 'SPLIT',
    });
  });

  it('finds a parking stand of that ref when no gate has it (STAND)', () => {
    expect(matchGate(layout, '41')).toEqual({
      ref: '41',
      terminal: null,
      coordinates: [-73.784, 40.645],
      match: 'STAND',
    });
  });

  it('is null for a gate nowhere on the layout, or none', () => {
    expect(matchGate(layout, 'Q7')).toBeNull();
    expect(matchGate(layout, '  ')).toBeNull();
  });

  it('reads a gate mapped as several lettered positions (31 A,B,C,D) as each', () => {
    const lettered: Layout = {
      ...layout,
      gates: [{ id: 'node/1', ref: '31A,B,C,D', terminal: 'Terminal 8', coordinates: [1, 2] }],
    };
    expect(matchGate(lettered, '31')).toMatchObject({ ref: '31A', match: 'SPLIT' });
    expect(matchGate(lettered, '31C')).toMatchObject({ ref: '31C', match: 'EXACT' });
  });

  it('prefers a gate whose own ref it is to one standing for several', () => {
    const both: Layout = {
      ...layout,
      gates: [
        { id: 'node/1', ref: '31A,B', terminal: 'One', coordinates: [1, 2] },
        { id: 'node/2', ref: '31A', terminal: 'Two', coordinates: [3, 4] },
      ],
    };
    expect(matchGate(both, '31A')).toMatchObject({ terminal: 'Two', match: 'EXACT' });
  });
});
