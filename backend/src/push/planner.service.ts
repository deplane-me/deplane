import { Inject, Injectable } from '@nestjs/common';

import { type About, PushAudit } from '../audit/push-audit.service.js';
import { Clock } from '../clock.js';
import type { DataSource } from '../data-source.js';
import type { Change } from '../flights/changes.js';
import { activitiesOf, type PushView, shownAt, viewOf } from './activities-of.js';
import {
  changedKeys,
  type ContentState,
  contentStateOf,
  endOf,
  endPayload,
  plannedNow,
  POLL_SCHEDULE,
  type PollSchedule,
  priorityOf,
  sameState,
  stateFrom,
  updatePayload,
} from './activity.js';
import { AlertPlanner } from './alert-planner.service.js';
import { ApnsService } from './apns.service.js';
import {
  type ActivityRow,
  activitiesConnectingTo,
  deviceOf,
  enqueue,
  isSaved,
  recordActivity,
  SILENCED,
  supersede,
  type Tx,
} from './outbox.js';

/** An activity's flight as it is now, and why it's looked at. */
interface Against {
  view: PushView | undefined;
  saved: boolean;
  /** After an ingest, or a redraw in the air: an update goes even when nothing it shows changed. */
  polled: boolean | 'redraw';
  /** What its stale-date is worked out from. */
  nextPollAt: Date | null;
  cause: number | null;
}

/**
 * Decides what to push about a flight and writes it to the outbox, in the
 * transaction of whatever caused it (an ingest's new state, a flight taken
 * off, a token reported), so a crash between the two can't lose a push or
 * invent one. Reads only stored state: never a provider. The worker
 * (sender.service.ts) sends what's written; starter.service.ts starts Live
 * Activities. With no APNs key it does nothing. Every decision, to send or
 * not, is in the audit trail with why, in the same transaction (PushAudit),
 * naming what caused it.
 */
@Injectable()
export class PushPlanner {
  constructor(
    private readonly clock: Clock,
    private readonly apns: ApnsService,
    private readonly alerts: AlertPlanner,
    private readonly audit: PushAudit,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /**
   * After an ingest wrote a leg's new state and its changes (ingest.service.ts,
   * same transaction): one alert if anything is news and a silent refresh if
   * anything changed at all (alert-planner.service.ts), and each open Live
   * Activity on it brought up to date or ended. Only for a
   * saved leg. The updates go stale from the leg's next poll as stored, or,
   * when the ingest's caller plans the next once it's done (`replanned`: a
   * poll), from the plan it's about to store (activity.ts, plannedNow).
   */
  async afterWrite(
    tx: Tx,
    dataSource: DataSource,
    legId: string,
    changes: readonly Change[],
    ingest: { cause: number | null; replanned: boolean },
  ) {
    const { cause, replanned } = ingest;
    const about: About = { dataSource, legId, cause };
    if (!this.apns.configured) {
      await this.audit.skipped(tx, about, 'any', 'APNs isn’t configured (no APNS_KEY)');
      return;
    }
    if (!(await isSaved(tx, dataSource, legId))) {
      await this.audit.skipped(tx, about, 'any', 'not saved: only saved flights push');
      return;
    }
    const view = await viewOf(tx, dataSource, legId);
    if (view === undefined) {
      return;
    }
    await this.alerts.plan(tx, { ...about, flightId: view.flightId }, view, changes);
    const nextPollAt = replanned
      ? plannedNow(view, this.clock.at(dataSource), this.schedule)
      : view.nextPollAt;
    for (const [activity, mine] of await activitiesOf(tx, dataSource, legId)) {
      await this.sync(tx, activity, { ...mine, polled: true, nextPollAt, cause });
    }
    await this.connectionsTo(tx, dataSource, legId, cause);
  }

  /** After a user took a leg off (tracking.service.ts, same transaction): their devices' activities end now. */
  async afterRemove(tx: Tx, dataSource: DataSource, legId: string, cause: number | null = null) {
    if (!this.apns.configured) {
      return;
    }
    for (const [activity, mine] of await activitiesOf(tx, dataSource, legId)) {
      if (!mine.saved) {
        await this.sync(tx, activity, { ...mine, polled: false, nextPollAt: null, cause });
      }
    }
    await this.connectionsTo(tx, dataSource, legId, cause);
  }

  /**
   * After a leg was written, saved or taken off: the open activities of the
   * flights landing where it leaves, each sent only if its connection
   * (connection.ts) changed, as for a token reported. Stored state only.
   */
  async connectionsTo(tx: Tx, dataSource: DataSource, legId: string, cause: number | null) {
    const connecting = this.apns.configured ? activitiesConnectingTo(tx, dataSource, legId) : [];
    for (const activity of await connecting) {
      await this.syncActivity(tx, activity, cause);
    }
  }

  /**
   * After the app reported an activity's token (activities.service.ts, in its
   * transaction), or each of a leg's when polling stops down an hour with no
   * gate time (tracking.service.ts): brought to the flight as stored, now.
   */
  async syncActivity(
    tx: Tx,
    activity: { dataSource: DataSource; deviceId?: string; legId: string },
    cause: number | null = null,
  ): Promise<void> {
    if (!this.apns.configured) {
      return;
    }
    const { dataSource, legId, deviceId } = activity;
    for (const [open, mine] of await activitiesOf(tx, dataSource, legId, deviceId)) {
      const nextPollAt = mine.view?.nextPollAt ?? null;
      await this.sync(tx, open, { ...mine, polled: false, nextPollAt, cause });
    }
  }

  /**
   * One activity against the flight now: ended (endOf, after an unchanged
   * ingest too; or no longer saved: dismissed at once), else updated: after
   * an ingest (`polled`) or for a redraw (redraw.service.ts) always, else only
   * if its state differs from the last sent. Without a token yet it's only marked
   * ended; the end goes when the app reports one. Stale from `nextPollAt` (staleDateFor).
   */
  async sync(tx: Tx, activity: ActivityRow, now: Against) {
    const { view, saved, polled, cause } = now;
    const { dataSource, legId, deviceId } = activity;
    // The data source's time for the flight and the rows; the real one for APNs.
    const at = this.clock.at(dataSource);
    const toReal = (instant: Date) => this.clock.realAt(dataSource, instant);
    const last = stateFrom(activity.lastState);
    const state =
      view === undefined
        ? last
        : contentStateOf(shownAt(view, at, this.schedule), this.clock.warpOf(dataSource));
    const about: About = { dataSource, legId, flightId: view?.flightId ?? null, deviceId, cause };
    const removed = { reason: 'removed', dismissal: at };
    const end = !saved || view === undefined ? removed : endOf(view, at, this.schedule);
    if (await this.silencedOrEnded(tx, activity, about, { end, state, now: at })) {
      return;
    }
    // After a poll, an unchanged state still goes (priority 5: priorityOf),
    // with the new observedAt and stale-date, so the phone never shows
    // current data as stale. Otherwise only a change goes.
    if (view === undefined || state === null) {
      return;
    }
    if (activity.token === null) {
      const reason = 'the activity has no update token yet: it’s brought up to date once it has';
      await this.audit.skipped(tx, about, 'update', reason);
      return;
    }
    if (polled === false && sameState(last, state)) {
      await this.audit.skipped(tx, about, 'update', 'already showing the flight as stored');
      return;
    }
    await recordActivity(tx, activity, { lastState: state }, at);
    const redraw = polled === 'redraw' && sameState(last, state);
    const redrawReason =
      view.phase === 'scheduled' ? 'its card changed by itself' : 'redraw in the air';
    const reason = polled === true ? 'after a poll' : 'changed since the last sent';
    await this.toActivity(tx, activity, about, {
      kind: redraw ? 'redraw' : 'update',
      priority: priorityOf(last, state),
      payload: updatePayload(view, state, this.clock.now(), now.nextPollAt, toReal),
      why: {
        reason: redraw ? redrawReason : reason,
        changed: changedKeys(last, state),
        previous: last,
      },
    });
  }

  /**
   * Whether that's all for the activity: its device is silenced (notify off:
   * nothing goes and nothing is recorded as sent or ended, as the app ends
   * what it has; once notified again, the next sync catches up), or it ends.
   */
  private async silencedOrEnded(
    tx: Tx,
    activity: ActivityRow,
    about: About,
    ending: {
      end: { reason: string; dismissal: Date } | undefined;
      state: ContentState | null;
      now: Date;
    },
  ): Promise<boolean> {
    const { end } = ending;
    if ((await deviceOf(tx, activity.deviceId))?.notify === false) {
      await this.audit.skipped(tx, about, end === undefined ? 'update' : 'end', SILENCED);
      return true;
    }
    if (end === undefined) {
      return false;
    }
    await this.end(tx, activity, about, { ...ending, end });
    return true;
  }

  /** The activity's end: recorded, and sent with its last state once there's a token to send it to. */
  private async end(
    tx: Tx,
    activity: ActivityRow,
    about: About,
    ending: { end: { reason: string; dismissal: Date }; state: ContentState | null; now: Date },
  ) {
    const { end, state, now } = ending;
    await recordActivity(
      tx,
      activity,
      { lastState: state, endedAt: now, endReason: end.reason },
      now,
    );
    const ended = await this.audit.activityEnded(tx, about, end, activity.token);
    if (state === null) {
      await this.audit.skipped(tx, about, 'end', 'nothing was ever sent to it');
      return;
    }
    await this.toActivity(tx, activity, about, {
      kind: 'end',
      priority: 10,
      payload: endPayload(state, this.clock.now(), end.dismissal, (instant) =>
        this.clock.realAt(activity.dataSource, instant),
      ),
      why: { reason: end.reason, dismissal: end.dismissal, ended },
    });
  }

  /** An update or end to an activity's token, once it has one; anything still pending for it is superseded. */
  private async toActivity(
    tx: Tx,
    activity: ActivityRow,
    about: About,
    push: {
      kind: 'update' | 'redraw' | 'end';
      priority: number;
      payload: unknown;
      why: Record<string, unknown>;
    },
  ) {
    const device = await deviceOf(tx, activity.deviceId);
    if (device === undefined || activity.token === null) {
      const reason = device === undefined ? 'the device is gone' : 'it has no update token yet';
      await this.audit.skipped(tx, about, push.kind, reason);
      return;
    }
    const supersedes = await supersede(tx, activity);
    const row = {
      dataSource: activity.dataSource,
      device,
      legId: activity.legId,
      kind: push.kind,
      tokenKind: 'activity' as const,
      token: activity.token,
      pushType: 'liveactivity' as const,
      topic: this.apns.activityTopicFor(device),
      priority: push.priority,
      payload: push.payload,
    };
    const now = this.clock.at(activity.dataSource);
    const [id] = await enqueue(tx, [row], now, this.clock.realAt(activity.dataSource, now));
    await this.audit.queued(tx, about, row, id ?? null, { ...push.why, supersedes });
  }
}
