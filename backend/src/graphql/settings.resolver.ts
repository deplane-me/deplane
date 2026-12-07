import { Inject } from '@nestjs/common';
import { Args, Float, Mutation, Query, Resolver } from '@nestjs/graphql';

import { LIVE } from '../data-source.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { ServerSettings } from '../providers/settings/settings.service.js';
import { SpendCaps } from './models/provider.js';
import { FlightAwareSettings } from './models/settings.js';

/**
 * Settings (added): the spend caps every provider call is held to, and
 * FlightAware's key, changed at runtime and kept over the environment's
 * (providers/settings/). Same in every data source. With OPEN_ACCESS=on anyone who
 * can reach the server can change them, as they can everything else
 * (access/access.ts).
 */
@Resolver()
export class SettingsResolver {
  constructor(
    private readonly settings: ServerSettings,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /** Settings' key, and live's provider now (with FLIGHT_PROVIDER=auto it follows the key). */
  private withProvider<T>(settings: T): T & { provider: string } {
    return { ...settings, provider: this.providers.for(LIVE).name };
  }

  @Query(() => SpendCaps, {
    description: 'Added: the caps in force, which every flight data provider call is held to.',
  })
  spendCaps(): SpendCaps {
    return this.settings.spendCaps();
  }

  @Query(() => FlightAwareSettings, {
    description:
      'Added: the FlightAware key (its last 4 only). Its caps and provider fields are deprecated: spendCaps and serverInfo.flightData.',
  })
  flightAwareSettings(): FlightAwareSettings {
    return this.withProvider(this.settings.flightAware());
  }

  @Mutation(() => FlightAwareSettings, {
    description:
      'Added: saves the FlightAware key every call uses from now on, over AEROAPI_KEY; null forgets it (back to AEROAPI_KEY). Not tested first: testFlightAwareKey does that. BAD_INPUT for one that can’t be a key.',
  })
  async setFlightAwareKey(
    @Args('key', { type: () => String, nullable: true }) key: string | null,
  ): Promise<FlightAwareSettings> {
    return this.withProvider(await this.settings.setKey(key));
  }

  @Mutation(() => SpendCaps, {
    description:
      'Added: changes the caps, in dollars; one not given stays. The monthly is over $0; the daily and hourly 0 (off) or up to the one above them; none over $1000. BAD_INPUT saying what’s wrong otherwise.',
  })
  setSpendCaps(
    @Args('monthlyUsd', { type: () => Float, nullable: true }) monthlyUsd: number | null,
    @Args('dailyUsd', { type: () => Float, nullable: true }) dailyUsd: number | null,
    @Args('hourlyUsd', { type: () => Float, nullable: true }) hourlyUsd: number | null,
  ): Promise<SpendCaps> {
    return this.settings.setCaps({ monthlyUsd, dailyUsd, hourlyUsd });
  }
}
