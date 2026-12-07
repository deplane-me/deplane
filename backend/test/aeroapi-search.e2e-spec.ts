import { eq } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { airlines } from '../src/reference/reference.table.js';
import { aeroFlight, aeroScheduled, DAL671, flights } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';
import { byNumber } from './support/queries.js';

// The AeroAPI adapter's searches end to end: the app with
// FLIGHT_PROVIDER=aeroapi, pointed at a stub of AeroAPI on this machine
// serving made-up records in AeroAPI's shape. What it asks (paths,
// parameters, the key), what it makes of the answers, what it does with a
// refusal or a malformed answer, and what each costs.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + (process.pid % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const SAME_DAY = '/schedules/2026-11-26T10:00:00Z/2026-11-28T12:00:00Z';

describe('the AeroAPI adapter’s searches (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const usage = () =>
    t.gql<{ usage: { spentUsd: number; calls: number; recentCalls: unknown[] } }>(
      '{ usage { spentUsd calls recentCalls { endpoint purpose pages costUsd status } } }',
    );

  it('asks /flights/{ident} by ICAO designator over the local day, with the key', async () => {
    stub.on('/flights/UAL60', flights(aeroFlight()));
    const { data, errors } = await byNumber(t, 'UA', '60');
    expect(errors).toBeUndefined();
    expect(stub.requests).toEqual([
      {
        path: '/flights/UAL60',
        query: {
          ident_type: 'designator',
          start: '2026-11-26T10:00:00Z',
          end: '2026-11-28T12:00:00Z',
        },
        apiKey: 'test-key-not-real',
      },
    ]);
    expect(data.flightsByNumber).toMatchObject([
      {
        id: 'UAL60-KSFO-2026-11-27',
        source: 'aeroapi',
        phase: 'SCHEDULED',
        codeshares: ['NZ 9060'],
        distanceMiles: 7856,
        departure: { gate: 'G98', terminal: 'I', scheduledOff: '2026-11-28T07:10:00Z' },
      },
    ]);
    expect((await usage()).data.usage).toEqual({
      spentUsd: 0.005,
      calls: 1,
      recentCalls: [
        { endpoint: '/flights/{ident}', purpose: 'search', pages: 1, costUsd: 0.005, status: 'ok' },
      ],
    });
  });

  it('gives each end’s times their zone: where it left, and where it lands', async () => {
    stub.on('/flights/UAL60', flights(aeroFlight()));
    const { data } = await t.gql<{ flightsByNumber: unknown }>(
      '{ flightsByNumber(airline: "UA", number: "60", on: "2026-11-27") { departure { timeZone } arrival { timeZone } divertedTo { icao } } }',
    );
    expect(data.flightsByNumber).toEqual([
      {
        departure: { timeZone: 'America/Los_Angeles' },
        arrival: { timeZone: 'Australia/Melbourne' },
        divertedTo: null,
      },
    ]);
  });

  it('gives a diverted flight’s arrival the zone of where it went instead', async () => {
    t.clock.set('2026-11-28T23:00:00Z');
    // AeroAPI's two records for a diversion (mapping.ts): the original, and
    // the diversion's, to Auckland.
    const diversion = aeroFlight({
      diverted: true,
      destination: {
        code: 'NZAA',
        code_icao: 'NZAA',
        code_iata: 'AKL',
        timezone: 'Pacific/Auckland',
        name: 'Auckland Intl',
        city: 'Auckland',
      },
      actual_out: '2026-11-28T07:01:00Z',
      actual_off: '2026-11-28T07:18:00Z',
    });
    stub.on('/flights/UAL60', flights(diversion, aeroFlight({ diverted: true })));
    const { data } = await t.gql<{ flightsByNumber: unknown }>(
      '{ flightsByNumber(airline: "UA", number: "60", on: "2026-11-27") { departure { timeZone } arrival { timeZone } divertedTo { icao } } }',
    );
    expect(data.flightsByNumber).toEqual([
      {
        departure: { timeZone: 'America/Los_Angeles' },
        arrival: { timeZone: 'Pacific/Auckland' },
        divertedTo: { icao: 'NZAA' },
      },
    ]);
  });

  it('finds a codeshare’s operated flight through the timetable', async () => {
    const entry = aeroScheduled({
      ident: 'AFR2390',
      ident_icao: 'AFR2390',
      ident_iata: 'AF2390',
      actual_ident: 'DAL671',
      actual_ident_icao: 'DAL671',
      actual_ident_iata: 'DL671',
      origin: 'KJFK',
      origin_icao: 'KJFK',
      origin_iata: 'JFK',
      scheduled_out: '2026-11-27T13:00:00Z',
      scheduled_in: '2026-11-27T19:15:00Z',
      fa_flight_id: 'DAL671-1795000000-airline-0003',
    });
    stub
      .on('/flights/AFR2390', flights())
      .on(SAME_DAY, { body: { scheduled: [entry], num_pages: 1 } })
      .on('/flights/DAL671-1795000000-airline-0003', flights(DAL671));
    const { data } = await byNumber(t, 'AF', '2390');
    expect(data.flightsByNumber).toEqual([
      expect.objectContaining({
        id: 'DAL671-KJFK-2026-11-27',
        phase: 'ARRIVED',
        codeshares: ['AF 2390', 'KL 6037'],
      }),
    ]);
    expect(stub.paths()).toEqual([
      '/flights/AFR2390',
      SAME_DAY,
      '/flights/DAL671-1795000000-airline-0003',
    ]);
    expect(stub.requests[1]?.query).toEqual({
      airline: 'AFR',
      flight_number: '2390',
      include_codeshares: 'true',
    });
    expect((await usage()).data.usage.spentUsd).toBe(0.03);
  });

  it('asks only the timetable for a day more than two days out', async () => {
    const entry = aeroScheduled({
      ident: 'UAL60',
      ident_icao: 'UAL60',
      ident_iata: 'UA60',
      destination: 'YMML',
      destination_icao: 'YMML',
      destination_iata: 'MEL',
      scheduled_out: '2026-12-21T06:55:00Z',
      scheduled_in: '2026-12-21T22:35:00Z',
    });
    stub.on('/schedules/2026-12-19T10:00:00Z/2026-12-21T12:00:00Z', {
      body: { scheduled: [entry], num_pages: 1 },
    });
    const { data } = await byNumber(t, 'UA', '60', '2026-12-20');
    expect(data.flightsByNumber).toMatchObject([
      {
        id: 'UAL60-KSFO-2026-12-20',
        departure: { scheduledOut: '2026-12-21T06:55:00Z', estimatedOut: null },
      },
    ]);
    expect((await usage()).data.usage.spentUsd).toBe(0.02);
  });

  it('asks a route of the timetable over the origin’s local day, two pages at most', async () => {
    stub.on('/schedules/2026-11-27T08:00:00Z/2026-11-28T08:00:00Z', {
      body: { scheduled: [aeroScheduled()], num_pages: 2 },
    });
    const { data } = await t.gql<{ flightsByRoute: unknown }>(
      '{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id } }',
    );
    expect(data.flightsByRoute).toEqual([{ id: 'UAL1175-KSFO-2026-11-27' }]);
    expect(stub.requests[0]?.query).toEqual({
      origin: 'KSFO',
      destination: 'KLAX',
      include_codeshares: 'false',
      max_pages: '2',
    });
    expect((await usage()).data.usage.spentUsd).toBe(0.04);
  });

  it('fills in an operating airline it doesn’t know, once', async () => {
    const regional = aeroFlight({
      ident: 'SKW5212',
      ident_icao: 'SKW5212',
      fa_flight_id: 'SKW5212-1795000000-airline-0004',
      operator: 'SKW',
      operator_icao: 'SKW',
      operator_iata: 'OO',
      flight_number: '5212',
      codeshares: ['UAL5212'],
    });
    stub.on('/flights/SKW5212', flights(regional)).on('/operators/SKW', {
      body: {
        icao: 'SKW',
        iata: 'OO',
        callsign: 'SKYWEST',
        name: 'SkyWest Airlines',
        country: 'US',
        phone: null,
        url: 'https://www.skywest.com',
        shortname: 'SkyWest',
        alternatives: [],
      },
    });
    const first = await t.gql<{ flightsByNumber: { airline: unknown }[] }>(
      '{ flightsByNumber(airline: "SKW", number: "5212", on: "2026-11-27") { airline { icao iata name callsign alliance phone website } } }',
    );
    // The codes and name only: the deprecated details answer null, and the
    // operator's callsign, phone and website aren't stored.
    const none = { callsign: null, phone: null, website: null };
    const airline = { icao: 'SKW', iata: 'OO', name: 'SkyWest Airlines', ...none };
    expect(first.data.flightsByNumber[0]?.airline).toEqual({ ...airline, alliance: null });
    const db = t.app.get(Database).db;
    const [stored] = await db.select().from(airlines).where(eq(airlines.icao, 'SKW'));
    expect(stored).toMatchObject({ ...airline, country: 'US' });
    await t.gql('mutation { addFlight(id: "SKW5212-KSFO-2026-11-27") { id } }');
    expect(stub.paths().filter((path) => path === '/operators/SKW')).toHaveLength(1);
  });

  it('asks AeroAPI for an IATA code the seed doesn’t have, once, and searches under its ICAO', async () => {
    const operator = { icao: 'QQX', iata: 'QX', name: 'Quex Air', country: 'FR', alternatives: [] };
    stub.on('/operators/QX', { body: operator }).on(
      '/flights/QQX720',
      flights(
        aeroFlight({
          ident: 'QQX720',
          ident_icao: 'QQX720',
          ident_iata: 'QX720',
          fa_flight_id: 'QQX720-1795000000-airline-0005',
          operator: 'QQX',
          operator_icao: 'QQX',
          operator_iata: 'QX',
          flight_number: '720',
          codeshares: [],
        }),
      ),
    );
    const first = await byNumber(t, 'QX', '720');
    expect(first.errors).toBeUndefined();
    expect(first.data.flightsByNumber).toMatchObject([{ id: 'QQX720-KSFO-2026-11-27' }]);
    await byNumber(t, 'qx', '720');
    expect(stub.paths().filter((path) => path === '/operators/QX')).toHaveLength(1);
    // A code AeroAPI doesn't know either is still no airline.
    const { errors } = await byNumber(t, 'QZ', '1');
    expect(errors?.[0]).toMatchObject({ message: 'There’s no airline QZ.' });
  });

  it('says RATE_LIMITED when AeroAPI does (429), and records the call unbilled', async () => {
    stub.on('/flights/UAL999', {
      status: 429,
      body: { title: 'Too many requests', reason: 'RATE_LIMITED', detail: '', status: 429 },
    });
    const { errors } = await byNumber(t, 'UA', '999');
    expect(errors?.[0]?.extensions.code).toBe('RATE_LIMITED');
    expect((await usage()).data.usage).toMatchObject({
      spentUsd: 0,
      recentCalls: [expect.objectContaining({ status: 'error', costUsd: 0 })],
    });
  });

  it('turns away an answer that isn’t what the spec says, as PROVIDER_UNAVAILABLE', async () => {
    stub.on('/flights/UAL998', { body: { flights: [{ ident: 42 }] } });
    const { errors } = await byNumber(t, 'UA', '998');
    expect(errors?.[0]).toMatchObject({
      extensions: { code: 'PROVIDER_UNAVAILABLE' },
      message: 'The flight data provider isn’t answering right now. Showing what’s stored.',
    });
  });
});
