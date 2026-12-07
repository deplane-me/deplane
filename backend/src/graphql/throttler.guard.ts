import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import type { Env } from '../env.js';

/**
 * The limit: per client (the real one: see trust proxy in app.setup.ts), per
 * pod. Routes opt out with @SkipThrottle(), as /health does. The guard below
 * applies it, GraphQL included (GraphqlApiModule).
 */
export const Throttling = ThrottlerModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => [
    { ttl: 60_000, limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }) },
  ],
});

/**
 * The template's per-client rate limit, for GraphQL too: a resolver has no
 * HTTP context of its own, so the request and response come from GraphQL's
 * context. Applies to each root field (Nest doesn't run guards on field
 * resolvers).
 */
@Injectable()
export class GqlAwareThrottlerGuard extends ThrottlerGuard {
  protected override getRequestResponse(context: ExecutionContext) {
    if (context.getType<GqlContextType>() === 'graphql') {
      const { req, res } = GqlExecutionContext.create(context).getContext<{
        req: Request;
        res: Response;
      }>();
      return { req, res };
    }
    return super.getRequestResponse(context);
  }
}
