import { Injectable } from '@nestjs/common';
import { and, eq, lt, sql } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import { departureOf, toJson } from '../providers/observation.js';
import { ReferenceService } from '../reference/reference.service.js';
import {
  aircraft,
  flightChanges,
  flightDesignators,
  flightLegs,
  flightObservations,
  flightState,
  providerRefs,
  sourced,
} from '../sourced/gate.js';
import { AfterIngest } from './after-ingest.service.js';
import { type Placed, PlacementService } from './placement.service.js';
import { changesOf, designatorsOf, nextState, reportedOf } from './state.js';

export type Source = 'add' | 'poll' | 'refresh' | 'search' | 'inbound' | 'aircraft';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

const CONFLICT = 'VersionConflict';
const conflict = () =>
  Object.assign(new Error('Another write got there first'), { name: CONFLICT });

/**
 * The write path, one transaction per observation: the observation is
 * appended, the leg's state worked out from it (state.ts) and written with
 * its version (a concurrent write retries), and the differences from what
 * was last reported written to flight_changes, and the pushes they make
 * to the outbox. docs/DESIGN.md, "The pipeline" and "Pushes".
 */
@Injectable()
export class IngestService {
  constructor(
    private readonly database: Database,
    private readonly placement: PlacementService,
    private readonly reference: ReferenceService,
    private readonly clock: Clock,
    private readonly after: AfterIngest,
  ) {}

  /**
   * Records an observation against its leg in the observation's data source
   * (placed.dataSource: every row written here is in it), creating the leg only when
   * `create` (adding, polling, a tracked flight's aircraft): a search result
   * never makes one. Returns the leg, or undefined when there's none.
   */
  async ingest(
    placed: Placed,
    options: { source: Source; create: boolean },
  ): Promise<string | undefined> {
    const existing = await this.placement.legOf(placed);
    if (existing === undefined && !options.create) {
      return undefined;
    }
    return this.after.span(placed, options.source, async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await this.database.db.transaction(async (tx) => {
            const legId = existing ?? (await this.createLeg(tx, placed));
            await this.writeIdentity(tx, legId, placed);
            const observationId = await this.append(tx, legId, placed, options.source);
            await this.writeState(tx, { legId, placed, observationId, source: options.source });
            return legId;
          });
        } catch (error) {
          if (!(error instanceof Error && error.name === CONFLICT) || attempt >= 4) {
            throw error;
          }
        }
      }
    });
  }

  /** Points the data source's leg at its inbound flight, once that flight is stored. */
  async linkInbound(dataSource: Placed['dataSource'], legId: string): Promise<void> {
    const db = sourced(this.database.db, dataSource);
    const [state] = await db
      .select({
        inboundExternalId: flightState.inboundExternalId,
        provider: flightState.provider,
      })
      .from(flightState)
      .where(eq(flightState.legId, legId));
    if (state === undefined || state.inboundExternalId === null) {
      return;
    }
    const inboundLegId = await this.placement.legForRef(
      dataSource,
      state.provider,
      state.inboundExternalId,
    );
    if (inboundLegId !== undefined) {
      await db
        .update(flightState)
        .set({ inboundLegId, version: sql`${flightState.version} + 1` })
        .where(eq(flightState.legId, legId));
    }
  }

  /** The numbers it's sold under, the provider's id for it, its aircraft. */
  private async writeIdentity(tx: Tx, legId: string, placed: Placed): Promise<void> {
    const { observation } = placed.observed;
    const { dataSource } = placed;
    const db = sourced(tx, dataSource);
    // Each answer that names a codeshare or the provider's id received it
    // again: the retention job measures from the last (retention/).
    const receivedAt = this.clock.at(dataSource);
    await db
      .insert(flightDesignators)
      .values(designatorsOf(legId, observation).map((row) => ({ ...row, receivedAt })))
      .onConflictDoUpdate({
        target: [
          flightDesignators.legId,
          flightDesignators.airlineIcao,
          flightDesignators.flightNumber,
        ],
        set: { receivedAt },
      });
    if (observation.externalId !== null) {
      await db
        .insert(providerRefs)
        .values({
          provider: observation.provider,
          externalId: observation.externalId,
          legId,
          receivedAt,
        })
        .onConflictDoUpdate({
          target: [providerRefs.dataSource, providerRefs.provider, providerRefs.externalId],
          set: { receivedAt },
        });
    }
    if (observation.registration !== null) {
      await db
        .insert(aircraft)
        .values({
          registration: observation.registration,
          typeCode: observation.aircraftType,
          updatedAt: receivedAt,
        })
        .onConflictDoUpdate({
          target: [aircraft.dataSource, aircraft.registration],
          set: { typeCode: observation.aircraftType, updatedAt: this.clock.at(dataSource) },
        });
    }
  }

  /** Appends the observation, raw and read. */
  private async append(tx: Tx, legId: string, placed: Placed, source: Source): Promise<number> {
    const { observation, raw } = placed.observed;
    const [stored] = await sourced(tx, placed.dataSource)
      .insert(flightObservations)
      .values({
        legId,
        provider: observation.provider,
        source,
        observedAt: this.clock.at(placed.dataSource),
        payload: raw ?? {},
        normalized: toJson(observation),
      })
      .returning({ id: flightObservations.id });
    return stored?.id ?? 0;
  }

  /**
   * The new state, written only over the version it was worked out from, and
   * what changed; then what follows (after-ingest.service.ts: the audit
   * trail, the pushes).
   */
  private async writeState(
    tx: Tx,
    written: { legId: string; placed: Placed; observationId: number; source: Source },
  ) {
    const { legId, placed } = written;
    const { observation } = placed.observed;
    const now = this.clock.at(placed.dataSource);
    const db = sourced(tx, placed.dataSource);
    const [state] = await db.select().from(flightState).where(eq(flightState.legId, legId));
    const inboundLegId = await this.inboundOf(tx, placed, state?.inboundLegId ?? null);
    const next = nextState(state, placed, observation, inboundLegId, now);
    if (state === undefined) {
      const inserted = await db
        .insert(flightState)
        .values({ legId, ...next, reported: reportedOf(next) })
        .onConflictDoNothing()
        .returning({ legId: flightState.legId });
      if (inserted.length === 0) {
        throw conflict();
      }
      await this.after.written(tx, { ...written, state, next, changes: [] });
      return;
    }
    const context = await this.reference.changeContext(
      [
        placed.key.originIcao,
        next.plannedDestIcao,
        ...(next.actualDestIcao === null ? [] : [next.actualDestIcao]),
      ],
      tx,
    );
    const { changes, reported } = changesOf(state.reported, next, context);
    const updated = await db
      .update(flightState)
      .set({ ...next, reported, updatedAt: now, version: state.version + 1 })
      .where(and(eq(flightState.legId, legId), eq(flightState.version, state.version)))
      .returning({ legId: flightState.legId });
    if (updated.length === 0) {
      throw conflict();
    }
    const changeIds = await this.writeChanges(tx, written, changes, now);
    // The audit trail, then the alert and Live Activity pushes it makes, in this same transaction.
    const zones = { origin: context.originTimeZone, destination: context.destinationTimeZone };
    await this.after.written(tx, { ...written, state, next, changes, zones, changeIds });
  }

  /** The changes as flight_changes rows: their ids. */
  private async writeChanges(
    tx: Tx,
    written: { legId: string; placed: Placed; observationId: number },
    changes: ReturnType<typeof changesOf>['changes'],
    now: Date,
  ): Promise<number[]> {
    if (changes.length === 0) {
      return [];
    }
    const { legId, placed, observationId } = written;
    const about = { legId, observationId, createdAt: now };
    const rows = await sourced(tx, placed.dataSource)
      .insert(flightChanges)
      .values(changes.map((change) => ({ ...change, ...about })))
      .returning({ id: flightChanges.id });
    return rows.map((row) => row.id);
  }

  /** The inbound leg the observation names, in its data source, if stored; else what the state had. */
  private async inboundOf(tx: Tx, placed: Placed, had: string | null): Promise<string | null> {
    const { observation } = placed.observed;
    const inbound = observation.inboundExternalId;
    if (inbound === null) {
      return had;
    }
    return (
      (await this.placement.legForRef(placed.dataSource, observation.provider, inbound, tx)) ?? null
    );
  }

  private async createLeg(tx: Tx, placed: Placed): Promise<string> {
    const { key } = placed;
    const db = sourced(tx, placed.dataSource);
    const departure = departureOf(placed.observed.observation.times);
    // Which of the number's legs that day: one more than those leaving before it.
    const sameNumberThatDay = and(
      eq(flightLegs.operatingAirlineIcao, key.airlineIcao),
      eq(flightLegs.flightNumber, key.flightNumber),
      eq(flightLegs.localDepartureDate, key.localDepartureDate),
    );
    const [before] =
      departure === null
        ? [{ n: 0 }]
        : await db
            .select({ n: sql<number>`count(*)::int` })
            .from(flightLegs)
            .innerJoin(flightState, eq(flightState.legId, flightLegs.id))
            .where(and(sameNumberThatDay, lt(flightState.scheduledOut, departure)));
    await db
      .insert(flightLegs)
      .values({
        operatingAirlineIcao: key.airlineIcao,
        flightNumber: key.flightNumber,
        originIcao: key.originIcao,
        localDepartureDate: key.localDepartureDate,
        legSeq: (before?.n ?? 0) + 1,
      })
      .onConflictDoNothing();
    const [leg] = await db
      .select({ id: flightLegs.id })
      .from(flightLegs)
      .where(and(sameNumberThatDay, eq(flightLegs.originIcao, key.originIcao)));
    if (leg === undefined) {
      throw conflict();
    }
    return leg.id;
  }
}
