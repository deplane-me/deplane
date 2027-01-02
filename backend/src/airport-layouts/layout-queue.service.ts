import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, count, eq, gt, inArray, sql } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import { LAYOUT_TASK, scheduleLayoutRefresh } from '../jobs/jobs.js';
import { airportsInUse } from '../sourced/gate.js';
import { airportLayoutRequests, airportLayouts } from './airport-layouts.table.js';
import { LAYOUT_AIRPORTS, REFRESH_AFTER_DAYS } from './airports.js';

const DAY = 24 * 60 * 60 * 1000;
/** How far apart the due airports' fetches are queued (a busy airport takes Overpass a minute or so). */
export const FETCH_SPACING_MS = 3 * 60 * 1000;
/** A queued airport isn't queued again for this long: its job is waiting, or tried and gave up. */
const REQUEUE_AFTER_MS = DAY;

const unique = (codes: (string | null)[]): string[] => [
  ...new Set(codes.filter((code): code is string => code !== null)),
];

/**
 * Which airports' layouts are fetched, and when (docs/airport-layouts.md,
 * "Which airports"): those in LAYOUT_AIRPORTS, and any a saved flight uses,
 * in any data source (where it leaves from, where it's going, a diversion).
 * One is queued only when it has no layout row, its last fetch (kept or
 * not) is 30 days old or its layout has no street side yet (street.ts), and
 * not again within a day of being queued. Queued
 * on saving and at each poll (want), and at a worker's start and daily for
 * every saved, still-polled flight (scheduleDue). Each is a job in the
 * `airport-layouts` queue, one at a time, 3 minutes after the last queued.
 * The airports flights bring in are capped at AIRPORT_LAYOUTS_PER_DAY in any
 * 24 hours, counted from the queued requests; the rest wait for the next
 * day's check. Never on a read.
 */
@Injectable()
export class LayoutQueue {
  private readonly enabled: boolean;
  private readonly perDay: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly database: Database,
    private readonly clock: Clock,
  ) {
    this.enabled = config.get('AIRPORT_LAYOUTS', { infer: true }) === 'on';
    this.perDay = config.get('AIRPORT_LAYOUTS_PER_DAY', { infer: true });
  }

  /** At start and daily: the listed airports and those the saved flights use. The airports queued. */
  async scheduleDue(): Promise<string[]> {
    if (!this.enabled) {
      return [];
    }
    return this.queue([...LAYOUT_AIRPORTS, ...(await airportsInUse(this.database.db))]);
  }

  /** On saving a flight, and at its polls: its airports (a diversion's too, once known). The airports queued. */
  want(icaos: (string | null)[]): Promise<string[]> {
    return this.enabled ? this.queue(icaos) : Promise.resolve([]);
  }

  private async queue(codes: (string | null)[]): Promise<string[]> {
    const wanted = unique(codes);
    if (wanted.length === 0) {
      return [];
    }
    const now = this.clock.now();
    const due = await this.dueOf(wanted, now);
    const listed = due.filter((icao) => LAYOUT_AIRPORTS.includes(icao));
    const brought = due.filter((icao) => !LAYOUT_AIRPORTS.includes(icao));
    const allowed = Math.max(0, this.perDay - (await this.broughtToday(now)));
    const queued = [...listed, ...brought.slice(0, allowed)];
    const start = await this.nextFree(now);
    for (const [index, icao] of queued.entries()) {
      await this.database.db
        .insert(airportLayoutRequests)
        .values({ icao, queuedAt: now, listed: LAYOUT_AIRPORTS.includes(icao) })
        .onConflictDoUpdate({ target: airportLayoutRequests.icao, set: { queuedAt: now } });
      const at = new Date(start.getTime() + index * FETCH_SPACING_MS);
      await scheduleLayoutRefresh(this.database.db, icao, at);
    }
    return queued;
  }

  /**
   * Those with no layout row, one 30 days old or one fetched before layouts
   * had a street side (street.ts) or its runways' names, not queued in the
   * last day.
   */
  private async dueOf(wanted: string[], now: Date): Promise<string[]> {
    const fetched = await this.database.db
      .select({ icao: airportLayouts.icao, at: airportLayouts.fetchedAt })
      .from(airportLayouts)
      .where(
        and(
          inArray(airportLayouts.icao, wanted),
          sql`${airportLayouts.layout} ? 'doors'`,
          sql`not jsonb_path_exists(${airportLayouts.layout}, '$.runways[*] ? (!exists(@.ref))')`,
        ),
      );
    const requested = await this.database.db
      .select({ icao: airportLayoutRequests.icao, at: airportLayoutRequests.queuedAt })
      .from(airportLayoutRequests)
      .where(inArray(airportLayoutRequests.icao, wanted));
    const age = (rows: { icao: string; at: Date }[], icao: string) => {
      const at = rows.find((row) => row.icao === icao)?.at;
      return at === undefined ? Number.POSITIVE_INFINITY : now.getTime() - at.getTime();
    };
    return wanted.filter(
      (icao) =>
        age(fetched, icao) >= REFRESH_AFTER_DAYS * DAY && age(requested, icao) >= REQUEUE_AFTER_MS,
    );
  }

  /** How many airports flights brought in were queued in the 24 hours to `now`. */
  private async broughtToday(now: Date): Promise<number> {
    const [row] = await this.database.db
      .select({ n: count() })
      .from(airportLayoutRequests)
      .where(
        and(
          eq(airportLayoutRequests.listed, false),
          gt(airportLayoutRequests.queuedAt, new Date(now.getTime() - DAY)),
        ),
      );
    return row?.n ?? 0;
  }

  /** When the next fetch may go: 3 minutes after the last one waiting, else now. */
  private async nextFree(now: Date): Promise<Date> {
    const result = await this.database.db.execute<{ last: Date | string | null }>(
      sql`select max(run_at) as last from graphile_worker.jobs
        where task_identifier = ${LAYOUT_TASK} and attempts < max_attempts`,
    );
    const last = result.rows[0]?.last;
    const after =
      last === null || last === undefined ? 0 : new Date(last).getTime() + FETCH_SPACING_MS;
    return new Date(Math.max(now.getTime(), after));
  }
}
