import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';

import { addingFlight } from '../audit/scope.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { type DataSource, isPreview, LIVE } from '../data-source.js';
import { BUDGET, type BudgetConfig, monthStart } from '../providers/usage/budget.js';
import {
  countTrialFlight,
  type Executor,
  followingSpend,
  trialFlightsUsed,
  trialHasFlight,
} from '../sourced/gate.js';
import { users } from '../users/users.table.js';
import { flightLimit, roomToFollow, trialFull } from './rules.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/**
 * A trial's flights (docs/server.md, TRIAL): TRIAL_FLIGHTS different ones,
 * ever, each only while the month's budget can follow it to its gate. Asked
 * before an add looks anything up (`check`), then for good in the save's own
 * transaction (`claim`). Nothing here holds for a user who isn't a trial, nor
 * for preview flights, which are made up and free.
 */
@Injectable()
export class TrialAllowance {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(BUDGET) private readonly budget: BudgetConfig,
  ) {}

  /** How many flights a trial may add and has, for viewer: its real ones, asked from the preview too. */
  async of(
    dataSource: DataSource,
    userId: string,
  ): Promise<{ flightsAllowed: number; flightsUsed: number }> {
    const real = isPreview(dataSource) ? LIVE : dataSource;
    const flightsUsed = await trialFlightsUsed(this.database.db, real, userId);
    return { flightsAllowed: this.budget.trial.flights, flightsUsed };
  }

  /** Whether the month's budget has room to follow one more flight to its gate. */
  async hasRoom(dataSource: DataSource, db: Executor = this.database.db): Promise<boolean> {
    const since = monthStart(this.clock.at(dataSource));
    return roomToFollow(await followingSpend(db, dataSource, since), this.budget.capUsd);
  }

  /**
   * Throws what `claim` would (FLIGHT_LIMIT, TRIAL_FULL), before the add
   * spends anything finding the flight. Let through, the request's lookups
   * are the add's (audit/scope.ts), so the ledger lets them through too.
   */
  async check(dataSource: DataSource, userId: string, flightId: string): Promise<void> {
    const db = this.database.db;
    addingFlight();
    if (await this.limits(db, dataSource, userId)) {
      await this.admit(db, dataSource, userId, flightId);
    }
  }

  /**
   * Counts a flight as one of a trial's, in the transaction that saves it, or
   * throws: FLIGHT_LIMIT, or TRIAL_FULL (the save goes with it, so neither
   * uses up a flight). One it has added before is free. The user's row is
   * locked, so two adds at once can't both take the last flight, and so is
   * the budget, so two trials' can't both take the month's last room.
   */
  async claim(tx: Tx, dataSource: DataSource, userId: string, flightId: string): Promise<void> {
    if (!(await this.limits(tx, dataSource, userId))) {
      return;
    }
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`trial_budget:${dataSource}`}))`);
    if (await this.admit(tx, dataSource, userId, flightId)) {
      await countTrialFlight(tx, dataSource, userId, {
        flightId,
        addedAt: this.clock.at(dataSource),
      });
    }
  }

  /** Whether the limits hold for this user here: a trial, and flights that cost something. */
  private async limits(db: Executor, dataSource: DataSource, userId: string): Promise<boolean> {
    if (isPreview(dataSource)) {
      return false;
    }
    const [user] = await db.select({ trial: users.trial }).from(users).where(eq(users.id, userId));
    return user?.trial ?? false;
  }

  /** Throws if the flight can't be added; false when it's counted already, true when it's a new one. */
  private async admit(
    db: Executor,
    dataSource: DataSource,
    userId: string,
    flightId: string,
  ): Promise<boolean> {
    if (await trialHasFlight(db, dataSource, userId, flightId)) {
      return false;
    }
    const allowed = this.budget.trial.flights;
    if ((await trialFlightsUsed(db, dataSource, userId)) >= allowed) {
      throw flightLimit(allowed);
    }
    if (!(await this.hasRoom(dataSource, db))) {
      throw trialFull();
    }
    return true;
  }
}
