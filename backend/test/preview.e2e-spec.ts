import { sql } from 'drizzle-orm';
import request from 'supertest';
import { z } from 'zod';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { Database } from '../src/core/database/index.js';
import { PairingService } from '../src/pairing/pairing.service.js';
import { ServerSettings } from '../src/providers/settings/settings.service.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber } from './support/queries.js';

// A Preview Server (PREVIEW_ONLY=1, src/preview/preview.ts): FlightAware is
// configured here, key and all, and still never made or called; every
// request is the preview's; what manages the server is refused with
// FORBIDDEN (previewOnly); a phone paired with the CLI's code saves flights.
// Sandboxes (X-Deplane-Device): sandbox.e2e-spec.ts.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 11) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.PREVIEW_ONLY = '1';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'configured-key-0b5e';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const MESSAGE = 'This is a Preview Server: real flights and settings are switched off.';
// flightAwareSettings (where keySet is) is refused here: what the server
// flies on says whether a key is used.
const SETUP = `{ setupStatus { phonesPaired liveFlights }
  serverInfo { previewOnly dataSources flightData { madeUp } } }`;
const MINE = '{ myFlights { flights { id } } }';

const Mine = z.object({
  data: z.object({ myFlights: z.object({ flights: z.array(z.object({ id: z.string() })) }) }),
});

interface Setup {
  setupStatus: { phonesPaired: number; liveFlights: number };
  serverInfo: { previewOnly: boolean; dataSources: string[]; flightData: { madeUp: boolean } };
}

describe('a Preview Server (e2e, PREVIEW_ONLY=1)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('offers the preview only, and says it’s a Preview Server', async () => {
    const { data, errors } = await t.gql<{
      serverInfo: { dataSources: string[]; previewOnly: boolean };
    }>('{ serverInfo { dataSources previewOnly } }');
    expect(errors).toBeUndefined();
    expect(data.serverInfo).toEqual({
      dataSources: ['PREVIEW'],
      previewOnly: true,
    });
  });

  it('refuses the key, its test, the caps, the phones, pairing, usage and the trail with FORBIDDEN', async () => {
    // test/preview-leak.e2e-spec.ts runs every field; these as a key's caller would.
    for (const query of [
      'mutation { setFlightAwareKey(key: "a-key-of-sixteen-chars") { keySet } }',
      'mutation { setFlightAwareKey(key: null) { keySet } }',
      'mutation { testFlightAwareKey { outcome } }',
      'mutation { testFlightAwareKey(key: "a-key-of-sixteen-chars") { outcome } }',
      'mutation { setSpendCaps(monthlyCapUsd: 3) { monthlyCapUsd } }',
      'mutation { revokePairedDevice(keyId: "00000000-0000-4000-8000-000000000000") }',
      'mutation { createPairing(name: "a visitor") { code } }',
      '{ pairedDevices { keyId name lastUsedAt } }',
      '{ flightAwareSettings { keySet } }',
      '{ usage { spentUsd } }',
      '{ latestAuditEvents { id } }',
      'mutation { setMockClock(speed: 60) { speed } }',
      'mutation { resetMockWorld { speed } }',
      'mutation { sendTestNotifications { deviceId name sent reason } }',
    ]) {
      const { data, errors } = await t.gql(query);
      expect({ query, data, errors }).toEqual({
        query,
        data: null,
        errors: [
          expect.objectContaining({
            message: MESSAGE,
            extensions: { code: 'FORBIDDEN', previewOnly: true },
          }),
        ],
      });
    }
    // Nothing was changed, and nobody may manage it.
    const { data } = await t.gql<Setup & { viewer: { canManageServer: boolean } }>(
      '{ serverInfo { dataSources flightData { madeUp } } viewer { canManageServer } }',
    );
    expect(data.serverInfo).toEqual({ dataSources: ['PREVIEW'], flightData: { madeUp: true } });
    expect(data.viewer.canManageServer).toBe(false);
  });

  it('refuses the API key routes and the AeroAPI mock’s admin with a 403', async () => {
    const { key: admin } = await t.app
      .get(ApiKeysService)
      .create({ name: 'admin', scopes: ['api-keys:manage'] });
    const server = t.app.getHttpServer();
    const as = { Authorization: `Bearer ${admin}` };
    for (const call of [
      () =>
        request(server)
          .post('/api/api-keys')
          .set(as)
          .send({ name: 'bot', scopes: ['flights'] }),
      () => request(server).get('/api/api-keys').set(as),
      () => request(server).delete('/api/api-keys/00000000-0000-4000-8000-000000000000').set(as),
      () => request(server).post('/api/aeroapi-mock/reset').set('Authorization', `Bearer ${t.key}`),
    ]) {
      const response = await call();
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        code: 'FORBIDDEN',
        previewOnly: true,
        detail: MESSAGE,
      });
    }
  });

  it('ignores AEROAPI_KEY and a saved key: none is set', async () => {
    await t.app
      .get(Database)
      .db.execute(
        sql`insert into server_settings (name, value, updated_at) values ('aeroapi_key', 'saved-key-0123456789', now())`,
      );
    await t.app.get(ServerSettings).load();
    const { data, errors } = await t.gql<Setup>(SETUP);
    expect(errors).toBeUndefined();
    expect(data).toEqual({
      setupStatus: { phonesPaired: 0, liveFlights: 0 },
      serverInfo: { previewOnly: true, dataSources: ['PREVIEW'], flightData: { madeUp: true } },
    });
  });

  it('answers every data source as the preview, one set of flights for everyone', async () => {
    // No header (live), as an app that doesn't know about Preview Servers asks.
    const found = await byNumber(t, 'UA', '60');
    expect(found.errors).toBeUndefined();
    expect(found.data.flightsByNumber.map((each) => each.id)).toEqual(['UAL60-KSFO-2026-11-27']);
    const saved = await addFlight(t, 'UAL60-KSFO-2026-11-27');
    expect(saved.errors).toBeUndefined();
    const mock = await request(t.app.getHttpServer())
      .post('/graphql')
      .set({ Authorization: `Bearer ${t.key}`, 'X-Flights-Mode': 'mock' })
      .send({ query: MINE });
    for (const mine of [
      (await t.gql<{ myFlights: { flights: { id: string }[] } }>(MINE)).data,
      (await t.preview<{ myFlights: { flights: { id: string }[] } }>(MINE)).data,
      Mine.parse(mock.body).data,
    ]) {
      expect(mine.myFlights.flights.map((each) => each.id)).toContain('UAL60-KSFO-2026-11-27');
    }
    // All in the preview data source, at $0; nothing in live.
    const rows = await t.app
      .get(Database)
      .db.execute<{ data_source: string }>(sql`select distinct data_source from saved_flights`);
    expect(rows.rows).toEqual([{ data_source: 'preview' }]);
    expect(await t.calls('live')).toBe(0);
    // A header that isn't a data source is still BAD_INPUT.
    const bad = await request(t.app.getHttpServer())
      .post('/graphql')
      .set({ Authorization: `Bearer ${t.key}`, 'X-Flights-Mode': 'test' })
      .send({ query: MINE });
    expect(bad.status).toBe(400);
  });

  it('finds any number of a seeded airline as a preview flight, and saves it', async () => {
    const first = await byNumber(t, 'DL', '99999');
    expect(first.errors).toBeUndefined();
    expect(first.data.flightsByNumber.map((each) => each.id)).toEqual(['DAL99999-KLAX-2026-11-27']);
    expect((await byNumber(t, 'DL', '99999')).data).toEqual(first.data);
    const saved = await addFlight(t, 'DAL99999-KLAX-2026-11-27');
    expect(saved.errors).toBeUndefined();
    expect(saved.data.addFlight.saved).toBe(true);
  });

  it('pairs a phone with a code from the CLI, counted in setupStatus, which then saves flights', async () => {
    // createPairing is refused here: a code comes from the server's own CLI (or first start).
    const { code } = await t.app
      .get(PairingService)
      .create({ kind: 'cli', name: null, createdByKeyId: null });
    const redeemed = await request(t.app.getHttpServer())
      .post('/api/pair')
      .send({ code, deviceName: 'Visitor’s iPhone' })
      .expect(200);
    const phoneKey = z.object({ apiKey: z.string() }).parse(redeemed.body).apiKey;
    const status = await t.gql<Setup>(SETUP);
    expect(status.data.setupStatus).toMatchObject({ phonesPaired: 1 });
    const added = await request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${phoneKey}`)
      .send({ query: 'mutation { addFlight(id: "DAL671-KJFK-2026-11-27") { id saved } }' })
      .expect(200);
    expect(added.body).toEqual({
      data: { addFlight: { id: 'DAL671-KJFK-2026-11-27', saved: true } },
    });
  });

  // Last, after every test above: whatever they did, FlightAware (the stub) was never asked anything.
  it('never asked FlightAware anything', () => {
    expect(stub.paths()).toEqual([]);
  });
});
