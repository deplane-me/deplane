import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Env } from '../env.js';
import { AeroApiProvider } from './aeroapi/aeroapi.provider.js';
import { providersFrom } from './factories.js';
import { FakeProvider } from './fake/fake.provider.js';
import { SwitchingProvider } from './live-provider.js';
import { switchedOff } from './switched-off.js';
import type { CallLedger } from './usage/ledger.js';

// Which provider each data source gets: whatever FLIGHT_PROVIDER says, a preview
// data source's is a fake, calling through its own data source's ledger.
function providers(env: Partial<Env>) {
  const dataSources: string[] = [];
  const ledger = {
    for: (dataSource: string): CallLedger => {
      dataSources.push(dataSource);
      return { call: async (_spec, send) => (await send()).value };
    },
  };
  const config = new ConfigService<Env, true>(env);
  return { providers: providersFrom(config, ledger, new Clock()), dataSources };
}

describe('each data source’s provider', () => {
  it('is AeroAPI for live with FLIGHT_PROVIDER=aeroapi, and still the fake for the preview', () => {
    const { providers: each, dataSources } = providers({
      FLIGHT_PROVIDER: 'aeroapi',
      AEROAPI_BASE_URL: 'http://127.0.0.1:1/aeroapi',
      AEROAPI_KEY: 'not-a-key',
    });
    expect(each.for('live')).toBeInstanceOf(AeroApiProvider);
    expect(each.for('preview')).toBeInstanceOf(FakeProvider);
    expect(dataSources).toEqual(['live', 'preview']);
  });

  it('is a fake of their own for live and the preview on the fake', () => {
    const { providers: each } = providers({ FLIGHT_PROVIDER: 'fake' });
    expect(each.for('live')).toBeInstanceOf(FakeProvider);
    expect(each.for('preview')).toBeInstanceOf(FakeProvider);
    expect(each.for('preview')).not.toBe(each.for('live'));
  });

  it('never makes AeroAPI on a Preview Server, whatever FLIGHT_PROVIDER and AEROAPI_KEY say', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const { providers: each, dataSources } = providers({
      PREVIEW_ONLY: 'on',
      FLIGHT_PROVIDER: 'aeroapi',
      AEROAPI_BASE_URL: 'http://127.0.0.1:1/aeroapi',
      AEROAPI_KEY: 'not-a-key',
    });
    expect(warn).toHaveBeenCalledWith(
      'PREVIEW_ONLY=on: AEROAPI_KEY is set and ignored. FlightAware is never called.',
    );
    warn.mockRestore();
    const live = each.for('live');
    expect(live).toBe(switchedOff);
    expect(each.for('mock')).toBe(switchedOff);
    expect(each.for('preview')).toBeInstanceOf(FakeProvider);
    // Live never calls through a ledger: it has nothing to call.
    expect(dataSources).toEqual(['preview']);
    await expect(
      live.byNumber('UAL', '60', '2026-11-27', { purpose: 'search' }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
    expect(live.coversLive('2026-11-27')).toBe(false);
  });

  it('is, with auto (the default), AeroAPI while there’s a key and the fake while there’s none, at each call', () => {
    let key: string | undefined;
    const config = new ConfigService<Env, true>({
      FLIGHT_PROVIDER: 'auto',
      AEROAPI_BASE_URL: 'http://127.0.0.1:1/aeroapi',
    });
    const ledger = {
      for: (): CallLedger => ({ call: async (_spec, send) => (await send()).value }),
    };
    const each = providersFrom(config, ledger, new Clock(), undefined, () => key);
    const live = each.for('live');
    expect(live).toBeInstanceOf(SwitchingProvider);
    expect(live.name).toBe('fake');
    key = 'saved-in-settings-0a1b';
    expect(live.name).toBe('aeroapi');
    key = undefined;
    expect(live.name).toBe('fake');
    expect(each.for('preview')).toBeInstanceOf(FakeProvider);

    // A Preview Server's live is switched off, whatever key there is.
    const preview = new ConfigService<Env, true>({
      PREVIEW_ONLY: 'on',
      FLIGHT_PROVIDER: 'auto',
      AEROAPI_BASE_URL: 'http://127.0.0.1:1/aeroapi',
    });
    expect(providersFrom(preview, ledger, new Clock(), undefined, () => 'a-key').for('live')).toBe(
      switchedOff,
    );
  });

  it('gives a per-device preview data source a fake of its own, kept', () => {
    const { providers: each, dataSources } = providers({ FLIGHT_PROVIDER: 'aeroapi' });
    const device = each.for('preview:3f2a');
    expect(device).toBeInstanceOf(FakeProvider);
    expect(each.for('preview:3f2a')).toBe(device);
    expect(dataSources).toEqual(['live', 'preview', 'preview:3f2a']);
  });
});
