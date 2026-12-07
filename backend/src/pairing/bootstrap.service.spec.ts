import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Env } from '../env.js';
import { bootstrapOn, PairingBootstrap } from './bootstrap.service.js';
import type { PairedDevices } from './devices.service.js';
import type { CreatedPairing, PairingService } from './pairing.service.js';
import type { PairingStore } from './pairing.store.js';

// The first start's pairing code (PAIRING-CONTRACT.md, "First start"), with
// the store and keys stood in for: when it's printed, and that each start
// ends the last one's. Against the real table: test/pairing.e2e-spec.ts.

const NOW = new Date('2026-11-29T12:00:00Z');

const created: CreatedPairing = {
  id: 'pairing-1',
  code: 'K7QM-3XPD-9T4B',
  link: 'deplane://pair?code=K7QM-3XPD-9T4B',
  ticket: null,
  url: null,
  expiresAt: new Date(NOW.getTime() + 60 * 60_000),
};

function bootstrap(options: { keys?: boolean; redeemed?: boolean; setting?: 'on' | 'off' }) {
  const store = {
    cancelBootstrap: vi.fn<PairingStore['cancelBootstrap']>(() => Promise.resolve()),
    everRedeemed: () => Promise.resolve(options.redeemed ?? false),
  };
  const pairing = { create: vi.fn<PairingService['create']>(() => Promise.resolve(created)) };
  const clock = Object.assign(new Clock(), { now: () => NOW });
  // Stand-ins with only what the service calls.
  // oxlint-disable typescript/no-unsafe-type-assertion
  const service = new PairingBootstrap(
    { get: () => options.setting } as unknown as ConfigService<Env, true>,
    clock,
    store as unknown as PairingStore,
    pairing as unknown as PairingService,
    { any: () => Promise.resolve(options.keys ?? false) } as unknown as PairedDevices,
  );
  // oxlint-enable typescript/no-unsafe-type-assertion
  return { service, store, pairing };
}

describe('the first start’s pairing code', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  it('is on by default, off when set so, and off under tests and CI unless set on', () => {
    expect(bootstrapOn(undefined, false)).toBe(true);
    expect(bootstrapOn('off', false)).toBe(false);
    expect(bootstrapOn(undefined, true)).toBe(false);
    expect(bootstrapOn('on', true)).toBe(true);
  });

  it('prints an hour’s code, on plain lines, while no key works and no phone has paired', async () => {
    const { service, store, pairing } = bootstrap({});
    const printed: string[] = [];
    const print = (text: string) => {
      printed.push(text);
    };
    await expect(service.run(print)).resolves.toBe(created);
    expect(store.cancelBootstrap).toHaveBeenCalledWith(NOW);
    expect(pairing.create).toHaveBeenCalledWith({
      kind: 'bootstrap',
      name: null,
      createdByKeyId: null,
      ttlMs: 60 * 60_000,
    });
    const [text = ''] = printed;
    expect(text).toMatch(/[█▀▄]/u);
    expect(text).toContain('deplane://pair?code=K7QM-3XPD-9T4B');
    expect(text).not.toContain('Code:');
    expect(text).toContain('(in 1 hour)');
    // The web UI signs in with the same link (OPEN_ACCESS off, the default).
    expect(text).toContain('sign in to the web UI by pasting the link');
    expect(text).not.toContain('{');
  });

  it('prints nothing once a key works, or a phone has ever paired, but still ends the last code', async () => {
    for (const options of [{ keys: true }, { redeemed: true }, { keys: true, redeemed: true }]) {
      const { service, store, pairing } = bootstrap(options);
      const print = vi.fn<(text: string) => void>();
      await expect(service.run(print)).resolves.toBeNull();
      expect(print).not.toHaveBeenCalled();
      expect(pairing.create).not.toHaveBeenCalled();
      expect(store.cancelBootstrap).toHaveBeenCalledTimes(1);
    }
  });

  it('does nothing at startup with PAIRING_BOOTSTRAP off, and never stops the app', async () => {
    const off = bootstrap({ setting: 'off' });
    await off.service.onApplicationBootstrap();
    expect(off.store.cancelBootstrap).not.toHaveBeenCalled();

    const broken = bootstrap({ setting: 'on' });
    broken.store.cancelBootstrap.mockRejectedValueOnce(new Error('no database'));
    await expect(broken.service.onApplicationBootstrap()).resolves.toBeUndefined();
  });
});
