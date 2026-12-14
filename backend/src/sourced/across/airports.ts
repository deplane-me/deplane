import { sql } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';

/**
 * The airports the saved flights still being polled use, in every data
 * source: where each leaves from, where it's going, and where it went
 * instead when diverted. Across data sources because an airport's layout is
 * the server's, whichever data source's flight wants it
 * (airport-layouts/layout-queue.service.ts).
 */
export async function airportsInUse(db: Pick<Db, 'execute'>): Promise<string[]> {
  const result = await db.execute<{ icao: string }>(sql`
    select distinct airport.icao from (
      select l.origin_icao as origin, s.planned_dest_icao as dest, s.actual_dest_icao as diverted
      from tracking t
      join flight_legs l on l.id = t.leg_id and l.data_source = t.data_source
      left join flight_state s on s.leg_id = t.leg_id and s.data_source = t.data_source
      where t.next_poll_at is not null
    ) used, lateral (values (used.origin), (used.dest), (used.diverted)) as airport(icao)
    where airport.icao is not null
    order by airport.icao`);
  return result.rows.map((row) => row.icao);
}
