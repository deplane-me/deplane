import {
  applyDecorators,
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { ApiKeysService } from './api-keys.service.js';
import type { ApiKey } from './schemas.js';

// The OpenAPI security scheme's name (the app's openapi.ts declares it).
export const API_KEY_SECURITY = 'apiKey';

const Scopes = Reflector.createDecorator<string[]>();

type Authenticated = Request & { apiKey?: ApiKey };

/**
 * A route only for requests with a valid key (`Authorization: Bearer sk_…`)
 * that has every scope listed: none means any valid key. No key, or a bad
 * one, is a 401; a key without the scope, a 403. defineApiKeys returns this
 * typed by the app's scopes; use that one.
 *
 *   @Get() @ApiKeyAuth('things:read') list() { … }
 */
export const ApiKeyAuth = (...scopes: string[]): MethodDecorator & ClassDecorator =>
  applyDecorators(Scopes(scopes), UseGuards(ApiKeyGuard), ApiBearerAuth(API_KEY_SECURITY));

/** The key that authenticated the request, in a route with @ApiKeyAuth. */
export const CurrentApiKey = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ApiKey | undefined =>
    context.switchToHttp().getRequest<Authenticated>().apiKey,
);

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly apiKeys: ApiKeysService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Authenticated>();
    const [scheme, key] = request.headers.authorization?.split(' ') ?? [];
    const apiKey =
      scheme?.toLowerCase() === 'bearer' && key !== undefined && key !== ''
        ? await this.apiKeys.authenticate(key)
        : undefined;
    if (apiKey === undefined) {
      // RFC 6750: how to authenticate, for a client that didn't.
      http.getResponse<Response>().setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException('A valid API key is required (Authorization: Bearer <key>)');
    }
    const missing = (this.reflector.get(Scopes, context.getHandler()) ?? []).filter(
      (scope) => !apiKey.scopes.includes(scope),
    );
    if (missing.length > 0) {
      throw new ForbiddenException(`This API key lacks the scope ${missing.join(', ')}`);
    }
    request.apiKey = apiKey;
    return true;
  }
}
