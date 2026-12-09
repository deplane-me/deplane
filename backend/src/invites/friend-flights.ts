import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../clock.js';
import { keyOf } from '../flights/flight-id.js';
import { type Follow, FollowService, type Tx } from '../flights/follow.service.js';
import { finishedAt, isFinished } from '../flights/phase.js';
import { PlacementService } from '../flights/placement.service.js';
import { POLL_SCHEDULE, type PollSchedule } from '../flights/poll-schedule.js';
import { type DataSource, type FlightRecord, FlightStore } from '../flights/store.js';
import { arrivalOf, departureOf } from '../providers/observation.js';

const DAY_MS = 24 * 60 * 60_000;
/** A share lasts 7 days at most. */
const SHARE_DAYS = 7;

/**
 * The flight side of friends' flights (friends.service.ts): a flight by its
 * id, its records, when a share of it ends and whether a follow of it is
 * over, and following and unfollowing (flights/follow.service.ts).
 */
@Injectable()
export class FriendFlights {
  constructor(
    private readonly clock: Clock,
    private readonly placement: PlacementService,
    private readonly store: FlightStore,
    private readonly follows: FollowService,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /** A flight's stored leg in the data source, by its id; undefined for one not stored (or not an id). */
  async legOf(dataSource: DataSource, flightId: string): Promise<string | undefined> {
    try {
      return await this.placement.legFor(dataSource, keyOf(flightId));
    } catch {
      return undefined;
    }
  }

  record(dataSource: DataSource, legId: string): Promise<FlightRecord | undefined> {
    return this.store.record(dataSource, legId);
  }

  records(dataSource: DataSource, legIds: readonly string[]): Promise<FlightRecord[]> {
    return this.store.records(dataSource, legIds);
  }

  /** When a share of the flight ends: a day after it's done, or 7 days from now, whichever is first; null if that's past. */
  shareUntil(record: FlightRecord): Date | null {
    const now = this.clock.now().getTime();
    const landed = arrivalOf(record.times) ?? departureOf(record.times);
    const until = Math.min(
      now + SHARE_DAYS * DAY_MS,
      landed === null ? Number.POSITIVE_INFINITY : landed.getTime() + DAY_MS,
    );
    return until > now ? new Date(until) : null;
  }

  /** Whether a followed flight has dropped off Friends: done more than a day ago. */
  isOver(record: FlightRecord): boolean {
    const at = this.clock.at(record.dataSource);
    if (!isFinished(record.phase, record.times, at, this.schedule)) {
      return false;
    }
    const ended = finishedAt(record.times) ?? departureOf(record.times);
    return ended === null || ended.getTime() < at.getTime() - DAY_MS;
  }

  /** Soonest first, by departure. */
  bySchedule(a: FlightRecord, b: FlightRecord): number {
    return (departureOf(a.times)?.getTime() ?? 0) - (departureOf(b.times)?.getTime() ?? 0);
  }

  /** True when it's a new follow (not one they had). */
  followIn(tx: Tx, follow: Follow): Promise<boolean> {
    return this.follows.followIn(tx, follow);
  }

  afterFollow(dataSource: DataSource, legId: string): Promise<void> {
    return this.follows.afterFollow(dataSource, legId);
  }

  unfollow(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.follows.unfollow(dataSource, userId, legId);
  }

  /** Takes a user's saved flight off (a removed member's). */
  untrack(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.follows.untrack(dataSource, userId, legId);
  }
}
