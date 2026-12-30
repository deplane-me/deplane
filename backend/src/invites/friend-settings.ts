import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { inArray } from 'drizzle-orm';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { badInput } from '../errors.js';
import { serverSettings } from '../providers/settings/settings.table.js';
import { BUDGET, type BudgetConfig, memberCapOf, monthStart } from '../providers/usage/budget.js';
import { activeUsers, userSpend } from '../sourced/gate.js';

/** The owner's settings for friends (server_settings rows; docs/api.md, "Sharing a flight", "A member's budget"). */
export interface FriendSettings {
  /** Whether members may share their flights too (each share's new accounts count against the owner's limits). On by default. */
  friendsCanShare: boolean;
  /** How many new phones one flight share may make accounts for: 10 by default, 1 to 100. */
  shareMaxUses: number;
  /** What each member's own calls may cost a month, in USD; null: an equal share of the search share among the users. */
  memberMonthlyCapUsd: number | null;
}

const NAMES = {
  friendsCanShare: 'friends_can_share',
  shareMaxUses: 'share_max_uses',
  memberMonthlyCapUsd: 'member_monthly_cap_usd',
} as const;
const DEFAULT_USES = 10;
const MAX_USES = 100;

/** What's saved, over the defaults. */
export function friendSettingsOf(rows: readonly { name: string; value: string }[]): FriendSettings {
  const value = (name: string) => rows.find((row) => row.name === name)?.value;
  const uses = Number(value(NAMES.shareMaxUses));
  const cap = value(NAMES.memberMonthlyCapUsd);
  const capUsd = cap === undefined || cap === '' ? Number.NaN : Number(cap);
  return {
    friendsCanShare: value(NAMES.friendsCanShare) !== 'off',
    shareMaxUses: Number.isInteger(uses) && uses >= 1 && uses <= MAX_USES ? uses : DEFAULT_USES,
    memberMonthlyCapUsd: Number.isFinite(capUsd) && capUsd >= 0 ? capUsd : null,
  };
}

/** Whether the settings are ones to keep: BAD_INPUT saying why not. */
function check(settings: FriendSettings): void {
  const uses = settings.shareMaxUses;
  if (!Number.isInteger(uses) || uses < 1 || uses > MAX_USES) {
    throw badInput(`A share may make 1 to ${String(MAX_USES)} new accounts.`);
  }
  const cap = settings.memberMonthlyCapUsd;
  if (cap !== null && (!Number.isFinite(cap) || cap < 0)) {
    throw badInput('A member’s monthly cap is a number of dollars, 0 or more.');
  }
}

/**
 * The owner's settings for friends, read each time (they change rarely and
 * are read seldom); the member's cap also kept in the budget the ledger
 * reads (usage/ledger.ts).
 */
@Injectable()
export class FriendSettingsService implements OnModuleInit {
  constructor(
    private readonly database: Database,
    private readonly trail: AuditTrail,
    private readonly clock: Clock,
    @Inject(BUDGET) private readonly budget: BudgetConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.database.configured) {
      return;
    }
    try {
      this.budget.memberCapUsd = (await this.get()).memberMonthlyCapUsd;
    } catch {
      // No database yet (the schema's test): an equal share until a change.
    }
  }

  async get(): Promise<FriendSettings> {
    const rows = await this.database.db
      .select()
      .from(serverSettings)
      .where(inArray(serverSettings.name, Object.values(NAMES)));
    return friendSettingsOf(rows);
  }

  /**
   * What a user's own calls cost this month, in the data source, and their
   * cap: a member's share, a trial's searches and their fixed allowance, or
   * null for the owner (only the server's caps).
   */
  async usageOf(
    dataSource: DataSource,
    { userId, role, trial }: { userId: string; role: 'owner' | 'member'; trial: boolean },
  ): Promise<{ spentUsd: number; capUsd: number | null }> {
    const db = this.database.db;
    const since = monthStart(this.clock.at(dataSource));
    const spentUsd = await userSpend(db, dataSource, userId, since, trial);
    const share = async () =>
      trial ? this.budget.trial.searchCapUsd : memberCapOf(this.budget, await activeUsers(db));
    return {
      spentUsd: Math.round(spentUsd * 10_000) / 10_000,
      capUsd: role === 'owner' ? null : await share(),
    };
  }

  /** Changes what's given; BAD_INPUT for a share limit outside 1 to 100, or a negative cap. */
  async set(change: Partial<FriendSettings>): Promise<FriendSettings> {
    const before = await this.get();
    const after = { ...before, ...change };
    check(after);
    const updatedAt = new Date();
    const values: [string, string][] = [
      [NAMES.friendsCanShare, after.friendsCanShare ? 'on' : 'off'],
      [NAMES.shareMaxUses, String(after.shareMaxUses)],
      [
        NAMES.memberMonthlyCapUsd,
        after.memberMonthlyCapUsd === null ? '' : String(after.memberMonthlyCapUsd),
      ],
    ];
    await this.database.db.transaction(async (tx) => {
      for (const [name, value] of values) {
        await tx
          .insert(serverSettings)
          .values({ name, value, updatedAt })
          .onConflictDoUpdate({ target: serverSettings.name, set: { value, updatedAt } });
      }
    });
    this.budget.memberCapUsd = after.memberMonthlyCapUsd;
    await this.trail.record({
      kind: 'settings.changed',
      summary: `Friends’ settings: members ${after.friendsCanShare ? 'may' : 'may not'} share flights; a share makes up to ${String(after.shareMaxUses)} accounts; a member may spend ${after.memberMonthlyCapUsd === null ? 'an equal share' : `$${after.memberMonthlyCapUsd.toFixed(2)}`} a month`,
      detail: { before, after },
    });
    return after;
  }
}
