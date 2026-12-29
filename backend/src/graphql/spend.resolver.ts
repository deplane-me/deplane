import { Inject } from '@nestjs/common';
import { Args, Context, Int, ResolveField, Resolver } from '@nestjs/graphql';

import { badInput } from '../errors.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { SpendService } from '../providers/usage/spend.service.js';
import { UsageService } from '../providers/usage/usage.service.js';
import { isTimeZone } from '../time.js';
import type { GraphqlContext } from './loaders.js';
import { Usage } from './models/lists.js';
import {
  UsageDay,
  UsageEndpoint,
  UsageFlight,
  UsagePurpose,
  UsageRefusal,
  RefusalReason,
} from './models/usage.js';

const DEFAULT_FLIGHTS = 20;
const MAX_FLIGHTS = 100;
const DEFAULT_DAYS = 31;
const MAX_DAYS = 366;

/**
 * Where the provider's spend goes (all added, for the app's Settings): by
 * purpose, endpoint, flight and day, and the calls refused, in the request's
 * data source. Reads only: never calls the provider.
 */
@Resolver(() => Usage)
export class SpendResolver {
  constructor(
    private readonly spend: SpendService,
    private readonly usage: UsageService,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /** The request's data source's calls this month (UTC, as spentUsd counts it). */
  private calls(context: GraphqlContext) {
    const { dataSource } = context;
    return {
      dataSource,
      provider: this.providers.for(dataSource).name,
      since: this.usage.monthStart(dataSource),
    };
  }

  @ResolveField(() => [UsagePurpose], {
    description: 'Added: calls and spend by purpose this month, most spent first.',
  })
  byPurpose(@Context() context: GraphqlContext): Promise<UsagePurpose[]> {
    return this.spend.byPurpose(this.calls(context));
  }

  @ResolveField(() => [UsageEndpoint], {
    description:
      'Added: calls, result sets and spend by endpoint and purpose this month, most spent first, with each endpoint’s price.',
  })
  byEndpoint(@Context() context: GraphqlContext): Promise<UsageEndpoint[]> {
    return this.spend.byEndpoint(this.calls(context));
  }

  @ResolveField(() => [UsageFlight], {
    description:
      'Added: calls and spend by flight this month, most spent first; the calls tied to no flight are one row (noFlight), and the flights since removed another.',
  })
  async byFlight(
    @Args('limit', {
      type: () => Int,
      defaultValue: DEFAULT_FLIGHTS,
      description: `At most this many rows, 1 to ${String(MAX_FLIGHTS)}.`,
    })
    limit: number,
    @Context() context: GraphqlContext,
  ): Promise<UsageFlight[]> {
    if (limit < 1 || limit > MAX_FLIGHTS) {
      throw badInput(`limit is 1 to ${String(MAX_FLIGHTS)} flights.`);
    }
    const rows = await this.spend.byFlight(this.calls(context), limit);
    // iOS 1.0 tells the rows apart by legId, and takes null for the calls tied to no flight.
    return rows.map((row) => ({
      ...row,
      legId: row.noFlight ? null : (row.flightId ?? 'removed'),
    }));
  }

  @ResolveField(() => [UsageDay], {
    description:
      'Added: calls and spend per local day, the last `days` days to today, oldest first, every day there even when nothing was spent.',
  })
  byDay(
    @Args('days', {
      type: () => Int,
      defaultValue: DEFAULT_DAYS,
      description: `How many days, today among them: 1 to ${String(MAX_DAYS)}.`,
    })
    days: number,
    @Args('timeZone', {
      defaultValue: 'UTC',
      description: 'The IANA zone whose days to count in: the phone’s, America/New_York.',
    })
    timeZone: string,
    @Context() context: GraphqlContext,
  ): Promise<UsageDay[]> {
    if (days < 1 || days > MAX_DAYS) {
      throw badInput(`days is 1 to ${String(MAX_DAYS)}.`);
    }
    if (!isTimeZone(timeZone)) {
      throw badInput('timeZone isn’t an IANA time zone, as America/New_York is.');
    }
    return this.spend.byDay(
      this.calls(context),
      this.usage.now(context.dataSource),
      days,
      timeZone,
    );
  }

  @ResolveField(() => [UsageRefusal], {
    description:
      'Added: the calls the budget or the rate limit refused before they went out, this month, by reason, most first.',
  })
  async refusals(@Context() context: GraphqlContext): Promise<UsageRefusal[]> {
    const refusals = await this.spend.refusals(this.calls(context));
    return refusals.map((refusal) => ({ ...refusal, reason: RefusalReason[refusal.reason] }));
  }
}
