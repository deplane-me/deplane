import { sql } from 'drizzle-orm';

import type { Db } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * One data source emptied, in the transaction (the mock data source's reset:
 * aeroapi-mock/clock.service.ts; a sandbox's reset and the idle sandboxes'
 * cleanup: preview/controls.service.ts, preview/cleanup.service.ts): every row of its in the app's tables with a
 * `data_source` column, as the database itself lists them, but those of the
 * tables named in `keep`; and its jobs not yet running, first. Only this data
 * source's rows: each statement names it.
 */
export async function emptyDataSource(
  tx: Tx,
  dataSource: DataSource,
  keep: ReadonlySet<string>,
): Promise<void> {
  const tables = await tx.execute<{ table_name: string }>(sql`
    select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'data_source'`);
  // Its jobs first: a poll or a push of the data source's, not yet running.
  await tx.execute(sql`
    select graphile_worker.remove_job(j.key) from graphile_worker.jobs j
    where j.locked_at is null and (j.key like ${`poll:${dataSource}:%`}
      or j.key in (select 'push:' || o.id from push_outbox o where o.data_source = ${dataSource}))`);
  // Legs first: what hangs off them goes with them (their foreign keys cascade).
  await tx.execute(sql`delete from flight_legs where data_source = ${dataSource}`);
  for (const { table_name: table } of tables.rows) {
    if (!keep.has(table) && table !== 'flight_legs') {
      await tx.execute(sql`delete from ${sql.identifier(table)} where data_source = ${dataSource}`);
    }
  }
}
