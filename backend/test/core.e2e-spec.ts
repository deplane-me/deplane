import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { ApiKeysService, runApiKeysCli } from '../src/core/api-keys/index.js';
import { Database } from '../src/core/database/index.js';
import { setUp } from '../src/core/setup.js';
import { CoreAppModule } from './support/core-app/app.module.js';
import { CreatedApiKeySchema, EnvSchema, ScopeSchema } from './support/core-app/keys.js';

// src/core/ on its own, under a small app of its own (support/core-app/):
// CoreEnvSchema extended, core's setUp, an API key scope the app doesn't
// have, against a real Postgres (support/database.ts) migrated from drizzle/
// as the app starts. The app's own tests (app.e2e-spec.ts, api-keys.e2e-spec.ts)
// cover the same code as the app uses it.
const as = (key: string) => ({ Authorization: `Bearer ${key}` });

describe('src/core (e2e)', () => {
  let app: NestExpressApplication;
  let admin: string;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [CoreAppModule] }).compile();
    // WEB_ROOT (vitest.config.ts) wins over webRoot: the stand-in frontend.
    app = setUp(moduleFixture.createNestApplication<NestExpressApplication>(), {
      openApi: (nest) =>
        SwaggerModule.createDocument(nest, new DocumentBuilder().setTitle('test').build()),
      webRoot: 'unused',
    });
    await app.init();
    ({ key: admin } = await app
      .get(ApiKeysService)
      .create({ name: 'admin', scopes: ['api-keys:manage'] }));
  });

  afterEach(async () => {
    await app.close();
  });

  it('is migrated and configured', () => {
    expect(app.get(Database).configured).toBe(true);
  });

  it('serves the API under /api and the frontend at any other page', async () => {
    await request(app.getHttpServer()).get('/api/things').expect(200, ['one']);
    const page = await request(app.getHttpServer()).get('/some/page').expect(200);
    expect(page.text).toContain('<div id="root">');
    expect(page.headers['cache-control']).toBe('no-cache');
  });

  it('answers errors as problem details, a 500 without its message', async () => {
    const missing = await request(app.getHttpServer()).get('/api/nothing').expect(404);
    expect(missing.headers['content-type']).toMatch(/^application\/problem\+json/u);
    expect(missing.body).toMatchObject({
      status: 404,
      title: 'Not Found',
      instance: '/api/nothing',
    });
    const broken = await request(app.getHttpServer()).get('/api/things/broken').expect(500);
    expect(broken.body).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      instance: '/api/things/broken',
    });
  });

  it('documents the scopes as the app declared them', async () => {
    const response = await request(app.getHttpServer()).get('/api/openapi.json').expect(200);
    expect(response.body).toMatchObject({
      components: { schemas: { Scope: { enum: ['api-keys:manage', 'things:write'] } } },
    });
  });

  it('keeps a route to keys with its scope: 401 without one, 403 without the scope', async () => {
    const http = app.getHttpServer();
    const anonymous = await request(http).post('/api/things').send({ name: 'a' }).expect(401);
    expect(anonymous.headers['www-authenticate']).toBe('Bearer');
    const created = CreatedApiKeySchema.parse(
      (
        await request(http)
          .post('/api/api-keys')
          .set(as(admin))
          .send({ name: 'writer', scopes: ['things:write'] })
          .expect(201)
      ).body,
    );
    await request(http).post('/api/things').set(as(admin)).send({ name: 'a' }).expect(403);
    await request(http)
      .post('/api/things')
      .set(as(created.key))
      .send({ name: 'a' })
      .expect(201, { name: 'a' });
    await request(http).post('/api/things').set(as(created.key)).send({}).expect(400);
    const me = await request(http).get('/api/api-keys/me').set(as(created.key)).expect(200);
    expect(me.body).toMatchObject({ name: 'writer', scopes: ['things:write'] });
    await request(http).delete(`/api/api-keys/${created.apiKey.id}`).set(as(admin)).expect(200);
    await request(http).get('/api/api-keys/me').set(as(created.key)).expect(401);
  });

  it('refuses a scope the app has no such thing as', async () => {
    await request(app.getHttpServer())
      .post('/api/api-keys')
      .set(as(admin))
      .send({ name: 'x', scopes: ['things:delete'] })
      .expect(400);
  });

  it('makes keys from the command line', async () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runApiKeysCli({
      envSchema: EnvSchema,
      scopes: ScopeSchema,
      args: ['api-keys', 'create', '--name', 'cli', '--scope', 'things:write'],
    });
    const key = String(out.mock.calls[0]?.[0]);
    expect(key).toMatch(/^sk_/u);
    await runApiKeysCli({ envSchema: EnvSchema, scopes: ScopeSchema, args: ['nonsense'] });
    expect(process.exitCode).toBe(2);
    process.exitCode = 0;
    out.mockRestore();
    err.mockRestore();
    await request(app.getHttpServer()).get('/api/api-keys/me').set(as(key)).expect(200);
  });
});
