import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNotNull, lt } from 'drizzle-orm';

import { type Due, PollAudit } from '../audit/poll-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { schedulePoll, unschedulePoll } from '../jobs/jobs.js';
import { PushPlanner } from '../push/planner.service.js';
import {
  followedFlights,
  type ForFriend,
  markForFriend,
  owned,
  savedFlights,
  sourced,
  tracking,
  watchedByAnyone,
} from '../sourced/gate.js';
import { LANDED_NO_GATE, nextPoll, POLL_SCHEDULE, type PollSchedule } from './polling.js';
import { FlightStore, flightIdOf, type DataSource } from './store.js';

/**
 * The saved flights and their polling, one data source at a time: a leg is
 * tracked while anything has it saved (the tracking row goes with the last
 * saved_flights row), and its next poll is planned from its state
 * (polling.ts). Wherever a poll is planned, its job (jobs/jobs.ts) is
 * written with it, in the same transaction; the row stays the record.
 */
@Injectable()
export class TrackingService {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly store: FlightStore,
    private readonly pushes: PushPlanner,
    private readonly audit: PollAudit,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /**
   * Saves a leg for a user and starts tracking it, if no one else had. Saving
   * twice is fine. By the user (`seededOn` null), it's theirs from now on,
   * even if their preview seed saved it first; by a preview seed, the seed's
   * day, unless the user already has it.
   */
  /** Marks a user's saved flight as theirs or a friend's (for-friend.ts); false when they haven't saved it. Connections pair one traveller's flights (push/view.ts), so its pushes catch up. */
  async markForFriend(dataSource: DataSource, userId: string, legId: string, mark: ForFriend) {
    const marked = await markForFriend(this.database.db, dataSource, userId, legId, mark);
    if (marked) {
      await this.database.db.transaction(async (tx) => {
        await this.pushes.syncActivity(tx, { dataSource, legId });
        await this.pushes.connectionsTo(tx, dataSource, legId, null);
      });
    }
    return marked;
  }

  async track(
    dataSource: DataSource,
    userId: string,
    legId: string,
    seededOn: string | null = null,
  ): Promise<void> {
    const db = owned(this.database.db, dataSource, userId);
    const saved = await db
      .insert(savedFlights)
      .values({ legId, seededOn })
      .onConflictDoNothing()
      .returning({ legId: savedFlights.legId });
    const cause =
      saved.length === 0
        ? null
        : await this.audit.saved(
            {
              dataSource,
              legId,
              flightId: await flightIdOf(this.database.db, dataSource, legId),
            },
            seededOn,
          );
    await db
      .update(savedFlights)
      .set({ seededOn })
      .where(and(eq(savedFlights.legId, legId), isNotNull(savedFlights.seededOn)));
    await this.database.db.transaction(async (tx) => {
      const now = this.clock.at(dataSource);
      const inserted = await sourced(tx, dataSource)
        .insert(tracking)
        .values({ legId, reason: 'just saved', nextPollAt: now })
        .onConflictDoNothing()
        .returning({ legId: tracking.legId });
      if (inserted.length > 0) {
        await schedulePoll(tx, dataSource, legId, this.clock.realAt(dataSource, now));
      }
      // A newly saved flight may be the connection of one landing where it leaves.
      if (cause !== null) {
        await this.pushes.connectionsTo(tx, dataSource, legId, cause);
      }
    });
    await this.plan(dataSource, legId);
  }

  /** Unsaves a user's leg; true if it was saved. Tracking stops when no one has it saved or followed. */
  untrack(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.stop(dataSource, userId, legId, 'saved');
  }

  /** Unfollows a user's leg; true if they followed it. Tracking stops when no one has it. */
  unfollow(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.stop(dataSource, userId, legId, 'followed');
  }

  /** Takes a user's save or follow of a leg off, and stops tracking it if that was the last. */
  private stop(
    dataSource: DataSource,
    userId: string,
    legId: string,
    which: 'saved' | 'followed',
  ): Promise<boolean> {
    return this.database.db.transaction(async (tx) => {
      const db = sourced(tx, dataSource);
      const mine = owned(tx, dataSource, userId);
      const removed =
        which === 'saved'
          ? await mine
              .delete(savedFlights)
              .where(eq(savedFlights.legId, legId))
              .returning({ legId: savedFlights.legId })
          : await mine
              .delete(followedFlights)
              .where(eq(followedFlights.legId, legId))
              .returning({ legId: followedFlights.legId });
      const nobody = !(await watchedByAnyone(tx, dataSource, legId));
      if (nobody) {
        await db.delete(tracking).where(eq(tracking.legId, legId));
        await unschedulePoll(tx, dataSource, legId);
      }
      const leg = async () => ({
        dataSource,
        legId,
        flightId: await flightIdOf(tx, dataSource, legId),
      });
      let cause: number | null = null;
      if (removed.length > 0) {
        cause = nobody
          ? await this.audit.removed(tx, await leg())
          : await this.audit.unsaved(tx, await leg());
      }
      // The user's Live Activities for it end now, in this transaction (the last user's: all).
      if (removed.length > 0 || nobody) {
        await this.pushes.afterRemove(tx, dataSource, legId, cause);
      }
      return removed.length > 0;
    });
  }

  /** The legs a user's preview seed saved before `day` and the user never made their own. */
  async seededBefore(dataSource: DataSource, userId: string, day: string): Promise<string[]> {
    const rows = await owned(this.database.db, dataSource, userId)
      .select({ legId: savedFlights.legId })
      .from(savedFlights)
      .where(lt(savedFlights.seededOn, day));
    return rows.map((row) => row.legId);
  }

  /** Whether the leg's aircraft day (inbound and earlier legs) has been fetched. */
  async aircraftFetched(dataSource: DataSource, legId: string): Promise<boolean> {
    const [row] = await sourced(this.database.db, dataSource)
      .select({ at: tracking.aircraftFetchedAt })
      .from(tracking)
      .where(eq(tracking.legId, legId));
    return row?.at !== null && row?.at !== undefined;
  }

  async markAircraftFetched(dataSource: DataSource, legId: string): Promise<void> {
    await sourced(this.database.db, dataSource)
      .update(tracking)
      .set({ aircraftFetchedAt: this.clock.at(dataSource) })
      .where(eq(tracking.legId, legId));
  }

  /**
   * Claims a leg for its poll job, if the row says it's due, leasing it for
   * `leaseMs` (its next_poll_at moves on, so another worker's claim fails and
   * a pod that dies mid-poll only delays it): when it was due and the rule
   * that made it due then, as they were before the lease. Not due yet (the
   * row was planned again, or a pod on older code leased it), the job is put
   * back to when the row says; not tracked or finished, there's nothing to do.
   */
  claim(dataSource: DataSource, legId: string, leaseMs: number): Promise<Due | null> {
    const now = this.clock.at(dataSource);
    return this.database.db.transaction(async (tx) => {
      const db = sourced(tx, dataSource);
      const where = eq(tracking.legId, legId);
      const [row] = await db
        .select({ nextPollAt: tracking.nextPollAt, reason: tracking.reason })
        .from(tracking)
        .where(where)
        .for('update');
      if (row?.nextPollAt === null || row?.nextPollAt === undefined) {
        return null;
      }
      if (row.nextPollAt > now) {
        await schedulePoll(tx, dataSource, legId, this.clock.realAt(dataSource, row.nextPollAt));
        return null;
      }
      await db
        .update(tracking)
        .set({ nextPollAt: new Date(now.getTime() + leaseMs) })
        .where(where);
      return { dueAt: row.nextPollAt, reason: row.reason };
    });
  }

  /**
   * Works out a tracked leg's next poll from its state now. With `polledAt`,
   * it was just polled: that's recorded too. The plan is in the audit trail
   * with what it was worked out from, so it can be checked.
   */
  plan(dataSource: DataSource, legId: string, polledAt: Date | null = null): Promise<void> {
    return this.audit.span(
      'flights.plan',
      { 'flights.data_source': dataSource, 'flights.leg_id': legId },
      () => this.planIn(dataSource, legId, polledAt),
    );
  }

  private async planIn(
    dataSource: DataSource,
    legId: string,
    polledAt: Date | null,
  ): Promise<void> {
    const record = await this.store.record(dataSource, legId);
    const [row] = await sourced(this.database.db, dataSource)
      .select()
      .from(tracking)
      .where(eq(tracking.legId, legId));
    if (record === undefined || row === undefined) {
      return;
    }
    const input = {
      phase: record.phase,
      times: record.times,
      now: this.clock.at(dataSource),
      lastPolledAt: polledAt ?? row.lastPolledAt,
    };
    const plan = nextPoll(input, this.schedule);
    const polls = polledAt === null ? row.polls : row.polls + 1;
    await this.database.db.transaction(async (tx) => {
      await sourced(tx, dataSource)
        .update(tracking)
        .set({
          nextPollAt: plan.at,
          reason: plan.reason,
          ...(polledAt === null ? {} : { lastPolledAt: polledAt, polls }),
        })
        .where(eq(tracking.legId, legId));
      await (plan.at === null
        ? unschedulePoll(tx, dataSource, legId)
        : schedulePoll(tx, dataSource, legId, this.clock.realAt(dataSource, plan.at)));
      // Down an hour with no gate time: its Live Activities end with the polling.
      if (plan.band === LANDED_NO_GATE) {
        await this.pushes.syncActivity(tx, { dataSource, legId });
      }
    });
    await this.audit.planned(
      { dataSource, legId, flightId: record.id },
      {
        ...plan,
        schedule: this.schedule.version,
        previousAt: row.nextPollAt,
        previousRule: row.reason,
        polls,
        input,
      },
    );
  }

  /** When the leg was last polled (before the poll under way), or null. */
  async lastPolledAt(dataSource: DataSource, legId: string): Promise<Date | null> {
    const [row] = await sourced(this.database.db, dataSource)
      .select({ at: tracking.lastPolledAt })
      .from(tracking)
      .where(eq(tracking.legId, legId));
    return row?.at ?? null;
  }

  /** Puts off a leg's next poll, after the provider refused or failed. */
  async putOff(dataSource: DataSource, legId: string, ms: number, reason: string): Promise<void> {
    const at = new Date(this.clock.at(dataSource).getTime() + ms);
    await this.database.db.transaction(async (tx) => {
      await sourced(tx, dataSource)
        .update(tracking)
        .set({ nextPollAt: at, reason })
        .where(eq(tracking.legId, legId));
      await schedulePoll(tx, dataSource, legId, this.clock.realAt(dataSource, at));
    });
    await this.audit.putOff(dataSource, legId, at, ms, reason);
  }
}
