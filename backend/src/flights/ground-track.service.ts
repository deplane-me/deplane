import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { type Position, PROVIDERS, type Providers } from '../providers/provider.js';
import { groundTracks, sourced } from '../sourced/gate.js';
import { taxiingSince } from './ground-track.js';
import { isFinished } from './phase.js';
import type { FlightRecord } from './record.js';

/** Since when it has been taxiing at `now`; null once polling has given up on a gate time too. */
const taxiOf = ({ phase, times }: FlightRecord, now: Date): Date | null =>
  isFinished(phase, times, now) ? null : taxiingSince(phase, times);

/**
 * Where a saved flight is while it taxis, for its airport's map: one
 * /flights/{id}/track ($0.012) at each poll that finds it on the ground,
 * every 5 minutes. Asked as `position`, so it stops at the search share of
 * the budget, and the flight's own polls don't. A read only reads what the
 * last poll stored.
 */
@Injectable()
export class GroundTrackService {
  private readonly logger = new Logger(GroundTrackService.name);

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /**
   * At a poll, from the leg as just fetched. Never fails: a flight's times
   * matter more than its place, so a refusal leaves what was stored, and the
   * poll goes on.
   */
  async follow(record: FlightRecord, now: Date): Promise<void> {
    const { dataSource, legId, externalId } = record;
    const since = taxiOf(record, now);
    if (since === null || legId === null || externalId === null) {
      return;
    }
    try {
      const track = await this.providers
        .for(dataSource)
        .groundTrack(externalId, { purpose: 'position', legId, maxWaitMs: 20_000 });
      const positions = track
        .filter(({ at }) => at >= since)
        .map((position) => ({ ...position, at: position.at.toISOString() }));
      if (positions.length === 0) {
        // Not seen on the ground (yet): some airports have no such coverage.
        return;
      }
      await sourced(this.database.db, dataSource)
        .insert(groundTracks)
        .values({ legId, positions, receivedAt: now })
        .onConflictDoUpdate({
          target: [groundTracks.legId, groundTracks.dataSource],
          set: { positions, receivedAt: now },
        });
    } catch (error) {
      this.logger.warn(
        `No ground positions for ${record.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Where it has been seen since it began this taxi, oldest first; empty when it isn't taxiing. */
  async track(record: FlightRecord): Promise<Position[]> {
    const { dataSource, legId } = record;
    const since = taxiOf(record, this.clock.at(dataSource));
    if (since === null || legId === null) {
      return [];
    }
    const [stored] = await sourced(this.database.db, dataSource)
      .select()
      .from(groundTracks)
      .where(eq(groundTracks.legId, legId));
    // The taxi out's are still stored until a poll finds it on the way in.
    return (stored?.positions ?? [])
      .map((position) => ({ ...position, at: new Date(position.at) }))
      .filter(({ at }) => at >= since);
  }
}
