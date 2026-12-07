import request from 'supertest';

import {
  API_VERSION,
  APP_TOO_OLD_MESSAGE,
  apiVersionInfo,
  OLDEST_API_VERSION,
} from '../src/server/api-version.js';
import { startApp, type TestApp } from './support/app.js';

// The API version (docs/api-versioning.md): GET /api/info with no key, with
// OPEN_ACCESS off (the default, set here so it stays so) and the GraphQL
// API refusing a keyless request; serverInfo's fields; and X-Deplane-App
// (server/app-header.ts), read leniently and refusing only an app that says
// it's too old. Over
// Iroh: iroh.e2e-spec.ts. The pair response: pairing.e2e-spec.ts.
vi.hoisted(() => {
  process.env.OPEN_ACCESS = 'off';
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.SERVER_NAME = 'Homelab';
  process.env.IMAGE = '92-abc1234';
});

const VERSIONS = '{ serverInfo { version apiVersion oldestApiVersion release } }';

describe('the API version (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const graphql = (headers: Record<string, string>, bearer: string | null = t.key) => {
    let call = request(t.app.getHttpServer()).post('/graphql');
    if (bearer !== null) {
      call = call.set('Authorization', `Bearer ${bearer}`);
    }
    for (const [name, value] of Object.entries(headers)) {
      call = call.set(name, value);
    }
    return call.send({ query: VERSIONS });
  };

  it('answers GET /api/info with no key while the API wants one', async () => {
    // OPEN_ACCESS is off: the API refuses a request with no key...
    expect((await graphql({}, null)).status).toBe(401);
    // ...and /api/info answers it, with only what's safe to be public.
    const response = await request(t.app.getHttpServer()).get('/api/info').expect(200);
    expect(response.body).toEqual({
      apiVersion: API_VERSION,
      oldestApiVersion: OLDEST_API_VERSION,
      release: apiVersionInfo().release,
      build: '92-abc1234',
      name: 'Homelab',
    });
    expect(response.headers['cache-control']).toBe('public, max-age=60');
  });

  it('answers GET /api/info with a key too, even a wrong one: it never reads it', async () => {
    await request(t.app.getHttpServer())
      .get('/api/info')
      .set('Authorization', 'Bearer sk_wrong')
      .expect(200);
  });

  it('says the API version on /health', async () => {
    const response = await request(t.app.getHttpServer()).get('/health').expect(200);
    expect(response.body).toEqual({ status: 'ok', apiVersion: API_VERSION });
  });

  it('says the API version, the oldest it answers and the release in serverInfo', async () => {
    const response = await graphql({}).expect(200);
    expect(response.body).toEqual({
      data: {
        serverInfo: {
          version: '92-abc1234',
          apiVersion: API_VERSION,
          oldestApiVersion: OLDEST_API_VERSION,
          release: apiVersionInfo().release,
        },
      },
    });
  });

  it('answers an app that says its version, or garbles it, as one that doesn’t', async () => {
    for (const header of [
      `1.0.0 (202612060018); api=${API_VERSION}`,
      `9.0.0 (209912310000); api=${API_VERSION + 5}`,
      '1.0.0',
      'garbled;;; api=',
      `api=${API_VERSION}`,
    ]) {
      const response = await graphql({ 'X-Deplane-App': header }).expect(200);
      expect(response.body).not.toHaveProperty('errors');
    }
  });

  it('refuses an app built for an API older than it answers: APP_TOO_OLD, in words', async () => {
    const response = await graphql({
      'X-Deplane-App': `0.9.0 (202601010000); api=${OLDEST_API_VERSION - 1}`,
    }).expect(400);
    expect(response.body).toEqual({
      errors: [
        {
          message: APP_TOO_OLD_MESSAGE,
          extensions: {
            code: 'APP_TOO_OLD',
            apiVersion: API_VERSION,
            oldestApiVersion: OLDEST_API_VERSION,
          },
        },
      ],
    });
    // Before the key is looked at: an old app with no key hears the same.
    const keyless = await graphql({ 'X-Deplane-App': 'api=0' }, null).expect(400);
    expect(keyless.body).toMatchObject({ errors: [{ extensions: { code: 'APP_TOO_OLD' } }] });
  });
});
