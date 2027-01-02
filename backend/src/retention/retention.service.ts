import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { LIVE } from '../data-source.js';
import type { Env } from '../env.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { type Counts, deleteLiveFlights, type Refresh, sweep, type Writer } from './clear.js';
import { cutoffOf } from './rules.js';

/** What a run did, or (a dry run) would do. */
export interface RetentionReport {
  /** sweep (the daily job), purge, or purge with every flight. */
  run: 'sweep' | 'purge' | 'purge-flights';
  dryRun: boolean;
  /** What started it: the daily job, the run at start-up, or `cli flightaware`. */
  by: RetentionTrigger;
  /** Raw data received before this was cleared. */
  before: Date;
  retentionDays: number;
  counts: Counts;
  /** All the counts added up. */
  total: number;
}

/** What started a run: the daily job (04:43 UTC), the run each time the server starts, or the CLI. */
export type RetentionTrigger = 'daily' | 'start' | 'cli';

const lookup = { purpose: 'reference' } as const;

/** "12 observations, 3 flightState": the counts that aren't 0. */
export function describeCounts(counts: Counts): string {
  const parts = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => `${String(count)} ${name}`);
  return parts.length === 0 ? 'nothing' : parts.join(', ');
}

/**
 * Keeps FlightAware's raw data no longer than FLIGHTAWARE_RETENTION_DAYS
 * (25 by default; the licenses allow 30) from when it was received:
 * docs/flightaware-data.md. `sweep` is the daily job's (jobs/, once at
 * startup too), and leaves saved flights their gates, aircraft and the like,
 * as their users' flight log. `purge` is the CLI's (`cli flightaware
 * purge`), for a server that stops using FlightAware, and clears those too. Each logs and records (an audit event,
 * counts only) what it cleared. A dry run works it all out in a transaction
 * it rolls back, and asks FlightAware nothing.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger('Retention');

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
    private readonly trail: AuditTrail,
    // Absent in the CLI: a purge never asks FlightAware for anything.
    @Optional() @Inject(PROVIDERS) private readonly providers?: Providers,
  ) {}

  get retentionDays(): number {
    return this.config.get('FLIGHTAWARE_RETENTION_DAYS', { infer: true });
  }

  /** The daily sweep: what was received over FLIGHTAWARE_RETENTION_DAYS ago. */
  sweep(options: { dryRun?: boolean; by?: RetentionTrigger } = {}): Promise<RetentionReport> {
    const now = this.clock.at(LIVE);
    const before = cutoffOf(now, this.retentionDays);
    const refresh = options.dryRun === true ? undefined : this.refresher();
    return this.run(
      { run: 'sweep', by: options.by ?? 'cli', dryRun: options.dryRun ?? false },
      before,
      (db) => sweep(db, { before, now, refresh, keepLog: true }),
    );
  }

  /**
   * Everything of FlightAware's raw data, whenever received, now, and the
   * details the sweep leaves in users' flight logs: for a server that stops
   * using FlightAware (FlightAware's Terms §3.4.iv). With
   * `flights`, every live flight too, its times and history included.
   */
  purge(options: { flights?: boolean; dryRun?: boolean } = {}): Promise<RetentionReport> {
    const now = this.clock.at(LIVE);
    // Everything received up to now, and a moment on, for a write in this same millisecond.
    const before = new Date(now.getTime() + 1000);
    const flights = options.flights === true;
    return this.run(
      { run: flights ? 'purge-flights' : 'purge', by: 'cli', dryRun: options.dryRun ?? false },
      before,
      async (db) => {
        const counts = await sweep(db, { before, now, keepLog: false });
        return flights ? { ...counts, ...(await deleteLiveFlights(db)) } : counts;
      },
    );
  }

  /** The job's run, daily or at start-up: never throws (it runs again tomorrow). */
  async sweepQuietly(by: Exclude<RetentionTrigger, 'cli'>): Promise<boolean> {
    try {
      return (await this.sweep({ by })).total > 0;
    } catch (error) {
      this.logger.error({ err: error, msg: 'The FlightAware retention sweep failed' });
      return false;
    }
  }

  private async run(
    { run, by, dryRun }: Pick<RetentionReport, 'run' | 'by' | 'dryRun'>,
    before: Date,
    work: (db: Writer) => Promise<Counts>,
  ): Promise<RetentionReport> {
    const counts = dryRun ? await this.rolledBack(work) : await work(this.database.db);
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const report: RetentionReport = {
      run,
      by,
      dryRun,
      before,
      retentionDays: this.retentionDays,
      counts,
      total,
    };
    const what = run === 'sweep' ? `received before ${before.toISOString()}` : 'all of it';
    const summary = `FlightAware data ${what}${dryRun ? ' (dry run, nothing changed)' : ''}: ${describeCounts(counts)}`;
    this.logger.log({ event: 'flightaware.retention', ...report, msg: summary });
    if (!dryRun) {
      await this.trail.record({
        kind: 'flightaware.retention',
        dataSource: LIVE,
        summary,
        // The web UI's Activity page tells each run from these (frontend/src/model/feed.ts).
        detail: { run, by, before, retentionDays: report.retentionDays, counts, total },
      });
    }
    return report;
  }

  /** `work` in a transaction that's rolled back: what it would have done. */
  private async rolledBack(work: (db: Writer) => Promise<Counts>): Promise<Counts> {
    const rollBack = new Error('dry run: rolled back');
    let counts: Counts = {};
    try {
      await this.database.db.transaction(async (tx) => {
        counts = await work(tx);
        throw rollBack;
      });
    } catch (error) {
      if (error !== rollBack) {
        throw error;
      }
    }
    return counts;
  }

  /** The audit trail's own retention, 90 days (14 in a preview), hourly: the minute's tidy calls it. */
  pruneTrail(): Promise<number> {
    return this.trail.pruneIfDue();
  }

  /**
   * Asks FlightAware again for an airport or airline a tracked flight still
   * needs, through the ledger (its caps hold; refused, it's reduced instead).
   * Only while live is on FlightAware: with no key, nothing is asked.
   */
  private refresher(): Refresh | undefined {
    const provider = this.providers?.for(LIVE);
    if (provider?.name !== 'aeroapi') {
      return undefined;
    }
    const quietly = async <T>(what: string, ask: () => Promise<T | null>): Promise<T | null> => {
      try {
        return await ask();
      } catch (error) {
        this.logger.warn(
          `Couldn't refresh ${what} from FlightAware, so it's reduced: ${String(error)}`,
        );
        return null;
      }
    };
    return {
      airport: (icao) => quietly(`airport ${icao}`, () => provider.airport(icao, lookup)),
      airline: (icao) => quietly(`airline ${icao}`, () => provider.airline(icao, lookup)),
    };
  }
}
