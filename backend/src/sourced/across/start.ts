import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

import type { Db } from '../../core/database/index.js';
import type { DataSource } from '../../data-source.js';
import { flightState } from '../../flights/flights.table.js';
import { followedFlights } from '../../flights/followed-flights.table.js';
import type { Phase } from '../../flights/phase.js';
import { savedFlights } from '../../flights/saved-flights.table.js';
import { devices } from '../../push/push.table.js';
import { deviceUser } from '../device-user.js';

// The start window (push/starter.service.ts) runs every minute over every
// data source at once, or one when a device registers or a flight is saved:
// these read across them, each row with its data source, which the starter
// keeps apart (a device only ever starts its own data source's flights).

type Reader = Pick<Db, 'select'>;
type DeviceRow = typeof devices.$inferSelect;

const inSource = (column: PgColumn, dataSource: DataSource | undefined) =>
  dataSource === undefined ? [] : [eq(column, dataSource)];

/**
 * The start window, in one data source or all: the devices that take
 * push-to-start (notified, Live Activities on, a start token), each with its
 * user (a flight starts only on its savers' devices).
 */
export async function startTakers(
  db: Reader,
  dataSource: DataSource | undefined,
): Promise<(DeviceRow & { userId: string })[]> {
  const rows = await db
    .select({ device: devices, userId: deviceUser })
    .from(devices)
    .where(
      and(
        eq(devices.notify, true),
        eq(devices.liveActivities, true),
        isNotNull(devices.startToken),
        ...inSource(devices.dataSource, dataSource),
      ),
    );
  return rows.map((row) => ({ ...row.device, userId: row.userId }));
}

/** The start window, in one data source or all: every device, who a flight in it might have started on, each with its user. */
export async function devicesOf(
  db: Reader,
  dataSource: DataSource | undefined,
): Promise<(DeviceRow & { userId: string })[]> {
  const rows = await db
    .select({ device: devices, userId: deviceUser })
    .from(devices)
    .where(and(...inSource(devices.dataSource, dataSource)));
  return rows.map((row) => ({ ...row.device, userId: row.userId }));
}

/** The start window, in the data sources that have a device taking starts: followed legs not gone yet (narrowed to `legIds`), a row per follower. */
export function followedCandidates(
  db: Reader,
  dataSources: DataSource[],
  legIds: string[] | undefined,
  notGone: Phase[],
) {
  return db
    .select({
      legId: flightState.legId,
      dataSource: flightState.dataSource,
      userId: followedFlights.userId,
    })
    .from(flightState)
    .innerJoin(
      followedFlights,
      and(
        eq(followedFlights.legId, flightState.legId),
        eq(followedFlights.dataSource, flightState.dataSource),
      ),
    )
    .where(
      and(
        inArray(flightState.dataSource, dataSources),
        inArray(flightState.phase, notGone),
        ...(legIds === undefined ? [] : [inArray(flightState.legId, legIds)]),
      ),
    );
}

/** The start window and the check-in reminders (push/checkin.service.ts), in one data source or all: saved legs not gone yet, with their times. */
export function savedNotGone(
  db: Reader,
  dataSource: DataSource | undefined,
  legIds: string[] | undefined,
  notGone: Phase[],
) {
  return db
    .select()
    .from(flightState)
    .innerJoin(
      savedFlights,
      and(
        eq(savedFlights.legId, flightState.legId),
        eq(savedFlights.dataSource, flightState.dataSource),
      ),
    )
    .where(
      and(
        inArray(flightState.phase, notGone),
        ...inSource(flightState.dataSource, dataSource),
        ...(legIds === undefined ? [] : [inArray(flightState.legId, legIds)]),
      ),
    );
}

/** The start window, in the data sources that have a device taking starts: saved legs not gone yet (narrowed to `legIds`), a row per user who saved one. */
export function startCandidates(
  db: Reader,
  dataSources: DataSource[],
  legIds: string[] | undefined,
  notGone: Phase[],
) {
  return db
    .select({
      legId: flightState.legId,
      dataSource: flightState.dataSource,
      userId: savedFlights.userId,
    })
    .from(flightState)
    .innerJoin(
      savedFlights,
      and(
        eq(savedFlights.legId, flightState.legId),
        eq(savedFlights.dataSource, flightState.dataSource),
      ),
    )
    .where(
      and(
        inArray(flightState.dataSource, dataSources),
        // One tracked for a friend has no Live Activity of its own (the app starts one on asking).
        eq(savedFlights.forFriend, false),
        inArray(flightState.phase, notGone),
        ...(legIds === undefined ? [] : [inArray(flightState.legId, legIds)]),
      ),
    );
}
