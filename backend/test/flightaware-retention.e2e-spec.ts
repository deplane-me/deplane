import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { Database } from '../src/core/database/index.js';
import { RETENTION_TASK, scheduleRetention } from '../src/jobs/jobs.js';
import { JobWorker } from '../src/jobs/worker.service.js';
import { runFlightAwareCommand } from '../src/retention/cli.js';
import { days, minutes } from '../src/time.js';
import { UAL60_ID } from './support/aeroapi-fixtures.js';
import { atClock } from './support/app.js';
import { ADDED, FLIGHT, POLLED, retained } from './support/retention.js';

// FlightAware's raw data kept no longer than FLIGHTAWARE_RETENTION_DAYS (25
// here, the default) from when it came: the retention job (src/retention/)
// against a flight tracked from the AeroAPI stub, table by table, at the
// boundary, run twice, beside Preview's and the mock's, which it leaves be.
// The airports and airlines, the purge and the CLI:
// flightaware-retention-reference.e2e-spec.ts. docs/flightaware-data.md
// says what's cleared and what's kept.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 7919) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

/** A flightaware.retention event's detail, as the Activity page reads it. */
const RunDetail = z.object({
  run: z.string(),
  by: z.string(),
  total: z.number(),
  counts: z.record(z.string(), z.number()),
});

const RAW_KEPT = sql`select 1 from flight_observations where data_source = 'live' and payload is not null`;

describe('FlightAware’s raw data past its time (e2e, against a stub)', () => {
  const x = retained(port);

  it('keeps everything 25 days from when it came, then clears the raw data and keeps the saved flight’s log', async () => {
    const LOG = sql`select dep_gate, dep_terminal, arr_gate, arr_terminal, baggage, aircraft_registration,
      aircraft_type_code, seats_first, seats_business, seats_economy, reported, phase, progress_percent
      from flight_state where data_source = 'live'`;
    const CHANGES = sql`select field, text from flight_changes where data_source = 'live' order by id`;
    const [log, changes] = [await x.one(LOG), await x.rows(CHANGES)];
    expect(log).toMatchObject({
      dep_gate: 'G94',
      dep_terminal: '3',
      aircraft_registration: 'N27965',
      aircraft_type_code: 'B789',
      seats_economy: 209,
      reported: { 'departure.gate': 'G94' },
    });
    expect(changes.map((change) => change.field)).toContain('departure.gate');
    // The add's answer is 25 days old to the second: not yet past.
    x.at(ADDED + days(25) - 1000);
    expect((await x.retention.sweep()).counts).toMatchObject({
      observations: 0,
      flightStatuses: 0,
    });
    // A second later it is; the poll's, 17 hours newer, isn't.
    x.at(ADDED + days(25) + 1000);
    expect((await x.retention.sweep()).counts).toMatchObject({
      observations: 1,
      flightStatuses: 0,
      codeshares: 0,
      providerRefs: 0,
    });
    expect(await x.count(RAW_KEPT)).toBe(1);

    x.at(POLLED + days(25) + minutes(1));
    const report = await x.retention.sweep();
    expect(report.counts).toMatchObject({
      observations: 1,
      flightStatuses: 1,
      flightState: 0,
      flightChanges: 0,
      codeshares: 1,
      providerRefs: 1,
      aircraft: 1,
    });
    expect(report.counts.auditEvents).toBeGreaterThan(0);

    // Every answer as it came is gone, and the readings keep times but no gates, tails or ids.
    const observations = await x.rows(
      sql`select payload, normalized from flight_observations where data_source = 'live' order by id`,
    );
    expect(observations.map((row) => row.payload)).toEqual([null, null]);
    const cleared = {
      externalId: null,
      departureGate: null,
      departureTerminal: null,
      registration: null,
      aircraftType: null,
      seats: null,
      inboundExternalId: null,
      codeshares: [],
      status: null,
      origin: { icao: 'KSFO', iata: 'SFO', name: null, city: null, timeZone: null },
      flightNumber: '60',
    };
    expect(observations[0]?.normalized).toMatchObject(cleared);
    expect(observations[1]?.normalized).toMatchObject({
      ...cleared,
      times: { actualOut: '2026-11-28T07:01:00.000Z', actualOff: '2026-11-28T07:18:00.000Z' },
    });

    // The log is as it was: gates, terminals, belt, aircraft and seats, and what changed.
    expect(await x.one(LOG)).toEqual(log);
    expect(await x.rows(CHANGES)).toEqual(changes);
    expect(
      await x.one(
        sql`select inbound_external_id, provider_status from flight_state where data_source = 'live'`,
      ),
    ).toEqual({ inbound_external_id: null, provider_status: null });
    expect(
      await x.rows(
        sql`select airline_icao, is_operating from flight_designators where data_source = 'live'`,
      ),
    ).toEqual([{ airline_icao: 'UAL', is_operating: true }]);
    expect(await x.count(sql`select 1 from provider_refs where data_source = 'live'`)).toBe(0);
    expect(await x.count(sql`select 1 from aircraft where data_source = 'live'`)).toBe(0);

    // The trail keeps the server's own events, and the job's, not the flight's data.
    expect(
      await x.rows(
        sql`select distinct kind from audit_events where data_source = 'live' order by kind`,
      ),
    ).toEqual([{ kind: 'flight.saved' }, { kind: 'flightaware.retention' }]);
    expect(
      await x.one(
        sql`select detail ->> 'run' as run, detail -> 'retentionDays' as days from audit_events where kind = 'flightaware.retention' order by id desc limit 1`,
      ),
    ).toEqual({ run: 'sweep', days: 25 });

    // The flight still reads, with its gates, aircraft and what happened.
    const { data, errors } = await x.t.gql<{ flight: unknown }>(
      `{ flight(id: "${FLIGHT}") { phase departure { gate terminal scheduledOut actualOut } aircraft { registration typeCode seats { economy } } codeshares changes { text } } }`,
    );
    expect(errors).toBeUndefined();
    expect(data.flight).toEqual({
      phase: 'EN_ROUTE',
      departure: {
        gate: 'G94',
        terminal: '3',
        scheduledOut: '2026-11-28T06:55:00Z',
        actualOut: '2026-11-28T07:01:00Z',
      },
      aircraft: { registration: 'N27965', typeCode: 'B789', seats: { economy: 209 } },
      codeshares: [],
      changes: [
        { text: 'Took off at 11:18 PM' },
        { text: 'Left the gate at 11:01 PM' },
        { text: 'Gate changed from G98 to G94' },
      ],
    });

    // Run again, it finds nothing.
    expect((await x.retention.sweep()).total).toBe(0);
  });

  it('keeps the log of a flight somebody has saved, and not of one nobody has', async () => {
    await x.run(sql`delete from saved_flights where data_source = 'live'`);
    x.at(POLLED + days(25) - minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ flightState: 0 });
    x.at(POLLED + days(25) + minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ flightState: 1, flightChanges: 1 });
    expect(
      await x.one(sql`select dep_gate, aircraft_registration, seats_economy, reported ? 'departure.gate' as told, phase
        from flight_state where data_source = 'live'`),
    ).toEqual({
      dep_gate: null,
      aircraft_registration: null,
      seats_economy: null,
      told: false,
      phase: 'en_route',
    });
    expect((await x.retention.sweep()).total).toBe(0);
  });

  it('clears what hangs off the flight: positions, searches, pushes, Live Activities, failed calls’ messages', async () => {
    const old = new Date(POLLED);
    await x.run(sql`insert into flight_positions (data_source, provider, external_id, at, latitude, longitude, fetched_at)
      values ('live', 'aeroapi', ${UAL60_ID}, ${old}, 37, -122, ${old}),
        ('preview', 'fake', ${UAL60_ID}, ${old}, 37, -122, ${old})`);
    await x.run(sql`insert into search_cache (data_source, key, value, fetched_at, expires_at)
      values ('live', 'test:an-old-search', '[]', ${old}, ${new Date(POLLED + days(40))})`);
    await x.run(sql`insert into devices (id, data_source, environment, notifications, live_activities)
      values ('phone-1', 'live', 'production', true, true)`);
    const leg = await x.one(sql`select id from flight_legs where data_source = 'live'`);
    await x.run(sql`insert into live_activities (device_id, leg_id, data_source, last_state, started_at, updated_at)
      values ('phone-1', ${leg?.id}, 'live', '{"gate":"G94"}', ${old}, ${old})`);
    await x.run(sql`insert into push_outbox (data_source, kind, device_id, leg_id, token_kind, token, environment, push_type, topic, priority, payload, status, next_attempt_at, created_at)
      values ('live', 'alert', 'phone-1', ${leg?.id}, 'device', 'abc', 'production', 'alert', 'me.deplane.app', 10, '{"aps":{"alert":"Gate changed from G98 to G94"}}', 'sent', ${old}, ${old})`);
    await x.run(sql`insert into provider_calls (data_source, provider, endpoint, purpose, status, pages, cost_usd, error, called_at)
      values ('live', 'aeroapi', '/flights/{ident}', 'track', 'error', 0, 0, 'HTTP 400: what FlightAware said', ${old})`);

    x.at(POLLED + days(25) + minutes(1));
    const report = await x.retention.sweep();
    expect(report.counts).toMatchObject({
      positions: 1,
      pushOutbox: 1,
      liveActivities: 1,
      providerCallErrors: 1,
    });
    expect(report.counts.searchCache).toBeGreaterThan(0);
    // Only the live data source's: the preview's are made up.
    expect(await x.rows(sql`select data_source from flight_positions`)).toEqual([
      { data_source: 'preview' },
    ]);
    expect(await x.count(sql`select 1 from search_cache where data_source = 'live'`)).toBe(0);
    expect(await x.count(sql`select 1 from push_outbox`)).toBe(0);
    expect(await x.rows(sql`select last_state from live_activities`)).toEqual([
      { last_state: null },
    ]);
    // The ledger keeps what each call cost.
    expect(
      await x.rows(sql`select status, error from provider_calls where status = 'error'`),
    ).toEqual([{ status: 'error', error: null }]);
  });

  it('clears a flight’s usual terminals 25 days after they came, or once it isn’t polled any more', async () => {
    const leg = await x.one(sql`select id from flight_legs where data_source = 'live'`);
    const found = (at: number) =>
      x.run(sql`insert into usual_terminals (leg_id, data_source, status, why, decided_at, departure, arrival, legs, received_at)
        values (${leg?.id}, 'live', 'found', 'a test', ${new Date(at)}, '3', 'I', 9, ${new Date(at)})
        on conflict (leg_id, data_source) do update set status = 'found', departure = '3', arrival = 'I', received_at = ${new Date(at)}`);
    const usual = sql`select status, departure, arrival from usual_terminals where data_source = 'live'`;

    // Fresh, and the flight still polled: kept.
    await found(POLLED);
    x.at(POLLED + days(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ usualTerminals: 0 });
    // The flight done (no next poll): cleared at once; the row stays, so it's never looked for again.
    await x.run(sql`update tracking set next_poll_at = null where data_source = 'live'`);
    expect((await x.retention.sweep()).counts).toMatchObject({ usualTerminals: 1 });
    expect(await x.rows(usual)).toEqual([{ status: 'found', departure: null, arrival: null }]);

    // Still polled, but 25 days old: cleared.
    await x.run(
      sql`update tracking set next_poll_at = ${new Date(POLLED + days(30))} where data_source = 'live'`,
    );
    await found(POLLED);
    x.at(POLLED + days(25) - minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ usualTerminals: 0 });
    x.at(POLLED + days(25) + minutes(1));
    expect((await x.retention.sweep()).counts).toMatchObject({ usualTerminals: 1 });
    expect(await x.rows(usual)).toEqual([{ status: 'found', departure: null, arrival: null }]);
  });

  it('leaves Preview’s made-up flights and the AeroAPI mock’s alone', async () => {
    await x.t.preview(`mutation { addFlight(id: "${FLIGHT}") { id } }`);
    const others = sql`select data_source, payload is not null as raw from flight_observations where data_source <> 'live' order by id`;
    const before = await x.rows(others);
    expect(before.length).toBeGreaterThan(0);
    x.at(POLLED + days(60));
    await x.retention.sweep();
    expect(await x.rows(others)).toEqual(before);
    expect(
      await x.count(
        sql`select 1 from audit_events where data_source = 'preview' and kind = 'ingest'`,
      ),
    ).toBeGreaterThan(0);
  });

  it('tells the Activity page every run, what started it and what it cleared, even when it was nothing', async () => {
    const runs = async () =>
      (
        await x.t.gql<{ latestAuditEvents: { summary: string; detail: string }[] }>(
          '{ latestAuditEvents(limit: 10, kinds: ["flightaware.retention"]) { summary detail } }',
        )
      ).data.latestAuditEvents.map(({ detail }) => {
        const { run, by, total, counts } = RunDetail.parse(JSON.parse(detail));
        return { run, by, total, observations: counts['observations'] };
      });

    // The run queued when the server starts, with nothing old enough yet.
    const worker = x.t.app.get(JobWorker);
    await scheduleRetention(x.t.app.get(Database).db, x.t.clock.now());
    await atClock(x.t.clock, () => worker.runDue(RETENTION_TASK));
    expect(await runs()).toEqual([{ run: 'sweep', by: 'start', total: 0, observations: 0 }]);

    // `cli flightaware sweep`, once the add's answer is past its time.
    x.at(ADDED + days(25) + 1000);
    const printed: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      printed.push(line);
    });
    expect(await atClock(x.t.clock, () => runFlightAwareCommand(['sweep']))).toBe(0);
    vi.restoreAllMocks();
    expect(printed.join('\n')).toContain('Cleared: ');
    const [cli] = await runs();
    expect(cli).toMatchObject({ run: 'sweep', by: 'cli', observations: 1 });
    expect(cli?.total).toBeGreaterThan(0);
  });
});
