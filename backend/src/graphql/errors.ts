import { unwrapResolverError } from '@apollo/server/errors';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { GqlContextType } from '@nestjs/graphql';
import type { GraphQLFormattedError } from 'graphql';

import { ProblemDetailsFilter } from '../core/problem.js';
import { type ErrorCode, FlightsError, isPreviewRefusal } from '../errors.js';

const logger = new Logger('GraphQL');

// Apollo's own codes for a request that isn't valid GraphQL, or whose
// variables don't fit: all the client's mistake.
const CLIENT_CODES = new Set([
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'BAD_USER_INPUT',
  'BAD_INPUT',
  'OPERATION_RESOLUTION_FAILURE',
  'PERSISTED_QUERY_NOT_SUPPORTED',
]);

function codeOf(error: unknown, formatted: GraphQLFormattedError): ErrorCode | 'INTERNAL' {
  if (error instanceof FlightsError) {
    return error.code;
  }
  if (error instanceof HttpException && error.getStatus() === 429) {
    return 'RATE_LIMITED';
  }
  const given = formatted.extensions?.code;
  // Ours, thrown while building the context (graphql/context.ts).
  if (given === 'UNAUTHENTICATED' || given === 'RATE_LIMITED') {
    return given;
  }
  return typeof given === 'string' && CLIENT_CODES.has(given) ? 'BAD_INPUT' : 'INTERNAL';
}

/**
 * Every error as CONTRACT.md has it: `extensions.code` one of its codes and
 * `message` a sentence to show as it is. Anything unexpected is logged and
 * answered without its details.
 */
export function formatError(
  formatted: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const original = unwrapResolverError(error);
  const code = codeOf(original, formatted);
  if (code === 'INTERNAL') {
    logger.error(original);
    return {
      message: 'Something went wrong on the server.',
      locations: formatted.locations,
      path: formatted.path,
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    };
  }
  const message =
    original instanceof HttpException && code === 'RATE_LIMITED'
      ? 'Too many requests. Try again in a minute.'
      : formatted.message;
  // A Preview Server's FORBIDDEN says so (preview/preview.ts).
  const extensions = isPreviewRefusal(original) ? { code, previewOnly: true } : { code };
  return { message, locations: formatted.locations, path: formatted.path, extensions };
}

/**
 * The app's errors filter, GraphQL-aware: core/problem.ts's
 * ProblemDetailsFilter answers HTTP routes with problem details, but in a
 * resolver there's no HTTP response to write, so a resolver's error goes
 * back to GraphQL (formatError) instead. Registered after setUp's, so it
 * comes first.
 */
@Catch()
export class GraphqlAwareFilter implements ExceptionFilter {
  private readonly problems = new ProblemDetailsFilter();

  catch(exception: unknown, host: ArgumentsHost): unknown {
    if (host.getType<GqlContextType>() === 'graphql') {
      return exception;
    }
    this.problems.catch(exception, host);
    return undefined;
  }
}
