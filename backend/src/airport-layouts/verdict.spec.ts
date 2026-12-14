import type { Layout, LayoutGate } from './layout.js';
import { verdictOf } from './verdict.js';

// Made-up layouts: gates by count, in a terminal or not.

const area = (name: string) => ({ id: `way/${name}`, name, rings: [] });

const gate = (index: number, terminal: string | null): LayoutGate => ({
  id: `node/${String(index)}`,
  ref: `G${String(index)}`,
  terminal,
  coordinates: [0, 0],
});

function layout(inTerminal: number, outside: number, terminals = ['Terminal 1']): Layout {
  return {
    terminals: terminals.map((name) => area(name)),
    gates: [
      ...Array.from({ length: inTerminal }, (_, index) => gate(index, terminals[0] ?? null)),
      ...Array.from({ length: outside }, (_, index) => gate(1000 + index, null)),
    ],
    stands: [],
    jetBridges: [],
    aprons: [],
    runways: [],
    taxiways: [],
  };
}

describe('verdictOf', () => {
  it('takes a layout with 10 gates or more, 70% of them in a terminal', () => {
    expect(verdictOf(layout(10, 0))).toEqual({ usable: true, why: null, gates: 10, placed: 10 });
    expect(verdictOf(layout(7, 3)).usable).toBe(true);
  });

  it('refuses too few gates, too few in a terminal, or no terminal with gates, saying why', () => {
    expect(verdictOf(layout(4, 0)).why).toBe('4 gate(s) with a ref, under 10');
    expect(verdictOf(layout(6, 4)).why).toBe('60% of gates in a terminal, under 70%');
    expect(verdictOf(layout(0, 0)).why).toBe(
      '0 gate(s) with a ref, under 10; no terminal has gates',
    );
    expect(verdictOf(layout(0, 12)).why).toBe(
      '0% of gates in a terminal, under 70%; no terminal has gates',
    );
  });
});
