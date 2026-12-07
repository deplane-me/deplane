import { Inject } from '@nestjs/common';
import { ResolveField, Resolver } from '@nestjs/graphql';

import { LIVE } from '../data-source.js';
import { aboutProvider, realProvider } from '../providers/about.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { UpdatesService } from '../updates/updates.service.js';
import { FlightDataProvider } from './models/provider.js';
import { ServerInfo } from './models/server.js';
import { ServerUpdates, UpdateStatusEnum } from './models/updates.js';

/**
 * serverInfo's flight data (added): live's provider, and the real one a key
 * turns on, each named by the API (providers/about.ts) so a client never
 * writes a provider's name in; and whether a newer release is out
 * (updates/update-check.ts).
 */
@Resolver(() => ServerInfo)
export class ServerInfoResolver {
  constructor(
    @Inject(PROVIDERS) private readonly providers: Providers,
    private readonly updatesService: UpdatesService,
  ) {}

  @ResolveField(() => FlightDataProvider, {
    description:
      'Added: where live flight data comes from now (FLIGHT_PROVIDER; with auto, FlightAware while there is a key, saved in Settings or AEROAPI_KEY), with the name to show for it. Made up (the fake) when the server has no real provider.',
  })
  flightData(): FlightDataProvider {
    return aboutProvider(this.providers.for(LIVE).name);
  }

  @ResolveField(() => FlightDataProvider, {
    description:
      'Added: the real provider live flight data comes from once it has a key: flightData when that’s real, else the one Settings’ key is for. To say “made up until you add a FlightAware key” without writing the name in.',
  })
  realFlightData(): FlightDataProvider {
    return realProvider(this.providers.for(LIVE).name);
  }

  @ResolveField(() => ServerUpdates, {
    description:
      'Added: whether a newer release of the server is out, from GitHub’s list of releases, which the server asks every 6 hours (UPDATE_CHECK=off: never). Informs only: the server never updates itself.',
  })
  updates(): ServerUpdates {
    const updates = this.updatesService.updates();
    return { ...updates, status: UpdateStatusEnum[updates.status] };
  }
}
