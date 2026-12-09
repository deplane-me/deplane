import { Injectable } from '@nestjs/common';

import { type About, PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import type { Change } from '../flights/changes.js';
import { ApnsService } from './apns.service.js';
import {
  type DeviceRow,
  enqueue,
  NOT_THEIRS,
  type Push,
  recipientsOf,
  refreshesOf,
  SILENCED,
  type Tx,
} from './outbox.js';
import { REFRESH_EVERY_MS, refreshDue, refreshPayload } from './refresh.js';

/** Why a device doesn't get a refresh, or undefined when it does. */
function notFor(device: DeviceRow): string | undefined {
  if (!device.notify) {
    return SILENCED;
  }
  return device.apnsToken === null ? 'this device has no notification token' : undefined;
}

/**
 * The silent refresh an ingest's changes make (refresh.ts), written to the
 * outbox for every device in the data source this server notifies that has a
 * token, in the ingest's transaction (planner.service.ts calls it when a
 * saved flight's ingest records any change, news or not). Coalesced: a
 * device with a refresh still unsent gets no second one, and one sent less
 * than 10 minutes ago holds the next until then. Every decision is in the
 * audit trail with why.
 */
@Injectable()
export class RefreshPlanner {
  constructor(
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly audit: PushAudit,
  ) {}

  /** The devices of the users who saved the flight; the rest, and none at all, recorded as skipped. */
  private async recipients(tx: Tx, about: About): Promise<DeviceRow[]> {
    const { to, not } = await recipientsOf(tx, about.dataSource, about.legId);
    if (to.length === 0 && not.length === 0) {
      await this.audit.skipped(tx, about, 'refresh', 'no device is registered in this data source');
    }
    for (const device of not) {
      await this.audit.skipped(tx, { ...about, deviceId: device.id }, 'refresh', NOT_THEIRS);
    }
    return to;
  }

  async plan(tx: Tx, about: About, flightId: string, changes: readonly Change[]): Promise<void> {
    const devices = await this.recipients(tx, about);
    const now = this.clock.at(about.dataSource);
    const changed = changes.map((change) => change.field);
    for (const device of devices) {
      const to = { ...about, deviceId: device.id };
      const reason = notFor(device);
      if (reason !== undefined) {
        await this.audit.skipped(tx, to, 'refresh', reason);
        continue;
      }
      const { waiting, lastSentAt } = await refreshesOf(tx, device);
      if (waiting !== undefined) {
        const already = `a refresh is already waiting for this device (outbox row ${String(waiting)})`;
        await this.audit.skipped(tx, to, 'refresh', already);
        continue;
      }
      const push: Push = {
        dataSource: about.dataSource,
        device,
        legId: about.legId,
        kind: 'refresh',
        tokenKind: 'device',
        token: device.apnsToken ?? '',
        pushType: 'background',
        topic: this.apns.topicFor(device),
        priority: 5,
        payload: refreshPayload(flightId),
      };
      const due = refreshDue(now, lastSentAt);
      const [id] = await enqueue(tx, [push], now, this.clock.realAt(about.dataSource, due), due);
      const held = due.getTime() > now.getTime();
      await this.audit.queued(tx, about, push, id ?? null, {
        summary: `Refresh to ${push.token.slice(0, 8)}${held ? `, held until ${due.toISOString()}` : ''}: ${changed.join(', ')}`,
        reason: 'a saved flight changed',
        changed,
        dueAt: due,
        ...(held
          ? {
              held: `the last refresh went at ${lastSentAt?.toISOString() ?? ''}: one per device every ${String(REFRESH_EVERY_MS / 60_000)} minutes`,
            }
          : {}),
      });
    }
  }
}
