import { Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ApiKeysModule } from './api-keys/api-key.js';
import { AppController } from './app.controller.js';
import { AuditModule } from './audit/audit.module.js';
import { Logging } from './core/logging.js';
import { EnvSchema } from './env.js';
import { GraphqlApiModule } from './graphql/graphql.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { shutDown } from './shutdown.js';

@Module({
  imports: [
    // Validates the environment against Env when the app starts.
    ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }),
    Logging,
    ApiKeysModule,
    // The audit trail, global: written wherever a flight is polled, written or pushed.
    AuditModule,
    // The API: POST /graphql (graphql/), over the flight data (flights/), and
    // the rate limit (graphql/throttler.guard.ts).
    GraphqlApiModule,
    // The background work: polls, pushes, the start window (jobs/).
    JobsModule,
  ],
  controllers: [AppController],
})
export class AppModule implements OnApplicationShutdown {
  // Last of all: the database, with DATABASE=pglite, then the traces.
  async onApplicationShutdown(): Promise<void> {
    await shutDown();
  }
}
