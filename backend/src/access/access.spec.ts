import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

/* oxlint-disable typescript/no-unsafe-type-assertion -- stand-ins with only what Access and its guard use */
import type { ApiKey, ApiKeysService } from '../core/api-keys/index.js';
import type { Env } from '../env.js';
import { markProxied } from '../iroh/proxied.js';
import { Sandboxes } from '../preview/sandbox.js';
import { Access } from './access.js';
import { AccessGuard } from './guard.js';
import { AccessRefused } from './refused.js';

const KEYS: Record<string, Pick<ApiKey, 'id' | 'scopes'>> = {
  sk_phone: { id: 'k1', scopes: ['flights'] },
  sk_admin: { id: 'k2', scopes: ['api-keys:manage'] },
};

/** Every key, and no key, the owner's (users.service.ts has its own e2e test). */
const OWNER = { id: 'owner-1', role: 'owner' as const, trial: false, disabledAt: null };
const USERS = {
  ownerOf: () => Promise.resolve(OWNER),
  ofKey: () => Promise.resolve(OWNER),
} as unknown as ConstructorParameters<typeof Access>[2];

function accessWith(open: 'on' | 'off'): Access {
  const apiKeys = {
    authenticate: (key: string) => Promise.resolve(KEYS[key]),
  };
  const config = new ConfigService<Env, true>({ OPEN_ACCESS: open, PREVIEW_ONLY: 'off' });
  const seen = { note: () => Promise.resolve() } as unknown as ConstructorParameters<
    typeof Sandboxes
  >[1];
  return new Access(
    apiKeys as unknown as ApiKeysService,
    new Sandboxes(config, seen),
    USERS,
    config,
  );
}

/** A request from `address:port`, with an Authorization header or none. */
const req = (authorization?: string, port = 50_000, address = '127.0.0.1') =>
  ({
    headers: { authorization },
    socket: { remoteAddress: address, remotePort: port },
  }) as unknown as Request;

/** A caller with this key id (null: none), and no sandbox. */
const as = (apiKeyId: string | null) => ({
  apiKeyId,
  previewDevice: null,
  userId: 'owner-1',
  role: 'owner' as const,
  trial: false,
});

describe('who may use the API', () => {
  it('with OPEN_ACCESS=on, lets a request with no key in, as nobody', async () => {
    const open = accessWith('on');
    expect(open.open).toBe(true);
    await expect(open.check(req())).resolves.toEqual(as(null));
    await expect(open.check(req('  '))).resolves.toEqual(as(null));
  });

  it('with OPEN_ACCESS=off, wants a key', async () => {
    const closed = accessWith('off');
    expect(closed.open).toBe(false);
    await expect(closed.check(req())).rejects.toMatchObject({ reason: 'unauthenticated' });
    await expect(closed.check(req('Bearer sk_phone'))).resolves.toEqual(as('k1'));
  });

  it('checks a key that is sent, open or not', async () => {
    for (const access of [accessWith('on'), accessWith('off')]) {
      await expect(access.check(req('Bearer sk_phone'))).resolves.toEqual(as('k1'));
      await expect(access.check(req('Bearer sk_nope'))).rejects.toMatchObject({
        reason: 'unauthenticated',
      });
      await expect(access.check(req('Basic sk_phone'))).rejects.toMatchObject({
        reason: 'unauthenticated',
      });
      await expect(access.check(req('Bearer sk_admin'))).rejects.toMatchObject({
        reason: 'forbidden',
        message: 'This API key lacks the scope flights.',
      });
    }
  });

  it('wants a key over Iroh, even open: the proxy’s sockets, while they’re open', async () => {
    const open = accessWith('on');
    const done = markProxied(50_001);
    await expect(open.check(req(undefined, 50_001))).rejects.toBeInstanceOf(AccessRefused);
    await expect(open.check(req(undefined, 50_001, '::1'))).rejects.toBeInstanceOf(AccessRefused);
    // The same port from elsewhere isn't the proxy's.
    await expect(open.check(req(undefined, 50_001, '10.0.0.2'))).resolves.toEqual(as(null));
    await expect(open.check(req('Bearer sk_phone', 50_001))).resolves.toEqual(as('k1'));
    done();
    await expect(open.check(req(undefined, 50_001))).resolves.toEqual(as(null));
  });

  it('answers the data source asked for, off a Preview Server', () => {
    const access = accessWith('on');
    expect(access.previewOnly).toBe(false);
    expect(access.dataSourceFor(as(null), () => 'mock')).toBe('mock');
    expect(access.dataSourceFor(as('k1'), () => 'live')).toBe('live');
  });

  it('answers a REST route as core’s ApiKeyGuard does: 401 with WWW-Authenticate, 403 for a scope', async () => {
    const setHeader = vi.fn<(name: string, value: string) => void>();
    const context = (request: Request) =>
      ({
        switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader }) }),
      }) as unknown as ExecutionContext;
    const guard = new AccessGuard(accessWith('off'));
    await expect(guard.canActivate(context(req('Bearer sk_phone')))).resolves.toBe(true);
    await expect(guard.canActivate(context(req()))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer');
    await expect(guard.canActivate(context(req('Bearer sk_admin')))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const broken = new AccessGuard({
      check: () => Promise.reject(new Error('database down')),
    } as unknown as Access);
    await expect(broken.canActivate(context(req()))).rejects.toThrow('database down');
  });
});
