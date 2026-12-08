import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { minutes } from '../src/time.js';
import { CONDITIONS_ON, startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber, errorsOf } from './support/queries.js';

// A flight's page (position, history, airports), usage and errors, end to
// end on the fake provider. The clock: noon in San Francisco, 27 Nov 2026.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

describe('a flight’s page, usage and errors (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('shows how far along it is in the air, and no position: nothing asks for one', async () => {
    await addFlight(t, 'UAL2111-KSFO-2026-11-27');
    const page = () =>
      t.gql<{ flight: { position: unknown; progress: number } }>(
        '{ flight(id: "UAL2111-KSFO-2026-11-27") { progress position { at latitude longitude altitudeFeet groundSpeedMph heading } } }',
      );
    const before = await t.calls();
    const { data } = await page();
    expect(data.flight.progress).toBeGreaterThan(0.5);
    expect(data.flight.position).toBeNull();
    t.clock.advance(minutes(3));
    await page();
    expect(await t.calls()).toBe(before);
  });

  it('has no position on the ground', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    const { data } = await t.gql<{ flight: unknown }>(
      '{ flight(id: "UAL60-KSFO-2026-11-27") { progress position { at } } }',
    );
    expect(data.flight).toEqual({ progress: null, position: null });
  });

  it('keeps a number’s record from the flights stored before', async () => {
    // Yesterday's 10 o'clock, saved, and landed: the record has one day.
    await addFlight(t, 'UAL2110-KSFO-2026-11-26');
    await byNumber(t, 'UA', '2110');
    const { data } = await t.gql<{ today: unknown; first: unknown }>(
      `{ today: flight(id: "UAL2110-KSFO-2026-11-27") { history { delays usualMinutes diverted } }
         first: flight(id: "UAL2110-KSFO-2026-11-26") { history { delays } } }`,
    );
    expect(data.today).toEqual({ history: { delays: [0], usualMinutes: 85, diverted: 0 } });
    expect(data.first).toEqual({ history: null });
  });

  it('fetches no airports’ conditions as shipped (switched off), and answers them empty', async () => {
    await addFlight(t, 'UAL2118-KSFO-2026-11-27');
    await addFlight(t, 'UAL2119-KSFO-2026-11-27');
    t.clock.set('2026-11-27T21:00:00Z');
    // The polls that would fetch both airports' delays with them on.
    expect(await t.poll()).toBe(2);
    const fetched = await t.app
      .get(Database)
      .db.execute<{ count: number }>(
        sql`select count(*)::int as count from provider_calls where purpose = 'conditions'`,
      );
    expect(fetched.rows).toEqual([{ count: 0 }]);
    const stored = await t.app
      .get(Database)
      .db.execute<{ count: number }>(sql`select count(*)::int as count from airport_conditions`);
    expect(stored.rows).toEqual([{ count: 0 }]);
    // Older apps still asking get empty lists, not an error.
    const { data, errors } = await t.gql<{
      airportConditions: unknown[];
      myFlights: { conditions: unknown[]; notices: unknown[] };
    }>(
      '{ airportConditions(codes: ["SFO", "LAX"]) { operations } myFlights { conditions { operations } notices { text } } }',
    );
    expect(errors).toBeUndefined();
    expect(data).toEqual({ airportConditions: [], myFlights: { conditions: [], notices: [] } });
  });

  it('tells how airports are running from what the saved flights’ polls stored, asking nothing itself', async () => {
    // Conditions ship switched off (AIRPORT_CONDITIONS_ENABLED): on here.
    await t.close();
    t = await startApp(undefined, CONDITIONS_ON);
    const conditions = () =>
      t.gql<{ airportConditions: unknown[] }>(
        '{ airportConditions(codes: ["SFO", "LAX", "ZZZZ"]) { airport { icao } operations temperatureF sky raw observedAt } }',
      );
    expect((await conditions()).data.airportConditions).toEqual([]);
    expect(await t.calls()).toBe(0);
    // The 6 and 7 o'clock shuttles to LA leave at 02:00Z and 03:00Z: the
    // first is 6 hours out, the second will be at 21:00Z. Their polls then
    // fetch both airports, once between them.
    await addFlight(t, 'UAL2118-KSFO-2026-11-27');
    await addFlight(t, 'UAL2119-KSFO-2026-11-27');
    t.clock.set('2026-11-27T21:00:00Z');
    expect(await t.poll()).toBe(2);
    const fetched = await t.app.get(Database).db.execute<{ icao: string; leg: string | null }>(
      sql`select detail->>'airportIcao' as icao, leg_id as leg from audit_events
          where kind = 'provider.call' and detail->>'purpose' = 'conditions' order by id`,
    );
    // One call (the delays) per airport: no weather.
    expect(fetched.rows.map((row) => row.icao)).toEqual(['KSFO', 'KLAX']);
    expect(fetched.rows.every((row) => row.leg !== null)).toBe(true);
    const calls = await t.calls();
    const { data } = await conditions();
    expect(data.airportConditions).toEqual([
      expect.objectContaining({
        airport: { icao: 'KSFO' },
        operations: 'MINOR',
        sky: null,
        temperatureF: null,
        raw: null,
        observedAt: '2026-11-27T21:00:00Z',
      }),
      expect.objectContaining({ airport: { icao: 'KLAX' }, operations: 'NORMAL' }),
    ]);
    // SFO's notice shows with the flights from there.
    const mine = await t.gql<{ myFlights: { notices: unknown[] } }>(
      '{ myFlights { notices { airport { iata } text } } }',
    );
    expect(mine.data.myFlights.notices).toEqual([
      { airport: { iata: 'SFO' }, text: 'Arrivals delayed 30 min on average, low cloud' },
    ]);
    expect(await t.calls()).toBe(calls);
    // Three hours on, unpolled, what's stored isn't "now" any more.
    t.clock.set('2026-11-28T00:01:00Z');
    expect((await conditions()).data.airportConditions).toEqual([]);
  });

  it('reports this month’s calls and simulated spend', async () => {
    await byNumber(t, 'UA', '60');
    await byNumber(t, 'UA', '60', '2026-12-20');
    const { data } = await t.gql<{ usage: unknown }>(
      '{ usage { month spentUsd capUsd calls exhausted searchCapUsd provider recentCalls { endpoint purpose pages costUsd status } } }',
    );
    expect(data.usage).toEqual({
      month: '2026-11',
      spentUsd: 0.025,
      capUsd: 5,
      calls: 2,
      exhausted: false,
      searchCapUsd: 4,
      provider: 'fake',
      recentCalls: [
        {
          endpoint: '/schedules/{date_start}/{date_end}',
          purpose: 'search',
          pages: 1,
          costUsd: 0.02,
          status: 'ok',
        },
        { endpoint: '/flights/{ident}', purpose: 'search', pages: 1, costUsd: 0.005, status: 'ok' },
      ],
    });
  });

  it('turns away bad input with BAD_INPUT and a sentence', async () => {
    expect(
      await errorsOf(t, '{ flightsByNumber(airline: "ZZ", number: "1", on: "2026-11-27") { id } }'),
    ).toEqual([['BAD_INPUT', 'There’s no airline ZZ.']]);
    expect(
      await errorsOf(t, '{ flightsByNumber(airline: "UA", number: "x", on: "2026-11-27") { id } }'),
    ).toEqual([['BAD_INPUT', '“x” isn’t a flight number.']]);
    expect(await errorsOf(t, '{ flightsByRoute(origin: "XXX", on: "2026-11-27") { id } }')).toEqual(
      [['BAD_INPUT', 'There’s no airport XXX.']],
    );
    expect(
      await errorsOf(t, '{ flightsByNumber(airline: "UA", number: "1", on: "27/11") { id } }'),
    ).toEqual([['BAD_INPUT', expect.stringContaining('LocalDate')]]);
    expect(await errorsOf(t, '{ nope }')).toEqual([['BAD_INPUT', expect.any(String)]]);
  });

  it('turns away a query nested too deep', async () => {
    const deep =
      '{ flight(id: "UAL60-KSFO-2026-11-27") { inbound { inbound { inbound { inbound { inbound { inbound { inbound { inbound { id } } } } } } } } } }';
    expect(await errorsOf(t, deep)).toEqual([
      ['BAD_INPUT', 'This query nests 10 deep; the most is 8.'],
    ]);
  });

  it('answers introspection', async () => {
    const body = await t.gql('{ __schema { queryType { name } } }');
    expect(JSON.stringify(body)).toBe('{"data":{"__schema":{"queryType":{"name":"Query"}}}}');
  });
});
