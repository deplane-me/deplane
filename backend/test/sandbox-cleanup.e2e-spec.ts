import { sql } from 'drizzle-orm';

import { Clock } from '../src/clock.js';
import { Database } from '../src/core/database/index.js';
import { SANDBOX_SWEEP_TASK } from '../src/jobs/jobs.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { startApp, type TestApp } from './support/app.js';
import {
  asDevice,
  DEVICE_A,
  DEVICE_B,
  myFlightIds,
  realClocks,
  registerIn,
  SANDBOX_A,
  SANDBOX_B,
} from './support/sandboxes.js';

// The idle sandboxes' cleanup (src/preview/cleanup.service.ts), by the test's
// clock: a sandbox unused for PREVIEW_SANDBOX_IDLE_DAYS (7) is deleted whole
// by the hourly job, every row of it in every table with a data source and
// its clock; one used since stays, as do the shared preview and the mock. A
// device that comes back starts a fresh sandbox.
await vi.hoisted(async () => {
  (await import('./support/sandbox-env.js')).sandboxEnv();
  process.env.OPEN_ACCESS = 'on';
});

const DAY = 24 * 60 * 60_000;
const EXTRA = 'UAL2113-KSFO-2026-11-27';

/** Rows of `dataSource` in each of the app's tables with a data source (and the clock), the empty ones left out. */
async function rowsOf(t: TestApp, dataSource: string): Promise<Record<string, number>> {
  const db = t.app.get(Database).db;
  const tables = await db.execute<{ table_name: string }>(sql`
    select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'data_source' order by table_name`);
  const counts: Record<string, number> = {};
  for (const { table_name: table } of tables.rows) {
    const result = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from ${sql.identifier(table)} where data_source = ${dataSource}`,
    );
    counts[table] = result.rows[0]?.n ?? 0;
  }
  const clock = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from aeroapi_mock.clock where data_source = ${dataSource}`,
  );
  counts['aeroapi_mock.clock'] = clock.rows[0]?.n ?? 0;
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
}

const sweep = (t: TestApp) => t.app.get(JobTasks).handlers()[SANDBOX_SWEEP_TASK]?.(null);

async function lastSeen(t: TestApp, dataSource: string): Promise<string | undefined> {
  const result = await t.app
    .get(Database)
    .db.execute<{ at: Date }>(
      sql`select last_seen_at as at from preview_sandboxes where data_source = ${dataSource}`,
    );
  const at = result.rows[0]?.at;
  return at === undefined ? undefined : new Date(at).toISOString();
}

describe('the idle sandboxes’ cleanup (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await realClocks(t, SANDBOX_A, SANDBOX_B);
    await t.close();
  });

  it('notes a sandbox’s last use at most once a minute', async () => {
    await myFlightIds(t, DEVICE_A);
    expect(await lastSeen(t, SANDBOX_A)).toBe('2026-11-27T20:00:00.000Z');
    t.clock.advance(30_000);
    await myFlightIds(t, DEVICE_A);
    expect(await lastSeen(t, SANDBOX_A)).toBe('2026-11-27T20:00:00.000Z');
    t.clock.advance(31_000);
    await myFlightIds(t, DEVICE_A);
    expect(await lastSeen(t, SANDBOX_A)).toBe('2026-11-27T20:01:01.000Z');
    // Never for the shared preview.
    await asDevice(t, null, '{ myFlights { flights { id } } }');
    expect(await lastSeen(t, 'preview')).toBeUndefined();
  });

  it('deletes a sandbox unused for 7 days whole, and only it', async () => {
    for (const device of [DEVICE_A, DEVICE_B]) {
      await myFlightIds(t, device);
      await registerIn(t, device);
      await asDevice(t, device, `mutation { addFlight(id: "${EXTRA}") { id } }`);
      await asDevice(t, device, 'mutation { setMockClock(speed: 0) { speed } }');
    }
    await asDevice(t, null, '{ myFlights { flights { id } } }');
    const before = await rowsOf(t, SANDBOX_A);
    expect(Object.keys(before)).toEqual(
      expect.arrayContaining(['audit_events', 'devices', 'flight_legs', 'saved_flights']),
    );
    expect(before).toMatchObject({ 'aeroapi_mock.clock': 1, preview_sandboxes: 1 });
    const shared = await rowsOf(t, 'preview');
    // B is used again on the fifth day; nothing is idle a week yet on the seventh.
    t.clock.advance(5 * DAY);
    await myFlightIds(t, DEVICE_B);
    t.clock.advance(2 * DAY - 60_000);
    expect(await sweep(t)).toBe(false);
    t.clock.advance(2 * 60_000);
    expect(await sweep(t)).toBe(true);
    expect(await rowsOf(t, SANDBOX_A)).toEqual({});
    expect(t.app.get(Clock).warpOf(SANDBOX_A)).toBeUndefined();
    expect(await rowsOf(t, SANDBOX_B)).toMatchObject({ devices: 1, 'aeroapi_mock.clock': 1 });
    expect(await rowsOf(t, 'preview')).toEqual(shared);
    // A comes back to a fresh sandbox: seeded again, its own flight and phone gone.
    const back = await myFlightIds(t, DEVICE_A);
    expect(back.length).toBeGreaterThan(4);
    expect(back).not.toContain(EXTRA);
    expect(await rowsOf(t, SANDBOX_A)).not.toHaveProperty('devices');
  });
});
