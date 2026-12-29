import { Inject } from '@nestjs/common';
import { Context, Query, ResolveField, Resolver } from '@nestjs/graphql';

import { aboutProvider } from '../providers/about.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { UsageService } from '../providers/usage/usage.service.js';
import type { GraphqlContext } from './loaders.js';
import { ProviderCall, Usage } from './models/lists.js';
import { callStatusOf } from './views.js';

const RECENT_CALLS = 20;

/**
 * This month's provider spend, and its latest calls (added: the status page
 * shows them), in the request's data source: live's provider against the caps, or
 * the preview's own (free) calls to the fake. Where it went is
 * spend.resolver.ts's.
 */
@Resolver(() => Usage)
export class UsageResolver {
  constructor(
    private readonly report: UsageService,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  @Query(() => Usage, { description: 'This month’s provider spend against the cap.' })
  async usage(@Context() context: GraphqlContext): Promise<Usage> {
    const provider = this.providers.for(context.dataSource).name;
    const usage = await this.report.usage(context.dataSource, provider);
    return {
      ...usage,
      flightData: aboutProvider(provider),
      // iOS 1.0's names for the same (docs/api-versioning.md).
      capUsd: usage.caps.monthlyCapUsd,
      dayCapUsd: usage.caps.dailyCapUsd,
      hourCapUsd: usage.caps.hourlyCapUsd,
      provider,
    };
  }

  @ResolveField(() => [ProviderCall], { description: 'Added: the latest calls, newest first.' })
  async recentCalls(@Context() context: GraphqlContext): Promise<ProviderCall[]> {
    const { dataSource } = context;
    const rows = await this.report.recent(
      dataSource,
      this.providers.for(dataSource).name,
      RECENT_CALLS,
    );
    return rows.map((row) => ({
      at: row.calledAt,
      endpoint: row.endpoint,
      purpose: row.purpose,
      status: callStatusOf(row.status),
      pages: row.pages,
      costUsd: row.costUsd,
      flightId: row.flightId,
      flightName: row.flightName,
    }));
  }
}
