import { DATE, lag, mockApi, mockWorld, NOW, pollsAfter, priceOf } from './support/aeroapi-mock.js';
import { startApp, type TestApp } from './support/app.js';

// The mock data source (X-Flights-Mode: mock, TEST-PLAN.md level 4): the backend
// tracking the AeroAPI mock's flights through AeroAPI's real adapter, the
// clock moved poll by poll.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

/** Out at 22:00Z (2 pm in San Francisco), two hours from now. */
const OUT = '2026-11-27T22:00:00Z';

describe('the AeroAPI mock’s data source (e2e)', () => {
  let t: TestApp;
  const { post, requests } = mockApi(() => t);
  const { gql, track, save, follow } = mockWorld(() => t);

  /** A mock flight leaving at OUT, UA <number> from SFO to LAX, jitter off. */
  const make = (number: string, scenario: string) =>
    post('/flights', {
      airline: 'UA',
      number,
      origin: 'SFO',
      destination: 'LAX',
      departure: OUT,
      taxiOutMinutes: 15,
      airMinutes: 70,
      taxiInMinutes: 10,
      scenario,
      jitter: false,
    });

  beforeEach(async () => {
    t = await startApp(NOW);
    await post('/reset');
  });

  afterEach(async () => {
    await t.close();
  });

  it('is the mock’s alone: live and the preview don’t see its flights (B1)', async () => {
    await make('9500', 'on-time');
    const mocked = (
      await gql<{ flightsByNumber: { id: string; departure: { scheduledOut: string } }[] }>(
        `{ flightsByNumber(airline: "UA", number: "9500", on: "${DATE}") { id departure { scheduledOut } } }`,
      )
    ).flightsByNumber;
    expect(mocked).toHaveLength(1);
    // Live here is the fake provider, which makes up a UA 9500 of its own
    // (providers/fake/synthesized.ts): never the mock's.
    const live = await t.gql<{
      flightsByNumber: { id: string; departure: { scheduledOut: string } }[];
    }>(
      `{ flightsByNumber(airline: "UA", number: "9500", on: "${DATE}") { id departure { scheduledOut } } }`,
    );
    expect(live.data.flightsByNumber).not.toContainEqual(mocked[0]);
    expect((await requests()).map((item) => item.now)).toEqual(['2026-11-27T20:00:00Z']);
  });

  it('tracks an on-time flight through every phase, each at the next poll (B2, B3, B4)', async () => {
    await make('9500', 'on-time');
    const tracked = await track('9500', '2026-11-28T00:00:00Z');
    const { firstSeen, last } = tracked;
    expect([...firstSeen.keys()]).toEqual([
      'SCHEDULED',
      'DEPARTED',
      'EN_ROUTE',
      'LANDED',
      'ARRIVED',
    ]);
    // Out 22:00, off 22:15, on 23:25, in 23:35.
    expect(lag('2026-11-27T22:00:00Z', firstSeen.get('DEPARTED'))).toBeLessThanOrEqual(5);
    expect(lag('2026-11-27T22:15:00Z', firstSeen.get('EN_ROUTE'))).toBeLessThanOrEqual(5);
    expect(lag('2026-11-27T23:25:00Z', firstSeen.get('LANDED'))).toBeLessThanOrEqual(10);
    expect(lag('2026-11-27T23:35:00Z', firstSeen.get('ARRIVED'))).toBeLessThanOrEqual(10);
    expect(last).toMatchObject({
      phase: 'ARRIVED',
      nextPollAt: null,
      departure: {
        scheduledOut: '2026-11-27T22:00:00Z',
        actualOut: '2026-11-27T22:00:00Z',
        actualOff: '2026-11-27T22:15:00Z',
        timeZone: 'America/Los_Angeles',
      },
      arrival: { actualOn: '2026-11-27T23:25:00Z', actualIn: '2026-11-27T23:35:00Z' },
    });
    expect(last.changes.map((change) => change.text)).toEqual([
      'Arrived at the gate at 3:35 PM',
      'Landed at 3:25 PM',
      expect.stringMatching(/^Baggage belt \d+$/u),
      'Took off at 2:15 PM',
      'Left the gate at 2:00 PM',
    ]);
    // At the gate: one last look, for the belt (polling.ts), then no more.
    expect(pollsAfter(tracked, 'ARRIVED')).toHaveLength(1);
  });

  it('moves the departure estimate at the polls after each delay (B5)', async () => {
    await make('9501', 'delayed');
    // Announced at 20:30Z (+25) and 21:25Z (+20): out 22:45.
    const { last } = await track('9501', '2026-11-28T01:00:00Z');
    expect(last.departure).toMatchObject({
      estimatedOut: '2026-11-27T22:45:00Z',
      actualOut: '2026-11-27T22:45:00Z',
    });
    expect(last.changes.map((change) => change.text).slice(-8)).toEqual([
      'Arrival now expected at 4:20 PM',
      'Landing now expected at 4:10 PM',
      'Takeoff now expected at 3:00 PM',
      'Departure now expected at 2:45 PM',
      'Arrival now expected at 4:00 PM',
      'Landing now expected at 3:50 PM',
      'Takeoff now expected at 2:40 PM',
      'Departure now expected at 2:25 PM',
    ]);
  });

  it('marks a cancelled flight and stops polling it (B6)', async () => {
    await make('9502', 'cancelled');
    const tracked = await track('9502', '2026-11-28T01:00:00Z');
    expect(tracked.last).toMatchObject({ phase: 'CANCELLED', nextPollAt: null });
    expect(pollsAfter(tracked, 'CANCELLED')).toEqual([]);
  });

  it('stops polling a flight with no gate times an hour after it lands (B10)', async () => {
    await make('9505', 'runway-only');
    const tracked = await track('9505', '2026-11-28T03:00:00Z');
    // Off 22:15, on 23:25, never a gate time: down an hour at 00:25, then over.
    expect(tracked.last).toMatchObject({
      phase: 'LANDED',
      nextPollAt: null,
      arrival: { actualOn: '2026-11-27T23:25:00Z', actualIn: null },
    });
    const after = pollsAfter(tracked, 'LANDED');
    expect(after.at(-1)).toBe('2026-11-28T00:25:00.000Z');
    expect(after.length).toBeLessThanOrEqual(12);
  });

  it('follows a diversion to where it lands (B7)', async () => {
    await make('9503', 'diverted');
    const { last } = await track('9503', '2026-11-28T01:00:00Z');
    expect(last).toMatchObject({
      destination: { iata: 'LAX' },
      divertedTo: { iata: 'SJC' },
      arrival: { actualOn: '2026-11-27T23:27:00Z', timeZone: 'America/Los_Angeles' },
    });
  });

  it('records each call at AeroAPI’s price, in the mock data source only (B8)', async () => {
    await make('9504', 'on-time');
    await track('9504', '2026-11-28T00:00:00Z');
    const calls = await requests('?limit=500');
    const { usage } = await gql<{ usage: { calls: number; spentUsd: number } }>(
      '{ usage { calls spentUsd } }',
    );
    expect(usage.calls).toBe(calls.length);
    expect(usage.spentUsd).toBeCloseTo(
      calls.reduce((sum, item) => sum + priceOf(item.path) * item.resultSets, 0),
      4,
    );
    expect(await t.calls('live')).toBe(0);
  });

  it('gets over a 429 at the next poll (B9)', async () => {
    await make('9505', 'on-time');
    const id = await save('9505');
    t.clock.set('2026-11-27T21:59:00Z');
    await post('/faults', { match: '/flights/', status: 429, count: 3 });
    const { last } = await follow(id, '2026-11-27T22:40:00Z');
    const calls = await requests('?limit=500');
    expect(calls.filter((item) => item.status === 429).length).toBeGreaterThan(0);
    expect(last.phase).toBe('EN_ROUTE');
  });
});
