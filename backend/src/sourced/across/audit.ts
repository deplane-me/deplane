import { and, inArray, lt, sql } from 'drizzle-orm';

import { auditEvents } from '../../audit/audit.table.js';
import type { Db } from '../../core/database/index.js';

/**
 * Retention is by kind of data source, over all of each kind at once (every
 * preview one's 14 days, the rest's 90: audit/trail.service.ts): up to
 * `limit` events before `before` go. How many went.
 */
export async function pruneAuditBatch(
  db: Pick<Db, 'select' | 'delete'>,
  previews: boolean,
  before: Date,
  limit: number,
): Promise<number> {
  const ofKind = previews
    ? sql`${auditEvents.dataSource} like 'preview%'`
    : sql`${auditEvents.dataSource} not like 'preview%'`;
  const old = db
    .select({ id: auditEvents.id })
    .from(auditEvents)
    .where(and(ofKind, lt(auditEvents.at, before)))
    .limit(limit);
  const rows = await db
    .delete(auditEvents)
    .where(inArray(auditEvents.id, old))
    .returning({ id: auditEvents.id });
  return rows.length;
}
