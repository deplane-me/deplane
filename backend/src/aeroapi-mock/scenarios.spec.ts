import { knownAirport } from './airports.js';
import { planFor, type Schedule } from './scenarios.js';

// The mock's gates at JFK are ones JFK really has (airports.ts's JFK_GATES),
// in the terminal it names, so every mock JFK flight's gate is on the
// server's layout of JFK; elsewhere they stay a letter and a number.

const HOUR = 3_600_000;
const JFK = knownAirport('KJFK');
const MCO = knownAirport('KMCO');

const schedule = (id: string, from = JFK, to = MCO): Schedule => ({
  faFlightId: id,
  scheduledOut: 0,
  scheduledOff: 0.25 * HOUR,
  scheduledOn: 2.75 * HOUR,
  scheduledIn: 3 * HOUR,
  origin: from,
  destination: to,
});

/** The gates JFK lists for a terminal (none for an unknown one). */
const gatesIn = (terminal: string | null | undefined) => JFK.gates?.[terminal ?? ''] ?? [];

const IDS = Array.from({ length: 200 }, (_, index) => `MOCK${String(index)}`);

describe('the mock’s gates', () => {
  it('at JFK, are its real gates, in the terminal named, before and after a gate change', () => {
    const seen = new Set<string>();
    for (const id of IDS) {
      const out = planFor(schedule(id), 'gate-change', false, 'seed');
      const into = planFor(schedule(id, MCO, JFK), 'gate-change', false, 'seed');
      const pairs = [
        [out.gates.terminalOrigin, out.gates.gateOrigin],
        [into.gates.terminalDestination, into.gates.gateDestination],
        [out.gates.terminalOrigin, out.announcements.find((a) => a.kind === 'gate_origin')?.gate],
        [
          into.gates.terminalDestination,
          into.announcements.find((a) => a.kind === 'gate_destination')?.gate,
        ],
      ];
      for (const [terminal, gate] of pairs) {
        seen.add(`${String(terminal)}:${String(gate)}`);
        expect(gatesIn(terminal)).toContain(gate);
      }
    }
    // Every terminal is used.
    expect(new Set([...seen].map((pair) => pair.split(':')[0]))).toEqual(
      new Set(['1', '4', '5', '8']),
    );
  });

  it('is the same every time for the same flight', () => {
    expect(planFor(schedule('MOCK1'), 'random', true, 'seed').gates).toEqual(
      planFor(schedule('MOCK1'), 'random', true, 'seed').gates,
    );
  });

  it('elsewhere, are a terminal’s letter and a number', () => {
    const { gates } = planFor(schedule('MOCK1', MCO, knownAirport('KEWR')), 'on-time', false, 's');
    expect(gates.gateDestination).toMatch(/^[ABC]\d{1,2}$/u);
  });
});
