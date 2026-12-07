import { Clock } from '../clock.js';
import type { ApiKey, ApiKeysService } from '../core/api-keys/index.js';
import type { PairingAddress } from './address.service.js';
import { PairedDevices } from './devices.service.js';
import type { PairingAudit } from './pairing-audit.service.js';
import { PairingService } from './pairing.service.js';
import type { PairingStore } from './pairing.store.js';

// The service's rules with its store, keys and trail stood in for: the
// redeem's rate limit, the 5 codes a key may have waiting, and a key not
// revoking itself. The real table (the race, expiry): test/pairing.e2e-spec.ts.

const START = new Date('2026-11-29T12:00:00Z');

function service(claims: (string | undefined)[] = []) {
  let now = START;
  const clock = Object.assign(new Clock(), { now: () => now });
  type Row = Awaited<ReturnType<PairingStore['insert']>>;
  const store = {
    open: vi.fn<PairingStore['open']>(() => Promise.resolve(0)),
    prune: vi.fn<PairingStore['prune']>(() => Promise.resolve()),
    insert: vi.fn<PairingStore['insert']>((values) =>
      // The columns the service reads back.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      Promise.resolve({ id: 'pairing-1', name: null, createdByKeyId: null, ...values } as Row),
    ),
    claim: vi.fn<PairingStore['claim']>(() => Promise.resolve(claims.shift())),
    setRedeemedKey: vi.fn<PairingStore['setRedeemedKey']>(() => Promise.resolve()),
    whyRefused: vi.fn<PairingStore['whyRefused']>(() => Promise.resolve('unknown')),
  };
  const apiKeys = {
    create: vi.fn<() => Promise<{ key: string; apiKey: { id: string } }>>(() =>
      Promise.resolve({ key: 'sk_new', apiKey: { id: 'key-new' } }),
    ),
  };
  const address = { ticket: () => Promise.resolve(null), url: () => 'https://deplane.example.com' };
  const audit = {
    created: vi.fn<PairingAudit['created']>(() => Promise.resolve()),
    redeemed: vi.fn<PairingAudit['redeemed']>(() => Promise.resolve()),
    refused: vi.fn<PairingAudit['refused']>(() => Promise.resolve()),
  };
  // Stand-ins with only what the service calls.
  // oxlint-disable typescript/no-unsafe-type-assertion
  const pairing = new PairingService(
    store as unknown as PairingStore,
    clock,
    apiKeys as unknown as ApiKeysService,
    address as unknown as PairingAddress,
    audit as unknown as PairingAudit,
  );
  // oxlint-enable typescript/no-unsafe-type-assertion
  return {
    pairing,
    store,
    apiKeys,
    audit,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

const VALID = 'K7QM-3XPD-9T4B';

describe('redeeming a pairing code', () => {
  it('gives a key named after the phone, with where to reach the backend', async () => {
    const { pairing, apiKeys, store, audit } = service(['pairing-1']);
    await expect(pairing.redeem({ code: VALID, deviceName: ' Dale’s iPhone ' })).resolves.toEqual({
      ok: true,
      apiKey: 'sk_new',
      keyId: 'key-new',
      ticket: null,
      url: 'https://deplane.example.com',
    });
    expect(apiKeys.create).toHaveBeenCalledWith({
      name: 'phone: Dale’s iPhone',
      scopes: ['flights'],
    });
    expect(store.claim).toHaveBeenCalledWith('K7QM3XPD9T4B', START, 'Dale’s iPhone');
    expect(store.setRedeemedKey).toHaveBeenCalledWith('pairing-1', 'key-new');
    expect(audit.redeemed).toHaveBeenCalledWith('pairing-1', 'key-new', 'Dale’s iPhone');
  });

  it('refuses a malformed code without asking the table, as INVALID_CODE', async () => {
    const { pairing, store, audit } = service();
    await expect(pairing.redeem({ code: 'nope' })).resolves.toEqual({
      ok: false,
      error: 'INVALID_CODE',
    });
    expect(store.claim).not.toHaveBeenCalled();
    expect(audit.refused).toHaveBeenCalledWith('unknown', START);
  });

  it('refuses every redeem after 10 failures in a minute, until a minute has passed', async () => {
    const { pairing, store, audit, advance } = service();
    for (let tries = 0; tries < 10; tries += 1) {
      await expect(pairing.redeem({ code: VALID })).resolves.toMatchObject({
        error: 'INVALID_CODE',
      });
      advance(1000);
    }
    store.claim.mockResolvedValue('pairing-1');
    // The right code too: nothing is looked at.
    await expect(pairing.redeem({ code: VALID })).resolves.toEqual({
      ok: false,
      error: 'RATE_LIMITED',
    });
    expect(store.claim).toHaveBeenCalledTimes(10);
    expect(audit.refused).toHaveBeenLastCalledWith('rate_limited', expect.any(Date));
    advance(51_000);
    await expect(pairing.redeem({ code: VALID })).resolves.toMatchObject({ ok: true });
  });

  it('doesn’t count successful redeems toward the limit', async () => {
    const { pairing, store } = service();
    store.claim.mockResolvedValue('pairing-1');
    for (let tries = 0; tries < 15; tries += 1) {
      await expect(pairing.redeem({ code: VALID })).resolves.toMatchObject({ ok: true });
    }
  });
});

describe('making a pairing code', () => {
  it('refuses a sixth waiting code for one key, as RATE_LIMITED', async () => {
    const { pairing, store } = service();
    store.open.mockResolvedValue(5);
    await expect(
      pairing.create({ kind: 'graphql', name: null, createdByKeyId: 'key-1' }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(store.insert).not.toHaveBeenCalled();
  });

  it('never limits the CLI’s or the first start’s, which have no key', async () => {
    const { pairing, store } = service();
    store.open.mockResolvedValue(50);
    const created = await pairing.create({ kind: 'cli', name: null, createdByKeyId: null });
    expect(store.open).not.toHaveBeenCalled();
    expect(created.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/u);
    expect(created.link).toBe(
      `deplane://pair?code=${created.code}&url=https%3A%2F%2Fdeplane.example.com`,
    );
    expect(created.expiresAt).toEqual(new Date(START.getTime() + 10 * 60_000));
    // Only its hash is stored.
    expect(JSON.stringify(store.insert.mock.calls)).not.toContain(created.code.replaceAll('-', ''));
    expect(store.prune).toHaveBeenCalledWith(START);
  });
});

const key = (id: string, more: Partial<ApiKey> = {}): ApiKey => ({
  id,
  name: `phone: ${id}`,
  prefix: 'sk_abcd',
  scopes: ['flights'],
  createdAt: '2026-11-28T12:00:00.000Z',
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
  ...more,
});

function devices(given: ApiKey[]) {
  const apiKeys = {
    list: () => Promise.resolve(given),
    revoke: vi.fn<(id: string) => Promise<void>>(() => Promise.resolve()),
  };
  const audit = { revoked: vi.fn<PairingAudit['revoked']>(() => Promise.resolve()) };
  const clock = Object.assign(new Clock(), { now: () => START });
  // The key a pairing code made: 'mine'.
  const store = { redeemedKeyIds: () => Promise.resolve(new Set(['mine'])) };
  // Stand-ins with only what the service calls.
  // oxlint-disable typescript/no-unsafe-type-assertion
  const paired = new PairedDevices(
    apiKeys as unknown as ApiKeysService,
    clock,
    audit as unknown as PairingAudit,
    store as unknown as PairingStore,
  );
  // oxlint-enable typescript/no-unsafe-type-assertion
  return { paired, apiKeys, audit };
}

describe('paired devices', () => {
  const keys = [
    key('mine', { lastUsedAt: '2026-11-29T11:59:00.000Z' }),
    key('other'),
    key('revoked', { revokedAt: '2026-11-29T10:00:00.000Z' }),
    key('expired', { expiresAt: '2026-11-29T11:00:00.000Z' }),
    key('admin', { scopes: ['api-keys:manage'] }),
  ];

  it('are the keys that work for the API, the current one marked', async () => {
    const { paired } = devices(keys);
    await expect(paired.list('mine')).resolves.toEqual([
      {
        keyId: 'mine',
        name: 'phone: mine',
        createdAt: new Date('2026-11-28T12:00:00Z'),
        lastUsedAt: new Date('2026-11-29T11:59:00Z'),
        current: true,
        paired: true,
      },
      {
        keyId: 'other',
        name: 'phone: other',
        createdAt: new Date('2026-11-28T12:00:00Z'),
        lastUsedAt: null,
        current: false,
        paired: false,
      },
    ]);
    await expect(paired.any()).resolves.toBe(true);
    await expect(
      devices([keys[2], keys[4]].filter((each) => each !== undefined)).paired.any(),
    ).resolves.toBe(false);
  });

  it('can’t revoke the key asking (BAD_INPUT), so nobody locks themselves out', async () => {
    const { paired, apiKeys } = devices(keys);
    await expect(paired.revoke('mine', 'mine')).rejects.toMatchObject({ code: 'BAD_INPUT' });
    expect(apiKeys.revoke).not.toHaveBeenCalled();
  });

  it('revokes another, and says false for a key that isn’t a working one', async () => {
    const { paired, apiKeys, audit } = devices(keys);
    await expect(paired.revoke('other', 'mine')).resolves.toBe(true);
    expect(apiKeys.revoke).toHaveBeenCalledWith('other');
    expect(audit.revoked).toHaveBeenCalledWith('other', 'phone: other', 'mine');
    await expect(paired.revoke('revoked', 'mine')).resolves.toBe(false);
    await expect(paired.revoke('admin', 'mine')).resolves.toBe(false);
    await expect(paired.revoke('nobody', 'mine')).resolves.toBe(false);
  });
});
