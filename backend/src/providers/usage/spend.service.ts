import { Injectable } from '@nestjs/common';
import { and, count, eq, gte, sql, sum } from 'drizzle-orm';

import { Database } from '../../core/database/index.js';
import { providerCalls, sourced } from '../../sourced/gate.js';
import { addDays, localDateOf, zonedToUtc } from '../../time.js';
import type { ProviderName, DataSource } from '../provider.js';
import { bySpend, cents, purposeSpend, type PurposeSpend, totalOf } from './breakdown.js';
import { type FlightSpend, spendByFlight } from './flight-spend.js';
import { unitPriceOf } from './prices.js';
import { type Refusal, refusalsOf } from './refusals.js';

export interface EndpointSpend {
  endpoint: string;
  purpose: string;
  calls: number;
  pages: number;
  spentUsd: number;
  unitPriceUsd: number | null;
}

export interface DaySpend {
  date: string;
  calls: number;
  spentUsd: number;
  purposes: PurposeSpend[];
}

/** Whose calls, from when: a data source's, to its provider, since an instant. */
export interface CallsSince {
  dataSource: DataSource;
  provider: ProviderName;
  since: Date;
}

/**
 * Where the provider's spend went: by purpose, endpoint, flight and day,
 * and the calls refused, each a GROUP BY over provider_calls (or the audit
 * trail, for refusals) in one data source, pending calls at their estimate as
 * everywhere. Reads only: nothing here calls the provider.
 */
@Injectable()
export class SpendService {
  constructor(private readonly database: Database) {}

  private where(calls: CallsSince) {
    return and(
      eq(providerCalls.provider, calls.provider),
      gte(providerCalls.calledAt, calls.since),
    );
  }

  /** Calls and spend per purpose, most spent first. */
  async byPurpose(calls: CallsSince): Promise<PurposeSpend[]> {
    const rows = await sourced(this.database.db, calls.dataSource)
      .select({
        purpose: providerCalls.purpose,
        calls: count(),
        spent: sum(providerCalls.costUsd).mapWith(Number),
      })
      .from(providerCalls)
      .where(this.where(calls))
      .groupBy(providerCalls.purpose);
    return rows
      .map((row) => purposeSpend(row.purpose, row.calls, row.spent))
      .toSorted(bySpend((row) => row.purpose));
  }

  /** Calls, result sets and spend per endpoint and purpose, most spent first. */
  async byEndpoint(calls: CallsSince): Promise<EndpointSpend[]> {
    const rows = await sourced(this.database.db, calls.dataSource)
      .select({
        endpoint: providerCalls.endpoint,
        purpose: providerCalls.purpose,
        calls: count(),
        pages: sum(providerCalls.pages).mapWith(Number),
        spent: sum(providerCalls.costUsd).mapWith(Number),
      })
      .from(providerCalls)
      .where(this.where(calls))
      .groupBy(providerCalls.endpoint, providerCalls.purpose);
    return rows
      .map((row) => ({
        endpoint: row.endpoint,
        purpose: row.purpose,
        calls: row.calls,
        pages: row.pages,
        spentUsd: cents(row.spent),
        unitPriceUsd: unitPriceOf(row.endpoint),
      }))
      .toSorted(bySpend((row) => `${row.endpoint} ${row.purpose}`));
  }

  /** Per flight, most spent first (flight-spend.ts). */
  byFlight(calls: CallsSince, limit: number): Promise<FlightSpend[]> {
    return spendByFlight(this.database, calls, limit);
  }

  /**
   * Calls and spend per local day in a zone, the last `days` days to the
   * one `now` is in, oldest first, every day there even with nothing spent,
   * and each day's spend per purpose.
   */
  async byDay(
    calls: Omit<CallsSince, 'since'>,
    now: Date,
    days: number,
    timeZone: string,
  ): Promise<DaySpend[]> {
    const first = addDays(localDateOf(now, timeZone), -(days - 1));
    const day = sql<string>`to_char(${providerCalls.calledAt} at time zone ${timeZone}, 'YYYY-MM-DD')`;
    const rows = await sourced(this.database.db, calls.dataSource)
      .select({
        date: day,
        purpose: providerCalls.purpose,
        calls: count(),
        spent: sum(providerCalls.costUsd).mapWith(Number),
      })
      .from(providerCalls)
      .where(this.where({ ...calls, since: zonedToUtc(first, '00:00', timeZone) }))
      // By position: the zone is a parameter, so the expression itself wouldn't match.
      .groupBy(sql`1`, sql`2`);
    const byDate = new Map<string, PurposeSpend[]>();
    for (const row of rows) {
      const purposes = byDate.get(row.date) ?? [];
      purposes.push(purposeSpend(row.purpose, row.calls, row.spent));
      byDate.set(row.date, purposes);
    }
    return Array.from({ length: days }, (_, index) => {
      const date = addDays(first, index);
      const purposes = (byDate.get(date) ?? []).toSorted(bySpend((purpose) => purpose.purpose));
      return { date, ...totalOf(purposes), purposes };
    });
  }

  /** The calls refused before they went out, by why (refusals.ts). */
  refusals(calls: CallsSince): Promise<Refusal[]> {
    return refusalsOf(this.database, calls);
  }
}
