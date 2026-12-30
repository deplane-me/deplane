import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import type { Env } from '../env.js';
import { isProxied } from '../iroh/proxied.js';

/**
 * /api/trial is a 404, as a route there isn't, unless this is a trial server
 * (TRIAL=on) asked over HTTP: over Iroh every phone has one address, so the
 * limit by address couldn't hold. A guard, so it comes before the body is read.
 */
@Injectable()
export class TrialServerGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const on = this.config.get('TRIAL', { infer: true }) === 'on';
    if (!on || isProxied(req.socket.remoteAddress, req.socket.remotePort)) {
      throw new NotFoundException(`Cannot ${req.method} ${req.originalUrl}`);
    }
    return true;
  }
}
