import { type INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger as PinoLogger } from 'nestjs-pino';

import type { CoreEnv } from './env.js';
import { ProblemDetailsFilter } from './problem.js';
import { serveFrontend } from './web.js';

// The API lives under /api, so the frontend (web.ts) can have /. /health
// stays put: the probes use it. Also applied by the OpenAPI test, so
// openapi.json has the real paths.
export function useApiPrefix(app: INestApplication): void {
  app.setGlobalPrefix('api', { exclude: ['health'] });
}

interface SetUpOptions {
  /** The OpenAPI document (openapi.ts), served at /api/openapi.json. */
  openApi: (app: INestApplication) => OpenAPIObject;
  /** The frontend's build, when WEB_ROOT isn't set. */
  webRoot: string;
  /** helmet's options, for pages that need more than its default CSP. */
  helmet?: Parameters<typeof helmet>[0];
}

/**
 * The general part of what main.ts does to the app besides listening, shared
 * with the e2e tests so they run the same pipeline as production. app.setup.ts
 * calls it with the OpenAPI document and frontend, and adds the rest.
 */
export function setUp<App extends NestExpressApplication>(app: App, options: SetUpOptions): App {
  // Nest's own messages (startup, routes, errors) through pino too, so every
  // line is JSON. main.ts buffers them until this point.
  app.useLogger(app.get(PinoLogger));
  // And from now on, not once startup is over: what happens during it (the
  // database's retries, say) is logged as it happens, even if it then fails.
  app.flushLogs();
  // Behind a reverse proxy (an ingress, a tunnel) the client is in
  // X-Forwarded-For. Trust only private and loopback hops to say so: req.ip
  // is then the real client, which the rate limit counts by.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  // Security headers: CSP, nosniff, frame and referrer policies, no
  // X-Powered-By.
  app.use(helmet(options.helmet));
  // A request body over this is a 413, before anything parses it.
  app.useBodyParser('json', { limit: '100kb' });
  // Any @Body/@Query/@Param given a `schema` (zod here) is validated before
  // the handler runs: bad input is a 400 at the edge, not an error inside.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Every error as RFC 9457 problem details (problem.ts).
  app.useGlobalFilters(new ProblemDetailsFilter());
  // The frontend at / (web.ts), the API under /api.
  serveFrontend(
    app,
    app.get(ConfigService<CoreEnv, true>).get('WEB_ROOT', { infer: true }) ?? options.webRoot,
  );
  useApiPrefix(app);
  // The API's own description: /api/openapi.json, and a browsable /api/docs.
  SwaggerModule.setup('api/docs', app, options.openApi(app), {
    jsonDocumentUrl: 'api/openapi.json',
  });
  // A container is stopped with SIGTERM; let Nest close the server cleanly
  // (and AppModule flush the last spans).
  app.enableShutdownHooks();
  return app;
}
