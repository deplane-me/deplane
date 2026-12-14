import { Inject, Injectable } from '@nestjs/common';
import DataLoader from 'dataloader';
import { eq, inArray } from 'drizzle-orm';

import { UsualAudit } from '../audit/usual-audit.service.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { scheduleUsualLook } from '../jobs/jobs.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { sourced, usualTerminals } from '../sourced/gate.js';
import {
  type Flight,
  LOOK_BACK_MS,
  shouldLook,
  type Usual,
  usualTerminals as usualOf,
} from './usual-terminal.js';

type DataSource = Flight['dataSource'];

type Row = typeof usualTerminals.$inferSelect;

const legOf = (record: Flight & { legId: string }) => ({
  dataSource: record.dataSource,
  legId: record.legId,
  flightId: record.id,
});

/**
 * The terminals a saved flight's number usually uses (usual-terminal.ts),
 * found with one provider call per leg, ever: at its first poll after it's
 * saved (or, for one saved before, its next), whether to look is decided
 * once and kept in usual_terminals with why (and in the audit trail); a look
 * is a job of its own (`usual-terminal`, in the polls queue, tried 3 times),
 * one page of /flights/{ident} for the number's last 10 days, through the
 * ledger as `track`. Reads only read the table. In the leg's own data
 * source, with its provider: a preview's is the fake, which costs nothing.
 */
@Injectable()
export class UsualTerminalService {
  /** Each request's loader, by its GraphQL context (usualFor). */
  private readonly loaders = new WeakMap<object, DataLoader<string, Row | null>>();

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly audit: UsualAudit,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /** The data source's time, which a decision is made at. */
  now(dataSource: DataSource): Date {
    return this.clock.at(dataSource);
  }

  /**
   * On saving, at each poll, and in the worker's catch-up at start (which
   * spaces the looks `lookInMs` apart): decides, once, whether the leg gets
   * its look, and queues it if so. Whether it decided to look now.
   */
  consider(record: Flight, now: Date, lookInMs = 0): Promise<boolean> {
    if (record.legId === null) {
      return Promise.resolve(false);
    }
    const leg = legOf({ ...record, legId: record.legId });
    const { times } = record;
    const { look, why } = shouldLook(
      {
        depTerminal: record.depTerminal,
        arrTerminal: record.arrTerminal,
        leaves: times.estimatedOut ?? times.scheduledOut ?? times.scheduledOff,
      },
      now,
    );
    return this.database.db.transaction(async (tx) => {
      const decided = await sourced(tx, leg.dataSource)
        .insert(usualTerminals)
        .values({ legId: leg.legId, status: look ? 'looking' : 'skipped', why, decidedAt: now })
        .onConflictDoNothing()
        .returning({ legId: usualTerminals.legId });
      if (decided.length === 0) {
        // Decided before (on saving, a poll, a catch-up): never again.
        return false;
      }
      if (look) {
        const at = new Date(now.getTime() + lookInMs);
        await scheduleUsualLook(
          tx,
          leg.dataSource,
          leg.legId,
          this.clock.realAt(leg.dataSource, at),
        );
      }
      await this.audit.decided(tx, leg, look, why);
      return look;
    });
  }

  /**
   * The job: the leg's look, if its row is still waiting for one. Throws
   * when the provider call fails (Graphile tries again; after the last try
   * the row stays `looking`, and it's never looked for again). Whether it looked.
   */
  async look(dataSource: DataSource, legId: string, record: Flight | undefined) {
    const scoped = sourced(this.database.db, dataSource);
    const [row] = await scoped.select().from(usualTerminals).where(eq(usualTerminals.legId, legId));
    if (row?.status !== 'looking' || record === undefined) {
      return false;
    }
    const leg = legOf({ ...record, legId });
    return this.audit.look(leg, async () => {
      const now = this.clock.at(dataSource);
      const legs = await this.providers
        .for(dataSource)
        .recentByNumber(
          record.airlineIcao,
          record.flightNumber,
          new Date(now.getTime() - LOOK_BACK_MS),
          now,
          { purpose: 'track', legId, maxWaitMs: 20_000 },
        )
        .catch(async (error: unknown) => {
          await this.audit.failed(leg, error);
          throw error;
        });
      const found: Usual = usualOf(
        legs.map((item) => item.observation),
        record.originIcao,
        record.destinationIcao,
      );
      await scoped
        .update(usualTerminals)
        .set({
          status: found.departure === null && found.arrival === null ? 'none' : 'found',
          departure: found.departure,
          arrival: found.arrival,
          legs: legs.length,
          receivedAt: now,
        })
        .where(eq(usualTerminals.legId, legId));
      await this.audit.looked(leg, { ...found, legs: legs.length });
      return true;
    });
  }

  /** A leg's row, through the request's loader (one query for a list of flights). */
  usualFor(context: { dataSource: DataSource }, legId: string): Promise<Row | null> {
    let loader = this.loaders.get(context);
    if (loader === undefined) {
      loader = new DataLoader<string, Row | null>(async (legIds) => {
        const rows = await sourced(this.database.db, context.dataSource)
          .select()
          .from(usualTerminals)
          .where(inArray(usualTerminals.legId, [...legIds]));
        return legIds.map((id) => rows.find((row) => row.legId === id) ?? null);
      });
      this.loaders.set(context, loader);
    }
    return loader.load(legId);
  }
}
