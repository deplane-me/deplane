import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { asc, eq } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import { airportLayouts } from './airport-layouts.table.js';
import { type Fetcher, fetchLayout } from './fetch-layout.js';
import { verdictOf } from './verdict.js';

/** How long a pod answers from the layout it last read before reading it again (another pod may have fetched it). */
const KEEP_MS = 5 * 60 * 1000;

/** How the layouts reach Overpass: guard.ts's overpassFetch, or a test's stand-in (test/support/app-module.ts). */
export const OVERPASS_FETCH = Symbol('OVERPASS_FETCH');

/** An airport's stored layout. */
export type StoredLayout = typeof airportLayouts.$inferSelect;

/** An airport's row as `cli layouts list` shows it. */
export interface Checked {
  icao: string;
  usable: boolean;
  why: string | null;
  gates: number;
  fetchedAt: Date;
}

/**
 * The airports' layouts from OpenStreetMap (docs/airport-layouts.md): each
 * fetched by its own job (`refresh-airport-layout`, jobs.ts), which
 * layout-queue.service.ts queues; one Overpass request each, normalized
 * (normalize.ts), judged (verdict.ts) and kept in airport_layouts, served
 * only while it's good enough. A failed fetch keeps what's stored, and the
 * job tries again. A read only ever reads the table, and keeps what it read
 * for 5 minutes: a layout is large and changes monthly.
 * AIRPORT_LAYOUTS=off: no fetch, no layouts.
 */
@Injectable()
export class AirportLayouts {
  private readonly logger = new Logger('AirportLayouts');
  readonly enabled: boolean;
  private readonly url: string;
  private readonly kept = new Map<string, { at: number; row: Promise<StoredLayout | null> }>();

  constructor(
    config: ConfigService<Env, true>,
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(OVERPASS_FETCH) private readonly fetcher: Fetcher,
  ) {
    this.enabled = config.get('AIRPORT_LAYOUTS', { infer: true }) === 'on';
    this.url = config.get('OVERPASS_URL', { infer: true });
  }

  /**
   * The job: the airport's layout fetched, judged and stored. One that isn't
   * good enough is stored as checked, with why, and not served, even if the
   * one before was: the map got worse. Throws when the fetch fails (the job
   * tries again; what's stored stays).
   */
  async refresh(icao: string): Promise<boolean> {
    if (!this.enabled) {
      return false;
    }
    const { layout, dataAsOf } = await fetchLayout(this.fetcher, this.url, icao);
    const { usable, why, gates, placed } = verdictOf(layout);
    const row: StoredLayout = { icao, layout, dataAsOf, fetchedAt: this.clock.now(), usable, why };
    const [was] = await this.database.db
      .select({ usable: airportLayouts.usable })
      .from(airportLayouts)
      .where(eq(airportLayouts.icao, icao));
    await this.database.db
      .insert(airportLayouts)
      .values(row)
      .onConflictDoUpdate({
        target: airportLayouts.icao,
        set: { layout, dataAsOf, fetchedAt: row.fetchedAt, usable, why },
      });
    this.kept.set(icao, {
      at: this.clock.now().getTime(),
      row: Promise.resolve(usable ? row : null),
    });
    const counts = `${String(gates)} gate(s), ${String(placed)} in a terminal`;
    if (usable) {
      this.logger.log(`${icao}'s layout fetched: ${counts}`);
    } else if (was !== undefined && was.usable) {
      this.logger.warn(`${icao}'s layout isn't served any more (${counts}): ${why ?? ''}`);
    } else {
      this.logger.log(`${icao}'s layout checked, not served (${counts}): ${why ?? ''}`);
    }
    return true;
  }

  /** An airport's layout as the API serves it, or null: none, not good enough, or AIRPORT_LAYOUTS=off. */
  layout(icao: string): Promise<StoredLayout | null> {
    if (!this.enabled) {
      return Promise.resolve(null);
    }
    const now = this.clock.now().getTime();
    const kept = this.kept.get(icao);
    if (kept !== undefined && now - kept.at < KEEP_MS) {
      return kept.row;
    }
    const row = this.read(icao).catch((error: unknown) => {
      // A failed read isn't kept: the next asks again.
      this.kept.delete(icao);
      throw error;
    });
    this.kept.set(icao, { at: now, row });
    return row;
  }

  /** An airport's layout fresh from Overpass, not stored (`cli layouts census --fetch`; refused under tests). */
  async fetchOnly(icao: string) {
    return (await fetchLayout(this.fetcher, this.url, icao)).layout;
  }

  /** Every stored layout, usable or not (`cli layouts census`, `sheet`). */
  stored(): Promise<StoredLayout[]> {
    return this.database.db.select().from(airportLayouts).orderBy(asc(airportLayouts.icao));
  }

  /** Every checked airport, usable or not, for `cli layouts list`. */
  async list(): Promise<Checked[]> {
    const rows = await this.database.db
      .select()
      .from(airportLayouts)
      .orderBy(asc(airportLayouts.icao));
    return rows.map((row) => ({
      icao: row.icao,
      usable: row.usable,
      why: row.why,
      gates: row.layout.gates.length,
      fetchedAt: row.fetchedAt,
    }));
  }

  private async read(icao: string): Promise<StoredLayout | null> {
    const [row] = await this.database.db
      .select()
      .from(airportLayouts)
      .where(eq(airportLayouts.icao, icao));
    return row !== undefined && row.usable ? row : null;
  }
}
