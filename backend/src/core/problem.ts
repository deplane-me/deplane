import { STATUS_CODES } from 'node:http';

import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { ErrorTelemetry } from './error-telemetry.js';

// Every error the app returns has one shape: RFC 9457 "problem details",
// served as application/problem+json. Clients handle one format, and nothing
// internal (stack traces, exception messages from a 500) leaks out.
export const ProblemSchema = z
  .object({
    type: z.string().describe('A URI for the kind of problem; about:blank for plain HTTP errors'),
    title: z.string().describe("The HTTP status's name"),
    status: z.number().int().min(100).max(599),
    detail: z.string().optional().describe('What went wrong, for a 4xx'),
    instance: z.string().describe('The request path'),
    errors: z
      .array(z.string())
      .optional()
      .describe('Each input that failed validation, prefixed by its path'),
  })
  .meta({ id: 'Problem' });

type Problem = z.infer<typeof ProblemSchema>;

// Express's own middleware (the body parser, say) throws http-errors, not
// Nest's HttpException: a status, and `expose` set when the message is safe
// to show (a 4xx). A request body over the limit is one of these, a 413.
const HttpError = z.object({
  status: z.number().int().min(400).max(599),
  expose: z.literal(true),
  message: z.string(),
});

/** The response's status: the exception's own, or a 500 for anything else. */
function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) {
    return exception.getStatus();
  }
  return HttpError.safeParse(exception).data?.status ?? 500;
}

/** The exception's own message as detail/errors, for a 4xx only. */
function describe(exception: unknown, status: number): Pick<Problem, 'detail' | 'errors'> {
  if (status >= 500) {
    return {};
  }
  if (!(exception instanceof HttpException)) {
    const error = HttpError.safeParse(exception).data;
    return error === undefined ? {} : { detail: error.message };
  }
  const body = exception.getResponse();
  const message: unknown = typeof body === 'object' && 'message' in body ? body.message : body;
  if (Array.isArray(message)) {
    return { detail: 'The request failed validation', errors: message.map(String) };
  }
  return typeof message === 'string' ? { detail: message } : {};
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);
  private readonly telemetry = new ErrorTelemetry();

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const status = statusOf(exception);
    if (status >= 500) {
      // The full error, stack included, goes to the log (with the trace ID)
      // and onto the request's trace, which is marked failed, and is counted
      // for the dashboards (error-telemetry.ts). Never to the client.
      this.logger.error(exception);
      this.telemetry.record(exception);
    }
    const problem: Problem = {
      type: 'about:blank',
      title: STATUS_CODES[status] ?? 'Error',
      status,
      ...describe(exception, status),
      instance: request.originalUrl,
    };
    http.getResponse<Response>().status(status).type('application/problem+json').json(problem);
  }
}
