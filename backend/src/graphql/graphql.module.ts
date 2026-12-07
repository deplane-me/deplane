import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';

import { AccessModule } from '../access/access.module.js';
import { FlightsModule } from '../flights/flights.module.js';
import { FEATURES, LAST } from './features.js';
import { APOLLO_INJECT, apolloOptions } from './options.js';
import { RESOLVERS } from './resolvers.js';
import { GqlAwareThrottlerGuard, Throttling } from './throttler.guard.js';

/**
 * The API: POST /graphql (not under /api), code first. Every request needs
 * an API key with the flights scope, or none with OPEN_ACCESS=on
 * (access/access.ts, context.ts). The template's per-client
 * rate limit covers GraphQL too (throttler.guard.ts, for every route).
 * Beside it, GET /api/events (events/).
 */
@Module({
  imports: [
    // The rate limit (global), which the guard below applies.
    Throttling,
    // Who may ask (the context's check, and the server query's openAccess).
    AccessModule,
    ...FEATURES,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [AccessModule, FlightsModule],
      inject: APOLLO_INJECT,
      useFactory: apolloOptions,
    }),
    // After GraphQL's module on purpose (features.ts): GET /api/events.
    ...LAST,
  ],
  // A Preview Server's own guard, global too, is AccessModule's.
  providers: [...RESOLVERS, { provide: APP_GUARD, useClass: GqlAwareThrottlerGuard }],
})
export class GraphqlApiModule {}
