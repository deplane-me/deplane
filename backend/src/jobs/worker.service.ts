import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import {
  Logger as GraphileLogger,
  type JobHelpers,
  parseCronItems,
  run,
  runMigrations,
  type Runner,
  type RunnerOptions,
  runOnce,
  type TaskList,
} from 'graphile-worker';
import { Pool } from 'pg';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import {
  CHECKIN_TASK,
  inJobSpan,
  LAYOUT_CHECK_TASK,
  LAYOUT_TASK,
  LEAVE_TASK,
  POLL_TASK,
  PUSH_TASK,
  reconcile,
  REDRAW_TASK,
  RETENTION_TASK,
  SANDBOX_SWEEP_TASK,
  scheduleRetention,
  START_TASK,
  TIDY_TASK,
  USUAL_TASK,
} from './jobs.js';
import { type Handler, JobTasks } from './tasks.service.js';

/** How many runOnce passes runDue makes at most (it stops at the first that finds nothing free). */
const RUN_DUE_PASSES = 50;
/** Jobs one pod runs at once: a poll (the polls queue runs one at a time) and a push beside it. */
const CONCURRENCY = 2;

/**
 * The background work, as Graphile Worker jobs in this database (its own
 * schema, graphile_worker, migrated when the app starts, whatever POLLER
 * says: every pod writes jobs). Where POLLER=on, a worker runs in this
 * process: each saved leg's `poll-leg` job, each outbox row's `send-push`
 * (jobs.ts), and, every minute (Graphile's cron, once across pods), the Live
 * Activity start window, the redraw of those on flights in the air
 * (push/redraw.service.ts), the check-in reminders (push/checkin.service.ts), the leave alerts (push/leave.service.ts) and a tidy (jobs gone missing or stuck, the search
 * cache, the outbox's done rows, the audit trail past its retention), and,
 * daily and once at start, FlightAware's raw data past its time cleared
 * (`flightaware-retention`, retention/), and the airports' layouts missing
 * or old fetched from OpenStreetMap (airport-layouts/). Only
 * one worker takes a job, so two pods running at once (a rollout) never poll
 * or push twice. The worker stops with the app (SIGTERM): the jobs running
 * finish, and the rest are the next pod's.
 *
 * Time is the app's (useNodeTime): a job is due when the Clock says, as the
 * plans that set it were worked out. Tests run the due jobs at their clock
 * with runDue.
 */
@Injectable()
export class JobWorker implements OnModuleInit, OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Jobs');
  private pool: Pool | undefined;
  private runner: Runner | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly tasks: JobTasks,
  ) {}

  /** Graphile's schema, before anything writes a job. */
  async onModuleInit(): Promise<void> {
    const url = this.config.get('DATABASE_URL', { infer: true });
    if (url === undefined) {
      return;
    }
    this.pool = new Pool({ connectionString: url, max: CONCURRENCY + 2 });
    // A connection lost (a failover, a restart) is logged, never thrown:
    // Graphile reconnects.
    const warn = (error: Error): void => {
      this.logger.warn(String(error));
    };
    this.pool.on('error', warn);
    this.pool.on('connect', (client) => {
      client.on('error', warn);
    });
    await runMigrations(this.options());
  }

  /** Where POLLER=on: every row's job made sure of, then the worker. */
  async onApplicationBootstrap(): Promise<void> {
    if (this.pool === undefined || this.config.get('POLLER', { infer: true }) !== 'on') {
      return;
    }
    const written = await reconcile(this.database.db, this.clock.ownTimeDataSources());
    if (written > 0) {
      this.logger.log(`Scheduled ${String(written)} job(s) for rows that had none`);
    }
    // FlightAware's data past its time cleared now, not at the day's run: a server that was off catches up.
    await scheduleRetention(this.database.db, this.clock.now());
    // An airport with no layout, or an old one, gets its fetch now (airport-layouts/).
    await this.tasks.checkLayouts();
    // A saved leg with no usual-terminal decision (saved before they were made on saving) gets one now.
    await this.tasks.catchUpUsual();
    this.tasks.workerStarted();
    this.runner = await this.start();
  }

  /** The worker stops first, so the jobs running finish while the database is still there. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.runner?.stop('the app is stopping');
    this.runner = undefined;
    await this.pool?.end();
    this.pool = undefined;
  }

  /** A worker, running until stopped: the app's (onApplicationBootstrap), or a test's second one. */
  start(): Promise<Runner> {
    return run({
      ...this.options(),
      taskList: this.taskList(this.tasks.handlers()),
      parsedCronItems: parseCronItems([
        { task: START_TASK, match: '* * * * *', identifier: START_TASK },
        { task: REDRAW_TASK, match: '* * * * *', identifier: REDRAW_TASK },
        { task: CHECKIN_TASK, match: '* * * * *', identifier: CHECKIN_TASK },
        { task: LEAVE_TASK, match: '* * * * *', identifier: LEAVE_TASK },
        { task: TIDY_TASK, match: '* * * * *', identifier: TIDY_TASK },
        // FlightAware's raw data past FLIGHTAWARE_RETENTION_DAYS, daily (retention/); and at start, above.
        { task: RETENTION_TASK, match: '43 4 * * *', identifier: RETENTION_TASK },
        // The airports' layouts missing or 30 days old, daily (airport-layouts/); and at start, above.
        { task: LAYOUT_CHECK_TASK, match: '27 5 * * *', identifier: LAYOUT_CHECK_TASK },
        // A Preview Server's idle sandboxes, hourly (preview/cleanup.service.ts); none elsewhere.
        ...(this.config.get('PREVIEW_ONLY', { infer: true }) === 'on'
          ? [{ task: SANDBOX_SWEEP_TASK, match: '17 * * * *', identifier: SANDBOX_SWEEP_TASK }]
          : []),
      ]),
      concurrency: CONCURRENCY,
      pollInterval: this.config.get('POLL_EVERY_SECONDS', { infer: true }) * 1000,
    });
  }

  /**
   * Runs one task's jobs due now (by the Clock: a test's moves only when
   * told), until none is left, and returns how many did their work. What
   * the tests call instead of waiting for the worker.
   *
   * One runOnce isn't enough: Graphile marks a job complete without waiting
   * (which unlocks its queue), so the run's next look can find the polls
   * queue still locked by the job just done, and stop. And a runOnce beside
   * another (two at once) finds the queue locked by the other's job. So it
   * goes again while a job is due and free, a few times at most.
   */
  async runDue(
    task:
      | typeof POLL_TASK
      | typeof PUSH_TASK
      | typeof RETENTION_TASK
      | typeof LAYOUT_TASK
      | typeof USUAL_TASK,
  ): Promise<number> {
    const handler = this.tasks.handlers()[task];
    // Jobs run (each pass's), and those that did their work.
    const count = { ran: 0, done: 0 };
    const options: RunnerOptions = {
      ...this.options(),
      taskList: this.taskList({
        [task]: async (payload) => {
          count.ran += 1;
          const did = await handler(payload);
          count.done += did ? 1 : 0;
          return did;
        },
      }),
    };
    for (let pass = 0; pass < RUN_DUE_PASSES && (await this.anyFree(task)); pass += 1) {
      const before = count.ran;
      await runOnce(options);
      if (count.ran === before) {
        // Another run holds the queue: give it a moment.
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      }
    }
    return count.done;
  }

  /** Whether a job of the task is due by the Clock and no worker holds it. */
  private async anyFree(task: string): Promise<boolean> {
    const free = await this.database.db.execute(sql`
      select 1 from graphile_worker.jobs
      where task_identifier = ${task} and run_at <= ${this.clock.now()}
      and locked_at is null and attempts < max_attempts
      limit 1`);
    return free.rows.length > 0;
  }

  // Each job in a span of its own (jobs.ts's inJobSpan).
  private taskList(handlers: Record<string, Handler>): TaskList {
    return Object.fromEntries(
      Object.entries(handlers).map(([name, handler]) => [
        name,
        async (payload: unknown, helpers: JobHelpers) => {
          await inJobSpan(name, helpers.job, () => handler(payload));
        },
      ]),
    );
  }

  private options(): RunnerOptions {
    return {
      pgPool: this.pool,
      // The app's clock decides what's due, as it planned it.
      useNodeTime: true,
      // Works behind a transaction-mode pooler too, and on the tests' PGlite,
      // whose connections share one session.
      noPreparedStatements: true,
      noHandleSignals: true,
      logger: this.graphileLogger,
    };
  }

  // Graphile's log, through Nest's: each job's start and end only at debug.
  private readonly graphileLogger = new GraphileLogger(() => (level, message) => {
    if (level === 'error') {
      this.logger.error(message);
    } else if (level === 'warning') {
      this.logger.warn(message);
    } else {
      this.logger.debug(message);
    }
  });
}
