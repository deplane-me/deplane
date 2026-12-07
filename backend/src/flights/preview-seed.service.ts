import { Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { isPreview, type DataSource } from '../data-source.js';
import { previewDayOf, previewPicks } from '../providers/fake/preview.js';
import { owned, previewSeeds } from '../sourced/gate.js';
import { flightId } from './flight-id.js';
import { FlightsService } from './flights.service.js';
import { TrackingService } from './tracking.service.js';

/**
 * A preview data source's saved flights, so it looks like something from a
 * user's first request: once a preview day (midnight in San Francisco:
 * previewDayOf), a user's first request in it saves the fake's interesting
 * flights for them as they are then (providers/fake/preview.ts), through the
 * same path the app's addFlight takes, and takes off the earlier days' seeded
 * ones. The user's own saves are never taken off, and a seeded flight the
 * user removes stays removed for the day: the day is seeded only once a user
 * (preview_seeds). Each preview data source, and each user in it, has its
 * own seed.
 */
@Injectable()
export class PreviewSeedService {
  private readonly logger = new Logger(PreviewSeedService.name);
  // The day each data source and user was last seen seeded, on this pod: most requests ask nothing.
  private readonly seeded = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly flights: FlightsService,
    private readonly tracking: TrackingService,
  ) {}

  /** Seeds the data source for the user for today if it isn't yet. Never throws: a preview without its seed still answers. */
  async ensure(dataSource: DataSource, userId: string): Promise<void> {
    if (!isPreview(dataSource)) {
      return;
    }
    const day = previewDayOf(this.clock.at(dataSource));
    const key = `${dataSource} ${userId}`;
    if (this.seeded.get(key) === day) {
      return;
    }
    let pending = this.inFlight.get(key);
    if (pending === undefined) {
      pending = this.seed(dataSource, userId, day)
        .then(() => {
          this.seeded.set(key, day);
        })
        .catch((error: unknown) => {
          this.logger.warn(`Couldn't seed the preview (${dataSource}): ${String(error)}`);
        })
        .finally(() => {
          this.inFlight.delete(key);
        });
      this.inFlight.set(key, pending);
    }
    await pending;
  }

  private async seed(dataSource: DataSource, userId: string, day: string): Promise<void> {
    const db = owned(this.database.db, dataSource, userId);
    const [done] = await db
      .select({ day: previewSeeds.day })
      .from(previewSeeds)
      .where(eq(previewSeeds.day, day));
    if (done !== undefined) {
      return;
    }
    for (const pick of previewPicks(this.clock.at(dataSource))) {
      await this.flights.add(dataSource, userId, flightId(pick), day);
    }
    for (const legId of await this.tracking.seededBefore(dataSource, userId, day)) {
      await this.tracking.untrack(dataSource, userId, legId);
    }
    // By the server's clock: a sandbox's last seed is when it was last used, if nothing newer says (preview/cleanup.service.ts).
    await db.insert(previewSeeds).values({ day, seededAt: this.clock.now() }).onConflictDoNothing();
  }

  /** Forgets the data source's seeds on this pod (emptied: a sandbox reset or cleaned up), so its next request seeds it again. */
  forget(dataSource: DataSource): void {
    for (const key of this.seeded.keys()) {
      if (key.startsWith(`${dataSource} `)) {
        this.seeded.delete(key);
      }
    }
  }
}
