import { sql } from 'drizzle-orm';

import { airportLayouts } from '../src/airport-layouts/airport-layouts.table.js';
import { normalizeLayout } from '../src/airport-layouts/normalize.js';
import { Database } from '../src/core/database/index.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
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

const ENDS = `departure { terminal usualTerminal usualRunway likelyTerminalPlace { name names match } }
  arrival { runway terminal usualTerminal usualRunway likelyTerminalPlace { name } }`;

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
      departure: {
        terminal: null,
        usualTerminal: null,
        usualRunway: null,
        likelyTerminalPlace: null,
      },
      arrival: {
        terminal: null,
        usualTerminal: null,
        runway: null,
        usualRunway: null,
        likelyTerminalPlace: null,
      },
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
      /^Usual terminals from \d+ recent leg\(s\): departure 4, arrival 3, takeoff runway 31L, landing runway 24R \(1 call\(s\), \$0\.0050\)$/u,
    );

    const reads = await t.calls();
    expect(await ends(id)).toEqual({
      departure: {
        terminal: null,
        usualTerminal: '4',
        usualRunway: '31L',
        likelyTerminalPlace: {
          name: 'Terminal 4',
          names: ['Terminal 4'],
          match: 'NUMBERED',
        },
      },
      // Los Angeles has no layout here: the usual terminal, but no place for it.
      arrival: {
        terminal: null,
        usualTerminal: '3',
        runway: null,
        usualRunway: '24R',
        likelyTerminalPlace: null,
      },
    });
    expect(await t.calls()).toBe(reads);

    // Never again: the next polls decide nothing, and there's no look to run.
    t.clock.advance(6 * 60 * 60 * 1000);
    await t.poll();
    expect(await look()).toBe(0);
    expect((await decisions()).filter((event) => event.kind === 'usual.decided')).toHaveLength(1);

    // The real terminals came (48 hours out): the usual ones go. The runways stay: the real one isn’t known until it’s used.
    t.clock.set('2026-11-28T14:00:00Z');
    await t.poll();
    expect(await ends(id)).toEqual({
      departure: {
        terminal: '4',
        usualTerminal: null,
        usualRunway: '31L',
        likelyTerminalPlace: null,
      },
      arrival: {
        terminal: '3',
        usualTerminal: null,
        runway: null,
        usualRunway: '24R',
        likelyTerminalPlace: null,
      },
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

  it('decides at a worker’s start for legs saved before decisions were made on saving, once, the looks a minute apart', async () => {
    const database = t.app.get(Database);
    // Three flights days out; two of them as a server before decisions on saving left them: no row.
    await add(AHEAD);
    await add('2026-12-01');
    const decided = await add('2026-12-02');
    await database.db.execute(sql`truncate graphile_worker._private_jobs`);
    await database.db.execute(sql`delete from audit_events where kind like 'usual.%'`);
    await database.db.execute(sql`delete from usual_terminals
      where leg_id <> (select id from flight_legs where local_departure_date = '2026-12-02')`);

    expect(await t.app.get(JobTasks).catchUpUsual()).toBe(true);
    // The two without a decision get one, and their looks a minute apart; the decided leg isn't touched.
    const jobs = await database.db.execute<{ run_at: Date | string }>(
      sql`select run_at from graphile_worker.jobs where task_identifier = 'usual-terminal' order by run_at`,
    );
    expect(
      jobs.rows.map((row) => new Date(row.run_at).getTime() - t.clock.now().getTime()),
    ).toEqual([0, 60_000]);
    expect((await decisions()).map((event) => event.kind)).toEqual([
      'usual.decided',
      'usual.decided',
    ]);
    expect(
      (await database.db.execute(sql`select status from usual_terminals order by status`)).rows,
    ).toEqual([{ status: 'looking' }, { status: 'looking' }, { status: 'looking' }]);

    // Started again, nothing is left to decide.
    expect(await t.app.get(JobTasks).catchUpUsual()).toBe(false);
    expect(await decisions()).toHaveLength(2);

    // Each looks once, the second when its minute comes; the check stays quiet.
    expect(await look()).toBe(1);
    t.clock.advance(60_000);
    expect(await look()).toBe(1);
    expect(await look()).toBe(0);
    const { data } = await t.gql<{
      auditWindow: { findings: { check: string }[] };
    }>(`{ auditWindow(since: "2026-11-27T00:00:00Z") { findings { check } } }`);
    expect(data.auditWindow.findings.filter((found) => found.check === 'usual-once')).toEqual([]);
    expect((await ends(decided)).departure).toMatchObject({ usualTerminal: null });
  });
});
