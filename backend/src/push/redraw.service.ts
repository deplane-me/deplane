import { Injectable } from '@nestjs/common';

import { PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { activitiesOf, contentStateOf, realMoments } from './activities-of.js';
import { ApnsService } from './apns.service.js';
import { lastQueuedTo, redrawDue } from './in-the-air.js';
import { deviceOf, legsToRedraw, NOT_GONE, type Tx } from './outbox.js';
import { PushPlanner } from './planner.service.js';

/**
 * Live Activities redrawn while their flights are on their way
 * (in-the-air.ts), and before they leave as their cards change by themselves
 * (card-moments.ts: boarding, the doors, a new gate no longer news). Every minute (the `redraw-activities` cron job,
 * jobs/worker.service.ts), each open activity with a token, on a notified
 * device, whose flight is off the gate or in the air and not down, and that's
 * had nothing queued to it for 10 minutes, or whose card has changed since the
 * last, gets its state again at priority 5
 * (the planner's sync, as after a poll: a `redraw`), which iOS doesn't count
 * against the activity's budget. It reads only stored state: no provider
 * call, so a redraw costs nothing. Activities not due are passed over
 * without a word: this runs every minute.
 */
@Injectable()
export class LiveActivityRedrawer {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly planner: PushPlanner,
    private readonly audit: PushAudit,
  ) {}

  /** Redraws what's due, in every data source. Returns how many were written. */
  async redrawDue(): Promise<number> {
    if (!this.apns.configured) {
      return 0;
    }
    let written = 0;
    for (const { dataSource, legId } of await legsToRedraw(this.database.db, NOT_GONE)) {
      written += await this.audit.within(dataSource, legId, () =>
        this.database.db.transaction((tx) => this.redrawLeg(tx, dataSource, legId)),
      );
    }
    return written;
  }

  /** One leg's activities due a redraw, in its data source: how many were. */
  private async redrawLeg(tx: Tx, dataSource: DataSource, legId: string): Promise<number> {
    const toReal = (at: Date) => this.clock.realAt(dataSource, at);
    let written = 0;
    for (const [activity, mine] of await activitiesOf(tx, dataSource, legId)) {
      const { view } = mine;
      if (view === undefined || !mine.saved || activity.token === null) {
        continue;
      }
      const last = await lastQueuedTo(tx, activity);
      const moments = realMoments(view, contentStateOf(view), toReal);
      if (!redrawDue(view, last === null ? null : toReal(last), this.clock.now(), moments)) {
        continue;
      }
      if ((await deviceOf(tx, activity.deviceId))?.notify === false) {
        continue;
      }
      const { nextPollAt } = view;
      await this.planner.sync(tx, activity, { ...mine, polled: 'redraw', nextPollAt, cause: null });
      written += 1;
    }
    return written;
  }
}
