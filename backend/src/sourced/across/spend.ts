import { and, count, eq, gte, inArray, isNull, sum } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import type { DataSource } from '../../data-source.js';
import { type BudgetConfig, memberCapOf, monthStart } from '../../providers/usage/budget.js';
import { providerCalls } from '../../providers/usage/provider-calls.table.js';
import { apiKeyUsers, users } from '../../users/users.table.js';

// A member's spend (docs/api.md, "A member's budget"): what the calls made
// with their keys (provider_calls.api_key_id) cost this month, in one data
// source, across their keys. Polls are no one's (a leg's poll serves
// everyone who has it), so they aren't anyone's spend.

type Reader = Pick<Db, 'select'>;

/** A user's calls since `since`, in the data source: what they cost. */
export async function userSpend(
  db: Reader,
  dataSource: DataSource,
  userId: string,
  since: Date,
): Promise<number> {
  const keys = db
    .select({ id: apiKeyUsers.apiKeyId })
    .from(apiKeyUsers)
    .where(eq(apiKeyUsers.userId, userId));
  const [row] = await db
    .select({ spent: sum(providerCalls.costUsd).mapWith(Number) })
    .from(providerCalls)
    .where(
      and(
        eq(providerCalls.dataSource, dataSource),
        gte(providerCalls.calledAt, since),
        inArray(providerCalls.apiKeyId, keys),
      ),
    );
  return row?.spent ?? 0;
}

/** The users the server has now (not removed): a member's equal share is the search share over them. */
export async function activeUsers(db: Reader): Promise<number> {
  const [row] = await db.select({ n: count() }).from(users).where(isNull(users.disabledAt));
  return row?.n ?? 1;
}

/**
 * The ledger's member check (providers/usage/ledger.ts): whether a call that
 * may cost `estimate`, made with `keyId`, would take its member past their
 * monthly share. False for the owner's keys, and calls with no key (polls).
 */
export async function memberOver(
  db: Reader,
  dataSource: DataSource,
  call: { keyId: string | null; estimate: number; now: Date },
  budget: BudgetConfig,
): Promise<boolean> {
  const member = await memberOfKey(db, call.keyId);
  if (member === null) {
    return false;
  }
  const spent = await userSpend(db, dataSource, member, monthStart(call.now));
  return spent + call.estimate > memberCapOf(budget, await activeUsers(db)) + 1e-9;
}

/** A key's member, if it's a member's (null for the owner's, or a key with no user). */
async function memberOfKey(db: Reader, keyId: string | null): Promise<string | null> {
  if (keyId === null) {
    return null;
  }
  const [row] = await db
    .select({ id: users.id })
    .from(apiKeyUsers)
    .innerJoin(users, eq(users.id, apiKeyUsers.userId))
    .where(and(eq(apiKeyUsers.apiKeyId, keyId), eq(users.role, 'member')));
  return row?.id ?? null;
}
