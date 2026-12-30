import { and, eq } from 'drizzle-orm';

import type { DataSource } from '../data-source.js';
import { devices, deviceUser, type Executor, pushOutbox, sourced } from '../sourced/gate.js';
import type { DeviceRow } from './outbox.js';

// The leave alerts' record (leave.service.ts): its outbox row. Done rows are
// kept a week (sender.service.ts, sweep), long after the flight has left.

/** What became of the leg's leave alert to a device (its outbox row's status), or undefined when none was ever written. */
export async function leaveStatus(
  db: Executor,
  dataSource: DataSource,
  deviceId: string,
  legId: string,
): Promise<string | undefined> {
  const [row] = await sourced(db, dataSource)
    .select({ status: pushOutbox.status })
    .from(pushOutbox)
    .where(
      and(
        eq(pushOutbox.deviceId, deviceId),
        eq(pushOutbox.legId, legId),
        eq(pushOutbox.kind, 'leave'),
      ),
    )
    .limit(1);
  return row?.status;
}

/** The user's own device in the data source; undefined for one that isn't there, or is another user's. */
export async function ownDevice(
  db: Executor,
  dataSource: DataSource,
  userId: string,
  deviceId: string,
): Promise<DeviceRow | undefined> {
  const [row] = await sourced(db, dataSource)
    .select({ device: devices, userId: deviceUser })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return row?.userId === userId ? row.device : undefined;
}
