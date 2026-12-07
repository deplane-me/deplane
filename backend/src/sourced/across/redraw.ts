import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import type { DataSource } from '../../data-source.js';
import { flightState } from '../../flights/flights.table.js';
import type { Phase } from '../../flights/phase.js';
import { devices, liveActivities } from '../../push/push.table.js';

// The minute's Live Activity redraw (push/redraw.service.ts) runs over every
// data source at once, as the start window does: this finds the legs it may
// be for, each with its data source, which the redraw keeps apart (each leg
// is redrawn in its own data source's transaction).

type Reader = Pick<Db, 'selectDistinct'>;

/**
 * The legs, in every data source, with an open Live Activity that has its
 * update token on a notified device in the leg's data source, whose flight is
 * in one of `underway`'s phases and not down yet: what the redraw looks at.
 */
export function legsInTheAir(
  db: Reader,
  underway: readonly Phase[],
): Promise<{ dataSource: DataSource; legId: string }[]> {
  return db
    .selectDistinct({ dataSource: liveActivities.dataSource, legId: liveActivities.legId })
    .from(liveActivities)
    .innerJoin(
      devices,
      and(
        eq(devices.id, liveActivities.deviceId),
        eq(devices.dataSource, liveActivities.dataSource),
      ),
    )
    .innerJoin(
      flightState,
      and(
        eq(flightState.legId, liveActivities.legId),
        eq(flightState.dataSource, liveActivities.dataSource),
      ),
    )
    .where(
      and(
        isNull(liveActivities.endedAt),
        isNotNull(liveActivities.token),
        eq(devices.notify, true),
        inArray(flightState.phase, [...underway]),
        isNull(flightState.actualOn),
      ),
    );
}
