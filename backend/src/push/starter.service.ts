import { shortToken } from '@deplane/apns';
import { Injectable, Logger } from '@nestjs/common';

import { PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import {
  type ContentState,
  contentStateOf,
  friendsStart,
  inStartWindow,
  startPayload,
} from './activity.js';
import { ApnsService } from './apns.service.js';
import {
  type DeviceRow,
  devicesOf,
  enqueue,
  newActivity,
  savedNotGone,
  SILENCED,
  startCandidates,
  startTakers,
  type Tx,
  watchersOf,
} from './outbox.js';
import { type PushView, viewOf } from './view.js';

/** Why a device that isn't a start taker (outbox.ts, startTakers) gets no start. */
function notStartingOn(device: DeviceRow): string {
  if (device.notify) {
    return device.liveActivities
      ? 'the device has no push-to-start token'
      : 'Live Activities are off on the device';
  }
  return SILENCED;
}

/**
 * Push-to-start: a Live Activity for each saved flight inside the start
 * window (activity.ts, inStartWindow: within 3 hours of its best departure,
 * not 30 minutes past, or on its way) on each device in its data source that takes them, once per
 * flight per device. The live_activities row is the record that it was, so a
 * flight never starts twice on a device, however often this runs. It runs
 * every minute (the `start-window` cron job, jobs/worker.service.ts: a
 * flight can enter the window between polls), when a flight is saved, and when a device registers.
 * Reads only stored state: it never asks a provider. Each start is in the
 * audit trail, and so, once, is each device a flight in the window won't
 * start on (its switch off, no start token, no device at all), with why.
 */
@Injectable()
export class LiveActivityStarter {
  private readonly logger = new Logger('Pushes');

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly audit: PushAudit,
  ) {}

  /** Starts what's due, in one data source or all, for some legs or all. Returns how many were written. */
  async startDue(only: { dataSource?: DataSource; legIds?: string[] } = {}): Promise<number> {
    if (!this.apns.configured) {
      return 0;
    }
    const db = this.database.db;
    const takers = await startTakers(db, only.dataSource);
    await this.notStarting(only, takers);
    const dataSources = [...new Set(takers.map((device) => device.dataSource))];
    if (dataSources.length === 0) {
      return 0;
    }
    // Each leg once, with the users who saved it: it starts on their devices only.
    const savers = new Map<string, { dataSource: DataSource; legId: string; users: Set<string> }>();
    for (const { dataSource, legId, userId } of await startCandidates(
      db,
      dataSources,
      only.legIds,
    )) {
      const key = `${dataSource} ${legId}`;
      const leg = savers.get(key) ?? { dataSource, legId, users: new Set<string>() };
      leg.users.add(userId);
      savers.set(key, leg);
    }
    let started = 0;
    for (const { dataSource, legId, users } of savers.values()) {
      started += await this.start(
        dataSource,
        legId,
        takers.filter((device) => device.dataSource === dataSource && users.has(device.userId)),
      );
    }
    return started;
  }

  /** The flights in the window a device in their data source won't start on, and why: each recorded once. */
  private async notStarting(
    only: { dataSource?: DataSource; legIds?: string[] },
    takers: DeviceRow[],
  ) {
    const due = (await savedNotGone(this.database.db, only.dataSource, only.legIds)).filter(
      ({ flight_state: state }) =>
        inStartWindow({ phase: state.phase, times: state }, this.clock.at(state.dataSource)),
    );
    if (due.length === 0) {
      return;
    }
    const devices = await devicesOf(this.database.db, only.dataSource);
    // A row per user who saved a leg: their devices are the ones it might start on.
    for (const { flight_state: state, saved_flights: saved } of due) {
      const about = { dataSource: state.dataSource, legId: state.legId, cause: null };
      const inSource = devices.filter(
        (device) => device.dataSource === state.dataSource && device.userId === saved.userId,
      );
      if (inSource.length === 0) {
        await this.audit.skipped(
          undefined,
          about,
          'start',
          'no device is registered in this data source',
          true,
        );
      }
      for (const device of inSource.filter(
        (each) => !takers.some((taker) => taker.id === each.id),
      )) {
        await this.audit.skipped(
          undefined,
          { ...about, deviceId: device.id },
          'start',
          notStartingOn(device),
          true,
        );
      }
    }
  }

  /** One flight on its data source's devices, if it's in the window: each start with its activity row. */
  private start(
    dataSource: DataSource,
    legId: string,
    takers: (DeviceRow & { userId: string })[],
  ): Promise<number> {
    const now = this.clock.at(dataSource);
    return this.audit.within(dataSource, legId, () =>
      this.database.db.transaction(async (tx) => {
        const generic = await viewOf(tx, dataSource, legId);
        if (generic === undefined || !inStartWindow(generic, now)) {
          return 0;
        }
        // A follower's start says whose flight it is.
        const sharedBy = new Map(
          (await watchersOf(tx, dataSource, [legId])).map((row) => [row.userId, row.sharedBy]),
        );
        let started = 0;
        for (const device of takers) {
          // As the device's user sees it: their own onward flights.
          const view = (await viewOf(tx, dataSource, legId, device.userId)) ?? generic;
          const state = contentStateOf(view, this.clock.warpOf(dataSource));
          if (await newActivity(tx, device, legId, state, now)) {
            const friend = sharedBy.get(device.userId) ?? null;
            await this.startOn(tx, { view, state, device, legId, now, friend });
            started += 1;
          }
        }
        return started;
      }),
    );
  }

  /** The push-to-start for one device, written with its audit trail. */
  private async startOn(
    tx: Tx,
    start: {
      view: PushView;
      state: ContentState;
      device: DeviceRow;
      legId: string;
      now: Date;
      friend: { id: string; name: string } | null;
    },
  ) {
    const { view, state, device, legId, now, friend } = start;
    const payload = startPayload(view, state, this.clock.now(), view.nextPollAt, (at) =>
      this.clock.realAt(device.dataSource, at),
    );
    const token = device.startToken ?? '';
    const push = {
      dataSource: device.dataSource,
      device,
      legId,
      kind: 'start' as const,
      tokenKind: 'start' as const,
      token,
      pushType: 'liveactivity' as const,
      topic: this.apns.activityTopicFor(device),
      priority: 10,
      // Between polls: stale 15 minutes after the next one as stored.
      // Its timestamp and stale-date on the real clock; `now` is the data source's.
      payload: friend === null ? payload : friendsStart(payload, friend),
    };
    const [outboxId] = await enqueue(tx, [push], now, this.clock.realAt(device.dataSource, now));
    const about = {
      dataSource: device.dataSource,
      legId,
      flightId: view.flightId,
      deviceId: device.id,
    };
    await this.audit.started(
      tx,
      { ...about, cause: null },
      {
        push,
        outboxId: outboxId ?? null,
        departs: state.departs === null ? null : new Date(state.departs * 1000),
        now,
      },
    );
    this.logger.log(`Starting a Live Activity for ${view.flightId} on ${shortToken(token)}`);
  }
}
