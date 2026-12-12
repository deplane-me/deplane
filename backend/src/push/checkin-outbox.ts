import { and, eq } from 'drizzle-orm';

import { pushOutbox, sourced } from '../sourced/gate.js';
import type { DeviceRow, Tx } from './outbox.js';

// The check-in reminders' record (checkin.service.ts): its outbox row. Done
// rows are kept a week (sender.service.ts, sweep), and a flight's window
// closes days before its row goes.

/** Whether a device was ever sent the leg's check-in reminder. */
export async function reminded(tx: Tx, device: DeviceRow, legId: string): Promise<boolean> {
  const [row] = await sourced(tx, device.dataSource)
    .select({ id: pushOutbox.id })
    .from(pushOutbox)
    .where(
      and(
        eq(pushOutbox.deviceId, device.id),
        eq(pushOutbox.legId, legId),
        eq(pushOutbox.kind, 'checkin'),
      ),
    )
    .limit(1);
  return row !== undefined;
}
