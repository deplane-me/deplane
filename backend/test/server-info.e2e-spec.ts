import { startApp, type TestApp } from './support/app.js';

// serverInfo (SERVERS-CONTRACT.md): the server as the app saves it. Its id
// is made once for the database and kept, so a restart (or an upgrade)
// answers the same; the name, platform and routes come from the
// environment. routes.spec.ts has the data sources and the routes' parsing.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.SERVER_NAME = 'Homelab';
  process.env.PLATFORM = 'kubernetes';
  process.env.PUBLIC_URL = 'https://deplane.example.com/';
  process.env.ROUTE_URLS = 'Home network=http://192.168.1.20:3375/, LAN=http://deplane.lan';
});

const SERVER_INFO =
  '{ serverInfo { id name platform version dataSources flightData { id name madeUp } realFlightData { name } routes { kind address label } updates { status } } }';

interface Answer {
  serverInfo: {
    id: string;
    name: string;
    platform: string;
    version: string;
    dataSources: string[];
    flightData: { id: string; name: string; madeUp: boolean };
    realFlightData: { name: string };
    routes: { kind: string; address: string; label: string }[];
    updates: { status: string };
  };
}

describe('serverInfo (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('says who the server is, what it offers and how to reach it', async () => {
    const { data, errors } = await t.gql<Answer>(SERVER_INFO);
    expect(errors).toBeUndefined();
    const { id, ...rest } = data.serverInfo;
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    expect(rest).toEqual({
      name: 'Homelab',
      platform: 'kubernetes',
      version: 'unknown',
      // The fake provider: no real flight data, so no live data source.
      dataSources: ['PREVIEW', 'MOCK'],
      flightData: { id: 'fake', name: 'Made-up flights', madeUp: true },
      realFlightData: { name: 'FlightAware' },
      routes: [
        // PUBLIC_URL, with no ROUTE_LABEL: the default, “Local network”.
        { kind: 'URL', address: 'https://deplane.example.com', label: 'Local network' },
        { kind: 'URL', address: 'http://192.168.1.20:3375', label: 'Home network' },
        { kind: 'URL', address: 'http://deplane.lan', label: 'LAN' },
      ],
      // UPDATE_CHECK unset: off under tests (updates.e2e-spec.ts turns it on).
      updates: { status: 'OFF' },
    });
  });

  it('keeps its id across a restart against the same database', async () => {
    const first = (await t.gql<Answer>(SERVER_INFO)).data.serverInfo.id;
    expect((await t.gql<Answer>(SERVER_INFO)).data.serverInfo.id).toBe(first);
    await t.close();
    t = await startApp();
    expect((await t.gql<Answer>(SERVER_INFO)).data.serverInfo.id).toBe(first);
  });
});
