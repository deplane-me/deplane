import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import { Access } from '../access/access.js';
/* oxlint-disable typescript/no-unsafe-type-assertion -- stand-ins with only what Access and the sandboxes use */
import type { ApiKey, ApiKeysService } from '../core/api-keys/index.js';
import type { Env } from '../env.js';
import { markProxied } from '../iroh/proxied.js';
import type { Users } from '../users/users.service.js';
import { LIMIT_MESSAGES } from './limits.js';
import { clientIp, deviceFrom, Sandboxes, sandboxOf } from './sandbox.js';
import type { SandboxSeen } from './seen.js';

const DEVICE = '14379373bafb116ad14b757a3cd2bdc9';
const OTHER = '0123456789abcdef0123456789abcdef';

const KEYS: Record<string, Pick<ApiKey, 'id' | 'scopes'>> = {
  sk_phone: { id: 'k1', scopes: ['flights'] },
};

const env = (preview: 'on' | 'off', more: Partial<Env> = {}): ConfigService<Env, true> =>
  new ConfigService<Env, true>({
    OPEN_ACCESS: 'off',
    PREVIEW_ONLY: preview,
    PREVIEW_PER_DEVICE_PER_MINUTE: 100,
    PREVIEW_PER_IP_PER_MINUTE: 100,
    PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY: 100,
    ...more,
  });

/** Where a sandbox's use is noted: nowhere here (seen.ts has its own e2e test). */
const SEEN = { note: () => Promise.resolve() } as unknown as SandboxSeen;

function accessOn(preview: 'on' | 'off', more: Partial<Env> = {}): Access {
  const apiKeys = { authenticate: (key: string) => Promise.resolve(KEYS[key]) };
  const config = env(preview, more);
  return new Access(
    apiKeys as unknown as ApiKeysService,
    new Sandboxes(config, SEEN),
    USERS,
    config,
  );
}

/** Every key, and no key, the owner's (users.service.ts has its own e2e test). */
const OWNER = { id: 'owner-1', role: 'owner' as const, disabledAt: null };
const USERS = {
  ownerOf: () => Promise.resolve(OWNER),
  ofKey: () => Promise.resolve(OWNER),
} as unknown as Users;
/** What every caller here is, besides its key and sandbox. */
const OWNED = { userId: 'owner-1', role: 'owner' as const };

/** A request with these headers, from `address:port`. */
const req = (headers: Record<string, string | string[]>, port = 50_000, address = '10.0.0.9') =>
  ({ headers, socket: { remoteAddress: address, remotePort: port } }) as unknown as Request;

/** A request over Iroh: the proxy's socket (marked in its test). */
const over = (headers: Record<string, string>) => req(headers, 50_002, '127.0.0.1');

/** Settings with none of the optional ones set. */
const NONE: Partial<Env> = {};

describe('a sandbox’s device id', () => {
  it('is 32 lowercase hex characters, or BAD_INPUT saying so', () => {
    expect(deviceFrom(NONE.PREVIEW_CLIENT_IP_HEADER)).toBeUndefined();
    expect(deviceFrom(DEVICE)).toBe(DEVICE);
    for (const bad of ['', DEVICE.toUpperCase(), `${DEVICE}0`, DEVICE.slice(1), [DEVICE, DEVICE]]) {
      expect(() => deviceFrom(bad)).toThrow(expect.objectContaining({ code: 'BAD_INPUT' }));
      expect(() => deviceFrom(bad)).toThrow('X-Deplane-Device is the app’s device id');
    }
    expect(sandboxOf(DEVICE)).toBe(`preview:${DEVICE}`);
  });

  it('counts the client by the trusted header’s first address, else the connection’s', () => {
    const forwarded = req({ 'cf-connecting-ip': '203.0.113.7, 10.0.0.1' });
    expect(clientIp(forwarded, 'cf-connecting-ip')).toBe('203.0.113.7');
    expect(clientIp(forwarded, NONE.PREVIEW_CLIENT_IP_HEADER)).toBe('10.0.0.9');
    expect(clientIp(req({}), 'cf-connecting-ip')).toBe('10.0.0.9');
  });
});

describe('a Preview Server’s sandboxes', () => {
  it('let a request with X-Deplane-Device in with no key, into its own sandbox', async () => {
    const access = accessOn('on');
    const caller = await access.check(req({ 'x-deplane-device': DEVICE }));
    expect(caller).toEqual({ apiKeyId: null, previewDevice: DEVICE, ...OWNED });
    // Whatever X-Flights-Mode asked for, it isn't even read.
    const asked = vi.fn<() => string>(() => 'live');
    expect(access.dataSourceFor(caller, asked)).toBe(`preview:${DEVICE}`);
    expect(asked).not.toHaveBeenCalled();
    // Without the header: the shared preview, and a key or OPEN_ACCESS as ever.
    expect(
      access.dataSourceFor({ apiKeyId: 'k1', previewDevice: null, ...OWNED }, () => 'mock'),
    ).toBe('preview');
    await expect(access.check(req({}))).rejects.toMatchObject({ reason: 'unauthenticated' });
  });

  it('still checks a key sent with it', async () => {
    const access = accessOn('on');
    const headers = { 'x-deplane-device': DEVICE };
    await expect(
      access.check(req({ ...headers, authorization: 'Bearer sk_phone' })),
    ).resolves.toEqual({ apiKeyId: 'k1', previewDevice: DEVICE, ...OWNED });
    await expect(
      access.check(req({ ...headers, authorization: 'Bearer sk_nope' })),
    ).rejects.toMatchObject({ reason: 'unauthenticated' });
  });

  it('refuses a header that isn’t a device id with BAD_INPUT', async () => {
    await expect(
      accessOn('on').check(req({ 'x-deplane-device': 'phone-1' })),
    ).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });

  it('grant nothing over Iroh: a key, as ever', async () => {
    const access = accessOn('on');
    const done = markProxied(50_002);
    await expect(access.check(over({ 'x-deplane-device': DEVICE }))).rejects.toMatchObject({
      reason: 'unauthenticated',
    });
    await expect(
      access.check(over({ 'x-deplane-device': DEVICE, authorization: 'Bearer sk_phone' })),
    ).resolves.toEqual({ apiKeyId: 'k1', previewDevice: null, ...OWNED });
    done();
  });

  it('are off elsewhere: the header is ignored, whatever it holds', async () => {
    const access = accessOn('off');
    await expect(access.check(req({ 'x-deplane-device': DEVICE }))).rejects.toMatchObject({
      reason: 'unauthenticated',
    });
    await expect(
      access.check(req({ 'x-deplane-device': 'not-an-id', authorization: 'Bearer sk_phone' })),
    ).resolves.toEqual({ apiKeyId: 'k1', previewDevice: null, ...OWNED });
  });

  it('hold a sandbox to its limits with RATE_LIMITED', async () => {
    const access = accessOn('on', {
      PREVIEW_PER_DEVICE_PER_MINUTE: 1,
      PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY: 1,
      PREVIEW_CLIENT_IP_HEADER: 'cf-connecting-ip',
    });
    const from = (device: string, ip: string) =>
      access.check(req({ 'x-deplane-device': device, 'cf-connecting-ip': ip }));
    await expect(from(DEVICE, '203.0.113.7')).resolves.toMatchObject({ previewDevice: DEVICE });
    await expect(from(DEVICE, '203.0.113.8')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      message: LIMIT_MESSAGES.device,
    });
    await expect(from(OTHER, '203.0.113.7')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      message: LIMIT_MESSAGES.sandboxes,
    });
    await expect(from(OTHER, '203.0.113.9')).resolves.toMatchObject({ previewDevice: OTHER });
  });
});
