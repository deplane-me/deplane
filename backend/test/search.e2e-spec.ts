import { sql } from 'drizzle-orm';
import request from 'supertest';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { Database } from '../src/core/database/index.js';
import { hours, minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import { byNumber, flight, type Flight } from './support/queries.js';

// The GraphQL API's auth and search, end to end on the fake provider
// (src/providers/fake/), whose flights run every day at fixed local times.
// The clock: noon in San Francisco, Fri 27 Nov 2026.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

describe('auth and search (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('answers a missing or wrong key with a 401', async () => {
    const server = t.app.getHttpServer();
    const none = await request(server).post('/graphql').send({ query: '{ usage { month } }' });
    expect(none.status).toBe(401);
    expect(none.headers['www-authenticate']).toBe('Bearer');
    const body: unknown = none.body;
    expect(body).toMatchObject({ errors: [{ extensions: { code: 'UNAUTHENTICATED' } }] });
    const wrong = await request(server)
      .post('/graphql')
      .set('Authorization', 'Bearer sk_nope')
      .send({ query: '{ usage { month } }' });
    expect(wrong.status).toBe(401);
  });

  it('wants the flights scope', async () => {
    const { key } = await t.app
      .get(ApiKeysService)
      .create({ name: 'keys only', scopes: ['api-keys:manage'] });
    const response = await request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${key}`)
      .send({ query: '{ usage { month } }' });
    expect(response.status).toBe(401);
    const body: unknown = response.body;
    expect(body).toMatchObject({ errors: [{ message: 'This API key lacks the scope flights.' }] });
  });

  it('finds a number’s leg on a local date, with what the app shows', async () => {
    const { data, errors } = await byNumber(t, 'UA', '60');
    expect(errors).toBeUndefined();
    expect(data.flightsByNumber).toMatchObject([
      {
        id: 'UAL60-KSFO-2026-11-27',
        number: '60',
        localDepartureDate: '2026-11-27',
        phase: 'SCHEDULED',
        saved: false,
        source: 'fake',
        codeshares: ['AC 5641', 'NZ 9060'],
        // alliance is deprecated, still answered (null) for apps that ask.
        airline: { icao: 'UAL', iata: 'UA', name: 'United', alliance: null },
        origin: { icao: 'KSFO', iata: 'SFO', timeZone: 'America/Los_Angeles' },
        destination: { icao: 'YMML', iata: 'MEL' },
        aircraft: { type: 'Boeing 787-9', typeCode: 'B789', registration: 'N27965' },
        departure: {
          scheduledOut: '2026-11-28T06:55:00Z',
          estimatedOut: '2026-11-28T06:55:00Z',
          actualOut: null,
          gate: null,
        },
      },
    ]);
  });

  it('costs one call, however often it’s asked, however it’s typed', async () => {
    await byNumber(t, 'UA', '60');
    await byNumber(t, 'UAL', '60');
    await byNumber(t, 'UA', '0060');
    expect(await t.calls()).toBe(1);
  });

  it('finds the operated flight from a marketing number', async () => {
    const { data } = await byNumber(t, 'AF', '2390');
    expect(data.flightsByNumber.map((each) => each.id)).toEqual(['DAL671-KJFK-2026-11-27']);
    expect(data.flightsByNumber[0]?.codeshares).toEqual(['AF 2390', 'KL 6037']);
  });

  it('finds every leg of a number that flies several', async () => {
    const { data } = await byNumber(t, 'WN', '1234');
    expect(data.flightsByNumber.map((each) => each.id)).toEqual([
      'SWA1234-KMDW-2026-11-27',
      'SWA1234-KBNA-2026-11-27',
    ]);
  });

  it('shows a flight far out from the timetable: no estimates, no gate', async () => {
    const { data } = await byNumber(t, 'UA', '60', '2026-12-20');
    expect(data.flightsByNumber[0]).toMatchObject({
      id: 'UAL60-KSFO-2026-12-20',
      phase: 'SCHEDULED',
      departure: { estimatedOut: null, scheduledOff: null },
      aircraft: { registration: null },
    });
  });

  it('lists a route’s flights on a day, soonest first', async () => {
    const { data } = await t.gql<{ flightsByRoute: Flight[] }>(
      `{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id phase } }`,
    );
    const ids = data.flightsByRoute.map((each) => each.id);
    expect(ids).toHaveLength(17);
    expect(ids[0]).toBe('UAL2106-KSFO-2026-11-27');
    expect(ids).toContain('UAL1175-KSFO-2026-11-27');
    // The timetable, as AeroAPI's /schedules: every one SCHEDULED, though at
    // noon the 10 o'clock has arrived and the 11 o'clock is in the air.
    expect(new Set(data.flightsByRoute.map((each) => each.phase))).toEqual(new Set(['SCHEDULED']));
    expect(await t.calls()).toBe(1);
  });

  it('opens a route’s flight as the search stored it, asking nothing; a search by number has its live state', async () => {
    await t.gql('{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id } }');
    const opened = await flight(t, 'UAL2111-KSFO-2026-11-27');
    expect(opened.data.flight).toMatchObject({ phase: 'SCHEDULED' });
    expect(await t.calls()).toBe(1);
    // Searched by number (the user asking): then opening it, or listing it again, shows that.
    await byNumber(t, 'UA', '2111');
    expect(await t.calls()).toBe(2);
    expect((await flight(t, 'UAL2111-KSFO-2026-11-27')).data.flight).toMatchObject({
      phase: 'EN_ROUTE',
      aircraft: { registration: 'N411UA' },
    });
    const list = await t.gql<{ flightsByRoute: Flight[] }>(
      '{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id phase } }',
    );
    expect(
      list.data.flightsByRoute.find((each) => each.id === 'UAL2111-KSFO-2026-11-27')?.phase,
    ).toBe('EN_ROUTE');
    expect(await t.calls()).toBe(2);
  });

  it('answers the same search from what it stored for 6 hours, then asks again', async () => {
    await byNumber(t, 'UA', '60');
    t.clock.advance(hours(5) + minutes(59));
    await byNumber(t, 'UA', '60');
    expect(await t.calls()).toBe(1);
    t.clock.advance(minutes(2));
    await byNumber(t, 'UA', '60');
    expect(await t.calls()).toBe(2);
  });

  // Deprecated (docs/api-versioning.md): the iPhone app 1.0.0 still leaves
  // the destination out, so it's answered until that app is gone.
  it('still lists an airport’s departures with no destination, for older apps', async () => {
    const { data } = await t.gql<{ flightsByRoute: Flight[] }>(
      `{ flightsByRoute(origin: "KEWR", on: "2026-11-27") { id } }`,
    );
    expect(data.flightsByRoute.map((each) => each.id)).toEqual([
      'UAL2012-KEWR-2026-11-27',
      'TAP202-KEWR-2026-11-27',
    ]);
  });

  it('leaves out a flight whose origin has no time zone, rather than guess its date', async () => {
    await t.app
      .get(Database)
      .db.execute(sql`update airports set time_zone = 'Nowhere/Unknown' where icao = 'KEWR'`);
    const { data, errors } = await t.gql<{ flightsByRoute: Flight[] }>(
      `{ flightsByRoute(origin: "KEWR", on: "2026-11-27") { id } }`,
    );
    // The seed stays from test to test: put it back.
    await t.app
      .get(Database)
      .db.execute(sql`update airports set time_zone = 'America/New_York' where icao = 'KEWR'`);
    expect(errors).toBeUndefined();
    expect(data.flightsByRoute).toEqual([]);
  });

  it('never stores a search result as a flight', async () => {
    await byNumber(t, 'UA', '60');
    const legs = await t.app
      .get(Database)
      .db.execute<{ n: number }>(sql`select count(*)::int as n from flight_legs`);
    expect(legs.rows[0]?.n).toBe(0);
  });

  it('answers a search result by its id, from the cache', async () => {
    await byNumber(t, 'UA', '60');
    const { data } = await flight(t, 'UAL60-KSFO-2026-11-27');
    expect(data.flight).toMatchObject({ id: 'UAL60-KSFO-2026-11-27', saved: false });
    expect(await t.calls()).toBe(1);
    expect((await flight(t, 'UAL61-KSFO-2026-11-27')).data.flight).toBeNull();
  });

  it('answers a flight nothing has stored with nothing, asking no one', async () => {
    const { data } = await flight(t, 'TAP202-KEWR-2026-11-27');
    expect(data.flight).toBeNull();
    expect(await t.calls()).toBe(0);
    // Searched for, it's there.
    await byNumber(t, 'TP', '202');
    expect((await flight(t, 'TAP202-KEWR-2026-11-27')).data.flight).toMatchObject({
      id: 'TAP202-KEWR-2026-11-27',
      saved: false,
    });
    expect(await t.calls()).toBe(1);
  });
});
