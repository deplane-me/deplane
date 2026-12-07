import { Injectable } from '@nestjs/common';
import { and, eq, lte } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { schedulePushes } from '../jobs/jobs.js';
import { outboxSourceOf, pushOutbox, sourced, sweepOutbox } from '../sourced/gate.js';
import { PushSend } from './send.service.js';

const MINUTE = 60_000;
/** A claimed row is another worker's (or a restart's) to take after this. */
const LEASE_MS = 2 * MINUTE;
const KEEP_DONE_MS = 7 * 24 * 60 * MINUTE;

/**
 * Sends the outbox (push_outbox, written by planner.service.ts in the same
 * transaction as what caused each push, each row with its `send-push` job:
 * jobs/jobs.ts). The job wakes a worker (jobs/worker.service.ts); the row
 * says whether it's still to send: claimed and leased in one statement, as
 * before jobs, so a pod on older code mid-rollout and a worker never both
 * send it, and a restart mid-send only delays it. Each is sent by
 * send.service.ts, and marked sent as soon as APNs takes it.
 */
@Injectable()
export class PushSender {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly push: PushSend,
  ) {}

  get configured(): boolean {
    return this.push.configured;
  }

  /**
   * One row's job: claims it and sends it, if it's pending and due. Pending
   * but not due (a retry's time, another's lease), the job is put back to
   * then. Whether it was sent (tried).
   */
  async sendQueued(id: number): Promise<boolean> {
    if (!this.push.configured) {
      return false;
    }
    // The row's times are its data source's: due by that data source's clock.
    const dataSource = await outboxSourceOf(this.database.db, id);
    if (dataSource === undefined) {
      return false;
    }
    const db = sourced(this.database.db, dataSource);
    const now = this.clock.at(dataSource);
    const [row] = await db
      .update(pushOutbox)
      .set({ nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
      .where(
        and(
          eq(pushOutbox.id, id),
          eq(pushOutbox.status, 'pending'),
          lte(pushOutbox.nextAttemptAt, now),
        ),
      )
      .returning();
    if (row === undefined) {
      const [waiting] = await db
        .select({ at: pushOutbox.nextAttemptAt })
        .from(pushOutbox)
        .where(and(eq(pushOutbox.id, id), eq(pushOutbox.status, 'pending')));
      if (waiting !== undefined) {
        await schedulePushes(this.database.db, [id], this.clock.realAt(dataSource, waiting.at));
      }
      return false;
    }
    await this.push.send(row);
    return true;
  }

  /** Done rows are kept a week (the audit trail keeps what became of each for longer). */
  async sweep(): Promise<void> {
    const before = new Date(this.clock.now().getTime() - KEEP_DONE_MS);
    await sweepOutbox(this.database.db, before);
  }

  /** The outbox's gauges, where the worker runs. */
  observe(): void {
    this.push.observe();
  }
}
