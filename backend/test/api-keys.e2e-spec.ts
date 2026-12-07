import { setTimeout as sleep } from 'node:timers/promises';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { ApiKeySchema, CreatedApiKeySchema } from '../src/api-keys/api-key.js';
import { AppModule } from '../src/app.module.js';
import { setUp } from '../src/app.setup.js';
import { apiKeys } from '../src/core/api-keys/api-keys.table.js';
import { ApiKeysService } from '../src/core/api-keys/index.js';
import { Database } from '../src/core/database/index.js';

const as = (key: string) => ({ Authorization: `Bearer ${key}` });

// Against a real Postgres (test/support/database.ts), migrated by the app as
// it starts.
describe('API keys (e2e)', () => {
  let app: NestExpressApplication;
  // A key with api-keys:manage, made as the CLI makes the first one.
  let admin: string;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = setUp(moduleFixture.createNestApplication<NestExpressApplication>());
    await app.init();
    await app.get(Database).db.delete(apiKeys);
    ({ key: admin } = await app
      .get(ApiKeysService)
      .create({ name: 'admin', scopes: ['api-keys:manage'] }));
  });

  afterEach(async () => {
    await app.close();
  });

  const create = async (body: object) => {
    const response = await request(app.getHttpServer())
      .post('/api/api-keys')
      .set(as(admin))
      .send(body)
      .expect(201);
    return CreatedApiKeySchema.parse(response.body);
  };
  const me = (key: string) => request(app.getHttpServer()).get('/api/api-keys/me').set(as(key));
  const revoke = async (id: string) => {
    const response = await request(app.getHttpServer())
      .delete(`/api/api-keys/${id}`)
      .set(as(admin))
      .expect(200);
    return ApiKeySchema.parse(response.body);
  };

  it('creates a key, shown once, that then authenticates', async () => {
    const created = await create({ name: 'deploy bot' });
    expect(created.key).toMatch(/^sk_/u);
    expect(created.apiKey).toMatchObject({
      name: 'deploy bot',
      prefix: created.key.slice(0, 9),
      scopes: [],
      expiresAt: null,
      revokedAt: null,
    });
    const response = await me(created.key).expect(200);
    expect(ApiKeySchema.parse(response.body)).toMatchObject({
      id: created.apiKey.id,
      name: 'deploy bot',
    });
  });

  it('lists keys, newest first, without their secrets', async () => {
    const created = await create({ name: 'second' });
    const response = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set(as(admin))
      .expect(200);
    const names = ApiKeySchema.array()
      .parse(response.body)
      .map((key) => key.name);
    expect(names).toEqual(['second', 'admin']);
    expect(JSON.stringify(response.body)).not.toContain(created.key);
  });

  it('records when a key was last used', async () => {
    const created = await create({ name: 'used' });
    expect(created.apiKey.lastUsedAt).toBeNull();
    await me(created.key).expect(200);
    const response = await me(created.key).expect(200);
    expect(ApiKeySchema.parse(response.body).lastUsedAt).not.toBeNull();
  });

  it('turns away a request with no key as a 401 problem saying how to authenticate', () =>
    request(app.getHttpServer())
      .get('/api/api-keys/me')
      .expect(401)
      .expect('WWW-Authenticate', 'Bearer')
      .expect('Content-Type', /application\/problem\+json/u));

  it('turns away an unknown key, or one sent without "Bearer", as a 401', async () => {
    await me('sk_not-a-real-key').expect(401);
    await request(app.getHttpServer())
      .get('/api/api-keys/me')
      .set('Authorization', admin)
      .expect(401);
  });

  it('turns away a key without the scope as a 403 problem naming it', async () => {
    const created = await create({ name: 'no scopes' });
    await request(app.getHttpServer())
      .get('/api/api-keys')
      .set(as(created.key))
      .expect(403)
      .expect(/lacks the scope api-keys:manage/u);
  });

  it('revokes a key, which then stops working, and can revoke it again', async () => {
    const created = await create({ name: 'leaked' });
    const revoked = await revoke(created.apiKey.id);
    expect(revoked.revokedAt).not.toBeNull();
    await me(created.key).expect(401);
    expect((await revoke(created.apiKey.id)).revokedAt).toBe(revoked.revokedAt);
  });

  it('answers revoking an unknown key with a 404, and a malformed ID with a 400', async () => {
    await request(app.getHttpServer())
      .delete('/api/api-keys/00000000-0000-4000-8000-000000000000')
      .set(as(admin))
      .expect(404);
    await request(app.getHttpServer())
      .delete('/api/api-keys/not-a-uuid')
      .set(as(admin))
      .expect(400);
  });

  it('stops accepting a key once it expires', async () => {
    const created = await create({
      name: 'brief',
      expiresAt: new Date(Date.now() + 1000).toISOString(),
    });
    await me(created.key).expect(200);
    await sleep(1100);
    await me(created.key).expect(401);
  });

  it('turns away a new key with an unknown scope, or no name, as a 400', async () => {
    await request(app.getHttpServer())
      .post('/api/api-keys')
      .set(as(admin))
      .send({ name: 'x', scopes: ['everything'] })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/api-keys')
      .set(as(admin))
      .send({ name: '  ' })
      .expect(400);
  });
});
