import { Args, Float, Mutation, Query, Resolver } from '@nestjs/graphql';

import {
  type FlightAwareSettings as KeySettings,
  ServerSettings,
} from '../providers/settings/settings.service.js';
import { runningTelemetry } from '../telemetry/config.js';
import { SpendCaps } from './models/provider.js';
import { FlightAwareSettings, KeySource } from './models/settings.js';
import { Telemetry } from './models/telemetry.js';

const KEY_SOURCE = { saved: KeySource.SAVED, environment: KeySource.ENVIRONMENT } as const;

/** Settings' key as the schema has it. */
const shown = (settings: KeySettings): FlightAwareSettings => ({
  ...settings,
  keySource: settings.keySource === null ? null : KEY_SOURCE[settings.keySource],
});

/**
 * Settings (added): the spend caps every provider call is held to, and
 * FlightAware's key, changed at runtime and kept over the environment's
 * (providers/settings/). Same in every data source. With OPEN_ACCESS=on anyone who
 * can reach the server can change them, as they can everything else
 * (access/access.ts).
 */
@Resolver()
export class SettingsResolver {
  constructor(private readonly settings: ServerSettings) {}

  @Query(() => SpendCaps, {
    description: 'Added: the caps in force, which every flight data provider call is held to.',
  })
  spendCaps(): SpendCaps {
    return this.settings.spendCaps();
  }

  @Query(() => FlightAwareSettings, {
    description: 'Added: the FlightAware key (its last 4 only), and where it’s from.',
  })
  flightAwareSettings(): FlightAwareSettings {
    return shown(this.settings.flightAware());
  }

  @Mutation(() => FlightAwareSettings, {
    description:
      'Added: saves the FlightAware key every call uses from now on, over AEROAPI_KEY; null forgets it (back to AEROAPI_KEY). Not tested first: testFlightAwareKey does that. BAD_INPUT for one that can’t be a key.',
  })
  async setFlightAwareKey(
    @Args('key', { type: () => String, nullable: true }) key: string | null,
  ): Promise<FlightAwareSettings> {
    return shown(await this.settings.setKey(key));
  }

  @Mutation(() => SpendCaps, {
    description:
      'Added: changes the caps, in dollars; one not given stays. The monthly is over $0; the daily and hourly 0 (off) or up to the one above them; none over $1000. BAD_INPUT saying what’s wrong otherwise.',
  })
  setSpendCaps(
    @Args('monthlyCapUsd', { type: () => Float, nullable: true }) monthlyCapUsd: number | null,
    @Args('dailyCapUsd', { type: () => Float, nullable: true }) dailyCapUsd: number | null,
    @Args('hourlyCapUsd', { type: () => Float, nullable: true }) hourlyCapUsd: number | null,
  ): Promise<SpendCaps> {
    return this.settings.setCaps({
      monthlyUsd: monthlyCapUsd,
      dailyUsd: dailyCapUsd,
      hourlyUsd: hourlyCapUsd,
    });
  }

  @Query(() => Telemetry, {
    description:
      'Added: what this server sends to an OpenTelemetry backend, and where (docs/telemetry.md). Off unless its environment sets OTEL_EXPORTER_OTLP_ENDPOINT or the like.',
  })
  telemetry(): Telemetry {
    // As this process started it (tracing.ts): the environment can't change after.
    const { enabled, signals } = runningTelemetry();
    return {
      enabled,
      traces: signals.traces?.to ?? null,
      logs: signals.logs?.to ?? null,
      metrics: signals.metrics?.to ?? null,
    };
  }
}
