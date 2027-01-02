import { aeroFlight, flights, UAL60_ID } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';

// Where a saved flight is while it taxis (flights/ground-track.service.ts),
// end to end against the AeroAPI stub: asked at its polls on the ground only,
// stored, and read for free.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 4241) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const FLIGHT = 'UAL60-KSFO-2026-11-27';
const TRACK = `/flights/${UAL60_ID}/track`;

/** A point on the ground, in AeroAPI's shape: made up. */
const seen = (timestamp: string, latitude: number) => ({
  timestamp,
  latitude,
  longitude: -122.38,
  altitude: 0,
  groundspeed: 12,
  heading: 90,
  update_type: 'X',
});

const OUT = { actual_out: '2026-11-28T07:01:00Z', status: 'Taxiing / Left Gate' };
const OFF = { ...OUT, actual_off: '2026-11-28T07:18:00Z', status: 'En Route / On Time' };
const ON = { ...OFF, actual_on: '2026-11-28T22:27:00Z', status: 'Landed / Taxiing' };
const IN = { ...ON, actual_in: '2026-11-28T22:35:00Z', status: 'Arrived / Gate Arrival' };

describe('where a plane is on the ground (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  /** A poll at `now`, with the flight and its track as FlightAware has them. */
  const pollAt = async (now: string, flight: Record<string, unknown>, positions?: unknown[]) => {
    stub.reset();
    stub.on(`/flights/${UAL60_ID}`, flights(aeroFlight(flight)));
    if (positions !== undefined) {
      stub.on(TRACK, { body: { positions } });
    }
    t.clock.set(now);
    expect(await t.poll()).toBe(1);
    return stub.requests.filter(({ path }) => path === TRACK);
  };

  const groundTrack = async () => {
    const { data, errors } = await t.gql<{
      flight: { groundTrack: { at: string; latitude: number }[] };
    }>(`{ flight(id: "${FLIGHT}") { groundTrack { at latitude } } }`);
    expect(errors).toBeUndefined();
    return data.flight.groundTrack.map(({ latitude }) => latitude);
  };

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    t = await startApp();
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await t.gql(`mutation { addFlight(id: "${FLIGHT}") { id } }`);
  });

  afterEach(async () => {
    await t.close();
  });

  it('follows it out, drops it in the air, and follows it in until the gate', async () => {
    expect(await groundTrack()).toEqual([]);

    // Left the gate: what it did before it moved isn't part of the taxi.
    const asked = await pollAt('2026-11-28T07:05:00Z', OUT, [
      seen('2026-11-28T06:40:00Z', 1),
      seen('2026-11-28T07:02:00Z', 2),
      seen('2026-11-28T07:04:45Z', 3),
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.query).toMatchObject({ include_surface_positions: 'true' });
    expect(await groundTrack()).toEqual([2, 3]);

    // No answer, then no points: what was seen stays, and the poll goes on.
    await pollAt('2026-11-28T07:10:30Z', OUT);
    expect(await groundTrack()).toEqual([2, 3]);
    await pollAt('2026-11-28T07:16:00Z', OUT, []);
    expect(await groundTrack()).toEqual([2, 3]);

    // In the air nothing is asked, and nothing is told.
    expect(await pollAt('2026-11-28T14:30:00Z', OFF, [])).toHaveLength(0);
    expect(await groundTrack()).toEqual([]);

    // Down: the taxi out's points are never taken for the taxi in's.
    await pollAt('2026-11-28T22:29:00Z', ON, [seen('2026-11-28T07:04:45Z', 3)]);
    expect(await groundTrack()).toEqual([]);
    await pollAt('2026-11-28T22:34:30Z', ON, [
      seen('2026-11-28T07:04:45Z', 3),
      seen('2026-11-28T22:34:15Z', 4),
    ]);
    expect(await groundTrack()).toEqual([4]);

    // At the gate: nothing asked, nothing told.
    expect(await pollAt('2026-11-28T22:40:00Z', IN, [])).toHaveLength(0);
    expect(await groundTrack()).toEqual([]);
  });

  it('keeps polling the flight when FlightAware fails its track', async () => {
    stub.reset();
    stub.on(`/flights/${UAL60_ID}`, flights(aeroFlight(OUT)));
    stub.on(TRACK, {
      status: 503,
      body: { title: 'down', reason: '', detail: '', status: 503 },
    });
    t.clock.set('2026-11-28T07:05:00Z');
    await t.poll();
    expect(await groundTrack()).toEqual([]);
    const { data } = await t.gql<{ flight: unknown }>(
      `{ flight(id: "${FLIGHT}") { departure { actualOut } } }`,
    );
    expect(data.flight).toEqual({ departure: { actualOut: '2026-11-28T07:01:00Z' } });
    // The next one is the usual 5 minutes on, not a back-off.
    t.clock.set('2026-11-28T07:10:30Z');
    expect(await t.poll()).toBe(1);
  });
});
