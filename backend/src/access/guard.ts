import {
  applyDecorators,
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { API_KEY_SECURITY } from '../core/api-keys/index.js';
import { FlightsError } from '../errors.js';
import { Access, type Caller } from './access.js';
import { AccessRefused } from './refused.js';

/** Each let-in request's caller, for its route (callerOf). */
const callers = new WeakMap<Request, Caller>();

/** The caller AccessGuard let in, for a @FlightsAccess() route. */
export function callerOf(req: Request): Caller {
  const caller = callers.get(req);
  if (caller === undefined) {
    throw new Error('No caller: the route is missing @FlightsAccess().');
  }
  return caller;
}

/** A sandbox header that isn't a device id is a 400; one over its limits a 429. */
function asHttp(error: FlightsError): HttpException {
  return error.code === 'RATE_LIMITED'
    ? new HttpException(error.message, HttpStatus.TOO_MANY_REQUESTS)
    : new BadRequestException(error.message);
}

/** A REST route's guard: Access's rules, as core/api-keys' ApiKeyGuard answers (401, 403). */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly access: Access) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    try {
      callers.set(req, await this.access.check(req));
      return true;
    } catch (error) {
      if (error instanceof FlightsError) {
        throw asHttp(error);
      }
      if (!(error instanceof AccessRefused)) {
        throw error;
      }
      if (error.reason === 'forbidden') {
        throw new ForbiddenException(error.message);
      }
      // RFC 6750: how to authenticate, for a client that didn't.
      http.getResponse<Response>().setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException(error.message);
    }
  }
}

/**
 * A REST route the web UI uses: a flights key, or none with OPEN_ACCESS=on
 * (in place of `@ApiKeyAuth('flights')`). Import AccessModule in its module.
 */
export const FlightsAccess = () =>
  applyDecorators(UseGuards(AccessGuard), ApiBearerAuth(API_KEY_SECURITY));
