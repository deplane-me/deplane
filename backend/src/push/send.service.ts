import { type ApnsOutcome, pushTypeOf, shortToken } from '@deplane/apns';
import { Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';

import { DeliveryAudit } from '../audit/delivery-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { schedulePushes } from '../jobs/jobs.js';
import {
  clearDeviceToken,
  liveActivities,
  pendingBySource,
  pushOutbox,
  sourced,
} from '../sourced/gate.js';
import { ApnsService } from './apns.service.js';
import { LEAVE_LATEST_MS } from './leave.js';

type OutboxRow = typeof pushOutbox.$inferSelect;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** Tries before a push APNs keeps failing is given up: about 2 hours of backoff. */
const MAX_ATTEMPTS = 8;

/** 30 s, 1, 2, 4 … minutes after each failed try, at most an hour. */
const backoffMs = (attempts: number): number =>
  Math.min(60 * MINUTE, 30 * SECOND * 2 ** Math.max(0, attempts - 1));

/** What a try makes of the row: sent, tried again later, dropped with its token, or failed for good. */
function resultOf(outcome: ApnsOutcome, attempts: number): 'sent' | 'dropped' | 'retry' | 'failed' {
  if (outcome.ok) {
    return 'sent';
  }
  if (outcome.gone) {
    return 'dropped';
  }
  return outcome.retry && attempts < MAX_ATTEMPTS ? 'retry' : 'failed';
}

/** Whether a retry would come too late to be true: "Leave now" is given up after 15 minutes of trying. */
const tooLate = (row: OutboxRow, retryAt: Date): boolean =>
  row.kind === 'leave' && retryAt.getTime() - row.createdAt.getTime() > LEAVE_LATEST_MS;

/**
 * One outbox row to APNs (the worker, sender.service.ts, claims them): sent,
 * retried with a backoff (this code's, not Graphile's: the row's job is
 * scheduled again for the retry), dropped with its token when APNs says it's
 * gone, or failed, never retried. Each try is in the audit trail, in the correlation of the
 * decision that queued it, with APNs' status and reason and the apns-id it
 * went with.
 */
@Injectable()
export class PushSend {
  private readonly logger = new Logger('Pushes');

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly audit: DeliveryAudit,
  ) {}

  get configured(): boolean {
    return this.apns.configured;
  }

  send(row: OutboxRow): Promise<void> {
    return this.audit.sending(row, (queuedId) => this.sendIn(row, queuedId));
  }

  private async sendIn(row: OutboxRow, queuedId: number | null): Promise<void> {
    const started = performance.now();
    const outcome = await this.apns.send({
      token: row.token,
      environment: row.environment === 'production' ? 'production' : 'development',
      pushType: pushTypeOf(row.pushType),
      topic: row.topic,
      priority: row.priority,
      collapseId: row.collapseId,
      payload: row.payload,
    });
    const durationMs = Math.round(performance.now() - started);
    // The row's times are its data source's (a retry's backoff too); its job's are real.
    const now = this.clock.at(row.dataSource);
    const attempts = row.attempts + 1;
    const retryAt = new Date(now.getTime() + backoffMs(attempts));
    const tried = resultOf(outcome, attempts);
    const result = tried === 'retry' && tooLate(row, retryAt) ? 'failed' : tried;
    const nextAttemptAt = result === 'retry' ? retryAt : null;
    const set =
      result === 'sent'
        ? { status: 'sent', sentAt: now, lastError: null }
        : result === 'retry'
          ? { lastError: reasonOf(outcome), nextAttemptAt: retryAt }
          : { status: result, lastError: reasonOf(outcome) };
    await this.database.db.transaction(async (tx) => {
      await sourced(tx, row.dataSource)
        .update(pushOutbox)
        .set({ attempts, ...set })
        .where(eq(pushOutbox.id, row.id));
      // A retry is the row's job again, at its time: this one is done.
      if (result === 'retry') {
        await schedulePushes(tx, [row.id], this.clock.realAt(row.dataSource, retryAt));
      }
    });
    const { apnsId } = outcome;
    const attempt = { queuedId, apnsId, attempts, durationMs, outcome, result, nextAttemptAt };
    const attemptId = await this.audit.attempt(row, attempt);
    const what = `${row.kind} for ${shortToken(row.token)}`;
    if (result === 'dropped') {
      this.logger.warn(`Dropping a ${row.tokenKind} token, ${what}: ${reasonOf(outcome)}`);
      const others = await this.dropToken(row, now);
      await this.audit.dropped(row, attemptId, reasonOf(outcome), others);
    } else if (result === 'failed') {
      this.logger.warn(`Couldn't send the ${what}: ${reasonOf(outcome)}`);
    }
  }

  /** A token APNs says is gone: cleared wherever it's still the one held. The other rows dropped with it. */
  private async dropToken(row: OutboxRow, now: Date): Promise<number[]> {
    const db = sourced(this.database.db, row.dataSource);
    // A device's own bookkeeping is on the real clock; its activities on the data source's.
    if (row.tokenKind === 'activity') {
      // The activity is gone from the phone: nothing more goes to it.
      await db
        .update(liveActivities)
        .set({ token: null, endedAt: now, endReason: 'gone', updatedAt: now })
        .where(
          and(
            eq(liveActivities.deviceId, row.deviceId),
            eq(liveActivities.token, row.token),
            isNull(liveActivities.endedAt),
          ),
        );
    } else {
      const kind = row.tokenKind === 'device' ? 'device' : 'start';
      const device = { id: row.deviceId, kind, token: row.token } as const;
      await clearDeviceToken(this.database.db, device, this.clock.now());
    }
    // Nothing else still waiting for that token.
    const others = await db
      .update(pushOutbox)
      .set({ status: 'dropped', lastError: 'token gone' })
      .where(
        and(
          eq(pushOutbox.deviceId, row.deviceId),
          eq(pushOutbox.token, row.token),
          eq(pushOutbox.status, 'pending'),
        ),
      )
      .returning({ id: pushOutbox.id });
    return others.map((other) => other.id);
  }

  /** The outbox now, for the flights.outbox.* gauges: how many wait, and the oldest's age. */
  async outboxNow(): Promise<{ pending: number; oldestAgeS: number }> {
    // Each data source's rows are in its own time: their age is by its clock.
    const rows = await pendingBySource(this.database.db);
    const ages = rows.map(({ dataSource, oldest }) =>
      oldest === null ? 0 : this.clock.at(dataSource).getTime() - oldest.getTime(),
    );
    const pending = rows.reduce((sum, row) => sum + row.pending, 0);
    return { pending, oldestAgeS: Math.max(0, ...ages) / 1000 };
  }

  /** The gauges, once the worker runs. */
  observe(): void {
    this.audit.observe(() => this.outboxNow());
  }
}

const reasonOf = (outcome: ApnsOutcome): string => (outcome.ok ? '' : outcome.reason);
