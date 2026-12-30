import { Inject, Injectable, Logger } from '@nestjs/common';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { PollerService } from '../flights/poller.service.js';
import { SearchCache } from '../flights/search-cache.js';
import { SandboxCleanup } from '../preview/cleanup.service.js';
import {
  CheckinReminder,
  LeaveAlerts,
  LiveActivityRedrawer,
  LiveActivityStarter,
} from '../push/minute-jobs.js';
import { PushSender } from '../push/sender.service.js';
import { RetentionService } from '../retention/retention.service.js';
import {
  CHECKIN_TASK,
  freeStuck,
  LAYOUT_CHECK_TASK,
  LAYOUT_JOBS,
  LAYOUT_TASK,
  type LayoutJobs,
  LayoutPayload,
  LEAVE_TASK,
  POLL_TASK,
  PollPayload,
  PUSH_TASK,
  PushPayload,
  reconcile,
  REDRAW_TASK,
  rescheduleDataSource,
  RETENTION_TASK,
  SANDBOX_SWEEP_TASK,
  START_TASK,
  TIDY_TASK,
  USUAL_TASK,
} from './jobs.js';

const MINUTE = 60_000;
/** A job held this long by one worker is a dead pod's (a poll or a send takes seconds). */
const STUCK_AFTER_MS = 10 * MINUTE;

/** A task as this app writes them: true if it did the work (a poll, a send), false if there was none. */
export type Handler = (payload: unknown) => Promise<boolean>;

/**
 * What each job does (jobs.ts names them; worker.service.ts runs them): a
 * leg's poll, an outbox row's send, and the minute's five, the Live Activity
 * start window, their redraw in the air, the check-in reminders, the leave alerts and the tidy, the day's FlightAware retention sweep
 * (retention/), and, on a Preview Server, the hour's sweep of idle
 * sandboxes, and the airports' layouts from OpenStreetMap: the day's check
 * and each airport's fetch (airport-layouts/). The timed ones never throw:
 * they run again. A layout's fetch does, so Graphile tries it again.
 */
@Injectable()
export class JobTasks {
  private readonly logger = new Logger('Jobs');

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly poller: PollerService,
    private readonly sender: PushSender,
    private readonly starter: LiveActivityStarter,
    private readonly redrawer: LiveActivityRedrawer,
    private readonly checkins: CheckinReminder,
    private readonly leaves: LeaveAlerts,
    private readonly cache: SearchCache,
    private readonly sandboxes: SandboxCleanup,
    private readonly retention: RetentionService,
    @Inject(LAYOUT_JOBS) private readonly layouts: LayoutJobs,
  ) {}

  /** Where a worker runs: the outbox's gauges, if pushes are configured. */
  workerStarted(): void {
    if (this.sender.configured) {
      this.sender.observe();
    }
  }

  /** Each task's handler, by its name. */
  handlers(): Record<string, Handler> {
    return {
      // A payload that isn't the task's throws, which fails the job:
      // Graphile logs it and retries it.
      [POLL_TASK]: (payload) => {
        const { dataSource, legId } = PollPayload.parse(payload);
        return this.poller.pollLeg(dataSource, legId);
      },
      [USUAL_TASK]: (payload) => {
        const { dataSource, legId } = PollPayload.parse(payload);
        return this.poller.lookUsual(dataSource, legId);
      },
      [PUSH_TASK]: (payload) => this.sender.sendQueued(PushPayload.parse(payload).id),
      [START_TASK]: () => this.quietly(async () => (await this.starter.startDue()) > 0),
      [REDRAW_TASK]: () => this.quietly(async () => (await this.redrawer.redrawDue()) > 0),
      [CHECKIN_TASK]: () => this.quietly(async () => (await this.checkins.remindDue()) > 0),
      [LEAVE_TASK]: () => this.quietly(async () => (await this.leaves.alertDue()) > 0),
      [TIDY_TASK]: async () => {
        await this.tidy();
        return true;
      },
      [SANDBOX_SWEEP_TASK]: () =>
        this.quietly(async () => (await this.sandboxes.sweep()).length > 0),
      [LAYOUT_TASK]: (payload) => this.layouts.refresh(LayoutPayload.parse(payload).icao),
      [LAYOUT_CHECK_TASK]: () => this.checkLayouts(),
      // Graphile's cron gives its jobs a `_cron`; the one queued at start-up has none (jobs.ts).
      [RETENTION_TASK]: (payload) =>
        this.retention.sweepQuietly(
          typeof payload === 'object' && payload !== null && '_cron' in payload ? 'daily' : 'start',
        ),
    };
  }

  /** A fetch queued for each airport whose layout is missing or old (at start, and daily). Never throws. */
  checkLayouts(): Promise<boolean> {
    return this.quietly(async () => (await this.layouts.scheduleDue()).length > 0);
  }

  /**
   * At start: a usual-terminal decision for every leg still polled that has
   * none (saved before decisions were made on saving), its looks spaced a
   * minute apart (flights/poller.service.ts). Never throws.
   */
  catchUpUsual(): Promise<boolean> {
    return this.quietly(async () => (await this.poller.catchUpUsual()) > 0);
  }

  /** A timed task's work, never thrown: logged, and false (it runs again). */
  private async quietly(work: () => Promise<boolean>): Promise<boolean> {
    try {
      return await work();
    } catch (error) {
      this.logger.error(error);
      return false;
    }
  }

  /** Jobs gone missing or stuck, and the sweeps. Never throws: it runs again in a minute. */
  async tidy(): Promise<void> {
    try {
      const freed = await freeStuck(
        this.database.db,
        new Date(this.clock.now().getTime() - STUCK_AFTER_MS),
      );
      if (freed.length > 0) {
        this.logger.warn(`Freed the jobs of ${freed.join(', ')}: held over 10 minutes`);
      }
      await reconcile(this.database.db, this.clock.ownTimeDataSources());
      for (const dataSource of this.clock.ownTimeDataSources()) {
        const written = await rescheduleDataSource(this.database.db, dataSource, (at) =>
          this.clock.realAt(dataSource, at),
        );
        if (written > 0) {
          this.logger.log(`Rescheduled ${String(written)} job(s) for ${dataSource}'s own time`);
        }
      }
      await this.cache.sweep();
      await this.sender.sweep();
      await this.retention.pruneTrail();
    } catch (error) {
      this.logger.error(error);
    }
  }
}
