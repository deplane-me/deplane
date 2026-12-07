import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { setUp } from '../src/app.setup.js';

// WEB_UI=off: a platform with its own UI (the Mac app) runs the backend
// without the status page. / is a 404; the API, GraphQL and /health are
// unchanged. The e2e tests' WEB_ROOT (vitest.config.ts) is unset here, as
// WEB_UI=off needs.
vi.hoisted(() => {
  process.env.WEB_UI = 'off';
  delete process.env.WEB_ROOT;
});

describe('WEB_UI=off (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = setUp(moduleFixture.createNestApplication<NestExpressApplication>());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves no page at /, or at a route the page would have had', async () => {
    const server = app.getHttpServer();
    for (const path of ['/', '/index.html', '/some/client/route', '/assets/app-abc123.js']) {
      const response = await request(server).get(path).expect(404);
      expect(response.text).not.toMatch(/<div id="root">/u);
    }
  });

  it('still answers /health, /api and GraphQL', async () => {
    const server = app.getHttpServer();
    await request(server).get('/health').expect(200).expect({ status: 'ok', apiVersion: 1 });
    await request(server).get('/api/openapi.json').expect(200);
    // No key: GraphQL itself answers, and refuses.
    const response = await request(server)
      .post('/graphql')
      .send({ query: '{ usage { month } }' })
      .expect(401);
    expect(JSON.stringify(response.body)).toContain('UNAUTHENTICATED');
  });
});
