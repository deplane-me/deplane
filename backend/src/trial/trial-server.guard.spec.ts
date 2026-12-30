import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';

import type { Env } from '../env.js';
import { markProxied } from '../iroh/proxied.js';
import { TrialServerGuard } from './trial-server.guard.js';

const PORT = 45_678;

/** Whether the guard lets a request in, from this port of the server's own machine. */
function letsIn(trial: string): boolean {
  const req = {
    method: 'POST',
    originalUrl: '/api/trial',
    socket: { remoteAddress: '127.0.0.1', remotePort: PORT },
  };
  const config = new ConfigService<Env, true>({ TRIAL: trial });
  return new TrialServerGuard(config).canActivate(new ExecutionContextHost([req]));
}

describe('TrialServerGuard', () => {
  it('lets requests in on a trial server only', () => {
    expect(letsIn('on')).toBe(true);
    expect(() => letsIn('off')).toThrow(NotFoundException);
  });

  it('answers none that came over Iroh, where every phone has one address', () => {
    const closed = markProxied(PORT);
    expect(() => letsIn('on')).toThrow(NotFoundException);
    closed();
    expect(letsIn('on')).toBe(true);
  });
});
