import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { DeliveryAudit } from '../audit/delivery-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { PlacementService } from '../flights/placement.service.js';
import {
  clearDeviceToken,
  deviceById,
  devices,
  type Executor,
  liveActivities,
  notifiableDevices,
  pushOutbox,
  sourced,
} from '../sourced/gate.js';
import {
  type Claim,
  claim,
  deviceIdOf,
  keptInSandbox,
  keptUnlessGiven,
  mayTouch,
  nameOf,
  ownerAfter,
  ownerOf,
  tokenOf,
} from './input.js';
import { LiveActivityStarter } from './starter.service.js';

export type DeviceRow = typeof devices.$inferSelect;
type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

export interface DeviceRegistration {
  deviceId: string;
  name: string | null;
  environment: 'development' | 'production';
  apnsToken: string | null;
  startToken: string | null;
  notifications: boolean;
  liveActivities: boolean;
  /** Whether this server sends the device anything; null keeps what it was (true for a new device). */
  notify: boolean | null;
  /** The app its tokens are for (input.ts, topicOf); null or left out keeps what it was (APNS_TOPIC for a new device). */
  topic?: string | null;
}

/** Where a device is: its id, and the data source it's registered in. */
type Placed = Pick<DeviceRow, 'id' | 'dataSource'>;

/** Cancels what's waiting to go to a device this server stops notifying, in its data source; their outbox ids. */
async function silence(tx: Tx, device: Placed): Promise<number[]> {
  const rows = await sourced(tx, device.dataSource)
    .update(pushOutbox)
    .set({ status: 'cancelled', lastError: 'the device was silenced (notify off)' })
    .where(and(eq(pushOutbox.deviceId, device.id), eq(pushOutbox.status, 'pending')))
    .returning({ id: pushOutbox.id });
  return rows.map((each) => each.id);
}

/** A device registered in another data source: its activities in the one it left dropped, what's waiting there cancelled. */
async function moved(tx: Tx, device: Placed): Promise<{ id: number }[]> {
  const left = sourced(tx, device.dataSource);
  await left.delete(liveActivities).where(eq(liveActivities.deviceId, device.id));
  return left
    .update(pushOutbox)
    .set({ status: 'cancelled', lastError: 'the device moved data source' })
    .where(and(eq(pushOutbox.deviceId, device.id), eq(pushOutbox.status, 'pending')))
    .returning({ id: pushOutbox.id });
}

/**
 * The phones, as the app registers them (push.resolver.ts), each in the
 * request's data source. A device is in one data source: registering it in another
 * moves it, and what it had in the old one stays behind.
 *
 * Each belongs to the API key that registered it (`caller`, the request's
 * key id; null with no key): another user's key's writes are refused with
 * FORBIDDEN, and a write claims a device with no owner (input.ts, ownerAfter).
 * The same user's other key takes it over (the phone paired again), and
 * retires the old key when it was this phone's earlier pairing (input.ts,
 * retiredBy).
 * On a Preview Server a device in a sandbox is that sandbox's alone
 * (input.ts, keptInSandbox): registering, moving or silencing it from
 * anywhere else is FORBIDDEN, and removing it only works in its sandbox.
 */
@Injectable()
export class DevicesService {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly placement: PlacementService,
    private readonly starter: LiveActivityStarter,
    private readonly audit: DeliveryAudit,
  ) {}

  /** The device, if it's registered in this data source. */
  async device(dataSource: DataSource, deviceId: string): Promise<DeviceRow | null> {
    const [row] = await sourced(this.database.db, dataSource)
      .select()
      .from(devices)
      .where(eq(devices.id, deviceIdOf(deviceId)));
    return row ?? null;
  }

  /** A takeover in the trail, once its write is in. */
  private async audited(row: DeviceRow, took: Claim): Promise<void> {
    if (took.takeover !== null) {
      const { from, to, retired } = took.takeover;
      await this.audit.takenOver(row, from, to, retired);
    }
  }

  /** Whether `caller` may see or test the device: not another user's working key's (input.ts, mayTouch). */
  async visibleTo(row: DeviceRow, caller: string | null): Promise<boolean> {
    return mayTouch(await ownerOf(this.database.db, row, caller), caller);
  }

  /**
   * The phones this server would send an alert to now, in every data source:
   * notifications on, a notification token, and this server not silenced
   * (notify). Oldest first. What sendTestNotifications tests.
   */
  notifiable(): Promise<DeviceRow[]> {
    return notifiableDevices(this.database.db);
  }

  /**
   * Upserts the device by its id, in this data source, as `caller`'s;
   * flights already in the start window start now. FORBIDDEN for another
   * key's device.
   */
  async register(
    dataSource: DataSource,
    input: DeviceRegistration,
    caller: string | null,
  ): Promise<DeviceRow> {
    const id = deviceIdOf(input.deviceId);
    const now = this.clock.now();
    const fields = {
      name: nameOf(input.name),
      environment: input.environment,
      apnsToken: tokenOf(input.apnsToken, 'APNs token'),
      startToken: tokenOf(input.startToken, 'start token'),
      notifications: input.notifications,
      liveActivities: input.liveActivities,
      ...keptUnlessGiven(input),
      updatedAt: now,
    };
    const { row, before, cancelled, took } = await this.database.db.transaction(async (tx) => {
      // By its id, in whichever data source it's in: registering here moves it here.
      const had = await deviceById(tx, id);
      keptInSandbox(had, dataSource);
      const claimed = await claim(tx, had, caller);
      const owned = { ...fields, apiKeyId: claimed.apiKeyId };
      let dropped = had !== undefined && had.dataSource !== dataSource ? await moved(tx, had) : [];
      if (input.notify === false && (had === undefined || had.notify)) {
        const silenced = await silence(tx, { id, dataSource });
        dropped = [...dropped, ...silenced.map((each) => ({ id: each }))];
      }
      const [written] = await sourced(tx, dataSource)
        .insert(devices)
        .values({ id, ...owned, createdAt: now })
        .onConflictDoUpdate({ target: devices.id, set: { ...owned, dataSource } })
        .returning();
      return {
        row: written,
        before: had,
        cancelled: dropped.map((each) => each.id),
        took: claimed,
      };
    });
    if (row === undefined) {
      throw new Error('The device was not written');
    }
    await this.audited(row, took);
    await this.audit.registered(row, before, cancelled);
    if (row.notify && row.liveActivities && row.startToken !== null) {
      await this.starter.startDue({ dataSource });
    }
    return row;
  }

  /**
   * Turns the device's `notify` on or off, in whatever data source it's in (the
   * app silences a server it's leaving without knowing which data source it was
   * in there). Off cancels what's waiting to go to it; on starts what's
   * due. Null if no device has that id; FORBIDDEN if it's another key's, or
   * in a sandbox the request (in `dataSource`) isn't.
   */
  async setNotify(
    dataSource: DataSource,
    deviceId: string,
    notify: boolean,
    caller: string | null,
  ): Promise<DeviceRow | null> {
    const id = deviceIdOf(deviceId);
    const now = this.clock.now();
    const changed = await this.database.db.transaction(async (tx) => {
      const had = await deviceById(tx, id);
      if (had === undefined) {
        return { row: had, cancelled: undefined, took: undefined };
      }
      keptInSandbox(had, dataSource);
      const took = await claim(tx, had, caller);
      const { apiKeyId } = took;
      if (had.notify === notify) {
        return { row: await this.claimed(tx, had, apiKeyId), cancelled: undefined, took };
      }
      const cancelled = notify ? [] : await silence(tx, had);
      const [written] = await sourced(tx, had.dataSource)
        .update(devices)
        .set({ notify, apiKeyId, updatedAt: now })
        .where(eq(devices.id, id))
        .returning();
      return { row: written, cancelled, took };
    });
    const { row, cancelled, took } = changed;
    if (row === undefined || took === undefined) {
      return null;
    }
    await this.audited(row, took);
    if (cancelled !== undefined) {
      await this.audit.notify(row, cancelled);
      if (notify && row.liveActivities && row.startToken !== null) {
        await this.starter.startDue({ dataSource: row.dataSource });
      }
    }
    return row;
  }

  /** The device with `apiKeyId` as its owner, written if that's a change (a claim). */
  private async claimed(db: Executor, row: DeviceRow, apiKeyId: string | null): Promise<DeviceRow> {
    if (row.apiKeyId === apiKeyId) {
      return row;
    }
    const [written] = await sourced(db, row.dataSource)
      .update(devices)
      .set({ apiKeyId })
      .where(eq(devices.id, row.id))
      .returning();
    return written ?? row;
  }

  /** Whether it was registered in this data source (and is gone now); FORBIDDEN if it's another key's, or in another sandbox. */
  async remove(dataSource: DataSource, deviceId: string, caller: string | null): Promise<boolean> {
    const id = deviceIdOf(deviceId);
    const removed = await this.database.db.transaction(async (tx) => {
      const db = sourced(tx, dataSource);
      const [had] = await db.select().from(devices).where(eq(devices.id, id));
      if (had === undefined) {
        // Not here: FORBIDDEN if it's in a sandbox (a Preview Server's), else nothing to remove.
        keptInSandbox(await deviceById(tx, id), dataSource);
        return [];
      }
      ownerAfter(await ownerOf(tx, had, caller), caller);
      return db.delete(devices).where(eq(devices.id, id)).returning({ id: devices.id });
    });
    for (const each of removed) {
      await this.audit.removed(dataSource, each.id);
    }
    return removed.length > 0;
  }

  /**
   * The device and the stored leg a flight id names, both in this data
   * source; null if either isn't. For a write about the device by `caller`:
   * FORBIDDEN if it's another key's, and it claims one with no owner.
   */
  async pair(
    dataSource: DataSource,
    deviceId: string,
    flightId: string,
    caller: string | null,
  ): Promise<{ device: DeviceRow; legId: string } | null> {
    const found = await this.device(dataSource, deviceId);
    if (found === null) {
      return null;
    }
    const { device, took } = await this.database.db.transaction(async (tx) => {
      const claimed = await claim(tx, found, caller);
      return { device: await this.claimed(tx, found, claimed.apiKeyId), took: claimed };
    });
    await this.audited(device, took);
    const legId = await this.placement.legForId(dataSource, flightId);
    return legId === undefined ? null : { device, legId };
  }

  /** A notification token APNs said is gone, cleared if it's still the device's. */
  async dropAlertToken(device: DeviceRow, token: string): Promise<void> {
    await clearDeviceToken(
      this.database.db,
      { id: device.id, kind: 'device', token },
      this.clock.now(),
    );
  }
}
