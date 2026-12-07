import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { DeliveryAudit } from '../audit/delivery-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { liveActivities, pushOutbox, sourced } from '../sourced/gate.js';
import { DevicesService } from './devices.service.js';
import { tokenOf } from './input.js';
import { PushPlanner } from './planner.service.js';

/**
 * The Live Activities the app reports (push.resolver.ts): the update token of
 * one it, or a push-to-start, started; and one the phone ended. Each in the
 * request's data source.
 */
@Injectable()
export class ActivitiesService {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly devices: DevicesService,
    private readonly planner: PushPlanner,
    private readonly audit: DeliveryAudit,
  ) {}

  /**
   * Records an activity's update token and brings the activity to the flight
   * as stored, at once. False when the device or flight isn't known in this
   * data source; FORBIDDEN when the device is another key's than `caller`'s
   * (DevicesService.pair).
   */
  async register(
    dataSource: DataSource,
    deviceId: string,
    flightId: string,
    token: string,
    caller: string | null,
  ) {
    const update = tokenOf(token, 'activity token');
    const pair = await this.devices.pair(dataSource, deviceId, flightId, caller);
    if (pair === null || update === null) {
      return false;
    }
    const now = this.clock.at(dataSource);
    const db = sourced(this.database.db, dataSource);
    const about = { dataSource, legId: pair.legId, flightId, deviceId: pair.device.id };
    const [had] = await db
      .select()
      .from(liveActivities)
      .where(
        and(eq(liveActivities.deviceId, about.deviceId), eq(liveActivities.legId, pair.legId)),
      );
    await db
      .insert(liveActivities)
      .values({ deviceId: pair.device.id, legId: pair.legId, token: update, startedAt: now })
      .onConflictDoUpdate({
        target: [liveActivities.deviceId, liveActivities.legId],
        set: { token: update, endedAt: null, endReason: null, updatedAt: now },
      });
    const cause = await this.audit.activityRegistered(about, update, had);
    await this.database.db.transaction((tx) =>
      this.planner.syncActivity(
        tx,
        { dataSource, deviceId: about.deviceId, legId: pair.legId },
        cause,
      ),
    );
    return true;
  }

  /** The phone ended it: nothing more goes to it, and none is started again for that flight there. */
  async end(
    dataSource: DataSource,
    deviceId: string,
    flightId: string,
    caller: string | null,
  ): Promise<boolean> {
    const pair = await this.devices.pair(dataSource, deviceId, flightId, caller);
    if (pair === null) {
      return false;
    }
    const now = this.clock.at(dataSource);
    const ended = { endedAt: now, endReason: 'phone', updatedAt: now };
    await this.database.db.transaction(async (tx) => {
      const db = sourced(tx, dataSource);
      await db
        .insert(liveActivities)
        .values({ deviceId: pair.device.id, legId: pair.legId, startedAt: now, ...ended })
        .onConflictDoUpdate({
          target: [liveActivities.deviceId, liveActivities.legId],
          set: ended,
        });
      const cancelled = await db
        .update(pushOutbox)
        .set({ status: 'cancelled', lastError: 'ended on the phone' })
        .where(
          and(
            eq(pushOutbox.deviceId, pair.device.id),
            eq(pushOutbox.legId, pair.legId),
            eq(pushOutbox.tokenKind, 'activity'),
            eq(pushOutbox.status, 'pending'),
          ),
        )
        .returning({ id: pushOutbox.id });
      await this.audit.activityEnded(
        tx,
        { dataSource, legId: pair.legId, flightId, deviceId: pair.device.id },
        cancelled.map((row) => row.id),
      );
    });
    return true;
  }
}
