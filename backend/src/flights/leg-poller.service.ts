import { Injectable, Logger } from '@nestjs/common';

import { type Due, PollAudit } from '../audit/poll-audit.service.js';
import { Clock } from '../clock.js';
import { FlightsError } from '../errors.js';
import { ConditionsFetcher } from './conditions.service.js';
import { FlightFollowUps } from './follow-ups.service.js';
import { InboundService } from './inbound.service.js';
import { RefreshService } from './refresh.service.js';
import { type FlightRecord, FlightStore, type DataSource } from './store.js';
import { TrackingService } from './tracking.service.js';

const MINUTE = 60_000;

/** How long to wait after a poll the provider refused, by why. */
const BACKOFF_MS: Record<string, number> = {
  BUDGET_EXHAUSTED: 360 * MINUTE,
  RATE_LIMITED: 2 * MINUTE,
  PROVIDER_UNAVAILABLE: 10 * MINUTE,
};

// The soonest a poll refused by the hourly or daily cap is tried again,
// however soon the cap says it has room: no hot loop on a cap that's full.
const MIN_RETRY_MS = 5 * MINUTE;

/** How long to put a leg off after a refusal or an error; undefined for an unexpected one. */
function backoffFor(error: unknown): number | undefined {
  if (!(error instanceof FlightsError)) {
    return undefined;
  }
  // The hourly and daily caps say when they'll have room; the month's doesn't (6 hours).
  if (error.retryInMs !== undefined) {
    return Math.max(MIN_RETRY_MS, error.retryInMs);
  }
  return BACKOFF_MS[error.code];
}

/**
 * One poll of one saved leg, in its own data source with that data source's provider:
 * ask, record, follow its inbound plane, fetch its airports' conditions where
 * the schedule says, decide once whether to look up its usual terminals and
 * queue its airports' layouts if due (follow-ups.service.ts), plan the next poll; after a refusal
 * or an error, put it off. The leg's poll job (poller.service.ts) says when. Every
 * poll is in the audit trail under one correlation id (PollAudit):
 * poll.started, its calls, ingests and pushes, poll.planned, poll.finished.
 */
@Injectable()
export class LegPoller {
  private readonly logger = new Logger('PollerService');

  constructor(
    private readonly clock: Clock,
    private readonly store: FlightStore,
    private readonly refresher: RefreshService,
    private readonly inbound: InboundService,
    private readonly tracker: TrackingService,
    private readonly audit: PollAudit,
    private readonly conditions: ConditionsFetcher,
    private readonly followUps: FlightFollowUps,
  ) {}

  async poll(dataSource: DataSource, legId: string, due: Due): Promise<void> {
    const record = await this.store.record(dataSource, legId);
    if (record === undefined) {
      await this.audit.skipped(dataSource, legId, due);
      return;
    }
    const leg = { dataSource, legId, flightId: record.id };
    await this.audit.poll(leg, async () => {
      const now = this.clock.at(dataSource);
      await this.audit.started(leg, due, now, {
        phase: record.phase,
        lastObservedAt: record.observedAt,
        externalId: record.externalId,
      });
      const result = await this.ask(record, now);
      await this.audit.finished(leg, result);
    });
  }

  private async ask(record: FlightRecord, now: Date) {
    const { dataSource } = record;
    const legId = record.legId ?? '';
    try {
      const lastPolledAt = await this.tracker.lastPolledAt(dataSource, legId);
      const found = await this.refresher.refresh(record, 'track', 'poll');
      const fresh = (await this.store.record(dataSource, legId)) ?? record;
      await this.inbound.follow(fresh, now);
      await this.conditions.fetchDue(fresh, now, lastPolledAt);
      // Once per leg, whether to look up its usual terminals; its airports' layouts, if due.
      await this.followUps.after(fresh, now);
      await this.tracker.plan(dataSource, legId, now);
      return { found };
    } catch (error) {
      const code = error instanceof FlightsError ? error.code : undefined;
      const backoff = backoffFor(error);
      if (backoff === undefined) {
        this.logger.error(error);
      }
      const backoffMs = backoff ?? 15 * MINUTE;
      await this.tracker.putOff(
        dataSource,
        legId,
        backoffMs,
        `retrying after ${code ?? 'an error'}`,
      );
      return { error, backoffMs };
    }
  }
}
