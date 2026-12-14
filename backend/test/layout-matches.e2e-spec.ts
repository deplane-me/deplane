import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { storeLayout } from './support/layouts.js';

// How flights' gates and terminals match their airports' layouts, counted
// (src/airport-layouts/match-counter.service.ts), on the fake provider: DL 671
// leaves JFK from terminal 4 (known 48 hours out), gate B24 (known 3 hours
// out). Each value is counted once per leg, when it's new or changes, not at
// every poll; and only counts and shapes are kept, never the value.

const TOMORROW = 'DAL671-KJFK-2026-11-28';

// A type, not an interface: execute's rows are records.
// oxlint-disable-next-line typescript/consistent-type-definitions
type Row = {
  airport: string;
  field: string;
  outcome: string;
  shape: string;
  count: number;
};

describe('layout match counts (e2e, fake provider)', () => {
  let t: TestApp;

  const counts = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<Row>(
          sql`select airport, field, outcome, shape, count from layout_match_stats order by field, outcome`,
        )
    ).rows;
  const save = () => t.gql(`mutation { addFlight(id: "${TOMORROW}") { id } }`);

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('counts a gate and a terminal once each, when they come, not at every poll', async () => {
    await storeLayout(t);
    // Saved 17 hours out: the terminal is known, the gate not yet.
    await save();
    expect(await counts()).toEqual([
      { airport: 'KJFK', field: 'terminal', outcome: 'NUMBERED', shape: '', count: 1 },
    ]);
    // Polled once the gate's known, and again after: the gate counted once, the terminal not again.
    t.clock.set('2026-11-28T10:30:00Z');
    await t.poll();
    t.clock.set('2026-11-28T11:30:00Z');
    await t.poll();
    expect(await counts()).toEqual([
      { airport: 'KJFK', field: 'gate', outcome: 'EXACT', shape: '', count: 1 },
      { airport: 'KJFK', field: 'terminal', outcome: 'NUMBERED', shape: '', count: 1 },
    ]);
  });

  it('keeps an unmatched value’s shape, never the value', async () => {
    // A JFK whose terminals are named otherwise and whose gates are mapped as stands.
    await storeLayout(t, 'KJFK', {
      terminals: [{ id: 'way/1', name: 'Main Building', rings: [] }],
      gates: Array.from({ length: 10 }, (_, index) => ({
        id: `node/${String(index)}`,
        ref: `Z${String(index)}`,
        terminal: 'Main Building',
        coordinates: [0, 0] as [number, number],
      })),
      stands: [],
      jetBridges: [],
      aprons: [],
      runways: [],
      taxiways: [],
    });
    await save();
    t.clock.set('2026-11-28T10:30:00Z');
    await t.poll();
    const rows = await counts();
    expect(rows).toEqual([
      { airport: 'KJFK', field: 'gate', outcome: 'none', shape: 'A99', count: 1 },
      { airport: 'KJFK', field: 'terminal', outcome: 'none', shape: '9', count: 1 },
    ]);
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain('B24');
    expect(stored).not.toContain('"4"');
  });
});
