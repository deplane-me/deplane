import { aeroFlight, flights, UAL60_ID } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';

// A server started with nothing set (FLIGHT_PROVIDER=auto, the default, and
// no AEROAPI_KEY), as the README's quickstart has it: made-up flights until
// a key is saved in Settings, then FlightAware (here the stub, never
// FlightAware itself) at once, with no restart; and made up again once the
// key is removed. serverInfo, setupStatus, usage, searches and polls all
// follow the key.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 17) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  delete process.env.FLIGHT_PROVIDER;
  delete process.env.AEROAPI_KEY;
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const KEY = 'saved-in-settings-0a1b2c3d';
const STATE = `{
  serverInfo { dataSources flightData { id madeUp } }
  setupStatus { keySet }
  flightAwareSettings { keySet keySource provider }
  usage { flightData { id } }
}`;

interface State {
  serverInfo: { dataSources: string[]; flightData: { id: string; madeUp: boolean } };
  setupStatus: { keySet: boolean };
  flightAwareSettings: { keySet: boolean; keySource: string | null; provider: string };
  usage: { flightData: { id: string } };
}

describe('FLIGHT_PROVIDER=auto: live follows the key saved in Settings (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    stub.on('/flights/UAL60', flights(aeroFlight()));
    t = await startApp();
  });

  afterEach(async () => {
    await t.gql('mutation { setFlightAwareKey(key: null) { keySet } }');
    await t.close();
  });

  const state = async () => {
    const { data, errors } = await t.gql<State>(STATE);
    expect(errors).toBeUndefined();
    return data;
  };
  const setKey = (key: string | null) =>
    t.gql('mutation ($key: String) { setFlightAwareKey(key: $key) { keySet } }', { key });
  const search = () =>
    t.gql<{ flightsByNumber: { id: string }[] }>(
      '{ flightsByNumber(airline: "UA", number: "60", on: "2026-11-27") { id } }',
    );

  it('starts with no key on made-up flights, and asks FlightAware nothing', async () => {
    expect(await state()).toEqual({
      serverInfo: { dataSources: ['PREVIEW', 'MOCK'], flightData: { id: 'fake', madeUp: true } },
      setupStatus: { keySet: false },
      flightAwareSettings: { keySet: false, keySource: null, provider: 'fake' },
      usage: { flightData: { id: 'fake' } },
    });
    expect((await search()).errors).toBeUndefined();
    expect(stub.requests).toEqual([]);
  });

  it('turns to FlightAware as a key is saved, and back to made up when it’s removed, with no restart', async () => {
    await setKey(KEY);
    expect(await state()).toEqual({
      serverInfo: {
        dataSources: ['LIVE', 'PREVIEW', 'MOCK'],
        flightData: { id: 'aeroapi', madeUp: false },
      },
      setupStatus: { keySet: true },
      flightAwareSettings: { keySet: true, keySource: 'saved', provider: 'aeroapi' },
      usage: { flightData: { id: 'aeroapi' } },
    });
    // A search asks AeroAPI, with the saved key, through the ledger.
    const found = await search();
    expect(found.errors).toBeUndefined();
    expect(stub.requests.map((each) => [each.path, each.apiKey])).toEqual([
      ['/flights/UAL60', KEY],
    ]);
    const calls = await t.gql<{ usage: { recentCalls: { flightData: { id: string } }[] } }>(
      '{ usage { recentCalls { flightData { id } } } }',
    );
    expect(calls.data.usage.recentCalls.map((each) => each.flightData.id)).toEqual(['aeroapi']);

    // A saved flight's poll asks AeroAPI too.
    await t.gql('mutation { addFlight(id: "UAL60-KSFO-2026-11-27") { id } }');
    t.clock.set('2026-11-28T13:31:00Z');
    stub.reset();
    stub.on(`/flights/${UAL60_ID}`, flights(aeroFlight({ status: 'Scheduled' })));
    expect(await t.poll()).toBe(1);
    expect(stub.requests.map((each) => each.apiKey)).toContain(KEY);

    // Removed: made up again at once, and FlightAware asked nothing more.
    await setKey(null);
    expect(await state()).toEqual({
      serverInfo: { dataSources: ['PREVIEW', 'MOCK'], flightData: { id: 'fake', madeUp: true } },
      setupStatus: { keySet: false },
      flightAwareSettings: { keySet: false, keySource: null, provider: 'fake' },
      usage: { flightData: { id: 'fake' } },
    });
    stub.reset();
    expect((await search()).errors).toBeUndefined();
    expect(stub.requests).toEqual([]);
  });
});
