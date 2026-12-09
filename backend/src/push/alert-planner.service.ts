import { Injectable } from '@nestjs/common';

import { type About, PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import type { Change } from '../flights/changes.js';
import { alertOf, followerAlert, newsOf } from './alerts.js';
import { ApnsService } from './apns.service.js';
import {
  type DeviceRow,
  enqueue,
  NOT_THEIRS,
  type Push,
  recipientsOf,
  SILENCED,
  type Tx,
} from './outbox.js';
import { RefreshPlanner } from './refresh-planner.service.js';
import type { PushView } from './view.js';

/** Why a device doesn't get an alert, or undefined when it does. */
function notFor(device: DeviceRow): string | undefined {
  if (!device.notify) {
    return SILENCED;
  }
  if (!device.notifications) {
    return 'notifications are off on this device';
  }
  return device.apnsToken === null ? 'this device has no notification token' : undefined;
}

/**
 * The alert an ingest's changes make (alerts.ts: one if any of them is
 * news), written to the outbox for every device in the data source that takes
 * them, in the ingest's transaction (planner.service.ts calls it); then,
 * if anything changed, news or not, the silent refresh that keeps the app's
 * saved copy current (refresh-planner.service.ts). Every decision, to send
 * or not and to whom, is in the audit trail with why.
 */
@Injectable()
export class AlertPlanner {
  constructor(
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly audit: PushAudit,
    private readonly refreshes: RefreshPlanner,
  ) {}

  async plan(tx: Tx, about: About, view: PushView, changes: readonly Change[]): Promise<void> {
    await this.alert(tx, about, view, changes);
    if (changes.length > 0) {
      await this.refreshes.plan(tx, about, view.flightId, changes);
    }
  }

  private async alert(tx: Tx, about: About, view: PushView, changes: readonly Change[]) {
    const alert = alertOf(view, changes);
    if (alert === undefined) {
      if (changes.length > 0) {
        const fields = changes.map((change) => change.field).join(', ');
        await this.audit.skipped(tx, about, 'alert', `nothing is news: ${fields}`);
      }
      return;
    }
    const { to: devices, not } = await recipientsOf(tx, about.dataSource, about.legId);
    if (devices.length === 0 && not.length === 0) {
      await this.audit.skipped(tx, about, 'alert', 'no device is registered in this data source');
    }
    for (const device of not) {
      await this.audit.skipped(tx, { ...about, deviceId: device.id }, 'alert', NOT_THEIRS);
    }
    for (const device of devices) {
      const reason = notFor(device);
      if (reason !== undefined) {
        await this.audit.skipped(tx, { ...about, deviceId: device.id }, 'alert', reason);
      }
    }
    const pushes: Push[] = devices
      .filter((device) => notFor(device) === undefined)
      .map((device) => ({
        dataSource: about.dataSource,
        device,
        legId: about.legId,
        kind: 'alert',
        tokenKind: 'device',
        token: device.apnsToken ?? '',
        pushType: 'alert',
        topic: this.apns.topicFor(device),
        priority: 10,
        collapseId: view.flightId,
        // A follower's says whose flight it is.
        payload: device.sharedBy === null ? alert : followerAlert(alert, device.sharedBy),
      }));
    const now = this.clock.at(about.dataSource);
    const ids = await enqueue(tx, pushes, now, this.clock.realAt(about.dataSource, now));
    const news = newsOf(changes, view.times);
    const { title, body } = alert.aps.alert;
    for (const [index, push] of pushes.entries()) {
      await this.audit.queued(tx, about, push, ids[index] ?? null, {
        news,
        summary: `Alert to ${push.token.slice(0, 8)}: “${title}: ${body}”`,
      });
    }
  }
}
