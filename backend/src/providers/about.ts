import { AEROAPI_ABOUT } from './aeroapi/about.js';
import { FAKE_ABOUT } from './fake/about.js';
import type { ProviderName } from './observation.js';

/**
 * A flight data provider as the API describes it (`FlightDataProvider`):
 * its id, the name a client shows where it has to name the provider (each
 * adapter's own, in its about.ts), and whether its flights are made up.
 * Clients show this name rather than writing one in.
 */
export interface ProviderAbout {
  /** aeroapi, fake: FlightProvider.name, and provider_calls.provider. */
  id: string;
  name: string;
  madeUp: boolean;
}

const ABOUT: Record<ProviderName, ProviderAbout> = {
  aeroapi: AEROAPI_ABOUT,
  fake: FAKE_ABOUT,
};

/**
 * The real provider a server's live flight data comes from once it has a
 * key: FLIGHT_PROVIDER's when it's real, else today's only real one, AeroAPI.
 * For "made up until you add a FlightAware key", named by the API.
 */
export function realProvider(live: string): ProviderAbout {
  const about = aboutProvider(live);
  return about.madeUp ? AEROAPI_ABOUT : about;
}

/** A provider by its id (as provider_calls records it); an unknown id is named by itself. */
export function aboutProvider(id: string): ProviderAbout {
  return (ABOUT as Partial<Record<string, ProviderAbout>>)[id] ?? { id, name: id, madeUp: false };
}
