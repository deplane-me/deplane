import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { againstReport, censusDiff, censusOf, censusReport } from './census.js';
import type { Layout } from './layout.js';
import { normalizeLayout } from './normalize.js';

// The census of the made-up layout, and how a change shows against it.

const { layout } = normalizeLayout(OVERPASS_FIXTURE);
const census = censusOf('KJFK', layout);

/** The layout with one terminal renamed (its gates too). */
const renamed = (from: string, to: string): Layout => ({
  ...layout,
  terminals: layout.terminals.map((area) => (area.name === from ? { ...area, name: to } : area)),
  gates: layout.gates.map((gate) => (gate.terminal === from ? { ...gate, terminal: to } : gate)),
});

/** Terminal 4 split in two halves by name: Terminal 4 - West, and Terminal 8 as Terminal 4 - East. */
const west = (name: string | null) => (name === 'Terminal 4' ? 'Terminal 4 - West' : name);
const SPLIT_FOUR: Layout = (() => {
  const halves = renamed('Terminal 8', 'Terminal 4 - East');
  return {
    ...halves,
    terminals: halves.terminals.map((area) => ({ ...area, name: west(area.name) })),
    gates: halves.gates.map((gate) => ({ ...gate, terminal: west(gate.terminal) })),
  };
})();

describe('censusOf', () => {
  it('counts the gates, terminals, shapes and what each probe reaches', () => {
    expect(census).toMatchObject({
      usable: true,
      gates: 12,
      outside: 1,
      duplicates: 0,
      terminalsWithGates: 2,
      terminalsWithout: 0,
      unnamed: 0,
      shapes: { A99: 4, '99A': 2, '9': 1, '99': 3, A9: 2 },
      oddShapes: [],
      names: ['Terminal 8', 'Terminal 4'],
      unreached: [],
      several: [],
    });
    expect(census.probes['4']).toEqual(['Terminal 4']);
    expect(census.probes['T1']).toEqual([]);
  });

  it('flags shapes with no rule, names no probe reaches, and probes reaching several', () => {
    const odd: Layout = {
      ...renamed('Terminal 8', 'Satellite'),
      gates: [
        ...layout.gates,
        { id: 'node/1', ref: '9-A', terminal: 'Terminal 4', coordinates: [0, 0] },
      ],
    };
    const found = censusOf('KJFK', odd);
    expect(found.oddShapes).toEqual(['9-A']);
    expect(found.unreached).toEqual([]);
    const split = censusOf('KJFK', SPLIT_FOUR);
    expect(split.several).toContain('4');
    expect(censusReport(split)).toContain('! reach several: 4');
  });
});

describe('--against', () => {
  it('says only what moved', () => {
    const after = censusOf('KJFK', renamed('Terminal 8', 'Concourse 8'));
    expect(censusDiff(census, after)).toEqual(['8: Terminal 8 → none']);
    expect(againstReport([census], [census])).toBe('Nothing changed.');
    expect(againstReport([census], [after, censusOf('KLAX', layout)])).toBe(
      ['KJFK:', '  8: Terminal 8 → none', 'KLAX:', '  new airport'].join('\n'),
    );
  });
});
