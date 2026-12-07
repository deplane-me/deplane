import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';

import { AppModule } from '../src/app.module.js';
import { setUp } from '../src/app.setup.js';

// Not in the app: routes to check what setUp applies. One validates input
// the way a real route's @Query/@Body({ schema }) would; one fails.
@Controller('test')
class TestController {
  @Get('validated')
  echo(@Query({ schema: z.object({ count: z.coerce.number().int().positive() }) }) query: unknown) {
    return query;
  }

  @Post('echo')
  echoBody(@Body({ schema: z.object({ text: z.string() }) }) body: unknown) {
    return body;
  }

  @Get('broken')
  fail(): never {
    throw new Error('database password is hunter2');
  }
}

describe('the app (e2e)', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestController],
    }).compile();

    app = setUp(moduleFixture.createNestApplication<NestExpressApplication>());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /health is ok', () =>
    request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok', apiVersion: 1 }));

  it('passes input that fits its schema, coerced', () =>
    request(app.getHttpServer())
      .get('/api/test/validated?count=3')
      .expect(200)
      .expect({ count: 3 }));

  it('turns away input that does not, as a 400 problem naming the field', () =>
    request(app.getHttpServer())
      .get('/api/test/validated?count=-1')
      .expect(400)
      .expect('Content-Type', /application\/problem\+json/u)
      .expect((response) => {
        expect(response.body).toMatchObject({
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          instance: '/api/test/validated?count=-1',
        });
        expect(JSON.stringify(response.body)).toContain('count');
      }));

  it('answers an unknown API route with a 404 problem', () =>
    request(app.getHttpServer())
      .get('/api/nowhere')
      .expect(404)
      .expect('Content-Type', /application\/problem\+json/u)
      .expect((response) => {
        expect(response.body).toMatchObject({ title: 'Not Found', status: 404 });
      }));

  it('answers a crash with a bare 500 problem, nothing internal', () =>
    request(app.getHttpServer())
      .get('/api/test/broken')
      .expect(500)
      .expect((response) => {
        expect(response.body).toEqual({
          type: 'about:blank',
          title: 'Internal Server Error',
          status: 500,
          instance: '/api/test/broken',
        });
      }));

  it('serves its OpenAPI document', () =>
    request(app.getHttpServer())
      .get('/api/openapi.json')
      .expect(200)
      .expect((response) => {
        expect(response.body).toHaveProperty(['paths', '/api/api-keys']);
      }));

  it('sends security headers, and not X-Powered-By', () =>
    request(app.getHttpServer())
      .get('/')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('Content-Security-Policy', /default-src 'self'/u)
      .expect((response) => {
        expect(response.headers).not.toHaveProperty('x-powered-by');
        // The page reads the key guide from the website, and nothing else elsewhere.
        const csp = response.headers['content-security-policy'];
        expect(csp).toContain("connect-src 'self' https://deplane.me");
        expect(csp).toContain("img-src 'self' data: https://deplane.me");
        expect(csp).toContain("script-src 'self'");
        expect(csp).toContain("frame-ancestors 'self'");
        // Opened over plain http away from localhost (a LAN or tailnet
        // address), upgrading the page's own requests to https left it blank.
        expect(csp).not.toContain('upgrade-insecure-requests');
      }));

  it('turns away a body over 100kb with a 413 problem', () =>
    request(app.getHttpServer())
      .post('/api/test/echo')
      .send({ text: 'x'.repeat(150_000) })
      .expect(413)
      .expect('Content-Type', /application\/problem\+json/u));

  it('rate-limits each client, by its forwarded address, with a 429 problem', async () => {
    const server = app.getHttpServer();
    const from = (client: string) =>
      request(server).get('/api/test/validated?count=1').set('X-Forwarded-For', client);
    // RATE_LIMIT_PER_MINUTE is 20 in the e2e tests (vitest.config.ts).
    for (let sent = 0; sent < 20; sent += 1) {
      await from('203.0.113.1').expect(200);
    }
    await from('203.0.113.1')
      .expect(429)
      .expect('Content-Type', /application\/problem\+json/u)
      .expect('Retry-After', /^\d+$/u);
    // Another client behind the same proxy has its own allowance.
    await from('203.0.113.2').expect(200);
  });

  it('never rate-limits /health, which the probes poll', async () => {
    const server = app.getHttpServer();
    for (let sent = 0; sent < 25; sent += 1) {
      await request(server).get('/health').set('X-Forwarded-For', '203.0.113.3').expect(200);
    }
  });

  // WEB_ROOT is test/fixtures/web in the e2e tests (vitest.config.ts): a
  // stand-in for frontend/dist.
  it('serves the frontend at /', () =>
    request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Content-Type', /text\/html/u)
      .expect('Cache-Control', 'no-cache')
      .expect(/<div id="root">/u));

  it("serves index.html for the frontend's own routes", () =>
    request(app.getHttpServer())
      .get('/some/client/route')
      .expect(200)
      .expect(/<div id="root">/u));

  it('caches fingerprinted assets for good', () =>
    request(app.getHttpServer())
      .get('/assets/app-abc123.js')
      .expect(200)
      .expect('Cache-Control', 'public, max-age=31536000, immutable'));

  it('keeps unknown API paths as API 404s, not the frontend', () =>
    request(app.getHttpServer())
      .get('/api/nowhere/at/all')
      .expect(404)
      .expect('Content-Type', /application\/problem\+json/u));
});
