import type { ApnsPushType } from '@deplane/apns';
import { and, eq, inArray, isNull, max, ne, sql } from 'drizzle-orm';

import type { Db } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import type { Phase } from '../flights/phase.js';
import { schedulePushes } from '../jobs/jobs.js';
import {
  deviceUser,
  devices,
  flightLegs,
  flightState,
  followedCandidates as followedIn,
  liveActivities,
  pushOutbox,
  savedNotGone as notGoneIn,
  sourced,
  startCandidates as candidatesIn,
  watchedByAnyone,
  watchersOf,
} from '../sourced/gate.js';
import type { ContentState } from './activity.js';
import { UNDERWAY } from './in-the-air.js';

// The push tables' reads and writes, each inside the caller's transaction and
// in one data source (through the gate, src/sourced/): the planner and the
// starter decide, these record. A push is a push_outbox row, and a
// `send-push` job (jobs/jobs.ts) written with it; the worker
// (sender.service.ts) sends it.

// The start window's reads, and a device by its id, span data sources: the
// gate's own (src/sourced/across/), as do the legs the redraw looks at. Who
// has a leg spans users.
export {
  deviceById as deviceOf,
  devicesOf,
  legsInTheAir,
  startTakers,
  watchersOf,
} from '../sourced/gate.js';

/** Not gone yet: what the start window looks at. */
const NOT_GONE: Phase[] = ['scheduled', ...UNDERWAY];

/** Saved legs not gone yet, in a data source or all, with their times (the gate's savedNotGone). */
export const savedNotGone = (
  db: Pick<Db, 'select'>,
  dataSource: DataSource | undefined,
  legIds: string[] | undefined,
) => notGoneIn(db, dataSource, legIds, NOT_GONE);

/** Saved legs not gone yet in these data sources (the gate's startCandidates). */
export const startCandidates = async (
  db: Pick<Db, 'select'>,
  dataSources: DataSource[],
  legIds: string[] | undefined,
) => [
  ...(await candidatesIn(db, dataSources, legIds, NOT_GONE)),
  // A followed flight starts on its followers' devices too.
  ...(await followedIn(db, dataSources, legIds, NOT_GONE)),
];

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DeviceRow = typeof devices.$inferSelect;
export type ActivityRow = typeof liveActivities.$inferSelect;

/** A push to write: who it's to and what it says. */
export interface Push {
  dataSource: DataSource;
  device: DeviceRow;
  legId: string;
  kind: 'alert' | 'start' | 'update' | 'redraw' | 'end' | 'refresh';
  tokenKind: 'device' | 'start' | 'activity';
  token: string;
  pushType: ApnsPushType;
  topic: string;
  priority: number;
  collapseId?: string;
  payload: unknown;
}

/**
 * Writes the pushes, each with its job, due now; their outbox ids, in order.
 * `now` is their data source's time (the rows'), `dueAt` the same instant on the
 * real clock (Clock.realAt), when the job runs. `notBefore` (the data source's
 * time) holds them until then: a refresh coalesced to one per 10 minutes.
 */
export async function enqueue(
  tx: Tx,
  pushes: Push[],
  now: Date,
  dueAt: Date,
  notBefore: Date = now,
): Promise<number[]> {
  const ids: number[] = [];
  // Each through its own data source's gate (a batch is one data source's).
  for (const { device, dataSource, ...push } of pushes) {
    const [row] = await sourced(tx, dataSource)
      .insert(pushOutbox)
      .values({
        ...push,
        deviceId: device.id,
        environment: device.environment,
        nextAttemptAt: notBefore,
        createdAt: now,
      })
      .returning({ id: pushOutbox.id });
    ids.push(row?.id ?? 0);
  }
  await schedulePushes(tx, ids, dueAt);
  return ids;
}

/** Any update or end still waiting for this activity: a newer one goes instead. Their ids. */
export async function supersede(tx: Tx, activity: ActivityRow): Promise<number[]> {
  const rows = await sourced(tx, activity.dataSource)
    .update(pushOutbox)
    .set({ status: 'superseded' })
    .where(
      and(
        eq(pushOutbox.deviceId, activity.deviceId),
        eq(pushOutbox.legId, activity.legId),
        eq(pushOutbox.tokenKind, 'activity'),
        eq(pushOutbox.status, 'pending'),
      ),
    )
    .returning({ id: pushOutbox.id });
  return rows.map((row) => row.id);
}

/** A device's refreshes in its data source: the one still unsent, if any, and when the last went. */
export async function refreshesOf(
  tx: Tx,
  device: DeviceRow,
): Promise<{ waiting: number | undefined; lastSentAt: Date | null }> {
  const db = sourced(tx, device.dataSource);
  const ofDevice = and(eq(pushOutbox.deviceId, device.id), eq(pushOutbox.kind, 'refresh'));
  const [waiting] = await db
    .select({ id: pushOutbox.id })
    .from(pushOutbox)
    .where(and(ofDevice, eq(pushOutbox.status, 'pending')))
    .limit(1);
  const [last] = await db
    .select({ at: max(pushOutbox.sentAt) })
    .from(pushOutbox)
    .where(and(ofDevice, eq(pushOutbox.status, 'sent')));
  return { waiting: waiting?.id, lastSentAt: last?.at ?? null };
}

/** Whether anyone has the leg in the data source, saved or followed. */
export const isSaved = (tx: Tx, dataSource: DataSource, legId: string): Promise<boolean> =>
  watchedByAnyone(tx, dataSource, legId);

/** A device and whose it is (the gate's deviceUser: its key's user, else the owner). */
export type UserDevice = DeviceRow & { userId: string };

/** The data source's devices, each with its user. */
export async function devicesIn(tx: Tx, dataSource: DataSource): Promise<UserDevice[]> {
  const rows = await sourced(tx, dataSource)
    .select({ device: devices, userId: deviceUser })
    .from(devices);
  return rows.map((row) => ({ ...row.device, userId: row.userId }));
}

/** A recipient of a leg's pushes: its device, and, for a follower's, whose flight it is. */
export type Recipient = UserDevice & { sharedBy: { id: string; name: string } | null };

/**
 * Who a leg's pushes go to (docs/DESIGN.md, "Users"): the data source's
 * devices of the users who saved or follow it (`to`; a follower's with who
 * shared it), and the others (`not`), which are told nothing of it.
 */
export async function recipientsOf(
  tx: Tx,
  dataSource: DataSource,
  legId: string,
): Promise<{ to: Recipient[]; not: UserDevice[] }> {
  const watchers = new Map(
    (await watchersOf(tx, dataSource, [legId])).map((row) => [row.userId, row.sharedBy]),
  );
  const all = await devicesIn(tx, dataSource);
  return {
    to: all.flatMap((device) => {
      const sharedBy = watchers.get(device.userId);
      return sharedBy === undefined ? [] : [{ ...device, sharedBy }];
    }),
    not: all.filter((device) => !watchers.has(device.userId)),
  };
}

/** Each of these devices' users, in the data source. */
export async function usersOfDevices(
  tx: Tx,
  dataSource: DataSource,
  deviceIds: readonly string[],
): Promise<Map<string, string>> {
  if (deviceIds.length === 0) {
    return new Map();
  }
  const rows = await sourced(tx, dataSource)
    .select({ id: devices.id, userId: deviceUser })
    .from(devices)
    .where(inArray(devices.id, [...deviceIds]));
  return new Map(rows.map((row) => [row.id, row.userId]));
}

/** Why a device of a user who hasn't saved the flight is told nothing of it. */
export const NOT_THEIRS = 'not saved by this device’s user: a flight pushes only to its savers';

/** A leg's activities not ended, on devices still in its data source; one device's, with `deviceId`. */
export async function openActivities(
  tx: Tx,
  dataSource: DataSource,
  legId: string,
  deviceId?: string,
): Promise<ActivityRow[]> {
  const rows = await sourced(tx, dataSource)
    .select({ activity: liveActivities })
    .from(liveActivities)
    .innerJoin(devices, eq(devices.id, liveActivities.deviceId))
    .where(
      and(
        eq(liveActivities.legId, legId),
        isNull(liveActivities.endedAt),
        ...(deviceId === undefined ? [] : [eq(liveActivities.deviceId, deviceId)]),
      ),
    );
  return rows.map((row) => row.activity);
}

/**
 * The activities not ended, on devices still in this data source, of the
 * other legs landing where `legId` leaves from (the diversion airport, when
 * diverted): the flights it may be the connection of.
 */
export async function activitiesConnectingTo(
  tx: Tx,
  dataSource: DataSource,
  legId: string,
): Promise<ActivityRow[]> {
  const db = sourced(tx, dataSource);
  const [leg] = await db
    .select({ origin: flightLegs.originIcao })
    .from(flightLegs)
    .where(eq(flightLegs.id, legId));
  if (leg === undefined) {
    return [];
  }
  const rows = await db
    .select({ activity: liveActivities })
    .from(liveActivities)
    .innerJoin(devices, eq(devices.id, liveActivities.deviceId))
    .innerJoin(flightState, eq(flightState.legId, liveActivities.legId))
    .where(
      and(
        ne(liveActivities.legId, legId),
        isNull(liveActivities.endedAt),
        eq(
          sql`coalesce(${flightState.actualDestIcao}, ${flightState.plannedDestIcao})`,
          leg.origin,
        ),
      ),
    );
  return rows.map((row) => row.activity);
}

/** Records what an activity was last sent, and that it ended, if it did. */
export async function recordActivity(
  tx: Tx,
  activity: ActivityRow,
  set: { lastState: ContentState | null; endedAt?: Date; endReason?: string },
  now: Date,
): Promise<void> {
  await sourced(tx, activity.dataSource)
    .update(liveActivities)
    .set({ ...set, updatedAt: now })
    .where(
      and(eq(liveActivities.deviceId, activity.deviceId), eq(liveActivities.legId, activity.legId)),
    );
}

/** A new activity for a flight on a device, in the device's data source, if it never had one: false if it did. */
export async function newActivity(
  tx: Tx,
  device: DeviceRow,
  legId: string,
  lastState: ContentState,
  now: Date,
): Promise<boolean> {
  const inserted = await sourced(tx, device.dataSource)
    .insert(liveActivities)
    .values({ deviceId: device.id, legId, lastState, startedAt: now })
    .onConflictDoNothing()
    .returning({ deviceId: liveActivities.deviceId });
  return inserted.length > 0;
}

/** Why nothing goes to a device whose `notify` is off (push.table.ts). */
export const SILENCED =
  'this server is silenced on the device (notify off: another server notifies it)';
