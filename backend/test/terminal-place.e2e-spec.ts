import { airportLayouts } from '../src/airport-layouts/airport-layouts.table.js';
import type { Layout } from '../src/airport-layouts/layout.js';
import { normalizeLayout } from '../src/airport-layouts/normalize.js';
import { OverpassAnswer } from '../src/airport-layouts/overpass.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';

// A flight end's terminal found on its airport's layout (terminalPlace,
// src/airport-layouts/terminals.ts): the fake provider's DL 671 leaves JFK
// from terminal "4", gate B24. The layouts are the made-up one, stored as a
// fetch would, then changed by hand to make each case.

const QUERY = `{
  flightsByNumber(airline: "DL", number: "671", on: "2026-11-27") {
    departure { terminal gate terminalPlace { name match } gatePlace { terminal } }
    arrival { terminal terminalPlace { name match } }
  }
}`;

interface Answer {
  flightsByNumber: {
    departure: Record<string, unknown>;
    arrival: Record<string, unknown>;
  }[];
}

const FIXTURE = normalizeLayout(OverpassAnswer.parse(OVERPASS_FIXTURE));

/** The layout with gate B24 mapped in Terminal 8 instead. */
const movedB24: Layout = {
  ...FIXTURE.layout,
  gates: FIXTURE.layout.gates.map((gate) =>
    gate.ref === 'B24' ? { ...gate, terminal: 'Terminal 8' } : gate,
  ),
};

/** The layout with Terminal 4 under another name, which no flight's terminal says. */
const RENAMED = 'International Arrivals Building';
const renamedT4: Layout = {
  ...FIXTURE.layout,
  terminals: FIXTURE.layout.terminals.map((area) =>
    area.name === 'Terminal 4' ? { ...area, name: RENAMED } : area,
  ),
  gates: FIXTURE.layout.gates.map((gate) =>
    gate.terminal === 'Terminal 4' ? { ...gate, terminal: RENAMED } : gate,
  ),
};

describe('terminalPlace (e2e)', () => {
  let t: TestApp;

  const store = (layout: Layout) =>
    t.app.get(Database).db.insert(airportLayouts).values({
      icao: 'KJFK',
      layout,
      dataAsOf: FIXTURE.dataAsOf,
      fetchedAt: t.clock.now(),
    });

  const ask = async () => {
    const { data, errors } = await t.gql<Answer>(QUERY);
    expect(errors).toBeUndefined();
    return data.flightsByNumber[0];
  };

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('finds the flight’s terminal 4 as the layout’s Terminal 4 (NUMBERED); none where there’s no layout', async () => {
    await store(FIXTURE.layout);
    expect(await ask()).toEqual({
      departure: {
        terminal: '4',
        gate: 'B24',
        terminalPlace: { name: 'Terminal 4', match: 'NUMBERED' },
        gatePlace: { terminal: 'Terminal 4' },
      },
      // Los Angeles has no layout.
      arrival: { terminal: '3', terminalPlace: null },
    });
  });

  it('takes the airline’s terminal over the gate’s when they disagree', async () => {
    await store(movedB24);
    // The gate is mapped in Terminal 8; the airline says 4, and wins.
    expect((await ask())?.departure).toMatchObject({
      terminalPlace: { name: 'Terminal 4', match: 'NUMBERED' },
      gatePlace: { terminal: 'Terminal 8' },
    });
  });

  it('falls back to the gate’s terminal when the layout has no name for the flight’s (GATE)', async () => {
    await store(renamedT4);
    expect((await ask())?.departure).toMatchObject({
      terminalPlace: { name: RENAMED, match: 'GATE' },
      gatePlace: { terminal: RENAMED },
    });
  });
});
