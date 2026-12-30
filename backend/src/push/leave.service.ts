import { Injectable, Logger } from '@nestjs/common';

import { type About, PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { type LeavePlan, leavePlanOf, leavePlans } from '../sourced/gate.js';
import { LeaveReach } from './leave-reach.service.js';
import {
  LEAVE_LATEST_MS,
  leaveAlert,
  leaveCollapseId,
  leaveDue,
  type LeaveWindow,
  leaveWindowOf,
} from './leave.js';
import { type DeviceRow, devicesIn, enqueue, type Push, savedNotGone, type Tx } from './outbox.js';
import { type PushView, viewOf } from './view.js';

/**
 * For the audit: how late the alert went, and how much earlier than the
 * schedule's the estimate puts the time to leave (0 normally), which is how
 * much later than 15 minutes it may go.
 */
const timingOf = ({ leaveAt, until }: LeaveWindow, now: Date) => ({
  minutesLate: Math.floor((now.getTime() - leaveAt.getTime()) / 60_000),
  minutesEarlier: Math.floor((until.getTime() - LEAVE_LATEST_MS - leaveAt.getTime()) / 60_000),
});

/**
 * "Leave now for JFK": an alert for each saved flight with a plan
 * (setLeaveBy) when it's time to leave (leave.ts), on each of its saver's
 * devices it can reach (leave-reach.service.ts), once per flight per device,
 * ever: its outbox row is the record that it went (leave-outbox.ts), so a
 * plan changed after it went doesn't send another. It runs every minute (the
 * `leave-alerts` cron job, jobs/worker.service.ts). Reads only stored state:
 * it never asks a provider.
 */
@Injectable()
export class LeaveAlerts {
  private readonly logger = new Logger('Pushes');

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly reach: LeaveReach,
    private readonly audit: PushAudit,
  ) {}

  /** Sends what's due, in one data source or all. Returns how many were written. */
  async alertDue(only: { dataSource?: DataSource } = {}): Promise<number> {
    if (!this.reach.configured) {
      return 0;
    }
    const saved = await savedNotGone(this.database.db, only.dataSource);
    let written = 0;
    for (const { flight_state: state, saved_flights: saver } of saved) {
      const plan = leavePlanOf(saver);
      const window = plan === undefined ? null : leaveWindowOf(state, plan);
      if (leaveDue(state.phase, window, this.clock.at(state.dataSource))) {
        written += await this.alert(state.dataSource, state.legId, saver.userId);
      }
    }
    return written;
  }

  /** One flight's alert on its saver's devices, if it's still due. */
  private alert(dataSource: DataSource, legId: string, userId: string): Promise<number> {
    const now = this.clock.at(dataSource);
    return this.audit.within(dataSource, legId, () =>
      this.database.db.transaction(async (tx) => {
        const view = await viewOf(tx, dataSource, legId, userId);
        const plan = (await leavePlans(tx, dataSource, userId, [legId])).get(legId);
        if (view === undefined || plan === undefined) {
          return 0;
        }
        const window = leaveWindowOf(view.times, plan);
        if (!leaveDue(view.phase, window, now)) {
          return 0;
        }
        const about = { dataSource, legId, flightId: view.flightId, cause: null };
        const devices = (await devicesIn(tx, dataSource)).filter(
          (device) => device.userId === userId,
        );
        if (devices.length === 0) {
          await this.audit.skipped(tx, about, 'leave', 'the traveller has no device here', true);
        }
        let written = 0;
        for (const device of devices) {
          written += await this.alertOn(tx, { about, view, plan, window, device, now });
        }
        return written;
      }),
    );
  }

  /** The alert to one device, with its audit trail, unless it can't take it or had it: 1 if written. */
  private async alertOn(
    tx: Tx,
    to: {
      about: About;
      view: PushView;
      plan: LeavePlan;
      window: LeaveWindow;
      device: DeviceRow;
      now: Date;
    },
  ): Promise<number> {
    const { about, view, plan, window, device, now } = to;
    if (await this.reach.had(tx, about.dataSource, device.id, about.legId)) {
      return 0;
    }
    const reason = this.reach.notFor(device);
    if (reason !== undefined) {
      await this.audit.skipped(tx, { ...about, deviceId: device.id }, 'leave', reason, true);
      return 0;
    }
    const payload = leaveAlert(view, plan, now);
    const push: Push = {
      dataSource: about.dataSource,
      device,
      legId: about.legId,
      kind: 'leave',
      tokenKind: 'device',
      token: device.apnsToken ?? '',
      pushType: 'alert',
      topic: this.reach.topicFor(device),
      priority: 10,
      collapseId: leaveCollapseId(view.flightId),
      payload,
    };
    const [outboxId] = await enqueue(tx, [push], now, this.clock.realAt(about.dataSource, now));
    // The trail is the owner's to read, and how long someone's drive takes is
    // only theirs: it keeps the title, never the words with the travel time.
    const { title } = payload.aps.alert;
    const kept = { ...payload, aps: { ...payload.aps, alert: { title, body: '' } } };
    const queued = { ...push, payload: kept };
    await this.audit.queued(tx, { ...about, deviceId: device.id }, queued, outboxId ?? null, {
      summary: `Leave alert to ${push.token.slice(0, 8)}: “${title}”`,
      reason: 'it’s time to leave for the airport',
      ...timingOf(window, now),
    });
    this.logger.log(`Leave alert for ${view.flightId} to ${push.token.slice(0, 8)}…`);
    return 1;
  }
}
