import { Injectable } from '@nestjs/common';
import { and, eq, isNotNull } from 'drizzle-orm';

import { PollAudit } from '../audit/poll-audit.service.js';
import { Database } from '../core/database/index.js';
import { PushPlanner } from '../push/planner.service.js';
import { type ForFriend, markForFriend, owned, savedFlights } from '../sourced/gate.js';
import { TrialAllowance } from '../trial/allowance.service.js';
import { flightIdOf, type DataSource } from './store.js';
import { TrackingService } from './tracking.service.js';

/**
 * A user's own saved flights, the tracking side: a save is a reason to track
 * a leg (tracking.service.ts), as a follow is (follow.service.ts). The one
 * place a flight is saved, so a trial's limit (trial/) is held here.
 */
@Injectable()
export class SaveService {
  constructor(
    private readonly database: Database,
    private readonly trackingService: TrackingService,
    private readonly pushes: PushPlanner,
    private readonly audit: PollAudit,
    private readonly trials: TrialAllowance,
  ) {}

  /**
   * Throws if a trial may not save the flight, before anything is spent
   * finding it. `legId`: the stored leg, whose id may name it by another
   * airline than `id` does.
   */
  async check(dataSource: DataSource, userId: string, id: string, legId?: string): Promise<void> {
    const flightId =
      legId === undefined ? id : await flightIdOf(this.database.db, dataSource, legId);
    await this.trials.check(dataSource, userId, { flightId, legId });
  }

  /**
   * Saves a leg for a user and starts tracking it, if no one else had. Saving
   * twice is fine. By the user (`seededOn` null), it's theirs from now on,
   * even if their preview seed saved it first; by a preview seed, the seed's
   * day, unless the user already has it.
   */
  async save(
    dataSource: DataSource,
    userId: string,
    legId: string,
    seededOn: string | null = null,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const flightId = await flightIdOf(tx, dataSource, legId);
      // First: a trial's limit refuses the save and everything with it.
      await this.trials.claim(tx, dataSource, userId, { flightId, legId });
      const db = owned(tx, dataSource, userId);
      const saved = await db
        .insert(savedFlights)
        .values({ legId, seededOn })
        .onConflictDoNothing()
        .returning({ legId: savedFlights.legId });
      const cause =
        saved.length === 0
          ? null
          : await this.audit.saved(tx, { dataSource, legId, flightId }, seededOn);
      await db
        .update(savedFlights)
        .set({ seededOn })
        .where(and(eq(savedFlights.legId, legId), isNotNull(savedFlights.seededOn)));
      await this.trackingService.begin(tx, dataSource, legId);
      // A newly saved flight may be the connection of one landing where it leaves.
      if (cause !== null) {
        await this.pushes.connectionsTo(tx, dataSource, legId, cause);
      }
    });
    await this.replan(dataSource, legId);
  }

  /** Plans a saved leg's next poll again, from its state now. */
  replan(dataSource: DataSource, legId: string): Promise<void> {
    return this.trackingService.plan(dataSource, legId);
  }

  /** Unsaves a user's leg; true if it was saved. */
  remove(dataSource: DataSource, userId: string, legId: string): Promise<boolean> {
    return this.trackingService.untrack(dataSource, userId, legId);
  }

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
}
