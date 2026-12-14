import { sql } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';

/**
 * Every data source's layout match counts from before `day` (an ISO date)
 * deleted: they're kept 180 days (airport-layouts/match-counter.service.ts).
 * Across data sources because the day's check that prunes them is the
 * server's. How many rows went.
 */
export async function pruneMatchStats(db: Pick<Db, 'execute'>, day: string): Promise<number> {
  const result = await db.execute(sql`delete from layout_match_stats where day < ${day}`);
  return result.rowCount ?? 0;
}
