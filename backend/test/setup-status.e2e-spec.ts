import request from 'supertest';
import { z } from 'zod';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight } from './support/queries.js';

// setupStatus on an ordinary server (not a Preview Server): the web UI's
// setup panel and preview strip go by it. startApp's own key is made as the
// CLI makes one, so it isn't a phone.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

// Whether it's a Preview Server and whether a key is set have their own
// homes (serverInfo, flightAwareSettings); the panel asks all three at once.
const SETUP = `{ setupStatus { phonesPaired liveFlights } serverInfo { previewOnly }
  flightAwareSettings { keySet } }`;

interface Setup {
  setupStatus: { phonesPaired: number; liveFlights: number };
  serverInfo: { previewOnly: boolean };
  flightAwareSettings: { keySet: boolean };
}

const flat = (data: Setup) => ({
  previewOnly: data.serverInfo.previewOnly,
  keySet: data.flightAwareSettings.keySet,
  ...data.setupStatus,
});

describe('setupStatus (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const status = async () => {
    const { data, errors } = await t.gql<Setup>(SETUP);
    expect(errors).toBeUndefined();
    return flat(data);
  };

  it('starts with nothing set up: no key, no phones (a CLI key isn’t one), no real flights', async () => {
    expect(await status()).toEqual({
      previewOnly: false,
      keySet: false,
      phonesPaired: 0,
      liveFlights: 0,
    });
  });

  it('counts a phone keyed by hand (a key named `phone`) but not the Mac app’s or a script’s', async () => {
    const keys = t.app.get(ApiKeysService);
    await keys.create({ name: 'mac-app', scopes: ['flights'] });
    await keys.create({ name: 'a script', scopes: ['flights'] });
    expect((await status()).phonesPaired).toBe(0);
    const { apiKey } = await keys.create({ name: 'phone', scopes: ['flights'] });
    expect((await status()).phonesPaired).toBe(1);
    await keys.revoke(apiKey.id);
  });

  it('doesn’t count a browser that signed in to the web UI with a code as a phone', async () => {
    const { data } = await t.gql<{ createPairing: { code: string } }>(
      'mutation { createPairing { code } }',
    );
    await request(t.app.getHttpServer())
      .post('/api/pair')
      .send({
        code: data.createPairing.code,
        deviceName: 'Web browser (Firefox)',
        client: 'browser',
      })
      .expect(200);
    expect((await status()).phonesPaired).toBe(0);
    const devices = await t.gql<{ pairedDevices: { name: string; paired: boolean }[] }>(
      '{ pairedDevices { name paired } }',
    );
    expect(devices.data.pairedDevices).toContainEqual({
      name: 'browser: Web browser (Firefox)',
      paired: true,
    });
  });

  it('counts the key, the paired phones and the live flights, the same in every data source', async () => {
    await t.gql('mutation { setFlightAwareKey(key: "a-key-of-sixteen-chars") { keySet } }');
    const { data } = await t.gql<{ createPairing: { code: string } }>(
      'mutation { createPairing { code } }',
    );
    const redeemed = await request(t.app.getHttpServer())
      .post('/api/pair')
      .send({ code: data.createPairing.code, deviceName: 'Dale’s iPhone' })
      .expect(200);
    const phone = z.object({ apiKey: z.string() }).parse(redeemed.body);
    expect(phone.apiKey).toMatch(/^sk_/u);
    expect((await addFlight(t, 'UAL60-KSFO-2026-11-27')).errors).toBeUndefined();
    // A preview flight isn't a real one.
    await t.preview('mutation { addFlight(id: "DAL671-KJFK-2026-11-27") { id } }');
    expect(await status()).toEqual({
      previewOnly: false,
      keySet: true,
      phonesPaired: 1,
      liveFlights: 1,
    });
    expect(flat((await t.preview<Setup>(SETUP)).data)).toEqual(await status());

    // The phone unpaired, and the key forgotten.
    const devices = await t.gql<{ pairedDevices: { keyId: string; paired: boolean }[] }>(
      '{ pairedDevices { keyId paired } }',
    );
    const keyId = devices.data.pairedDevices.find((each) => each.paired)?.keyId;
    await t.gql('mutation($keyId: ID!) { revokePairedDevice(keyId: $keyId) }', { keyId });
    // With no AEROAPI_KEY to fall back to, there's no key at all (Settings' Remove Key says so).
    const removed = await t.gql<{ setFlightAwareKey: unknown }>(
      'mutation { setFlightAwareKey(key: null) { keySet keySource environmentKeySet } }',
    );
    expect(removed.data.setFlightAwareKey).toEqual({
      keySet: false,
      keySource: null,
      environmentKeySet: false,
    });
    expect(await status()).toMatchObject({ keySet: false, phonesPaired: 0, liveFlights: 1 });
    const trail = await t.gql<{ latestAuditEvents: { summary: string }[] }>(
      '{ latestAuditEvents(limit: 5, kinds: ["settings.changed"]) { summary } }',
    );
    expect(trail.data.latestAuditEvents[0]?.summary).toBe('FlightAware key forgotten: no key now');
  });
});
