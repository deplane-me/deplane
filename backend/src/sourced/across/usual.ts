import { sql } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import type { DataSource } from '../../data-source.js';

/**
 * Every data source's saved legs still being polled that have no
 * usual-terminal decision yet: legs saved before the decision was made on
 * saving (flights/usual-terminal.service.ts). Across data sources because the
 * worker's catch-up at start is the server's work, not a request's
 * (flights/poller.service.ts, catchUpUsual).
 */
export async function undecidedLegs(
  db: Pick<Db, 'execute'>,
): Promise<{ dataSource: DataSource; legId: string }[]> {
  const result = await db.execute<{ data_source: DataSource; leg_id: string }>(sql`
    select t.data_source, t.leg_id from tracking t
    where t.next_poll_at is not null
    and not exists (
      select 1 from usual_terminals u
      where u.leg_id = t.leg_id and u.data_source = t.data_source
    )
    order by t.next_poll_at, t.leg_id`);
  return result.rows.map((row) => ({ dataSource: row.data_source, legId: row.leg_id }));
}
