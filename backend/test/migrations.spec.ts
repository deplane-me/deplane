import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { z } from 'zod';

// The tables, as the code declares them, need nothing that drizzle/ doesn't
// already do: a change to a *.table.ts comes with its migration
// (`npm run db:generate`). drizzle-kit generates into a copy of drizzle/, and
// should find nothing to write.
describe('the migrations', () => {
  let copy: string;

  beforeAll(() => {
    copy = mkdtempSync(join(tmpdir(), 'drizzle-'));
    cpSync('drizzle', copy, { recursive: true });
  });

  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  it('are up to date with the tables (npm run db:generate)', () => {
    const before = readdirSync(copy, { recursive: true });
    // drizzle.config.ts, but out to the copy (as a relative path, or
    // drizzle-kit misreads it).
    execFileSync('npx', ['drizzle-kit', 'generate'], {
      env: { ...process.env, DRIZZLE_OUT: relative('.', copy) },
      stdio: 'pipe',
    });
    expect(readdirSync(copy, { recursive: true })).toEqual(before);
    // Half a second alone, but npx and drizzle-kit's startup take far longer
    // when every package's checks run at once.
  }, 30_000);
});

// 0002_worlds on a database with flights in it: what was there is live, the
// same flight can then exist in the demo too, and nothing can point across.
async function apply(db: PGlite, file: string) {
  for (const statement of readFileSync(join('drizzle', file), 'utf8').split(
    '--> statement-breakpoint',
  )) {
    await db.exec(statement);
  }
}

const one = async (db: PGlite, query: string) => (await db.query(query)).rows;

describe('the migration to worlds', () => {
  it('makes everything stored so far live, and keeps the worlds apart', async () => {
    const db = await PGlite.create();
    await apply(db, '0000_api_keys.sql');
    await apply(db, '0001_flights.sql');
    await db.exec(`
      insert into airlines (icao, iata, name, source) values ('UAL', 'UA', 'United', 'bundled');
      insert into airports (icao, iata, name, latitude, longitude, time_zone, source)
        values ('KSFO', 'SFO', 'San Francisco', 37.6, -122.4, 'America/Los_Angeles', 'ourairports');
      insert into flight_legs (id, operating_airline_icao, flight_number, origin_icao, local_departure_date)
        values ('00000000-0000-0000-0000-000000000001', 'UAL', '60', 'KSFO', '2026-11-27');
      insert into saved_flights (leg_id) values ('00000000-0000-0000-0000-000000000001');
      insert into tracking (leg_id, reason) values ('00000000-0000-0000-0000-000000000001', 'just saved');
      insert into search_cache (key, value, fetched_at, expires_at) values ('number:UAL:60:2026-11-27', '[]', now(), now());
      insert into provider_calls (provider, endpoint, purpose, status, pages, cost_usd, called_at)
        values ('aeroapi', '/flights/{ident}', 'search', 'ok', 1, 0.005, now());
    `);
    await apply(db, '0002_worlds.sql');
    for (const table of [
      'flight_legs',
      'saved_flights',
      'tracking',
      'search_cache',
      'provider_calls',
    ]) {
      expect(await one(db, `select world from ${table}`)).toEqual([{ world: 'live' }]);
    }
    // The same key in the demo is another leg.
    await db.exec(`
      insert into flight_legs (id, world, operating_airline_icao, flight_number, origin_icao, local_departure_date)
        values ('00000000-0000-0000-0000-000000000002', 'demo', 'UAL', '60', 'KSFO', '2026-11-27');
      insert into search_cache (world, key, value, fetched_at, expires_at) values ('demo', 'number:UAL:60:2026-11-27', '[]', now(), now());
    `);
    expect(await one(db, 'select count(*)::int as n from flight_legs')).toEqual([{ n: 2 }]);
    // A demo row can't hang off the live leg, and every write names its world.
    await expect(
      db.exec(
        `insert into flight_designators (leg_id, world, airline_icao, flight_number, is_operating)
          values ('00000000-0000-0000-0000-000000000001', 'demo', 'UAL', '60', true)`,
      ),
    ).rejects.toThrow(/foreign key/u);
    await expect(
      db.exec(
        `insert into tracking (leg_id, reason) values ('00000000-0000-0000-0000-000000000002', 'x')`,
      ),
    ).rejects.toThrow(/null value/u);
    await db.close();
  }, 30_000);
});

// 0013_data_sources on a database with live, demo, per-device demo and mock
// rows: the column is data_source, demo is preview, the rest as it was.
describe('the migration to data sources', () => {
  const LIVE_LEG = '00000000-0000-0000-0000-000000000001';
  const DEMO_LEG = '00000000-0000-0000-0000-000000000002';
  const DEVICE_LEG = '00000000-0000-0000-0000-000000000003';
  const MOCK_LEG = '00000000-0000-0000-0000-000000000004';

  it('renames world to data_source and demo to preview, keeping live’s and the mock’s rows as they were', async () => {
    const db = await PGlite.create();
    // Every migration before it, in the journal's order.
    const journal = z
      .object({ entries: z.array(z.object({ tag: z.string() })) })
      .parse(JSON.parse(readFileSync(join('drizzle', 'meta', '_journal.json'), 'utf8')));
    for (const { tag } of journal.entries.slice(0, 13)) {
      await apply(db, `${tag}.sql`);
    }
    await db.exec(`
      insert into airlines (icao, iata, name, source) values ('UAL', 'UA', 'United', 'bundled');
      insert into airports (icao, iata, name, latitude, longitude, time_zone, source)
        values ('KSFO', 'SFO', 'San Francisco', 37.6, -122.4, 'America/Los_Angeles', 'ourairports');
      insert into flight_legs (id, world, operating_airline_icao, flight_number, origin_icao, local_departure_date) values
        ('${LIVE_LEG}', 'live', 'UAL', '60', 'KSFO', '2026-11-27'),
        ('${DEMO_LEG}', 'demo', 'UAL', '60', 'KSFO', '2026-11-27'),
        ('${DEVICE_LEG}', 'demo:3f2a', 'UAL', '60', 'KSFO', '2026-11-27'),
        ('${MOCK_LEG}', 'mock', 'UAL', '60', 'KSFO', '2026-11-27');
      insert into saved_flights (leg_id, world, saved_at) values
        ('${LIVE_LEG}', 'live', '2026-11-20T10:00:00Z'),
        ('${DEMO_LEG}', 'demo', '2026-11-27T08:00:00Z'),
        ('${DEVICE_LEG}', 'demo:3f2a', '2026-11-27T08:00:00Z'),
        ('${MOCK_LEG}', 'mock', '2026-11-27T08:00:00Z');
      insert into tracking (leg_id, world, reason) values
        ('${LIVE_LEG}', 'live', 'just saved'), ('${DEMO_LEG}', 'demo', 'just saved');
      insert into demo_seeds (world, day) values ('demo', '2026-11-27'), ('demo:3f2a', '2026-11-27');
      insert into devices (id, world, environment, notifications, live_activities) values
        ('phone', 'demo', 'production', true, true), ('pad', 'live', 'production', true, false);
      insert into audit_events (world, at, kind, correlation_id, summary) values
        ('live', '2026-11-27T10:00:00Z', 'flight.saved', 'c-1', 'Saved'),
        ('demo', '2026-11-27T10:00:00Z', 'flight.saved', 'c-2', 'Saved');
    `);
    const live = (column: string) =>
      one(db, `select leg_id, saved_at, seeded_on from saved_flights where ${column} = 'live'`);
    const before = await live('world');
    await apply(db, '0013_data_sources.sql');

    expect(await one(db, 'select id, data_source from flight_legs order by id')).toEqual([
      { id: LIVE_LEG, data_source: 'live' },
      { id: DEMO_LEG, data_source: 'preview' },
      { id: DEVICE_LEG, data_source: 'preview:3f2a' },
      { id: MOCK_LEG, data_source: 'mock' },
    ]);
    // Live's rows exactly as they were, but for the column's name.
    expect(before).toHaveLength(1);
    expect(await live('data_source')).toEqual(before);
    expect(await one(db, 'select data_source from tracking order by data_source')).toEqual([
      { data_source: 'live' },
      { data_source: 'preview' },
    ]);
    expect(await one(db, 'select data_source, day::text from preview_seeds order by 1')).toEqual([
      { data_source: 'preview', day: '2026-11-27' },
      { data_source: 'preview:3f2a', day: '2026-11-27' },
    ]);
    expect(await one(db, 'select id, data_source from devices order by id')).toEqual([
      { id: 'pad', data_source: 'live' },
      { id: 'phone', data_source: 'preview' },
    ]);
    expect(await one(db, 'select data_source from audit_events order by correlation_id')).toEqual([
      { data_source: 'live' },
      { data_source: 'preview' },
    ]);
    // The keys came back on: nothing points across data sources.
    await expect(
      db.exec(
        `insert into flight_designators (leg_id, data_source, airline_icao, flight_number, is_operating)
          values ('${LIVE_LEG}', 'preview', 'UAL', '60', true)`,
      ),
    ).rejects.toThrow(/foreign key/u);
    // A row hanging off a leg goes with it, as before.
    await db.exec(`delete from flight_legs where id = '${DEMO_LEG}'`);
    expect(
      await one(db, `select count(*)::int as n from saved_flights where data_source = 'preview'`),
    ).toEqual([{ n: 0 }]);
    await db.close();
  }, 30_000);
});

// 0019_users on a server with one person's keys, saved flights and preview
// seeds: one owner user is made, and everything there was is the owner's, so
// a paired phone goes on working as the owner, with nothing to pair again.
describe('the migration to users', () => {
  const LEG = '00000000-0000-0000-0000-000000000001';
  const PREVIEW_LEG = '00000000-0000-0000-0000-000000000002';

  it('makes one owner, and gives it every key, saved flight and seed', async () => {
    const db = await PGlite.create();
    const journal = z
      .object({ entries: z.array(z.object({ tag: z.string() })) })
      .parse(JSON.parse(readFileSync(join('drizzle', 'meta', '_journal.json'), 'utf8')));
    const at = journal.entries.findIndex((entry) => entry.tag === '0019_users');
    for (const { tag } of journal.entries.slice(0, at)) {
      await apply(db, `${tag}.sql`);
    }
    await db.exec(`
      insert into api_keys (id, name, prefix, hash, scopes) values
        ('00000000-0000-4000-8000-00000000000a', 'phone: iPhone', 'sk_aaaa', 'hash-a', '{flights}'),
        ('00000000-0000-4000-8000-00000000000b', 'browser: Safari', 'sk_bbbb', 'hash-b', '{flights}');
      insert into airlines (icao, iata, name, source) values ('UAL', 'UA', 'United', 'bundled');
      insert into airports (icao, iata, name, latitude, longitude, time_zone, source)
        values ('KSFO', 'SFO', 'San Francisco', 37.6, -122.4, 'America/Los_Angeles', 'ourairports');
      insert into flight_legs (id, data_source, operating_airline_icao, flight_number, origin_icao, local_departure_date) values
        ('${LEG}', 'live', 'UAL', '60', 'KSFO', '2026-11-27'),
        ('${PREVIEW_LEG}', 'preview', 'UAL', '60', 'KSFO', '2026-11-27');
      insert into saved_flights (leg_id, data_source, saved_at, seeded_on) values
        ('${LEG}', 'live', '2026-11-20T10:00:00Z', null),
        ('${PREVIEW_LEG}', 'preview', '2026-11-27T08:00:00Z', '2026-11-27');
      insert into preview_seeds (data_source, day) values ('preview', '2026-11-27');
    `);
    const before = await one(
      db,
      'select leg_id, data_source, saved_at, seeded_on from saved_flights order by leg_id',
    );
    await apply(db, '0019_users.sql');

    expect(await one(db, `select name, role, disabled_at from users`)).toEqual([
      { name: 'Owner', role: 'owner', disabled_at: null },
    ]);
    const [owner] = (await db.query<{ id: string }>('select id from users')).rows;
    // Every key the owner's: the phones keep working, as the owner.
    expect(await one(db, 'select api_key_id, user_id from api_key_users order by 1')).toEqual([
      { api_key_id: '00000000-0000-4000-8000-00000000000a', user_id: owner?.id },
      { api_key_id: '00000000-0000-4000-8000-00000000000b', user_id: owner?.id },
    ]);
    // Every saved flight and seed the owner's, and otherwise as it was.
    expect(
      await one(
        db,
        'select leg_id, data_source, saved_at, seeded_on from saved_flights order by leg_id',
      ),
    ).toEqual(before);
    expect(await one(db, 'select distinct user_id from saved_flights')).toEqual([
      { user_id: owner?.id },
    ]);
    expect(await one(db, 'select user_id, data_source from preview_seeds')).toEqual([
      { user_id: owner?.id, data_source: 'preview' },
    ]);
    // One owner only; another user can save the same leg; a saved flight names its user.
    await expect(db.exec(`insert into users (name, role) values ('Two', 'owner')`)).rejects.toThrow(
      /duplicate key/u,
    );
    await db.exec(`insert into users (id, name, role)
      values ('00000000-0000-4000-8000-0000000000ff', 'Sam', 'member')`);
    await db.exec(`insert into saved_flights (user_id, leg_id, data_source)
      values ('00000000-0000-4000-8000-0000000000ff', '${LEG}', 'live')`);
    await expect(
      db.exec(`insert into saved_flights (leg_id, data_source) values ('${LEG}', 'live')`),
    ).rejects.toThrow(/null value/u);
    await db.close();
  }, 30_000);
});
