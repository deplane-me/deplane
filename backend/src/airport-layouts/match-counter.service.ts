import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';

import { count } from '../audit/telemetry.js';
import { Clock } from '../clock.js';
import type { DataSource } from '../data-source.js';
import type { Env } from '../env.js';
import { type Executor, layoutMatchStats, pruneMatchStats, sourced } from '../sourced/gate.js';
import { airportLayouts } from './airport-layouts.table.js';
import { gateOutcome, type Outcome, terminalOutcome } from './matches.js';

const DAY = 24 * 60 * 60 * 1000;
/** How long the counts are kept. */
const KEEP_DAYS = 180;

/** One end of a flight as an ingest leaves it: its airport, gate and terminal. */
interface End {
  airport: string;
  gate: string | null;
  terminal: string | null;
}

/** An end's values before and after an ingest (before undefined: first seen). */
export interface EndChange {
  before: End | undefined;
  after: End;
}

/**
 * How well flights' gates and terminals match their airports' layouts,
 * counted from real flights (docs/airport-layouts.md, "When an airport looks
 * wrong"): each time an ingest brings an end a gate or terminal that's new or
 * changed (once per value per leg, not every poll), at an airport with a
 * usable layout, the matcher's outcome is counted; and a usual terminal's,
 * at its look. Only counts and, for a value nothing matched, its shape
 * (matches.ts), by airport, data source, day: never the value, so nothing of
 * FlightAware's is kept. Also an OpenTelemetry counter
 * (flights.layout.matches). Kept 180 days.
 */
@Injectable()
export class MatchCounter {
  private readonly enabled: boolean;

  constructor(
    config: ConfigService<Env, true>,
    private readonly clock: Clock,
  ) {
    this.enabled = config.get('AIRPORT_LAYOUTS', { infer: true }) === 'on';
  }

  /** In an ingest's transaction: each end's new or changed gate and terminal. */
  async afterIngest(db: Executor, dataSource: DataSource, ends: EndChange[]): Promise<void> {
    if (!this.enabled) {
      return;
    }
    for (const { before, after } of ends) {
      const moved = before?.airport !== after.airport;
      const gate =
        after.gate !== null && (moved || before?.gate !== after.gate) ? after.gate : null;
      const terminal =
        after.terminal !== null && (moved || before?.terminal !== after.terminal)
          ? after.terminal
          : null;
      if (gate === null && terminal === null) {
        continue;
      }
      const layout = await this.layoutOf(db, after.airport);
      if (layout === null) {
        continue;
      }
      const outcomes = [
        ...(gate === null ? [] : [gateOutcome(layout, gate)]),
        ...(terminal === null ? [] : [terminalOutcome(layout, terminal, after.gate)]),
      ];
      await this.record(db, dataSource, after.airport, outcomes);
    }
  }

  /** At a usual-terminal look: each end's usual terminal found, as likelyTerminalPlace would place it. */
  async usual(
    db: Executor,
    dataSource: DataSource,
    ends: { airport: string; terminal: string | null }[],
  ): Promise<void> {
    if (!this.enabled) {
      return;
    }
    for (const end of ends) {
      const layout = end.terminal === null ? null : await this.layoutOf(db, end.airport);
      if (layout !== null && end.terminal !== null) {
        const outcome = terminalOutcome(layout, end.terminal, null, 'usual-terminal');
        await this.record(db, dataSource, end.airport, [outcome]);
      }
    }
  }

  /** The counts in a data source since `days` ago, at these airports (all, when none), for `cli layouts matches`. */
  stats(db: Executor, dataSource: DataSource, days: number, airports: string[]) {
    const since = new Date(this.clock.now().getTime() - days * DAY).toISOString().slice(0, 10);
    return sourced(db, dataSource)
      .select({
        airport: layoutMatchStats.airport,
        field: layoutMatchStats.field,
        outcome: layoutMatchStats.outcome,
        shape: layoutMatchStats.shape,
        count: layoutMatchStats.count,
      })
      .from(layoutMatchStats)
      .where(
        and(
          gte(layoutMatchStats.day, since),
          airports.length === 0 ? undefined : inArray(layoutMatchStats.airport, airports),
        ),
      );
  }

  /** Counts from before 180 days ago deleted (the day's check). How many rows. */
  prune(db: Parameters<typeof pruneMatchStats>[0]): Promise<number> {
    const before = new Date(this.clock.now().getTime() - KEEP_DAYS * DAY);
    return pruneMatchStats(db, before.toISOString().slice(0, 10));
  }

  /** The airport's usable layout, read through the caller's connection (a transaction's). */
  private async layoutOf(db: Executor, icao: string) {
    const [row] = await db
      .select({ layout: airportLayouts.layout })
      .from(airportLayouts)
      .where(and(eq(airportLayouts.icao, icao), eq(airportLayouts.usable, true)));
    return row?.layout ?? null;
  }

  private async record(
    db: Executor,
    dataSource: DataSource,
    airport: string,
    outcomes: Outcome[],
  ): Promise<void> {
    const day = this.clock.now().toISOString().slice(0, 10);
    for (const { field, outcome, shape } of outcomes) {
      await sourced(db, dataSource)
        .insert(layoutMatchStats)
        .values({ airport, day, field, outcome, shape, count: 1 })
        .onConflictDoUpdate({
          target: [
            layoutMatchStats.dataSource,
            layoutMatchStats.airport,
            layoutMatchStats.day,
            layoutMatchStats.field,
            layoutMatchStats.outcome,
            layoutMatchStats.shape,
          ],
          set: { count: sql`${layoutMatchStats.count} + 1` },
        });
      count('flights.layout.matches', { airport, field, outcome });
    }
  }
}
