import { Database } from '../src/core/database/index.js';
import { flightLegs } from '../src/flights/flights.table.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight } from './support/queries.js';
import { record } from './support/usage.js';

// A flight's own provider calls (Flight.calls and Flight.spend, the web UI's
// flight page): its polls and what each cost, from the ledger, in its data source.

interface Calls {
  flight: {
    calls: { at: string; endpoint: string; purpose: string; status: string; costUsd: number }[];
    spend: { calls: number; spentUsd: number };
  };
}

const ID = 'UAL2012-KEWR-2026-11-27';
const QUERY = `query ($id: ID!) { flight(id: $id) {
  calls { at endpoint purpose status costUsd }
  spend { calls spentUsd }
} }`;

describe('a flight’s provider calls (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('lists its polls newest first, with what each cost, and adds them up', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    expect((await addFlight(t, ID)).errors).toBeUndefined();
    t.clock.set('2026-11-27T19:30:00Z');
    expect(await t.poll()).toBe(1);
    const [leg] = await t.app.get(Database).db.select({ id: flightLegs.id }).from(flightLegs);
    // A delay lookup on it, another leg's poll, and the preview data source's: only the first is its.
    await record(t, [
      {
        at: '2026-11-27T19:40:00Z',
        purpose: 'conditions',
        endpoint: '/airports/{id}/delays',
        costUsd: 0.01,
        legId: leg?.id,
      },
      {
        at: '2026-11-27T19:41:00Z',
        purpose: 'track',
        costUsd: 1,
        legId: '00000000-0000-4000-8000-000000000000',
      },
      {
        at: '2026-11-27T19:42:00Z',
        purpose: 'track',
        costUsd: 2,
        legId: leg?.id,
        dataSource: 'preview',
      },
    ]);

    const { data, errors } = await t.gql<Calls>(QUERY, { id: ID });
    expect(errors).toBeUndefined();
    const { calls } = data.flight;
    expect(calls[0]).toEqual({
      at: '2026-11-27T19:40:00Z',
      endpoint: '/airports/{id}/delays',
      purpose: 'conditions',
      status: 'ok',
      costUsd: 0.01,
    });
    // Then the poll at 19:30: the flight, and no airports' delays (switched
    // off: AIRPORT_CONDITIONS_ENABLED). The add's lookup was a search, on no leg yet.
    expect(new Set(calls.slice(1).map((call) => `${call.at} ${call.purpose}`))).toEqual(
      new Set(['2026-11-27T19:30:00Z track']),
    );
    // Each is its own, named as Usage.recentCalls names them.
    const named = await t.gql<{ flight: { calls: { flightId: string; flightName: string }[] } }>(
      'query ($id: ID!) { flight(id: $id) { calls { flightId flightName } } }',
      { id: ID },
    );
    expect(
      new Set(named.data.flight.calls.map((call) => `${call.flightId} ${call.flightName}`)),
    ).toEqual(new Set([`${ID} UA 2012`]));
    const spent = calls.reduce((sum, call) => sum + call.costUsd, 0);
    expect(data.flight.spend).toEqual({
      calls: calls.length,
      spentUsd: Math.round(spent * 1_000_000) / 1_000_000,
    });
  });

  it('has none before anything polled it', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, ID);
    const { data } = await t.gql<Calls>(QUERY, { id: ID });
    expect(data.flight).toEqual({ calls: [], spend: { calls: 0, spentUsd: 0 } });
  });
});
