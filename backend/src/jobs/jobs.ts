import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { inSpan } from '../audit/telemetry.js';
import type { Db } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { pushOutbox, reconcileJobs, sourced, tracking } from '../sourced/gate.js';
import {
  CHECKIN_TASK,
  LAYOUT_CHECK_TASK,
  LAYOUT_MAX_ATTEMPTS,
  LAYOUT_QUEUE,
  LAYOUT_TASK,
  layoutKey,
  LEAVE_TASK,
  POLL_QUEUE,
  POLL_TASK,
  pollKey,
  PUSH_MAX_ATTEMPTS,
  PUSH_TASK,
  pushKey,
  REDRAW_TASK,
  RETENTION_TASK,
  SANDBOX_SWEEP_TASK,
  START_TASK,
  TIDY_TASK,
  USUAL_MAX_ATTEMPTS,
  USUAL_TASK,
  usualKey,
} from './keys.js';

// The background work's jobs, as Graphile Worker keeps them (its own schema,
// graphile_worker, made when the app starts: worker.service.ts). These write
// them through the caller's connection, so a job goes in the same
// transaction as what it's for: a poll planned with the tracking row that
// records the plan, a push queued with its outbox row. The tables stay the
// record (tracking.next_poll_at and reason, push_outbox's status); a job is
// what wakes a worker for it, and only one worker takes a job.
//
// Graphile runs jobs by the real clock. A data source on its own time (the mock
// data source's time-lapse: Clock's Warp) keeps its rows in its own time, and its
// jobs are due when the real clock reaches them (Clock.realAt): the callers
// pass that, and `reconcile` leaves such a data source to `rescheduleDataSource`.

export {
  CHECKIN_TASK,
  LAYOUT_CHECK_TASK,
  LAYOUT_TASK,
  LEAVE_TASK,
  POLL_TASK,
  PUSH_TASK,
  REDRAW_TASK,
  RETENTION_TASK,
  SANDBOX_SWEEP_TASK,
  START_TASK,
  TIDY_TASK,
  USUAL_TASK,
};

/**
 * A job run in a span of its own (`job poll-leg` …), with its id and attempt,
 * so its queries and calls are one trace (docs/telemetry.md; a no-op without
 * telemetry).
 */
export function inJobSpan<T>(
  task: string,
  job: { id: string; attempts: number },
  run: () => Promise<T>,
): Promise<T> {
  return inSpan(
    `job ${task}`,
    { 'job.task': task, 'job.id': job.id, 'job.attempt': job.attempts },
    run,
  );
}

/**
 * The retention sweep (retention/), due now: when a worker starts, so a
 * server that was off catches up at once rather than at the next day's run.
 * Keyed: pods starting together, or a restart while one waits, queue one.
 */
export async function scheduleRetention(db: Pick<Db, 'execute'>, at: Date): Promise<void> {
  await db.execute(sql`select graphile_worker.add_job(
    ${RETENTION_TASK}, '{}'::json,
    run_at := ${at}, job_key := ${RETENTION_TASK}, job_key_mode := 'replace')`);
}

/** A layout job's payload, read. */
export const LayoutPayload = z.object({ icao: z.string() });

/**
 * What the layout jobs call: the airport layouts' service
 * (airport-layouts/airport-layouts.service.ts), provided under this token by
 * its module, so the jobs know it only by this shape.
 */
export const LAYOUT_JOBS = Symbol('LAYOUT_JOBS');

export interface LayoutJobs {
  /** A fetch queued for each airport whose layout is missing or old; the airports. */
  scheduleDue: () => Promise<string[]>;
  /** One airport's layout fetched and stored; throws when the fetch fails. */
  refresh: (icao: string) => Promise<boolean>;
}

/**
 * The airport's layout fetched from OpenStreetMap now (airport-layouts/),
 * replacing a job it has: pods starting together queue one, and a fetch
 * that ran out of tries gets its tries back with the day's check.
 */
export async function scheduleLayoutRefresh(
  db: Pick<Db, 'execute'>,
  icao: string,
  at: Date,
): Promise<void> {
  const payload = JSON.stringify({ icao });
  await db.execute(sql`select graphile_worker.add_job(
    ${LAYOUT_TASK}, ${payload}::json, queue_name := ${LAYOUT_QUEUE},
    run_at := ${at}, max_attempts := ${LAYOUT_MAX_ATTEMPTS}, job_key := ${layoutKey(icao)},
    job_key_mode := 'replace')`);
}

interface PollJob {
  dataSource: DataSource;
  legId: string;
}

/** A poll job's payload, read. */
export const PollPayload = z.object({ dataSource: z.string(), legId: z.string() });

/** A push job's payload, read. */
export const PushPayload = z.object({ id: z.number().int() });

interface PushJob {
  id: number;
}

/** The pool or a transaction: whatever the write it goes with is on. */
type Executor = Pick<Db, 'execute'>;

/**
 * The leg's poll job, due at `at` (by the real clock), replacing the one it had. If that one is
 * running (this is its poll planning the next), Graphile lets it finish and
 * keeps this one as the leg's.
 */
export async function schedulePoll(
  db: Executor,
  dataSource: DataSource,
  legId: string,
  at: Date,
): Promise<void> {
  const payload = JSON.stringify({ dataSource, legId } satisfies PollJob);
  await db.execute(sql`select graphile_worker.add_job(
    ${POLL_TASK}, ${payload}::json,
    queue_name := ${POLL_QUEUE}, run_at := ${at}, job_key := ${pollKey(dataSource, legId)},
    job_key_mode := 'replace')`);
}

/**
 * The leg's one look for its usual terminals (flights/usual-terminal.service.ts),
 * due at `at` by the real clock, in the polls queue. Written once, with the
 * leg's usual_terminals row; `preserve_run_at`, so writing it again (it isn't)
 * would never move it.
 */
export async function scheduleUsualLook(
  db: Executor,
  dataSource: DataSource,
  legId: string,
  at: Date,
): Promise<void> {
  const payload = JSON.stringify({ dataSource, legId } satisfies PollJob);
  await db.execute(sql`select graphile_worker.add_job(
    ${USUAL_TASK}, ${payload}::json,
    queue_name := ${POLL_QUEUE}, run_at := ${at}, max_attempts := ${USUAL_MAX_ATTEMPTS},
    job_key := ${usualKey(dataSource, legId)}, job_key_mode := 'preserve_run_at')`);
}

/**
 * No more polls for the leg (finished, or taken off). One running is left to
 * finish, and goes when it does; its run again, if it failed, finds the row
 * finished or gone. Not remove_job on a running job: that deletes one locked
 * over 4 hours ago by the database's clock, where the job was locked by the
 * app's (useNodeTime), and a job deleted while running leaves its queue
 * locked for good.
 */
export async function unschedulePoll(
  db: Executor,
  dataSource: DataSource,
  legId: string,
): Promise<void> {
  await db.execute(sql`
    select graphile_worker.remove_job(key) from graphile_worker.jobs
    where key = ${pollKey(dataSource, legId)} and locked_at is null`);
}

/** A job for each outbox row, due at `at` by the real clock (now, or a retry's time). */
export async function schedulePushes(db: Executor, ids: number[], at: Date): Promise<void> {
  for (const id of ids) {
    const payload = JSON.stringify({ id } satisfies PushJob);
    await db.execute(sql`select graphile_worker.add_job(
      ${PUSH_TASK}, ${payload}::json,
      run_at := ${at}, max_attempts := ${PUSH_MAX_ATTEMPTS}, job_key := ${pushKey(id)},
      job_key_mode := 'replace')`);
  }
}

/**
 * A job for every tracked leg with a next poll and every pending push that
 * has none, or whose job is due at another time than the table says (not
 * one running), in every data source (the gate's reconcileJobs). For the
 * switch to jobs (rows planned before), and as a net: a row planned by a pod
 * still on the old code, mid-rollout, gets its job within a minute. Not the
 * data sources on their own time (`ownTime`), whose jobs aren't due at their
 * rows' times: rescheduleDataSource does theirs. Returns how many it wrote.
 */
export function reconcile(db: Db, ownTime: DataSource[] = []): Promise<number> {
  return reconcileJobs(db, ownTime);
}

/** Graphile's jobs, to join a row's job by its key: when it's due, and whether it's running. */
const JOBS = sql`graphile_worker.jobs j`;
const runAt = sql<Date | string | null>`j.run_at`;
const notRunning = sql`j.locked_at is null`;

/**
 * A data source on its own time: each tracked leg's poll and each pending push
 * due when the real clock reaches its row's time (`realAt`), where its job
 * is missing or due at another time (not one running). After the data source's
 * clock changes speed or jumps, and as reconcile's net. Returns how many it
 * wrote.
 */
export async function rescheduleDataSource(
  db: Db,
  dataSource: DataSource,
  realAt: (at: Date) => Date,
): Promise<number> {
  const scoped = sourced(db, dataSource);
  const legs = await scoped
    .select({ legId: tracking.legId, nextPollAt: tracking.nextPollAt, runAt })
    .from(tracking)
    .leftJoin(JOBS, sql`j.key = 'poll:' || ${tracking.dataSource} || ':' || ${tracking.legId}`)
    .where(and(isNotNull(tracking.nextPollAt), notRunning));
  let written = 0;
  for (const row of legs) {
    const due = realAt(new Date(row.nextPollAt ?? 0));
    if (row.runAt === null || new Date(row.runAt).getTime() !== due.getTime()) {
      await schedulePoll(db, dataSource, row.legId, due);
      written += 1;
    }
  }
  const pushes = await scoped
    .select({ id: pushOutbox.id, nextAttemptAt: pushOutbox.nextAttemptAt, runAt })
    .from(pushOutbox)
    .leftJoin(JOBS, sql`j.key = 'push:' || ${pushOutbox.id}`)
    .where(and(eq(pushOutbox.status, 'pending'), notRunning));
  for (const row of pushes) {
    const due = realAt(new Date(row.nextAttemptAt));
    if (row.runAt === null || new Date(row.runAt).getTime() !== due.getTime()) {
      await schedulePushes(db, [row.id], due);
      written += 1;
    }
  }
  return written;
}

/**
 * Frees the jobs of workers that took one before `before` and still hold it:
 * a pod killed mid-job (OOM, a node lost) can't finish or hand it back, and
 * Graphile itself would wait 4 hours. A poll or a send takes seconds; the
 * caller picks a cutoff far past that. The job runs again, and the row's
 * claim (tracking.service.ts, sender.service.ts) says whether it's due.
 * Returns the workers freed.
 */
export async function freeStuck(db: Executor, before: Date): Promise<string[]> {
  const stuck = await db.execute<{ worker: string }>(sql`
    select distinct locked_by as worker from graphile_worker.jobs
    where locked_at is not null and locked_at < ${before} and locked_by is not null`);
  const workers = stuck.rows.map((row) => row.worker);
  if (workers.length > 0) {
    await db.execute(
      sql`select graphile_worker.force_unlock_workers(${sql.param(workers)}::text[])`,
    );
  }
  return workers;
}
