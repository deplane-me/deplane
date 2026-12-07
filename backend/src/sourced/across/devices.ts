import { and, asc, count, eq, inArray, isNotNull, lt, min, ne } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import { devices, pushOutbox } from '../../push/push.table.js';

// The phones and the outbox, where a row's data source isn't known yet or
// doesn't matter: a device is one phone, whichever data source it's
// registered in now, and the outbox's worker and its sweep are the server's.

type Reader = Pick<Db, 'select'>;
type Writer = Pick<Db, 'update' | 'delete'>;
type DeviceRow = typeof devices.$inferSelect;

/** A device is one phone: found by its id in whichever data source it's registered in now. */
export async function deviceById(db: Reader, id: string): Promise<DeviceRow | undefined> {
  const [row] = await db.select().from(devices).where(eq(devices.id, id));
  return row;
}

/**
 * A removed user's devices (users/people.service.ts), in whichever data
 * source each is in now: the devices their keys registered, taken off with
 * their Live Activities. How many.
 */
export async function removeDevicesOfKeys(
  db: Pick<Db, 'delete'>,
  keyIds: readonly string[],
): Promise<number> {
  if (keyIds.length === 0) {
    return 0;
  }
  const removed = await db
    .delete(devices)
    .where(inArray(devices.apiKeyId, [...keyIds]))
    .returning({ id: devices.id });
  return removed.length;
}

/** How many devices each user's keys registered, in every data source (the owner's People page). */
export async function deviceCountsOfKeys(
  db: Reader,
  keyIds: readonly string[],
): Promise<Map<string, number>> {
  if (keyIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ keyId: devices.apiKeyId, n: count() })
    .from(devices)
    .where(inArray(devices.apiKeyId, [...keyIds]))
    .groupBy(devices.apiKeyId);
  return new Map(rows.flatMap((row) => (row.keyId === null ? [] : [[row.keyId, row.n]])));
}

/**
 * Whether a key registered any device but `deviceId`, in any data source: a
 * phone paired again retires its old key only when that key has no other
 * device (push/input.ts, retiredBy). A device is one phone, wherever it is.
 */
export async function keyHasOtherDevices(
  db: Reader,
  keyId: string,
  deviceId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: devices.id })
    .from(devices)
    .where(and(eq(devices.apiKeyId, keyId), ne(devices.id, deviceId)))
    .limit(1);
  return rows.length > 0;
}

/** sendTestNotifications tests every phone this server would alert, in every data source: oldest first. */
export function notifiableDevices(db: Reader): Promise<DeviceRow[]> {
  return db
    .select()
    .from(devices)
    .where(
      and(eq(devices.notifications, true), eq(devices.notify, true), isNotNull(devices.apnsToken)),
    )
    .orderBy(asc(devices.createdAt), asc(devices.id));
}

/** A token APNs said is gone is the phone's, whichever data source it's in now: cleared if it's still the device's. */
export async function clearDeviceToken(
  db: Writer,
  device: { id: string; kind: 'device' | 'start'; token: string },
  at: Date,
): Promise<void> {
  await (device.kind === 'device'
    ? db
        .update(devices)
        .set({ apnsToken: null, updatedAt: at })
        .where(and(eq(devices.id, device.id), eq(devices.apnsToken, device.token)))
    : db
        .update(devices)
        .set({ startToken: null, updatedAt: at })
        .where(and(eq(devices.id, device.id), eq(devices.startToken, device.token))));
}

/** A push job carries only its outbox row's id: the row says which data source it's in. */
export async function outboxSourceOf(db: Reader, id: number): Promise<string | undefined> {
  const [row] = await db
    .select({ dataSource: pushOutbox.dataSource })
    .from(pushOutbox)
    .where(eq(pushOutbox.id, id));
  return row?.dataSource;
}

/** The minute's tidy, in every data source: done outbox rows created before `before` go. */
export async function sweepOutbox(db: Writer, before: Date): Promise<void> {
  await db
    .delete(pushOutbox)
    .where(and(ne(pushOutbox.status, 'pending'), lt(pushOutbox.createdAt, before)));
}

/** The outbox's gauges are the server's: what waits in each data source, and since when. */
export function pendingBySource(db: Reader) {
  return db
    .select({
      dataSource: pushOutbox.dataSource,
      pending: count(),
      oldest: min(pushOutbox.createdAt),
    })
    .from(pushOutbox)
    .where(eq(pushOutbox.status, 'pending'))
    .groupBy(pushOutbox.dataSource);
}
