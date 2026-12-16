import request from 'supertest';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { startApp, type TestApp } from './support/app.js';

// viewer (src/graphql/pairing.resolver.ts): who's asking and what they may
// do. One user per server today, so everyone let in may manage it. With
// OPEN_ACCESS on, to see a request with no key too.
vi.hoisted(() => {
  process.env.OPEN_ACCESS = 'on';
});

const VIEWER = '{ viewer { keyId canManageServer } }';

describe('viewer (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('is the request’s key, which may manage the server', async () => {
    const apiKey = await t.app.get(ApiKeysService).authenticate(t.key);
    const { data, errors } = await t.gql<{ viewer: { keyId: string; canManageServer: boolean } }>(
      VIEWER,
    );
    expect(errors).toBeUndefined();
    expect(data.viewer).toEqual({ keyId: apiKey?.id, canManageServer: true });
  });

  it('tells two keys apart', async () => {
    const { key, apiKey } = await t.app
      .get(ApiKeysService)
      .create({ name: 'phone', scopes: ['flights'] });
    const response = await request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${key}`)
      .send({ query: VIEWER });
    expect(response.body).toEqual({
      data: { viewer: { keyId: apiKey.id, canManageServer: true } },
    });
  });

  it('has no key id for a request with no key (open access), which may manage the server', async () => {
    const response = await request(t.app.getHttpServer()).post('/graphql').send({ query: VIEWER });
    expect(response.body).toEqual({ data: { viewer: { keyId: null, canManageServer: true } } });
  });

  // Off a Preview Server, X-Deplane-Device (src/preview/sandbox.ts) means
  // nothing, whatever it holds, so the app can always send it.
  it('ignores X-Deplane-Device: no sandbox here', async () => {
    for (const device of ['14379373bafb116ad14b757a3cd2bdc9', 'not-a-device-id']) {
      const response = await request(t.app.getHttpServer())
        .post('/graphql')
        .set('X-Deplane-Device', device)
        .send({ query: '{ viewer { keyId canManageServer } serverInfo { previewOnly } }' });
      expect(response.body).toEqual({
        data: {
          viewer: { keyId: null, canManageServer: true },
          serverInfo: { previewOnly: false },
        },
      });
    }
  });
});
