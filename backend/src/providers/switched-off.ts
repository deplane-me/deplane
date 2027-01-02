import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

import type { Env } from '../env.js';
import { FlightsError } from '../errors.js';
import type { FlightProvider } from './provider.js';

const refused = () =>
  Promise.reject(
    new FlightsError('PROVIDER_UNAVAILABLE', 'Real flights are switched off on this server.'),
  );

/**
 * Live's provider on a Preview Server (PREVIEW_ONLY=on, factories.ts): no
 * AeroAPI client and no key, so nothing can reach FlightAware. Requests are
 * answered in the preview data source there, so nothing asks it; a live flight left in
 * the database from before is answered from what's stored (every call is
 * PROVIDER_UNAVAILABLE, a provider's refusal) and never polled for real.
 */
export const switchedOff: FlightProvider = {
  name: 'fake',
  coversLive: () => false,
  byNumber: refused,
  byRoute: refused,
  leg: refused,
  byExternalId: refused,
  groundTrack: refused,
  recentByNumber: refused,
  aircraftLegs: refused,
  airline: refused,
  airport: refused,
};

/**
 * switchedOff on a Preview Server, saying once that AEROAPI_KEY is ignored
 * when it's set; undefined on any other server.
 */
export function switchedOffFor(config: ConfigService<Env, true>): FlightProvider | undefined {
  if (config.get('PREVIEW_ONLY', { infer: true }) !== 'on') {
    return undefined;
  }
  if (config.get('AEROAPI_KEY', { infer: true }) !== undefined) {
    new Logger('Providers').warn(
      'PREVIEW_ONLY=on: AEROAPI_KEY is set and ignored. FlightAware is never called.',
    );
  }
  return switchedOff;
}
