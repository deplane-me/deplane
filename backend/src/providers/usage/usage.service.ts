import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, sum } from 'drizzle-orm';

import { Clock } from '../../clock.js';
import { Database } from '../../core/database/index.js';
import { providerCalls, sourced } from '../../sourced/gate.js';
import type { ProviderName, DataSource } from '../provider.js';
import {
  cents,
  freesAt,
  nextMonthStart,
  projectedMonthUsd,
  REMOVED_FLIGHT_LABEL,
} from './breakdown.js';
import {
  BUDGET,
  type BudgetConfig,
  DAY_MS,
  HOUR_MS,
  monthOf,
  monthStart,
  spentWithin,
} from './budget.js';
import { flightNames } from './flight-spend.js';

export interface Usage {
  month: string;
  spentUsd: number;
  calls: number;
  exhausted: boolean;
  /** The month's, the day's and the hour's caps, as spendCaps answers them. */
  caps: { monthlyCapUsd: number; dailyCapUsd: number; hourlyCapUsd: number };
  searchCapUsd: number;
  hourSpentUsd: number;
  daySpentUsd: number;
  projectedMonthUsd: number;
  monthResetsAt: Date;
  dayFreesAt: Date | null;
  hourFreesAt: Date | null;
}

/**
 * What the provider has cost this month and in the last hour and day, where
 * the month is heading and when the caps free up, and its latest calls, from
 * provider_calls, for one data source (src/data-source.ts): live's against the caps; a
 * preview data source's calls are recorded free (ledger.ts), so its spend is always 0.
 * Where the spend went is spend.service.ts's.
 */
@Injectable()
export class UsageService {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(BUDGET) private readonly budget: BudgetConfig,
  ) {}

  async usage(dataSource: DataSource, provider: ProviderName): Promise<Usage> {
    const now = this.clock.at(dataSource);
    const db = sourced(this.database.db, dataSource);
    const mine = eq(providerCalls.provider, provider);
    const [row] = await db
      .select({ spent: sum(providerCalls.costUsd).mapWith(Number), calls: count() })
      .from(providerCalls)
      .where(and(mine, gte(providerCalls.calledAt, monthStart(now))));
    // The last 24 hours, as the ledger counts them: pending calls at their estimate.
    const lastDay = await db
      .select({ at: providerCalls.calledAt, costUsd: providerCalls.costUsd })
      .from(providerCalls)
      .where(and(mine, gte(providerCalls.calledAt, new Date(now.getTime() - DAY_MS))));
    const spentUsd = cents(row?.spent ?? 0);
    return {
      month: monthOf(now),
      spentUsd,
      calls: row?.calls ?? 0,
      exhausted: spentUsd >= this.budget.capUsd - 1e-9,
      caps: {
        monthlyCapUsd: this.budget.capUsd,
        dailyCapUsd: this.budget.dayCapUsd,
        hourlyCapUsd: this.budget.hourCapUsd,
      },
      searchCapUsd: this.budget.capUsd * this.budget.searchShare,
      hourSpentUsd: cents(spentWithin(lastDay, HOUR_MS, now)),
      daySpentUsd: cents(spentWithin(lastDay, DAY_MS, now)),
      projectedMonthUsd: cents(projectedMonthUsd(spentUsd, now)),
      monthResetsAt: nextMonthStart(now),
      dayFreesAt: freesAt(lastDay, DAY_MS, now) ?? null,
      hourFreesAt: freesAt(lastDay, HOUR_MS, now) ?? null,
    };
  }

  /** Now, by the data source's clock: where the breakdown's days end. */
  now(dataSource: DataSource): Date {
    return this.clock.at(dataSource);
  }

  /** From when a breakdown counts: the data source's month's start, as spentUsd counts it. */
  monthStart(dataSource: DataSource): Date {
    return monthStart(this.clock.at(dataSource));
  }

  /**
   * The latest calls, newest first, each with the flight it was for (named
   * as the breakdown by flight names it, in one more query): no flight is
   * null, a leg since removed "A removed flight" with no id.
   */
  async recent(dataSource: DataSource, provider: ProviderName, limit: number) {
    const rows = await sourced(this.database.db, dataSource)
      .select()
      .from(providerCalls)
      .where(eq(providerCalls.provider, provider))
      .orderBy(desc(providerCalls.calledAt), desc(providerCalls.id))
      .limit(limit);
    const names = await flightNames(this.database, dataSource, [
      ...new Set(rows.flatMap((row) => row.legId ?? [])),
    ]);
    return rows.map((row) => {
      if (row.legId === null) {
        return { ...row, flightId: null, flightName: null };
      }
      const named = names.get(row.legId);
      return {
        ...row,
        flightId: named?.flightId ?? null,
        flightName: named?.name ?? REMOVED_FLIGHT_LABEL,
      };
    });
  }
}
