import { minutes } from '../src/time.js';
import { aeroFlight, flights, UAL60_ID } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';

// The AeroAPI adapter tracking a saved flight in its polls, end to end
// against the stub (aeroapi-search.e2e-spec.ts says how). Reads ask AeroAPI
// nothing.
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
    t = await startApp();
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
