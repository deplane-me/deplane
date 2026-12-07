import { randomUUID } from 'node:crypto';

import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import type { Observable } from 'rxjs';

import { withScope } from './scope.js';

/** What the interceptor reads of, and keeps on, a GraphQL request's context. */
interface Request {
  dataSource?: string;
  /** graphql/context.ts's caller: the key's id, or null with no key. */
  apiKeyId?: string | null;
  auditCorrelationId?: string;
}

/**
 * Each GraphQL request's resolvers in one audit scope (scope.ts): what a
 * request does (a flight saved, a device registered, a stale flight
 * refreshed and what that made) shares a correlation id in the trail, and
 * is recorded as the request's API key's (its provider calls and events).
 */
@Injectable()
export class AuditScopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<GqlContextType>() !== 'graphql') {
      return next.handle();
    }
    const request = GqlExecutionContext.create(context).getContext<Request>();
    request.auditCorrelationId ??= randomUUID();
    const scope = {
      correlationId: request.auditCorrelationId,
      ...(request.dataSource === undefined ? {} : { dataSource: request.dataSource }),
      apiKeyId: request.apiKeyId ?? null,
    };
    // handle() binds the resolver to the async context it's called in: this scope.
    return withScope(scope, () => next.handle());
  }
}
