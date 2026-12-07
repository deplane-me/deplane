import { sql } from 'drizzle-orm';

import type { Db } from '../../core/database/index.js';
import type { DataSource } from '../../data-source.js';
import { POLL_QUEUE, POLL_TASK, PUSH_MAX_ATTEMPTS, PUSH_TASK } from '../../jobs/keys.js';

/**
 * Every data source but `ownTime`'s: the minute's tidy gives each tracked leg's
 * poll and each pending push the job it should have (jobs/jobs.ts's
 * reconcile), one queue for all data sources. Returns how many it wrote.
 */
export async function reconcileJobs(db: Db, ownTime: DataSource[]): Promise<number> {
  const others = ownTime.length === 0 ? sql`true` : sql`t.data_source not in ${ownTime}`;
  const outboxOthers = ownTime.length === 0 ? sql`true` : sql`o.data_source not in ${ownTime}`;
  const polls = await db.execute(sql`
    select graphile_worker.add_job(
      ${POLL_TASK}, json_build_object('dataSource', t.data_source, 'legId', t.leg_id),
      queue_name := ${POLL_QUEUE}, run_at := t.next_poll_at,
      job_key := 'poll:' || t.data_source || ':' || t.leg_id, job_key_mode := 'replace')
    from tracking t
    where t.next_poll_at is not null and ${others}
    and not exists (
      select 1 from graphile_worker.jobs j
      where j.key = 'poll:' || t.data_source || ':' || t.leg_id
      and (j.locked_at is not null or j.run_at = t.next_poll_at)
    )`);
  const pushes = await db.execute(sql`
    select graphile_worker.add_job(
      ${PUSH_TASK}, json_build_object('id', o.id),
      run_at := o.next_attempt_at, max_attempts := ${PUSH_MAX_ATTEMPTS},
      job_key := 'push:' || o.id, job_key_mode := 'replace')
    from push_outbox o
    where o.status = 'pending' and ${outboxOthers}
    and not exists (select 1 from graphile_worker.jobs j where j.key = 'push:' || o.id)`);
  return polls.rows.length + pushes.rows.length;
}
