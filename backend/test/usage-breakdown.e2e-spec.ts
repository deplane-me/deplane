import { Database } from '../src/core/database/index.js';
import { flightLegs } from '../src/flights/flights.table.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber } from './support/queries.js';
import { record } from './support/usage.js';

// Where the month's spend goes (Usage's byPurpose, byEndpoint and
// byFlight), on the fake provider, which "spends" at AeroAPI's prices in the
// live data source: some calls made through the app, others written into the
// ledger (support/usage.ts). Over time (byDay, refusals, the projection):
// usage-windows.e2e-spec.ts.

/** Rows' spend and calls added up. */
const total = (rows: { spentUsd: number; calls: number }[]) => [
  Math.round(rows.reduce((sum, row) => sum + row.spentUsd, 0) * 10_000) / 10_000,
  rows.reduce((sum, row) => sum + row.calls, 0),
];

describe('the usage breakdown (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('splits the month by purpose, endpoint and flight, the calls with no flight as one row', async () => {
    const id = 'UAL2113-KSFO-2026-11-27';
    expect((await addFlight(t, id)).errors).toBeUndefined();
    t.clock.advance(61_000);
    expect((await byNumber(t, 'UA', '60')).errors).toBeUndefined();
    // Both were lookups by number (searches, half a cent each, on no leg yet).
    const [leg] = await t.app.get(Database).db.select({ id: flightLegs.id }).from(flightLegs);
    const legId = leg?.id;
    // A poll and two airport-delay lookups on the saved flight, and a reference lookup on no flight.
    await record(t, [
      { at: '2026-11-27T18:50:00Z', purpose: 'track', costUsd: 0.01, legId },
      {
        at: '2026-11-27T19:00:00Z',
        purpose: 'conditions',
        endpoint: '/airports/{id}/delays',
        costUsd: 0.01,
        legId,
      },
      {
        at: '2026-11-27T19:10:00Z',
        purpose: 'conditions',
        endpoint: '/airports/{id}/delays',
        costUsd: 0.01,
        legId,
      },
      {
        at: '2026-11-27T19:20:00Z',
        purpose: 'reference',
        endpoint: '/operators/{id}',
        costUsd: 0.015,
      },
    ]);

    const { data, errors } = await t.gql<{
      usage: {
        spentUsd: number;
        calls: number;
        byPurpose: { purpose: string; label: string; calls: number; spentUsd: number }[];
        byEndpoint: {
          endpoint: string;
          purpose: string;
          calls: number;
          pages: number;
          spentUsd: number;
          unitPriceUsd: number | null;
        }[];
        byFlight: {
          legId: string | null;
          flightId: string | null;
          name: string;
          origin: string | null;
          destination: string | null;
          calls: number;
          spentUsd: number;
          purposes: { purpose: string; calls: number; spentUsd: number }[];
        }[];
      };
    }>(`{ usage {
      spentUsd calls
      byPurpose { purpose label calls spentUsd }
      byEndpoint { endpoint purpose calls pages spentUsd unitPriceUsd }
      byFlight { legId flightId name origin destination calls spentUsd purposes { purpose calls spentUsd } }
    } }`);
    expect(errors).toBeUndefined();
    const { usage } = data;
    // The same spend goes by more calls first: the searches, then the poll.
    expect(usage.byPurpose).toEqual([
      { purpose: 'conditions', label: 'Airport delays', calls: 2, spentUsd: 0.02 },
      { purpose: 'reference', label: 'Airline and airport details', calls: 1, spentUsd: 0.015 },
      { purpose: 'search', label: 'Searches', calls: 2, spentUsd: 0.01 },
      { purpose: 'track', label: 'Tracking saved flights', calls: 1, spentUsd: 0.01 },
    ]);
    // Every breakdown adds up to the month's.
    expect(total(usage.byPurpose)).toEqual([usage.spentUsd, usage.calls]);
    expect(total(usage.byEndpoint)).toEqual([usage.spentUsd, usage.calls]);
    expect(total(usage.byFlight)).toEqual([usage.spentUsd, usage.calls]);

    expect(usage.byEndpoint).toContainEqual({
      endpoint: '/airports/{id}/delays',
      purpose: 'conditions',
      calls: 2,
      pages: 2,
      spentUsd: 0.02,
      unitPriceUsd: 0.01,
    });
    expect(usage.byEndpoint.map((row) => `${row.endpoint} ${row.purpose}`)).toEqual([
      '/airports/{id}/delays conditions',
      '/operators/{id} reference',
      '/flights/{ident} search',
      '/flights/{ident} track',
    ]);

    expect(usage.byFlight).toEqual([
      {
        legId,
        flightId: id,
        name: 'UA 2113',
        origin: 'SFO',
        destination: 'LAX',
        calls: 3,
        spentUsd: 0.03,
        purposes: [
          { purpose: 'conditions', calls: 2, spentUsd: 0.02 },
          { purpose: 'track', calls: 1, spentUsd: 0.01 },
        ],
      },
      {
        legId: null,
        flightId: null,
        name: 'Not tied to a flight',
        origin: null,
        destination: null,
        calls: 3,
        spentUsd: 0.025,
        purposes: [
          { purpose: 'reference', calls: 1, spentUsd: 0.015 },
          { purpose: 'search', calls: 2, spentUsd: 0.01 },
        ],
      },
    ]);

    // The latest calls say whose they were, named as byFlight names them.
    const recent = await t.gql<{
      usage: {
        recentCalls: { purpose: string; flightId: string | null; flightName: string | null }[];
      };
    }>('{ usage { recentCalls { purpose flightId flightName } } }');
    expect(recent.data.usage.recentCalls).toEqual([
      { purpose: 'search', flightId: null, flightName: null },
      { purpose: 'search', flightId: null, flightName: null },
      { purpose: 'reference', flightId: null, flightName: null },
      { purpose: 'conditions', flightId: id, flightName: 'UA 2113' },
      { purpose: 'conditions', flightId: id, flightName: 'UA 2113' },
      { purpose: 'track', flightId: id, flightName: 'UA 2113' },
    ]);

    // A limit keeps the most spent; a leg since removed keeps its calls, named so.
    const top = await t.gql<{ usage: { byFlight: { name: string }[] } }>(
      '{ usage { byFlight(limit: 1) { name } } }',
    );
    expect(top.data.usage.byFlight).toEqual([{ name: 'UA 2113' }]);
    await record(t, [
      {
        at: '2026-11-27T19:30:00Z',
        purpose: 'track',
        costUsd: 0.5,
        legId: '00000000-0000-4000-8000-000000000000',
      },
    ]);
    const removed = await t.gql<{
      usage: { byFlight: { name: string; flightId: string | null }[] };
    }>('{ usage { byFlight(limit: 1) { name flightId } } }');
    expect(removed.data.usage.byFlight).toEqual([{ name: 'A removed flight', flightId: null }]);
    const gone = await t.gql<{
      usage: { recentCalls: { flightId: string | null; flightName: string | null }[] };
    }>('{ usage { recentCalls { flightId flightName } } }');
    expect(gone.data.usage.recentCalls).toContainEqual({
      flightId: null,
      flightName: 'A removed flight',
    });
    const bad = await t.gql('{ usage { byFlight(limit: 0) { name } } }');
    expect(bad.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
  });

  it('starts at the month’s UTC start, unless asked from earlier', async () => {
    await record(t, [
      { at: '2026-10-31T23:59:59Z', purpose: 'track', costUsd: 1 },
      { at: '2026-11-01T00:00:00Z', purpose: 'track', costUsd: 0.5 },
      { at: '2026-11-01T00:00:00Z', purpose: 'search', costUsd: 0.25 },
      // Another data source's and another provider's calls never count.
      { at: '2026-11-02T00:00:00Z', purpose: 'track', costUsd: 2, dataSource: 'preview' },
      { at: '2026-11-02T00:00:00Z', purpose: 'track', costUsd: 2, provider: 'aeroapi' },
    ]);
    const { data } = await t.gql<{
      usage: {
        spentUsd: number;
        byPurpose: { purpose: string; spentUsd: number }[];
        october: { purpose: string; spentUsd: number }[];
      };
    }>(`{ usage {
      spentUsd
      byPurpose { purpose spentUsd }
      october: byPurpose(since: "2026-10-31T00:00:00Z") { purpose spentUsd }
    } }`);
    expect(data.usage.spentUsd).toBe(0.75);
    expect(data.usage.byPurpose).toEqual([
      { purpose: 'track', spentUsd: 0.5 },
      { purpose: 'search', spentUsd: 0.25 },
    ]);
    expect(data.usage.october).toEqual([
      { purpose: 'track', spentUsd: 1.5 },
      { purpose: 'search', spentUsd: 0.25 },
    ]);
  });

  it('answers the preview’s, all free, the same way', async () => {
    expect(
      (await t.preview('mutation { addFlight(id: "UAL2113-KSFO-2026-11-27") { id } }')).errors,
    ).toBeUndefined();
    const { data, errors } = await t.preview<{ usage: Record<string, unknown> }>(`{ usage {
      provider spentUsd projectedMonthUsd dayFreesAt hourFreesAt
      byPurpose { purpose spentUsd }
      byFlight { name spentUsd }
      byDay(days: 1) { date spentUsd }
      refusals { reason }
    } }`);
    expect(errors).toBeUndefined();
    expect(data.usage).toMatchObject({
      provider: 'fake',
      spentUsd: 0,
      projectedMonthUsd: 0,
      dayFreesAt: null,
      hourFreesAt: null,
      // Saving it was a lookup by number, before it had a leg.
      byFlight: [{ name: 'Not tied to a flight', spentUsd: 0 }],
      byDay: [{ date: '2026-11-27', spentUsd: 0 }],
      refusals: [],
    });
    expect(data.usage.byPurpose).toEqual([{ purpose: 'search', spentUsd: 0 }]);
    // None of it is live's.
    const live = await t.gql<{ usage: { byFlight: unknown[] } }>('{ usage { byFlight { name } } }');
    expect(live.data.usage.byFlight).toEqual([]);
  });
});
