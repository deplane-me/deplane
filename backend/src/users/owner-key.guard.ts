import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

import { forbidden } from '../errors.js';
import { Users } from './users.service.js';

/**
 * A REST route behind @ApiKeyAuth (core/api-keys) that's the owner's alone (the
 * AeroAPI mock's: aeroapi-mock/mock.controller.ts): after that guard, a
 * member's key is a 403. List it with @UseGuards above @ApiKeyAuth, so it
 * runs after it.
 */
@Injectable()
export class OwnerKeyGuard implements CanActivate {
  constructor(private readonly users: Users) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { apiKey?: { id: string } }>();
    const keyId = req.apiKey?.id;
    if (keyId !== undefined && (await this.users.ofKey(keyId)).role === 'member') {
      throw new ForbiddenException(forbidden().message);
    }
    return true;
  }
}
