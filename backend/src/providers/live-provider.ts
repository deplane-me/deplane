import type { ConfigService } from '@nestjs/config';

import type { Env } from '../env.js';
import { AeroApiProvider } from './aeroapi/aeroapi.provider.js';
import { AeroApiClient } from './aeroapi/client.js';
import { realProviderRefusal, underTest, type ProviderChoice } from './aeroapi/guard.js';
import { FakeProvider } from './fake/fake.provider.js';
import type { FlightProvider, ProviderName } from './provider.js';
import type { CallLedger } from './usage/ledger.js';

// Live's provider with FLIGHT_PROVIDER=auto, the default: AeroAPI while
// there's a FlightAware key (Settings' or AEROAPI_KEY), the fake while
// there's none, decided again at every call, so saving or removing a key in
// Settings switches it at once, with no restart. FLIGHT_PROVIDER=fake and
// aeroapi pin it either way. A Preview Server never gets here
// (switched-off.ts).

/** FLIGHT_PROVIDER and what decides whether FlightAware may be called (guard.ts). */
export const providerChoiceOf = (config: ConfigService<Env, true>): ProviderChoice => ({
  FLIGHT_PROVIDER: config.get('FLIGHT_PROVIDER', { infer: true }),
  AEROAPI_BASE_URL: config.get('AEROAPI_BASE_URL', { infer: true }),
  NODE_ENV: config.get('NODE_ENV', { infer: true }),
  AEROAPI_ALLOW_LOCAL: config.get('AEROAPI_ALLOW_LOCAL', { infer: true }),
});

/**
 * Live's provider off a Preview Server (factories.ts), calling through
 * live's ledger: AeroAPI with live's key, or the fake, as FLIGHT_PROVIDER
 * pins it; with auto (the default), whichever there's a key for at each call.
 * `keyOf`: live's key now, Settings' else AEROAPI_KEY.
 */
export function liveProvider(
  choice: ProviderChoice,
  calls: CallLedger,
  now: () => Date,
  keyOf: () => string | undefined,
): FlightProvider {
  const aeroApi = () =>
    new AeroApiProvider(
      new AeroApiClient(choice.AEROAPI_BASE_URL, () => keyOf() ?? '', calls),
      now,
    );
  if (choice.FLIGHT_PROVIDER === 'aeroapi') {
    return aeroApi();
  }
  const fake = new FakeProvider(calls, now);
  if (choice.FLIGHT_PROVIDER === 'fake') {
    return fake;
  }
  return new SwitchingProvider({ aeroapi: aeroApi(), fake }, () =>
    liveProviderName(choice, keyOf()),
  );
}

/**
 * Which provider live uses now: FLIGHT_PROVIDER's when it names one; with
 * auto, AeroAPI when there's a key and FlightAware may be called from here
 * (guard.ts: never under tests or CI, and outside production only with
 * AEROAPI_ALLOW_LOCAL=1; a stub's base URL always may), else the fake.
 */
export function liveProviderName(
  env: ProviderChoice,
  key: string | undefined,
  testing = underTest(),
): ProviderName {
  if (env.FLIGHT_PROVIDER !== 'auto') {
    return env.FLIGHT_PROVIDER;
  }
  if (key === undefined) {
    return 'fake';
  }
  return realProviderRefusal({ ...env, FLIGHT_PROVIDER: 'aeroapi' }, testing) === undefined
    ? 'aeroapi'
    : 'fake';
}

/**
 * A provider that is AeroAPI's or the fake's, whichever `which` says at each
 * call: its name, too, so usage, serverInfo and the ledger name the one in use.
 */
export class SwitchingProvider implements FlightProvider {
  constructor(
    private readonly providers: Record<ProviderName, FlightProvider>,
    private readonly which: () => ProviderName,
  ) {}

  /** The provider in use now. */
  get current(): FlightProvider {
    return this.providers[this.which()];
  }

  get name(): ProviderName {
    return this.current.name;
  }

  coversLive: FlightProvider['coversLive'] = (...args) => this.current.coversLive(...args);
  byNumber: FlightProvider['byNumber'] = (...args) => this.current.byNumber(...args);
  byRoute: FlightProvider['byRoute'] = (...args) => this.current.byRoute(...args);
  leg: FlightProvider['leg'] = (...args) => this.current.leg(...args);
  byExternalId: FlightProvider['byExternalId'] = (...args) => this.current.byExternalId(...args);
  groundTrack: FlightProvider['groundTrack'] = (...args) => this.current.groundTrack(...args);
  recentByNumber: FlightProvider['recentByNumber'] = (...args) =>
    this.current.recentByNumber(...args);
  aircraftLegs: FlightProvider['aircraftLegs'] = (...args) => this.current.aircraftLegs(...args);
  airline: FlightProvider['airline'] = (...args) => this.current.airline(...args);
  airport: FlightProvider['airport'] = (...args) => this.current.airport(...args);
}
