import { minutes } from '../src/time.js';
import { aeroFlight, flights, SFO_DELAYS, UAL60_ID } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { CONDITIONS_ON, startApp, type TestApp } from './support/app.js';

// The AeroAPI adapter tracking a saved flight and fetching its airports'
// conditions in its polls, end to end against the stub
// (aeroapi-search.e2e-spec.ts says how). Reads ask AeroAPI nothing.
// Conditions ship switched off (AIRPORT_CONDITIONS_ENABLED): here they're on.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + (process.pid % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

describe('the AeroAPI adapter tracking (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    t = await startApp(undefined, CONDITIONS_ON);
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await t.gql('mutation { addFlight(id: "UAL60-KSFO-2026-11-27") { id } }');
  });

  afterEach(async () => {
    await t.close();
  });

  it('polls a saved flight by its fa_flight_id, and never asks for a position', async () => {
    const airborne = aeroFlight({
      actual_out: '2026-11-28T07:01:00Z',
      actual_off: '2026-11-28T07:18:00Z',
      progress_percent: 40,
      gate_origin: 'G94',
      status: 'En Route / On Time',
    });
    stub.on(`/flights/${UAL60_ID}`, flights(airborne));
    t.clock.set('2026-11-28T13:31:00Z');
    expect(await t.poll()).toBe(1);
    expect(stub.requests.at(-1)).toMatchObject({
      path: `/flights/${UAL60_ID}`,
      query: { ident_type: 'fa_flight_id' },
    });
    const asked = stub.requests.length;
    const { data } = await t.gql<{ flight: unknown }>(
      `{ flight(id: "UAL60-KSFO-2026-11-27") { phase progress departure { gate gateWas } changes { text } position { at } } }`,
    );
    expect(data.flight).toEqual({
      phase: 'EN_ROUTE',
      progress: 0.4,
      departure: { gate: 'G94', gateWas: 'G98' },
      changes: [
        { text: 'Took off at 11:18 PM' },
        { text: 'Left the gate at 11:01 PM' },
        { text: 'Gate changed from G98 to G94' },
      ],
      position: null,
    });
    expect(stub.requests).toHaveLength(asked);
    expect(stub.paths().some((path) => path.endsWith('/position'))).toBe(false);
  });

  it('fetches the airports’ delays (and no weather) at the 6-hour look, and reads them stored', async () => {
    stub.on('/airports/KSFO/delays', { body: SFO_DELAYS });
    const spent = async () =>
      (await t.gql<{ usage: { spentUsd: number } }>('{ usage { spentUsd } }')).data.usage.spentUsd;
    const read = () =>
      t.gql<{ airportConditions: unknown }>(
        '{ airportConditions(codes: ["SFO", "MEL"]) { airport { iata } operations temperatureF sky raw observedAt } }',
      );
    // Nothing is stored yet, and reading asks for nothing.
    expect((await read()).data.airportConditions).toEqual([]);
    expect(stub.paths().filter((path) => path.startsWith('/airports/'))).toEqual([]);
    // UA 60 leaves at 06:55Z: its look 6 hours before fetches both airports.
    t.clock.set('2026-11-28T00:55:00Z');
    expect(await t.poll()).toBe(1);
    expect(stub.paths().filter((path) => path.startsWith('/airports/'))).toEqual([
      '/airports/KSFO/delays',
      '/airports/YMML/delays',
    ]);
    const before = await spent();
    const asked = stub.requests.length;
    const { data } = await read();
    // MEL's 404 returned nothing: nothing stored, nothing billed. The
    // weather fields are still served, and always null.
    expect(data.airportConditions).toEqual([
      {
        airport: { iata: 'SFO' },
        operations: 'MINOR',
        temperatureF: null,
        sky: null,
        raw: null,
        observedAt: '2026-11-28T00:55:00Z',
      },
    ]);
    // And the delay is a notice on the flight from there.
    const mine = await t.gql<{ myFlights: { notices: unknown; conditions: unknown } }>(
      '{ myFlights { notices { airport { iata } text } conditions { airport { iata } operations observedAt } } }',
    );
    expect(mine.data.myFlights.notices).toEqual([
      { airport: { iata: 'SFO' }, text: 'Arrivals delayed 30 minutes, low ceilings' },
    ]);
    // And in myFlights, so the app's saved copy has them.
    expect(mine.data.myFlights.conditions).toEqual([
      { airport: { iata: 'SFO' }, operations: 'MINOR', observedAt: '2026-11-28T00:55:00Z' },
    ]);
    expect(stub.requests).toHaveLength(asked);
    expect(await spent()).toBe(before);
  });

  it('serves a saved flight from what’s stored, asking AeroAPI nothing, even when it’s down', async () => {
    stub.reset();
    stub.on(`/flights/${UAL60_ID}`, {
      status: 503,
      body: { title: 'down', reason: '', detail: '', status: 503 },
    });
    t.clock.advance(minutes(60 * 5));
    const { data, errors } = await t.gql<{ flight: unknown }>(
      '{ flight(id: "UAL60-KSFO-2026-11-27") { id departure { gate } } }',
    );
    expect(errors).toBeUndefined();
    expect(data.flight).toEqual({ id: 'UAL60-KSFO-2026-11-27', departure: { gate: 'G98' } });
    expect(stub.requests).toHaveLength(0);
  });
});
