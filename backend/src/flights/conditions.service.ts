import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { isProviderRefusal } from '../errors.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { airportConditions, sourced } from '../sourced/gate.js';
import { minutes } from '../time.js';
import { type Airport, conditionsDue, POLL_SCHEDULE, type PollSchedule } from './polling.js';
import type { FlightRecord } from './record.js';

/**
 * Airports' conditions (their delays), fetched only by a saved
 * flight's poll, at the bands the schedule says (polling.ts, conditionsDue),
 * and stored for the app to read: a page never fetches them. An airport
 * fetched lately for another saved flight is reused. Each call names the
 * leg, so the audit trail ties it to the poll that paid for it.
 *
 * Switched off as shipped (AIRPORT_CONDITIONS_ENABLED in airport-conditions.ts):
 * then a poll fetches nothing here, and the API answers empty lists.
 */
@Injectable()
export class ConditionsFetcher {
  private readonly logger = new Logger(ConditionsFetcher.name);

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(PROVIDERS) private readonly providers: Providers,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /**
   * In a poll of the leg at `now` (its poll before at `lastPolledAt`): the
   * conditions its bands want, by the times just fetched. Never throws: the
   * poll goes on whatever happens here.
   */
  async fetchDue(record: FlightRecord, now: Date, lastPolledAt: Date | null): Promise<void> {
    if (!this.schedule.conditions.enabled) {
      // Switched off (AIRPORT_CONDITIONS_ENABLED, airport-conditions.ts): no call, nothing stored.
      return;
    }
    const airports = conditionsDue(
      { phase: record.phase, times: record.times, now, lastPolledAt },
      this.schedule,
    );
    await this.fetchFor(record, airports);
  }

  /** Fetches and stores the conditions at these airports of the leg. */
  private async fetchFor(record: FlightRecord, airports: readonly Airport[]): Promise<void> {
    const icaos = airports.map((airport) =>
      airport === 'origin' ? record.originIcao : record.destinationIcao,
    );
    for (const icao of new Set(icaos)) {
      try {
        await this.fetch(record, icao);
      } catch (error) {
        // Conditions are a nicety: a refusal or a failure leaves the poll as it was.
        if (isProviderRefusal(error)) {
          this.logger.debug(`Conditions at ${icao} not fetched: ${String(error)}`);
        } else {
          this.logger.warn(`Conditions at ${icao} failed: ${String(error)}`);
        }
      }
    }
  }

  private async fetch(record: FlightRecord, icao: string): Promise<void> {
    const { dataSource } = record;
    const db = sourced(this.database.db, dataSource);
    const [known] = await db
      .select({ fetchedAt: airportConditions.fetchedAt })
      .from(airportConditions)
      .where(eq(airportConditions.icao, icao));
    const now = this.clock.at(dataSource);
    const reuse = minutes(this.schedule.conditions.reuseWithin);
    if (known !== undefined && now.getTime() - known.fetchedAt.getTime() < reuse) {
      return;
    }
    const fetched = await this.providers
      .for(dataSource)
      .conditions(icao, { purpose: 'conditions', legId: record.legId });
    if (fetched === null) {
      return;
    }
    const values = { ...fetched, fetchedAt: now };
    await db
      .insert(airportConditions)
      .values({ icao, ...values })
      .onConflictDoUpdate({
        target: [airportConditions.dataSource, airportConditions.icao],
        set: values,
      });
  }
}
