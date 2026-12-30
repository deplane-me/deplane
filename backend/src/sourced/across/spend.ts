import { and, count, eq, gte, inArray, isNull, ne, sum } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import { FlightsError } from '../../errors.js';
import type { DataSource, Purpose } from '../../providers/provider.js';
import {
  type BudgetConfig,
  memberCapOf,
  monthStart,
  REFUSAL_MESSAGES,
} from '../../providers/usage/budget.js';
import { providerCalls } from '../../providers/usage/provider-calls.table.js';
import { flightLimit, roomToSearch } from '../../trial/rules.js';
import { apiKeyUsers, users } from '../../users/users.table.js';
import type { Executor } from '../sourced.js';
import { moneyAt, trialFlightsUsed } from '../trial-count.js';

// A member's spend (docs/api.md, "A member's budget"): what the calls made
// with their keys (provider_calls.api_key_id) cost this month, in one data
// source, across their keys. Polls are no one's (a leg's poll serves
// everyone who has it), so they aren't anyone's spend.

type Reader = Pick<Db, 'select'>;

/**
 * A user's calls since `since`, in the data source: what they cost. For a
 * trial (`searchesOnly`), without what following a flight they added cost:
 * that's their flights' budget (trial/allowance.service.ts), not their
 * searches'.
 */
export async function userSpend(
  db: Reader,
  dataSource: DataSource,
  userId: string,
  since: Date,
  searchesOnly = false,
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
        searchesOnly ? ne(providerCalls.purpose, 'track') : undefined,
      ),
    );
  return row?.spent ?? 0;
}

/**
 * The users a member's equal share is the search share over: those the server
 * has now (not removed), without its trials, whose searches have a fixed cap.
 */
export async function activeUsers(db: Reader): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(users)
    .where(and(isNull(users.disabledAt), eq(users.trial, false)));
  return row?.n ?? 1;
}

/** A call the ledger is about to make, as far as its member's limits go. */
interface MemberCall {
  keyId: string | null;
  /** The most it may cost. */
  estimate: number;
  now: Date;
  purpose: Purpose;
  /** Whether it finds a flight being added, which the add has let through already. */
  adding: boolean;
}

/**
 * The ledger's member check (providers/usage/ledger.ts): throws if a call made
 * with a member's key may not go out. A member's stops at their monthly
 * share. A trial's searches stop once its flights are used (FLIGHT_LIMIT:
 * there's nothing left to look for), at a fixed amount a month, and at what
 * the month has left beside the flights being followed. Never the owner's
 * keys, nor calls with no key (polls).
 */
export async function refuseMember(
  db: Executor,
  dataSource: DataSource,
  call: MemberCall,
  budget: BudgetConfig,
): Promise<void> {
  const member = await memberOfKey(db, call.keyId);
  if (member === null) {
    return;
  }
  const since = monthStart(call.now);
  const over = async (capUsd: number, searchesOnly: boolean) =>
    (await userSpend(db, dataSource, member.id, since, searchesOnly)) + call.estimate >
    capUsd + 1e-9;
  if (!member.trial) {
    if (await over(memberCapOf(budget, await activeUsers(db)), false)) {
      throw new FlightsError('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.member);
    }
    return;
  }
  if (call.purpose === 'track') {
    return;
  }
  const { flights, searchCapUsd } = budget.trial;
  if (
    call.purpose === 'search' &&
    !call.adding &&
    (await trialFlightsUsed(db, dataSource, member.id)) >= flights
  ) {
    throw flightLimit(flights);
  }
  if (await over(searchCapUsd, true)) {
    throw new FlightsError('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.trial);
  }
  // However many trials there are, their searches leave the flights being followed their money.
  if (!roomToSearch(await moneyAt(db, dataSource, call.now), call.estimate, budget.capUsd)) {
    throw new FlightsError('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.searchShare);
  }
}

/** A key's member, if it's a member's (null for the owner's, or a key with no user). */
async function memberOfKey(
  db: Reader,
  keyId: string | null,
): Promise<{ id: string; trial: boolean } | null> {
  if (keyId === null) {
    return null;
  }
  const [row] = await db
    .select({ id: users.id, trial: users.trial })
    .from(apiKeyUsers)
    .innerJoin(users, eq(users.id, apiKeyUsers.userId))
    .where(and(eq(apiKeyUsers.apiKeyId, keyId), eq(users.role, 'member')));
  return row ?? null;
}
