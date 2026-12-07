import { minutes } from '../src/time.js';
import { DATE, mockApi, NOW } from './support/aeroapi-mock.js';
import { startApp, type TestApp } from './support/app.js';

// The AeroAPI mock's admin API (src/aeroapi-mock/, TEST-PLAN.md level 3), at
// /api/aeroapi-mock: its time, flights and announcements, faults, logs and a
// day's list.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const DAY_UA500 = 'start=2026-11-27T08:00:00Z&end=2026-11-28T08:00:00Z';

describe('the AeroAPI mock’s admin API (e2e)', () => {
  let t: TestApp;
  const { get, admin, post, made, view, requests, day, transitions } = mockApi(() => t);

  beforeEach(async () => {
    t = await startApp(NOW);
    await post('/reset');
  });

  afterEach(async () => {
    await t.close();
  });

  it('takes its time from X-Mock-Now, else the backend’s clock (H13)', async () => {
    expect((await admin('/health', 'yesterday')).status).toBe(400);
    expect((await admin('/health', '2026-12-01T16:50:00Z')).body.now).toBe('2026-12-01T16:50:00Z');
    expect((await admin('/health', null)).body.now).toBe('2026-11-27T20:00:00Z');
    t.clock.advance(minutes(5));
    expect((await admin('/health', null)).body.now).toBe('2026-11-27T20:05:00Z');
  });

  it('makes flights with a scenario and takes announcements, refusing a late one (H14, H15)', async () => {
    const delayed = await post('/flights', {
      airline: 'DL',
      number: '9123',
      origin: 'ATL',
      destination: 'LAX',
      departInMinutes: 30,
      scenario: 'delayed',
    });
    expect(delayed.status).toBe(201);
    const flight = made(delayed);
    expect(flight.scheduledOut).toBe('2026-11-27T20:30:00Z');
    expect(
      (await get('/aeroapi/flights/DAL9123?ident_type=designator')).body.flights?.[0],
    ).toMatchObject({
      fa_flight_id: flight.faFlightId,
      status: 'Scheduled / Delayed',
    });
    expect((await post('/flights', { scenario: 'sideways' })).status).toBe(400);

    const other = await post('/flights', {
      airline: 'UA',
      number: '9600',
      departure: '2026-11-27T22:00:00Z',
    });
    const id = made(other).faFlightId;
    expect((await post(`/flights/${id}/events`, { kind: 'delay', minutes: 40 })).status).toBe(201);
    expect((await get(`/aeroapi/flights/${id}`)).body.flights?.[0]).toMatchObject({
      estimated_out: '2026-11-27T22:40:00Z',
      departure_delay: 2400,
    });
    expect(
      (await post(`/flights/${id}/events`, { kind: 'cancel', at: '2026-11-27T22:45:00Z' })).status,
    ).toBe(409);
    expect((await post(`/flights/${id}/events`, { kind: 'cancel' })).status).toBe(201);
    expect((await get(`/aeroapi/flights/${id}`)).body.flights?.[0]?.status).toBe('Cancelled');
    expect((await post(`/flights/${id}/events`, { kind: 'delay', minutes: 5 })).status).toBe(409);
    expect((await admin('/flights/nothing')).status).toBe(404);
  });

  it('injects faults for the next N calls, then answers as before (H16)', async () => {
    await post('/faults', { match: '/flights/', status: 429, count: 2 });
    expect((await get('/aeroapi/flights/UAL500')).body).toMatchObject({
      status: 429,
      reason: 'TOO_MANY_REQUESTS',
    });
    expect((await get('/aeroapi/airports/KSFO/delays')).status).toBe(200);
    expect((await get('/aeroapi/flights/UAL500')).status).toBe(429);
    expect((await get('/aeroapi/flights/UAL500')).status).toBe(200);
  });

  it('logs the calls and what it served, the transitions checked (H17)', async () => {
    const path = `/aeroapi/flights/UAL500?${DAY_UA500}`;
    for (const now of [
      '2026-11-27T15:00:00Z',
      '2026-11-27T16:20:00Z',
      '2026-11-27T18:00:00Z',
      '2026-11-27T15:30:00Z',
    ]) {
      await get(path, now);
    }
    expect((await requests()).map((item) => [item.now, item.resultSets])).toEqual([
      ['2026-11-27T15:00:00Z', 1],
      ['2026-11-27T16:20:00Z', 1],
      ['2026-11-27T18:00:00Z', 1],
      ['2026-11-27T15:30:00Z', 1],
    ]);
    const id = String((await get(path)).body.flights?.[0]?.fa_flight_id);
    const shown = await view(id);
    expect(shown.served).toHaveLength(5);
    expect(
      shown.transitions.map(({ from, to, rewound, allowed }) => [from, to, rewound, allowed]),
    ).toEqual([
      ['Scheduled', 'En Route / On Time', false, true],
      ['En Route / On Time', 'Arrived / Gate Arrival', false, true],
      ['Arrived / Gate Arrival', 'Scheduled', true, true],
      ['Scheduled', 'Arrived / Gate Arrival', false, true],
    ]);
    expect(await transitions('?bad')).toEqual([]);
  });

  it('lists a day’s flights with their status, and the scenarios (H18)', async () => {
    const listed = await day(DATE);
    expect(listed.find((item) => item.ident === 'AAL2400')?.status).toBe('Cancelled');
    expect(listed.length).toBeGreaterThan(20);
    // The timetable is the same after a reset: the same seed makes the same flights.
    await post('/reset');
    expect(await day(DATE)).toEqual(listed);
    expect(Object.keys((await admin('/scenarios')).body)).toContain('diverted');
  });
});
