import request from 'supertest';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { ChangeFeed } from '../src/events/change-feed.js';
import { packageVersion } from '../src/graphql/runtime.js';
import { startApp, type TestApp } from './support/app.js';

// OPEN_ACCESS=on (src/access/access.ts; off by default): the web UI sends no
// key, and gets GraphQL and GET /api/events. A key that is sent is
// still checked; key management and the AeroAPI mock still want one. The
// other e2e files run with it off (vitest.config.ts), and Iroh's keyless
// refusal is test/iroh.e2e-spec.ts's.
vi.hoisted(() => {
  process.env.OPEN_ACCESS = 'on';
});

/** A stream's text so far, read until it matches (or 5 s pass). */
function reading(response: Response) {
  const body = response.body;
  if (body === null) {
    throw new Error('The response has no body');
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  return async (pattern: RegExp): Promise<string> => {
    const deadline = Date.now() + 5000;
    while (!pattern.test(text) && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
    return text;
  };
}

const post = (t: TestApp, query: string, headers: Record<string, string> = {}) =>
  request(t.app.getHttpServer()).post('/graphql').set(headers).send({ query });

describe('open access (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('answers GraphQL with no key, and says it is open', async () => {
    const response = await post(
      t,
      '{ usage { month } server { openAccess image startedAt version runningAs database } }',
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      data: {
        usage: { month: '2026-11' },
        server: {
          openAccess: true,
          image: 'unknown',
          startedAt: '2026-11-27T20:00:00Z',
          // package.json's, whatever the release.
          version: packageVersion(),
        },
      },
    });
    const text = JSON.stringify(response.body);
    expect(text).toMatch(/"runningAs":"[^"]+"/u);
    // The tests' Postgres is PGlite, on a socket: a server to the app.
    expect(text).toMatch(/"database":"PostgreSQL/u);
  });

  it('answers in the data source X-Flights-Mode names, with no key', async () => {
    const preview = await post(t, '{ usage { provider } }', { 'X-Flights-Mode': 'preview' });
    expect(preview.body).toMatchObject({ data: { usage: { provider: 'fake' } } });
    const odd = await post(t, '{ usage { provider } }', { 'X-Flights-Mode': 'mars' });
    expect(odd.status).toBe(400);
  });

  it('still checks a key that is sent: a wrong one, or one without the scope, is a 401', async () => {
    const wrong = await post(t, '{ usage { month } }', { Authorization: 'Bearer sk_nope' });
    expect(wrong.status).toBe(401);
    expect(JSON.stringify(wrong.body)).toContain('UNAUTHENTICATED');
    const { key } = await t.app.get(ApiKeysService).create({ name: 'admin', scopes: [] });
    const unscoped = await post(t, '{ usage { month } }', { Authorization: `Bearer ${key}` });
    expect(unscoped.status).toBe(401);
    expect(JSON.stringify(unscoped.body)).toContain('lacks the scope flights');
  });

  it('pairs and revokes with no key: every device is someone else’s', async () => {
    const asked = await post(t, 'mutation { createPairing(name: "web") { id code } }');
    expect(JSON.stringify(asked.body)).toMatch(/"code":"[A-Z0-9-]+"/u);
    const devices = await post(t, '{ pairedDevices { keyId name current } }');
    // What the query asked for.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const body = devices.body as { data: { pairedDevices: { keyId: string; current: boolean }[] } };
    const listed = body.data.pairedDevices;
    expect(listed).toEqual([expect.objectContaining({ name: 'app', current: false })]);
    const keyId = listed.map((device) => device.keyId).join('');
    const revoked = await post(t, `mutation { revokePairedDevice(keyId: "${keyId}") }`);
    expect(revoked.body).toEqual({ data: { revokePairedDevice: true } });
    // With a key, the request's own is still `current`, and can't be revoked.
    const { key } = await t.app.get(ApiKeysService).create({ name: 'cli', scopes: ['flights'] });
    const mine = await post(t, '{ pairedDevices { name current } }', {
      Authorization: `Bearer ${key}`,
    });
    expect(mine.body).toEqual({ data: { pairedDevices: [{ name: 'cli', current: true }] } });
  });

  it('keeps managing keys and the AeroAPI mock behind a key', async () => {
    await request(t.app.getHttpServer()).get('/api/api-keys').expect(401);
    await request(t.app.getHttpServer()).get('/api/aeroapi-mock/health').expect(401);
  });

  describe('GET /api/events', () => {
    let base: string;
    let aborting: AbortController;

    beforeEach(async () => {
      await t.app.listen(0, '127.0.0.1');
      base = await t.app.getUrl();
      aborting = new AbortController();
    });

    afterEach(() => {
      aborting.abort();
    });

    it('streams with no key, in the data source `?mode=` names (EventSource sends no headers)', async () => {
      const preview = await fetch(`${base}/api/events?mode=preview`, { signal: aborting.signal });
      expect(preview.status).toBe(200);
      const until = reading(preview);
      await until(/: connected/u);
      const feed = t.app.get(ChangeFeed);
      feed.publish('live', ['usage']);
      feed.publish('preview', ['flights']);
      expect(await until(/event: changed/u)).toContain('data: {"topics":["flights"]}');
    });

    it('refuses a `?mode=` that isn’t a data source, and a wrong key', async () => {
      const odd = await fetch(`${base}/api/events?mode=mars`, { signal: aborting.signal });
      expect(odd.status).toBe(400);
      const wrong = await fetch(`${base}/api/events`, {
        headers: { Authorization: 'Bearer sk_nope' },
        signal: aborting.signal,
      });
      expect(wrong.status).toBe(401);
      expect(wrong.headers.get('www-authenticate')).toBe('Bearer');
    });
  });
});
