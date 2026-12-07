import type { Server } from 'node:http';

import type { ConfigService } from '@nestjs/config';
import type { AbstractHttpAdapter, HttpAdapterHost } from '@nestjs/core';
import type { PathSnapshot } from '@number0/iroh';

import type { Env } from '../env.js';
import type { IrohIdentity } from './identity.service.js';
import { IrohService, pathKind } from './iroh.service.js';
import type { IrohBinder } from './native.js';

// IrohService with IROH=off, the default: nothing binds, and GraphQL's
// `iroh` says so. (On, over a real endpoint: test/iroh.e2e-spec.ts.)

const path = (isSelected: boolean, isRelay: boolean) =>
  // Only the fields pathKind reads.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  ({ isSelected, isRelay }) as PathSnapshot;

describe('Iroh', () => {
  it('binds nothing with IROH=off, and says it is off', async () => {
    const bind = vi.fn<IrohBinder['bind']>();
    const secretKey = vi.fn<IrohIdentity['secretKey']>();
    // Stand-ins with only what the service calls.
    // oxlint-disable typescript/no-unsafe-type-assertion
    const service = new IrohService(
      { get: () => 'off' } as unknown as ConfigService<Env, true>,
      { secretKey } as unknown as IrohIdentity,
      { bind } as unknown as IrohBinder,
      {} as HttpAdapterHost<AbstractHttpAdapter<Server>>,
    );
    // oxlint-enable typescript/no-unsafe-type-assertion
    await service.onApplicationBootstrap();
    expect(service.info()).toEqual({
      enabled: false,
      endpointId: null,
      ticket: null,
      connections: { direct: 0, relay: 0 },
    });
    expect(bind).not.toHaveBeenCalled();
    expect(secretKey).not.toHaveBeenCalled();
    await expect(service.beforeApplicationShutdown()).resolves.toBeUndefined();
  });

  it('names a connection’s path by the selected one', () => {
    expect(pathKind([path(false, true), path(true, false)])).toBe('direct');
    expect(pathKind([path(true, true), path(false, false)])).toBe('relay');
    expect(pathKind([path(false, true)])).toBe('none');
    expect(pathKind([])).toBe('none');
  });
});
