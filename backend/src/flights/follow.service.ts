import { Injectable } from '@nestjs/common';

import { PollAudit } from '../audit/poll-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { schedulePoll } from '../jobs/jobs.js';
import { LiveActivityStarter } from '../push/starter.service.js';
import { followedFlights, owned, sourced, tracking } from '../sourced/gate.js';
import { flightIdOf, type DataSource } from './store.js';
import { TrackingService } from './tracking.service.js';

/** A transaction, as the pool's `transaction` hands it. */
export type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/** A follow to make: whose, of which leg, shared by whom, from which share. */
export interface Follow {
  dataSource: DataSource;
  userId: string;
  legId: string;
  sharedBy: string;
  /** The share or invite it came from (its revoke takes the follow off); null for one shared straight with them (shareFlightWith). */
  inviteId: string | null;
}

/**
 * Following a friend's flight, the tracking side (docs/DESIGN.md, "Friends'
 * flights"): a follow is a reason to track a leg, as a save is, so one poll
 * serves savers and followers alike, and tracking stops only when no one has
 * it saved or followed (tracking.service.ts).
 */
@Injectable()
export class FollowService {
  constructor(
    private readonly clock: Clock,
    private readonly trackingService: TrackingService,
    private readonly starter: LiveActivityStarter,
    private readonly audit: PollAudit,
  ) {}

  /**
   * A user follows a friend's leg in the caller's transaction (a share's
   * redeem: the new member, their key and the follow are one), and it's
   * tracked if no one else had it. Following twice is fine; a user with it
   * saved may follow it too (it stays in their own flights, and is in Friends).
   * Its next poll is planned, and its Live Activity started, once the
   * transaction is done (afterFollow).
   */
  async followIn(tx: Tx, follow: Follow): Promise<boolean> {
    const { dataSource, userId, legId } = follow;
    const now = this.clock.at(dataSource);
    const added = await owned(tx, dataSource, userId)
      .insert(followedFlights)
      .values({ legId, sharedBy: follow.sharedBy, inviteId: follow.inviteId, followedAt: now })
      .onConflictDoNothing()
      .returning({ legId: followedFlights.legId });
    if (added.length > 0) {
      await this.audit.followed(tx, {
        dataSource,
        legId,
        flightId: await flightIdOf(tx, dataSource, legId),
      });
    }
    const inserted = await sourced(tx, dataSource)
      .insert(tracking)
      .values({ legId, reason: 'just saved', nextPollAt: now })
      .onConflictDoNothing()
      .returning({ legId: tracking.legId });
    if (inserted.length > 0) {
      await schedulePoll(tx, dataSource, legId, this.clock.realAt(dataSource, now));
    }
    return added.length > 0;
  }

  /** Once a follow's transaction is done: its next poll planned, and its Live Activity started if it's due. */
  async afterFollow(dataSource: DataSource, legId: string): Promise<void> {
    await this.trackingService.plan(dataSource, legId);
    await this.starter.startDue({ dataSource, legIds: [legId] });
  }

  /** Unfollows a user's leg; true if they followed it. */
  unfollow(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.trackingService.unfollow(dataSource, userId, legId);
  }

  /** Takes a user's saved leg off (a removed member's). */
  untrack(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.trackingService.untrack(dataSource, userId, legId);
  }
}
