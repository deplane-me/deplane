import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { Env } from './env.js';
import { closeServed } from './pglite/served.js';
import { startServerDatabase } from './pglite/start.js';

// Makes the app, sets it up (app.setup.ts) and listens on PORT, at HOST when
// it's set (the Mac app: 127.0.0.1 only; the cluster: every address). Tracing isn't imported here: the
// Dockerfile starts Node with `--import ./dist/tracing.js` (as does
// `npm run start:prod`). A crash outside any request is logged as one JSON
// line before the process ends; errors inside one are problem details
// (core/problem.ts).
//
// With DATABASE=pglite the database is started first (pglite/start.ts), and
// the app module imported after, as ConfigModule reads DATABASE_URL then.
const database = await startServerDatabase();
try {
  const { AppModule } = await import('./app.module.js');
  const { setUp } = await import('./app.setup.js');
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    new Logger('Process').fatal(error, origin);
  });
  const app = setUp(
    await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true }),
  );
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const host = config.get('HOST', { infer: true });
  const port = config.get('PORT', { infer: true });
  await (host === undefined ? app.listen(port) : app.listen(port, host));
} catch (error) {
  // The data's lock let go of, and PGlite closed, before the process ends.
  await closeServed();
  throw error;
}
database?.startBackups();
