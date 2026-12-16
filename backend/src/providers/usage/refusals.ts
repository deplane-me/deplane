import { and, count, eq, gte, max, sql } from 'drizzle-orm';

import type { Database } from '../../core/database/index.js';
import { auditEvents, sourced } from '../../sourced/gate.js';
import type { ProviderName, DataSource } from '../provider.js';
import { type RefusalReason, refusalReason } from './breakdown.js';

export interface Refusal {
  reason: RefusalReason;
  /** ERROR's: the error's code, when it had one. */
  errorCode: string | null;
  count: number;
  lastAt: Date;
}

/**
 * The calls the ledger refused before they went out since an instant, by
 * why (breakdown.ts, refusalReason), most first. A refused call has no
 * provider_calls row, so this reads the audit trail's provider.refused
 * events, grouped by their code and sentence.
 */
export async function refusalsOf(
  database: Database,
  calls: { dataSource: DataSource; provider: ProviderName; since: Date },
): Promise<Refusal[]> {
  const code = sql<string | null>`${auditEvents.detail} ->> 'code'`;
  const message = sql<string | null>`${auditEvents.detail} ->> 'message'`;
  const rows = await sourced(database.db, calls.dataSource)
    .select({ code, message, count: count(), lastAt: max(auditEvents.at) })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.kind, 'provider.refused'),
        gte(auditEvents.at, calls.since),
        sql`${auditEvents.detail} ->> 'provider' = ${calls.provider}`,
      ),
    )
    .groupBy(code, message);
  const reasons = new Map<string, Refusal>();
  for (const row of rows) {
    const { reason, errorCode } = refusalReason(row.code, row.message);
    const key = `${reason}:${errorCode ?? ''}`;
    const lastAt = row.lastAt ?? calls.since;
    const seen = reasons.get(key);
    reasons.set(key, {
      reason,
      errorCode,
      count: (seen?.count ?? 0) + row.count,
      lastAt: seen !== undefined && seen.lastAt > lastAt ? seen.lastAt : lastAt,
    });
  }
  return [...reasons.values()].toSorted(
    (a, b) =>
      b.count - a.count ||
      a.reason.localeCompare(b.reason) ||
      (a.errorCode ?? '').localeCompare(b.errorCode ?? ''),
  );
}
