import { aeroFlight, aeroScheduled, flights } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';
import { byNumber } from './support/queries.js';

// Opening and saving a flight a route search found, against the AeroAPI
// stub (aeroapi-search.e2e-spec.ts says how). A route is the timetable
// (/schedules): no state, times, gate or provider id. Opening one shows what
// the searches stored, asking nothing; saving one on a day /flights has
// looks it up by number once, as a search.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + (process.pid % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const ID = 'UAL60-KSFO-2026-11-27';
const ROUTE = '/schedules/2026-11-27T08:00:00Z/2026-11-28T08:00:00Z';
const ROUTE_QUERY =
  '{ flightsByRoute(origin: "SFO", destination: "MEL", on: "2026-11-27") { id phase } }';
const PAGE = `{ phase departure { actualOff gate } aircraft { registration } position { latitude } }`;

/** UA 60's timetable entry for the night of 27 Nov. */
const TIMETABLE = aeroScheduled({
  ident: 'UAL60',
  ident_icao: 'UAL60',
  ident_iata: 'UA60',
  destination: 'YMML',
  destination_icao: 'YMML',
  destination_iata: 'MEL',
  scheduled_out: '2026-11-28T06:55:00Z',
  scheduled_in: '2026-11-28T22:35:00Z',
});

/** UA 60 in the air, six hours out of San Francisco. */
const AIRBORNE = aeroFlight({
  actual_out: '2026-11-28T07:01:00Z',
  actual_off: '2026-11-28T07:18:00Z',
  progress_percent: 40,
  status: 'En Route / On Time',
});

const LIVE_PAGE = {
  phase: 'EN_ROUTE',
  departure: { actualOff: '2026-11-28T07:18:00Z', gate: 'G98' },
  aircraft: { registration: 'N27965' },
  position: null,
};

describe('opening and saving a route’s flight (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    t = await startApp('2026-11-28T13:31:00Z');
    stub
      .on(ROUTE, { body: { scheduled: [TIMETABLE], num_pages: 1 } })
      .on('/flights/UAL60', flights(AIRBORNE));
  });

  afterEach(async () => {
    await t.close();
  });

  const recent = async () =>
    (
      await t.gql<{
        usage: { recentCalls: { endpoint: string; purpose: string; costUsd: number }[] };
      }>('{ usage { recentCalls { endpoint purpose costUsd } } }')
    ).data.usage.recentCalls.toReversed();

  it('lists the timetable, and opening one shows that, asking nothing more', async () => {
    const list = await t.gql<{ flightsByRoute: unknown }>(ROUTE_QUERY);
    expect(list.data.flightsByRoute).toEqual([{ id: ID, phase: 'SCHEDULED' }]);
    const page = await t.gql<{ flight: unknown }>(`{ flight(id: "${ID}") ${PAGE} }`);
    expect(page.data.flight).toEqual({
      phase: 'SCHEDULED',
      departure: { actualOff: null, gate: null },
      aircraft: { registration: null },
      position: null,
    });
    // Searched by number (the user asking): opened again, and listed again, it's live.
    await byNumber(t, 'UA', '60');
    expect(
      (await t.gql<{ flight: unknown }>(`{ flight(id: "${ID}") ${PAGE} }`)).data.flight,
    ).toEqual(LIVE_PAGE);
    const again = await t.gql<{ flightsByRoute: unknown }>(ROUTE_QUERY);
    expect(again.data.flightsByRoute).toEqual([{ id: ID, phase: 'EN_ROUTE' }]);
    expect(await recent()).toEqual([
      { endpoint: '/schedules/{date_start}/{date_end}', purpose: 'search', costUsd: 0.02 },
      { endpoint: '/flights/{ident}', purpose: 'search', costUsd: 0.005 },
    ]);
  });

  it('saves the live record, not the timetable entry, and answers as a query then would', async () => {
    await t.gql(ROUTE_QUERY);
    const added = await t.gql<{ addFlight: unknown }>(
      `mutation { addFlight(id: "${ID}") ${PAGE} }`,
    );
    expect(added.data.addFlight).toEqual(LIVE_PAGE);
    const page = await t.gql<{ flight: unknown }>(`{ flight(id: "${ID}") ${PAGE} }`);
    expect(page.data.flight).toEqual(added.data.addFlight);
    expect(stub.paths().filter((path) => path === '/flights/UAL60')).toHaveLength(1);
  });

  it('keeps a number search’s live record when a route search lists the flight after it', async () => {
    await byNumber(t, 'UA', '60');
    const list = await t.gql<{ flightsByRoute: unknown }>(ROUTE_QUERY);
    expect(list.data.flightsByRoute).toEqual([{ id: ID, phase: 'EN_ROUTE' }]);
    const added = await t.gql<{ addFlight: unknown }>(
      `mutation { addFlight(id: "${ID}") ${PAGE} }`,
    );
    expect(added.data.addFlight).toEqual(LIVE_PAGE);
    expect(stub.paths().filter((path) => path === '/flights/UAL60')).toHaveLength(1);
  });

  it('serves the timetable entry when the provider says no', async () => {
    stub.on('/flights/UAL60', {
      status: 503,
      body: { title: 'down', reason: '', detail: '', status: 503 },
    });
    await t.gql(ROUTE_QUERY);
    const page = await t.gql<{ flight: unknown }>(`{ flight(id: "${ID}") { phase } }`);
    expect(page.errors).toBeUndefined();
    expect(page.data.flight).toEqual({ phase: 'SCHEDULED' });
    const added = await t.gql<{ addFlight: unknown }>(
      `mutation { addFlight(id: "${ID}") { phase saved } }`,
    );
    expect(added.errors).toBeUndefined();
    expect(added.data.addFlight).toEqual({ phase: 'SCHEDULED', saved: true });
  });

  it('looks a saved timetable-only flight up at its next poll, not when it’s opened', async () => {
    stub.on('/flights/UAL60', {
      status: 503,
      body: { title: 'down', reason: '', detail: '', status: 503 },
    });
    await t.gql(ROUTE_QUERY);
    await t.gql(`mutation { addFlight(id: "${ID}") { id } }`);
    stub.on('/flights/UAL60', flights(AIRBORNE));
    const asked = stub.requests.length;
    const page = await t.gql<{ flight: unknown }>(
      `{ flight(id: "${ID}") { phase saved nextPollAt } }`,
    );
    expect(page.data.flight).toEqual({
      phase: 'SCHEDULED',
      saved: true,
      // Due out 6½ hours ago as far as the timetable knows: every 30 minutes.
      nextPollAt: '2026-11-28T14:01:00Z',
    });
    expect(stub.requests).toHaveLength(asked);
    t.clock.set('2026-11-28T14:01:00Z');
    expect(await t.poll()).toBe(1);
    expect(
      (await t.gql<{ flight: unknown }>(`{ flight(id: "${ID}") { phase } }`)).data.flight,
    ).toEqual({
      phase: 'EN_ROUTE',
    });
  });
});
