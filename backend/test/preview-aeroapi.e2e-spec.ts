import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { minutes } from '../src/time.js';
import { aeroFlight, flights } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';

// Preview mode on a server configured for AeroAPI (against the stub, as
// aeroapi-search.e2e-spec.ts does): a whole preview session, every kind of
// request the app makes, and AeroAPI isn't asked once. Live still is.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 7) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

describe('preview mode with AeroAPI configured (e2e, against a stub)', () => {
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

  it('answers a whole preview session from the fake, sending AeroAPI nothing', async () => {
    // An airport the seed lacks, so the preview has to fill one in: from the fake.
    await t.app.get(Database).db.execute(sql`delete from airports where icao = 'KOAK'`);
    const ask = async (query: string) => {
      const answer = await t.preview(query);
      expect(answer.errors).toBeUndefined();
      return answer.data;
    };
    // Searching, by number and by route.
    await ask('{ flightsByNumber(airline: "UA", number: "2012", on: "2026-11-27") { id } }');
    await ask('{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id } }');
    // Saving one, and the seeded list.
    await ask('mutation { addFlight(id: "UAL2113-KSFO-2026-11-27") { id saved } }');
    const mine = await ask(
      '{ myFlights { flights { id phase source } past { id } notices { text } } }',
    );
    expect(mine).toHaveProperty('myFlights.flights.0.source', 'fake');
    // A flight's page, in the air (no position: nothing asks for one); and the diverted one.
    const page = await ask(
      '{ flight(id: "UAL60-KSFO-2026-11-26") { phase source position { latitude longitude } inbound { id } earlierLegs { id } history { delays } changes { text } } }',
    );
    expect(page).toMatchObject({ flight: { phase: 'EN_ROUTE', source: 'fake', position: null } });
    await ask('{ flight(id: "ASA330-KSEA-2026-11-26") { divertedTo { iata } } }');
    // Airports, and what it cost.
    await ask('{ airportConditions(codes: ["SFO", "JFK"]) { airport { iata } operations } }');
    const usage = await ask('{ usage { provider spentUsd calls recentCalls { endpoint } } }');
    expect(usage).toMatchObject({ usage: { provider: 'fake', spentUsd: 0 } });
    // Taking one off; the poller working through the preview's flights.
    await ask('mutation { removeFlight(id: "UAL2113-KSFO-2026-11-27") }');
    t.clock.advance(minutes(30));
    expect(await t.poll()).toBeGreaterThan(0);
    await ask('{ flight(id: "UAL60-KSFO-2026-11-26") { position { latitude } } }');

    expect(stub.requests).toEqual([]);
    // What the preview did is all under the fake, in the preview.
    const calls = await t.app
      .get(Database)
      .db.execute<{ data_source: string; provider: string; spent: number }>(
        sql`select data_source, provider, sum(cost_usd)::float as spent from provider_calls group by data_source, provider`,
      );
    expect(calls.rows).toEqual([{ data_source: 'preview', provider: 'fake', spent: 0 }]);
    const oakland = await t.app
      .get(Database)
      .db.execute<{ source: string }>(sql`select source from airports where icao = 'KOAK'`);
    expect(oakland.rows).toEqual([{ source: 'fake' }]);
    // And live's usage hasn't moved: AeroAPI, nothing spent.
    const live = await t.gql<{ usage: { provider: string; calls: number } }>(
      '{ usage { provider calls } }',
    );
    expect(live.data.usage).toEqual({ provider: 'aeroapi', calls: 0 });
    // A whole session with its polls: past the default 5 seconds on a busy machine.
  }, 30_000);

  it('still sends live’s requests to AeroAPI', async () => {
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await t.preview('{ myFlights { flights { id } } }');
    expect(stub.requests).toEqual([]);
    const { data } = await t.gql<{ flightsByNumber: { id: string; source: string }[] }>(
      '{ flightsByNumber(airline: "UA", number: "60", on: "2026-11-27") { id source } }',
    );
    expect(data.flightsByNumber).toEqual([{ id: 'UAL60-KSFO-2026-11-27', source: 'aeroapi' }]);
    expect(stub.paths()).toEqual(['/flights/UAL60']);
  });
});
