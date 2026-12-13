import { sql } from 'drizzle-orm';

import { airportLayouts } from '../src/airport-layouts/airport-layouts.table.js';
import { normalizeLayout } from '../src/airport-layouts/normalize.js';
import { Database } from '../src/core/database/index.js';
import { JobWorker } from '../src/jobs/worker.service.js';
import { atClock, startApp, type TestApp } from './support/app.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';

// The terminal a saved flight's number usually uses (src/flights/usual-terminal*.ts),
// on the fake provider: DL 671 flies JFK (terminal 4) → LAX (terminal 3)
// every day, and its terminals are known from 48 hours before it leaves. Saved
// three days ahead, saving it decides to look, once; the look is one
// call through the ledger as `track`; the API shows what it found until the
// real terminal comes. Reads never call the provider.

const AHEAD = '2026-11-30';
const SOON = '2026-11-28';

const ENDS = `departure { terminal usualTerminal likelyTerminalPlace { name names match } }
  arrival { terminal usualTerminal likelyTerminalPlace { name } }`;

interface Ends {
  departure: Record<string, unknown>;
  arrival: Record<string, unknown>;
}

describe('the usual terminal (e2e, fake provider)', () => {
  let t: TestApp;

  const look = () => atClock(t.clock, () => t.app.get(JobWorker).runDue('usual-terminal'));
  const add = async (on: string) => {
    const id = `DAL671-KJFK-${on}`;
    const { errors } = await t.gql(`mutation { addFlight(id: "${id}") { id } }`);
    expect(errors).toBeUndefined();
    return id;
  };
  const ends = async (id: string) => {
    const { data, errors } = await t.gql<{ flight: Ends }>(`{ flight(id: "${id}") { ${ENDS} } }`);
    expect(errors).toBeUndefined();
    return data.flight;
  };
  const decisions = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<{ kind: string; summary: string }>(
          sql`select kind, summary from audit_events where kind like 'usual.%' order by id`,
        )
    ).rows;

  beforeEach(async () => {
    t = await startApp();
    // JFK's layout, made up, as a fetch would have stored it.
    const { layout, dataAsOf } = normalizeLayout(OVERPASS_FIXTURE);
    await t.app
      .get(Database)
      .db.insert(airportLayouts)
      .values({ icao: 'KJFK', layout, dataAsOf, fetchedAt: t.clock.now() });
  });

  afterEach(async () => {
    await t.close();
  });

  it('looks once, days ahead, and shows the usual terminals until the real ones come', async () => {
    const id = await add(AHEAD);
    expect(await ends(id)).toEqual({
      departure: { terminal: null, usualTerminal: null, likelyTerminalPlace: null },
      arrival: { terminal: null, usualTerminal: null, likelyTerminalPlace: null },
    });
    const before = await t.calls();
    await t.poll();
    expect(await decisions()).toEqual([
      {
        kind: 'usual.decided',
        summary:
          'Looking up the usual terminals (one call): no departure terminal yet, and it leaves in over 6 hours',
      },
    ]);
    expect(await look()).toBe(1);
    // One call: its last 10 days, as tracking.
    const calls = await t.app
      .get(Database)
      .db.execute<{ endpoint: string; purpose: string; pages: number }>(
        sql`select endpoint, purpose, pages from provider_calls order by id desc limit 1`,
      );
    expect(calls.rows).toEqual([{ endpoint: '/flights/{ident}', purpose: 'track', pages: 1 }]);
    expect(await t.calls()).toBe(before + 1);
    expect((await decisions()).at(-1)?.summary).toMatch(
      /^Usual terminals from \d+ recent leg\(s\): departure 4, arrival 3 \(1 call\(s\), \$0\.0050\)$/u,
    );

    const reads = await t.calls();
    expect(await ends(id)).toEqual({
      departure: {
        terminal: null,
        usualTerminal: '4',
        likelyTerminalPlace: { name: 'Terminal 4', names: ['Terminal 4'], match: 'NUMBERED' },
      },
      // Los Angeles has no layout here: the usual terminal, but no place for it.
      arrival: { terminal: null, usualTerminal: '3', likelyTerminalPlace: null },
    });
    expect(await t.calls()).toBe(reads);

    // Never again: the next polls decide nothing, and there's no look to run.
    t.clock.advance(6 * 60 * 60 * 1000);
    await t.poll();
    expect(await look()).toBe(0);
    expect((await decisions()).filter((event) => event.kind === 'usual.decided')).toHaveLength(1);

    // The real terminals came (48 hours out): the usual ones go.
    t.clock.set('2026-11-28T14:00:00Z');
    await t.poll();
    expect(await ends(id)).toEqual({
      departure: { terminal: '4', usualTerminal: null, likelyTerminalPlace: null },
      arrival: { terminal: '3', usualTerminal: null, likelyTerminalPlace: null },
    });
  });

  it('doesn’t look when the terminals are already known, and says why', async () => {
    await add(SOON);
    await t.poll();
    expect(await look()).toBe(0);
    expect(await decisions()).toEqual([
      {
        kind: 'usual.decided',
        summary: 'Not looking up the usual terminals: both terminals are known',
      },
    ]);
  });
});
