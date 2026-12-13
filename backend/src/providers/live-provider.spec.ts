import type { ProviderChoice } from './aeroapi/guard.js';
import { liveProviderName, SwitchingProvider } from './live-provider.js';
import type { FlightProvider } from './provider.js';

// Which provider live uses: FLIGHT_PROVIDER's when it names one; with auto,
// AeroAPI while there's a key FlightAware may be called with from here, else
// the fake (made-up flights).

const FLIGHTAWARE = 'https://aeroapi.flightaware.com/aeroapi';
const STUB = 'http://127.0.0.1:4010/aeroapi';

const choice = (change: Partial<ProviderChoice>): ProviderChoice => ({
  FLIGHT_PROVIDER: 'auto',
  AEROAPI_BASE_URL: FLIGHTAWARE,
  NODE_ENV: 'production',
  ...change,
});

describe('live’s provider', () => {
  it('with auto, is FlightAware with a key and made up without one', () => {
    expect(liveProviderName(choice({}), 'a-key', false)).toBe('aeroapi');
    expect(liveProviderName(choice({}), undefined, false)).toBe('fake');
  });

  it('with auto, stays made up where FlightAware mustn’t be called: tests, CI, or a local run not asked for', () => {
    expect(liveProviderName(choice({}), 'a-key', true)).toBe('fake');
    expect(liveProviderName(choice({ NODE_ENV: 'development' }), 'a-key', false)).toBe('fake');
    expect(
      liveProviderName(
        choice({ NODE_ENV: 'development', AEROAPI_ALLOW_LOCAL: '1' }),
        'a-key',
        false,
      ),
    ).toBe('aeroapi');
    // A stub costs nothing: always allowed.
    expect(liveProviderName(choice({ AEROAPI_BASE_URL: STUB }), 'a-key', true)).toBe('aeroapi');
  });

  it('is what FLIGHT_PROVIDER pins, key or none', () => {
    expect(liveProviderName(choice({ FLIGHT_PROVIDER: 'fake' }), 'a-key', false)).toBe('fake');
    expect(liveProviderName(choice({ FLIGHT_PROVIDER: 'aeroapi' }), undefined, false)).toBe(
      'aeroapi',
    );
  });

  it('switches every call to the provider in use, and is named as it', async () => {
    const asked: string[] = [];
    const provider = (name: 'aeroapi' | 'fake'): FlightProvider => {
      const call = () => {
        asked.push(name);
        return Promise.resolve([]);
      };
      return {
        name,
        coversLive: () => name === 'aeroapi',
        byNumber: call,
        byRoute: call,
        leg: call,
        byExternalId: call,
        recentByNumber: call,
        aircraftLegs: call,
        conditions: () => Promise.resolve(null),
        airline: () => Promise.resolve(null),
        airport: () => Promise.resolve(null),
      };
    };
    let which: 'aeroapi' | 'fake' = 'fake';
    const live = new SwitchingProvider(
      { aeroapi: provider('aeroapi'), fake: provider('fake') },
      () => which,
    );
    const context = { purpose: 'search' as const };
    await live.byNumber('UAL', '60', '2026-11-27', context);
    expect([live.name, live.coversLive('2026-11-27')]).toEqual(['fake', false]);
    which = 'aeroapi';
    await live.byNumber('UAL', '60', '2026-11-27', context);
    await live.leg(
      {
        externalId: null,
        airlineIcao: 'UAL',
        flightNumber: '60',
        originIcao: 'KSFO',
        localDepartureDate: '2026-11-27',
      },
      context,
    );
    await live.recentByNumber('UAL', '60', new Date(0), new Date(1), context);
    expect([live.name, live.coversLive('2026-11-27')]).toEqual(['aeroapi', true]);
    expect(asked).toEqual(['fake', 'aeroapi', 'aeroapi', 'aeroapi']);
  });
});
