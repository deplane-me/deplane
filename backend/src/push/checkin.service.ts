import { Injectable, Logger } from '@nestjs/common';

import { type About, PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { ApnsService } from './apns.service.js';
import { reminded } from './checkin-outbox.js';
import { checkinAlert, inCheckinWindow, scheduledDepartureOf } from './checkin.js';
import {
  type DeviceRow,
  devicesIn,
  enqueue,
  type Push,
  savedNotGone,
  SILENCED,
  type Tx,
} from './outbox.js';
import { type PushView, viewOf } from './view.js';

/** Why a device gets no check-in reminder, or undefined when it does. */
function notFor(device: DeviceRow): string | undefined {
  if (!device.notify) {
    return SILENCED;
  }
  if (!device.notifications) {
    return 'notifications are off on this device';
  }
  return device.apnsToken === null ? 'this device has no notification token' : undefined;
}

/** Minutes from `now` to the flight's scheduled departure, as the audit trail keeps it. */
function minutesTo(view: PushView, now: Date): number | null {
  const scheduled = scheduledDepartureOf(view.times);
  return scheduled === null ? null : Math.round((scheduled.getTime() - now.getTime()) / 60_000);
}

/**
 * Check-in reminders: an alert for each saved flight when it's booked to
 * leave within 24 hours 5 minutes (checkin.ts, inCheckinWindow: 5 minutes before check-in opens), on each of its saver's
 * devices that takes alerts, once per flight per device. Only the user's own
 * travel: not a flight tracked for a friend or followed. Its outbox row is the
 * record that it went (checkin-outbox.ts), so it never goes twice, however
 * often this runs. It runs every minute (the `checkin-reminders` cron job,
 * jobs/worker.service.ts). Reads only stored state: it never asks a provider.
 * Each reminder is in the audit trail, and so, once, is each device it won't
 * go to, with why.
 */
@Injectable()
export class CheckinReminder {
  private readonly logger = new Logger('Pushes');

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly audit: PushAudit,
  ) {}

  /** Sends what's due, in one data source or all. Returns how many were written. */
  async remindDue(only: { dataSource?: DataSource } = {}): Promise<number> {
    if (!this.apns.configured) {
      return 0;
    }
    const saved = await savedNotGone(this.database.db, only.dataSource);
    let written = 0;
    for (const { flight_state: state, saved_flights: saver } of saved) {
      const now = this.clock.at(state.dataSource);
      if (!saver.forFriend && inCheckinWindow({ phase: state.phase, times: state }, now)) {
        written += await this.remind(state.dataSource, state.legId, saver.userId);
      }
    }
    return written;
  }

  /** One flight's reminder on its saver's devices, if it's still due. */
  private remind(dataSource: DataSource, legId: string, userId: string): Promise<number> {
    const now = this.clock.at(dataSource);
    return this.audit.within(dataSource, legId, () =>
      this.database.db.transaction(async (tx) => {
        const view = await viewOf(tx, dataSource, legId, userId);
        if (view === undefined || !inCheckinWindow(view, now)) {
          return 0;
        }
        const about = { dataSource, legId, flightId: view.flightId, cause: null };
        const devices = (await devicesIn(tx, dataSource)).filter(
          (device) => device.userId === userId,
        );
        if (devices.length === 0) {
          await this.audit.skipped(tx, about, 'checkin', 'the traveller has no device here', true);
        }
        let written = 0;
        for (const device of devices) {
          written += await this.remindOn(tx, { about, view, device, now });
        }
        return written;
      }),
    );
  }

  /** The reminder to one device, with its audit trail, unless it can't take it or had it: 1 if written. */
  private async remindOn(
    tx: Tx,
    to: { about: About; view: PushView; device: DeviceRow; now: Date },
  ): Promise<number> {
    const { about, view, device, now } = to;
    const reason = notFor(device);
    if (reason !== undefined) {
      await this.audit.skipped(tx, { ...about, deviceId: device.id }, 'checkin', reason, true);
      return 0;
    }
    if (await reminded(tx, device, about.legId)) {
      return 0;
    }
    const alert = checkinAlert(view, now);
    const push: Push = {
      dataSource: about.dataSource,
      device,
      legId: about.legId,
      kind: 'checkin',
      tokenKind: 'device',
      token: device.apnsToken ?? '',
      pushType: 'alert',
      topic: this.apns.topicFor(device),
      priority: 10,
      payload: alert,
    };
    const [outboxId] = await enqueue(tx, [push], now, this.clock.realAt(about.dataSource, now));
    const { title, body } = alert.aps.alert;
    await this.audit.queued(tx, { ...about, deviceId: device.id }, push, outboxId ?? null, {
      summary: `Check-in reminder to ${push.token.slice(0, 8)}: “${title}: ${body}”`,
      reason: 'check-in opens a day before departure',
      minutesToDeparture: minutesTo(view, now),
    });
    this.logger.log(`Check-in reminder for ${view.flightId} to ${push.token.slice(0, 8)}…`);
    return 1;
  }
}
