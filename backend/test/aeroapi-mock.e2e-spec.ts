import request from 'supertest';
import { z } from 'zod';

import { mockApi, NOW } from './support/aeroapi-mock.js';
import { startApp, type TestApp } from './support/app.js';

// The AeroAPI mock in the backend (src/aeroapi-mock/, TEST-PLAN.md level 3):
// AeroAPI as it answers it over HTTP at /api/aeroapi-mock/aeroapi. Its admin
// API is aeroapi-mock-admin.e2e-spec.ts's, the mock data source
// aeroapi-mock-world.e2e-spec.ts's. Deleting the mock deletes these files
// with it.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const DAY_UA500 = 'start=2026-11-27T08:00:00Z&end=2026-11-28T08:00:00Z';

describe('the AeroAPI mock over HTTP (e2e)', () => {
  let t: TestApp;
  const { get, post } = mockApi(() => t);

  /** UA 500's entry in the timetable for 29 Nov, asked at `now`. */
  const timetable = async (now: string) =>
    (
      await get(
        '/aeroapi/schedules/2026-11-29T08:00:00Z/2026-11-30T08:00:00Z?airline=UAL&flight_number=500',
        now,
      )
    ).body.scheduled?.[0];

  beforeEach(async () => {
    t = await startApp(NOW);
    await post('/reset');
  });

  afterEach(async () => {
    await t.close();
  });

  it('needs a flights key, and answers AeroAPI’s errors in its shape (H1, H12)', async () => {
    expect((await request(t.app.getHttpServer()).get('/api/aeroapi-mock/health')).status).toBe(401);
    expect((await get('/aeroapi/flights/UAL500/position')).body).toMatchObject({
      status: 404,
      reason: 'NOT_FOUND',
    });
    expect((await get('/aeroapi/history/flights/UAL500')).status).toBe(404);
  });

  it('finds a flight by ICAO or IATA designator, by codeshare, id and registration (H2, H3)', async () => {
    const icao = await get(`/aeroapi/flights/UAL500?ident_type=designator&${DAY_UA500}`);
    expect(icao.body).toMatchObject({ links: null, num_pages: 1 });
    const flight = icao.body.flights?.[0];
    expect(flight).toMatchObject({
      ident: 'UAL500',
      scheduled_out: '2026-11-27T16:00:00Z',
      registration: 'N37501',
    });
    const id = String(flight?.fa_flight_id);
    expect((await get(`/aeroapi/flights/UA500?${DAY_UA500}`)).body.flights?.[0]?.fa_flight_id).toBe(
      id,
    );
    expect(
      (await get(`/aeroapi/flights/ANZ9500?ident_type=designator&${DAY_UA500}`)).body.flights?.[0],
    ).toMatchObject({
      ident: 'UAL500',
      fa_flight_id: id,
    });
    expect((await get(`/aeroapi/flights/${id}?ident_type=fa_flight_id`)).body.flights).toHaveLength(
      1,
    );
    const tail = await get(
      '/aeroapi/flights/N37501?ident_type=registration&start=2026-11-27T00:00:00Z&end=2026-11-28T00:00:00Z',
    );
    // The rotation, newest first: UA 501 back, whose inbound plane is UA 500's.
    expect(tail.body.flights?.map((item) => item.ident)).toEqual(['UAL501', 'UAL500']);
    expect(tail.body.flights?.[0]?.inbound_fa_flight_id).toBe(id);
  });

  it('tracks a plane on the ground, out then in, when asked for the surface (H6a)', async () => {
    const flight = (await get(`/aeroapi/flights/UAL500?${DAY_UA500}`)).body.flights?.[0];
    const id = String(flight?.fa_flight_id);
    const positions = async (now: string, query = '?include_surface_positions=true') => {
      const answer = await get(`/aeroapi/flights/${id}/track${query}`, now);
      expect(answer.status).toBe(200);
      return z
        .object({ positions: z.array(z.object({ timestamp: z.string(), altitude: z.number() })) })
        .parse(answer.body).positions;
    };
    expect(await positions('2026-11-27T15:00:00Z')).toEqual([]);
    // Landed and long in: both taxis, and a gap between them for the flight.
    const whole = await positions('2026-11-28T06:00:00Z');
    expect(whole.length).toBeGreaterThan(20);
    const times = whole.map(({ timestamp }) => Date.parse(timestamp));
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(await positions('2026-11-28T06:00:00Z', '')).toEqual([]);
    expect((await get('/aeroapi/flights/UAL500-1-none-1/track')).status).toBe(404);
  });

  it('keeps /flights/{ident} within 10 days back and 2 ahead (H4, H5, H6)', async () => {
    expect(
      (await get('/aeroapi/flights/UAL500?start=2026-11-27T00:00:00Z&end=2026-11-29T21:00:00Z'))
        .body,
    ).toEqual({
      title: 'Bad Request',
      reason: 'INVALID_ARGUMENT',
      detail: 'time is too far in the future (limit: 2 days)',
      status: 400,
    });
    expect(
      (await get('/aeroapi/flights/UAL500?start=2026-11-17T00:00:00Z&end=2026-11-27T00:00:00Z'))
        .body.detail,
    ).toBe('time is too far in the past (limit: 10 days)');
    const outs = (await get('/aeroapi/flights/UAL500')).body.flights?.map((item) =>
      String(item.scheduled_out),
    );
    expect(outs?.[0]).toBe('2026-11-29T16:00:00Z');
    expect(outs).toEqual(outs?.toSorted().toReversed());
    expect((await get('/aeroapi/flights/UAL4321')).body).toEqual({
      links: null,
      num_pages: 1,
      flights: [],
    });
  });

  it('shows a flight from 2 days before it leaves until 10 days after (L1.22, L1.23)', async () => {
    expect(await timetable('2026-11-27T15:59:00Z')).toMatchObject({
      ident: 'UAL500',
      fa_flight_id: null,
    });
    const id = String((await timetable('2026-11-27T16:00:00Z'))?.fa_flight_id);
    const byId = async (now: string) =>
      (await get(`/aeroapi/flights/${id}?ident_type=fa_flight_id`, now)).body.flights;
    expect(await byId('2026-11-27T15:59:00Z')).toEqual([]);
    expect(await byId('2026-11-27T16:00:00Z')).toHaveLength(1);
    expect(await byId('2026-12-09T17:35:00Z')).toHaveLength(1);
    expect(await byId('2026-12-09T17:36:00Z')).toEqual([]);
  });

  it('answers the timetable by number, with codeshares, by route, and in pages (H7, H8, H9)', async () => {
    const range = '/aeroapi/schedules/2026-11-27T08:00:00Z/2026-11-28T08:00:00Z';
    const sold = (await get(`${range}?airline=ANZ&flight_number=9500&include_codeshares=true`)).body
      .scheduled;
    expect(sold).toHaveLength(1);
    expect(sold?.[0]).toMatchObject({ ident: 'ANZ9500', actual_ident: 'UAL500' });
    expect(sold?.[0]?.fa_flight_id).toMatch(/^UAL500-/u);
    expect(
      (
        await get(`${range}?origin=KSFO&destination=KLAX&include_codeshares=false`)
      ).body.scheduled?.map((item) => item.ident),
    ).toEqual(['UAL500']);
    const two = '/aeroapi/schedules/2026-11-27T00:00:00Z/2026-11-29T00:00:00Z';
    const one = await get(two);
    expect(one.body.num_pages).toBe(1);
    const { next } = z.object({ next: z.string() }).parse(one.body.links);
    expect(next).toContain('cursor=');
    expect(one.body.scheduled).toHaveLength(15);
    const three = await get(`${two}?max_pages=3`);
    expect(three.body.num_pages).toBe(3);
    const rest = new URL(`http://x${next}`);
    expect((await get(`/aeroapi${rest.pathname}${rest.search}`)).body.scheduled?.[0]).toEqual(
      three.body.scheduled?.[15],
    );
    expect((await get('/aeroapi/schedules/2027-12-01/2027-12-03')).body.detail).toBe(
      'date_end is too far in the future (limit: 1 year)',
    );
    expect((await get('/aeroapi/schedules/2026-08-01/2026-08-02')).body.detail).toBe(
      'date_start is too far in the past (limit: 3 months)',
    );
  });

  it('gives operators and airports (H11)', async () => {
    expect((await get('/aeroapi/operators/UAL')).body).toMatchObject({
      icao: 'UAL',
      name: 'United Airlines',
    });
    expect((await get('/aeroapi/airports/SFO')).body).toMatchObject({
      airport_code: 'KSFO',
      timezone: 'America/Los_Angeles',
    });
    expect((await get('/aeroapi/operators/ZZZ')).status).toBe(404);
  });
});
