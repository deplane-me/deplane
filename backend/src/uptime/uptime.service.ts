import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { desc, eq, lt } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { underTest } from '../providers/aeroapi/guard.js';
import { days, minutes } from '../time.js';
import {
  beatIn,
  deleteBefore,
  minuteOf,
  summarize,
  UPTIME_RETENTION_DAYS,
  type UptimeSummary,
} from './uptime.js';
import { uptimeRuns } from './uptime.table.js';

const MINUTE = minutes(1);
/** A heartbeat this far into each minute, clear of the minute's start. */
const INTO_THE_MINUTE_MS = 5_000;

/**
 * The server's own uptime (uptime.ts): a heartbeat as the app starts and
 * every minute after, in every process (any of them running is the server
 * up), and the summary serverInfo.uptime answers. A heartbeat is one short
 * transaction: the latest run locked, then extended, or a new one started
 * after a gap (two processes starting together insert one: ON CONFLICT DO
 * NOTHING). Runs that ended over UPTIME_RETENTION_DAYS ago go, at the start
 * and hourly. With no database there's nothing to note, and no summary.
 *
 * Only the server notes its uptime: the CLI's commands never load this
 * (uptime.module.ts is the app's alone), so a command run while the server
 * is down doesn't hide the outage.
 */
@Injectable()
export class UptimeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Uptime');
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.database.configured) {
      return;
    }
    // The first heartbeat as the app starts: the gap since the last one, if any, is the outage.
    await this.beatQuietly(true);
    // Tests beat by hand (beat()), on their own clock.
    if (!underTest()) {
      this.schedule();
    }
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
  }

  /** One heartbeat now, and (`tidy`) the runs past their time cleared. */
  async beat(tidy = false): Promise<void> {
    const now = this.clock.now();
    const minute = minuteOf(now);
    await this.database.db.transaction(async (tx) => {
      const [latest] = await tx
        .select()
        .from(uptimeRuns)
        .orderBy(desc(uptimeRuns.startedAt))
        .limit(1)
        .for('update');
      const beat = beatIn(latest, minute);
      if (beat.kind === 'extend' && latest !== undefined) {
        await tx
          .update(uptimeRuns)
          .set({ lastBeat: minute })
          .where(eq(uptimeRuns.startedAt, latest.startedAt));
      } else if (beat.kind === 'start') {
        await tx
          .insert(uptimeRuns)
          .values({ startedAt: minute, lastBeat: minute })
          .onConflictDoNothing();
        if (beat.downtime !== null) {
          this.logger.warn({
            event: 'uptime.downtime',
            from: beat.downtime.from,
            to: beat.downtime.to,
            minutes: beat.downtime.minutes,
            msg: `Back after ${String(beat.downtime.minutes)} min with no heartbeat (from ${beat.downtime.from.toISOString()})`,
          });
        }
      }
    });
    if (tidy || minute.getUTCMinutes() === 0) {
      await this.clear(now);
    }
  }

  /** The summary of the last 30 days in `timeZone`; null with no database or nothing noted. */
  async summary(timeZone: string): Promise<UptimeSummary | null> {
    if (!this.database.configured) {
      return null;
    }
    const runs = await this.database.db.select().from(uptimeRuns);
    return summarize(runs, this.clock.now(), timeZone);
  }

  /** Runs that ended over UPTIME_RETENTION_DAYS ago, but the latest of them (uptime.ts's deleteBefore). */
  private async clear(now: Date): Promise<void> {
    const runs = await this.database.db.select().from(uptimeRuns);
    const before = deleteBefore(runs, new Date(now.getTime() - days(UPTIME_RETENTION_DAYS)));
    if (before !== null) {
      await this.database.db.delete(uptimeRuns).where(lt(uptimeRuns.lastBeat, before));
    }
  }

  /** A heartbeat that never throws: a database away for a minute is that minute down. */
  private async beatQuietly(tidy = false): Promise<void> {
    try {
      await this.beat(tidy);
    } catch (error) {
      this.logger.warn(`Couldn’t note this minute’s heartbeat: ${String(error)}`);
    }
  }

  /** The next heartbeat, a few seconds into the next minute. */
  private schedule(): void {
    const now = this.clock.now().getTime();
    const next = Math.floor(now / MINUTE) * MINUTE + MINUTE + INTO_THE_MINUTE_MS;
    this.timer = setTimeout(() => {
      void this.beatQuietly().then(() => {
        this.schedule();
      });
    }, next - now);
    this.timer.unref();
  }
}
