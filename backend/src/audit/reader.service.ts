import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { flightId } from '../flights/flight-id.js';
import { airports } from '../reference/reference.table.js';
import { auditEvents, devices, flightLegs, flightState, sourced } from '../sourced/gate.js';

/** An event as it's read back: all but the API key's id, which stays in the database. */
export type AuditRow = Omit<typeof auditEvents.$inferSelect, 'apiKeyId'>;

/** A leg the audit queries found, with the zones its times are told in. */
export interface AuditFlight {
  legId: string;
  flightId: string;
  originTimeZone: string | null;
  destinationTimeZone: string | null;
}

/** The most events one query returns; past it the answer says it's truncated. */
export const MAX_EVENTS = 5000;

/**
 * Reading the audit trail back, one data source at a time: a flight's events (by
 * its legs), a window's across every flight, and the device events beside
 * them. Raw provider bodies are left out unless asked for.
 */
@Injectable()
export class AuditReader {
  constructor(private readonly database: Database) {}

  /** The data source's legs of a number (any of the airline's ICAO codes), on a date or any. */
  legs(
    dataSource: DataSource,
    key: {
      airlineIcaos: string[];
      flightNumber: string;
      originIcao?: string;
      localDepartureDate?: string;
    },
  ): Promise<AuditFlight[]> {
    return this.flights(
      dataSource,
      and(
        inArray(flightLegs.operatingAirlineIcao, key.airlineIcaos),
        eq(flightLegs.flightNumber, key.flightNumber),
        ...(key.originIcao === undefined ? [] : [eq(flightLegs.originIcao, key.originIcao)]),
        ...(key.localDepartureDate === undefined
          ? []
          : [eq(flightLegs.localDepartureDate, key.localDepartureDate)]),
      ),
    );
  }

  /** The data source's legs with these ids (those still stored). */
  flightsFor(dataSource: DataSource, legIds: string[]): Promise<AuditFlight[]> {
    return legIds.length === 0
      ? Promise.resolve([])
      : this.flights(dataSource, inArray(flightLegs.id, legIds));
  }

  /** Whether a device is registered in this data source. */
  async hasDevice(dataSource: DataSource, deviceId: string): Promise<boolean> {
    const [row] = await sourced(this.database.db, dataSource)
      .select({ id: devices.id })
      .from(devices)
      .where(eq(devices.id, deviceId));
    return row !== undefined;
  }

  private async flights(dataSource: DataSource, where: SQL | undefined): Promise<AuditFlight[]> {
    const destination = alias(airports, 'destination');
    const rows = await sourced(this.database.db, dataSource)
      .select({
        leg: flightLegs,
        originTimeZone: airports.timeZone,
        destinationTimeZone: destination.timeZone,
      })
      .from(flightLegs)
      .leftJoin(airports, eq(airports.icao, flightLegs.originIcao))
      .leftJoin(flightState, eq(flightState.legId, flightLegs.id))
      .leftJoin(
        destination,
        eq(
          destination.icao,
          sql`coalesce(${flightState.actualDestIcao}, ${flightState.plannedDestIcao})`,
        ),
      )
      .where(where)
      .orderBy(desc(flightLegs.localDepartureDate));
    return rows.map(({ leg, originTimeZone, destinationTimeZone }) => ({
      legId: leg.id,
      flightId: flightId({
        airlineIcao: leg.operatingAirlineIcao,
        flightNumber: leg.flightNumber,
        originIcao: leg.originIcao,
        localDepartureDate: leg.localDepartureDate,
      }),
      originTimeZone,
      destinationTimeZone,
    }));
  }

  /**
   * The data source's events, oldest first: a flight's (its legs, or rows that name
   * its id), or all in the window; at most `limit`.
   */
  async events(
    dataSource: DataSource,
    filter: {
      legIds?: string[];
      flightIds?: string[];
      since?: Date | null;
      until?: Date | null;
      limit: number;
      includeRaw: boolean;
    },
  ): Promise<{ rows: AuditRow[]; truncated: boolean }> {
    const legIds = filter.legIds ?? [];
    const flightIds = filter.flightIds ?? [];
    if (filter.legIds !== undefined && legIds.length === 0 && flightIds.length === 0) {
      return { rows: [], truncated: false };
    }
    const about =
      filter.legIds === undefined
        ? undefined
        : or(
            ...(legIds.length === 0 ? [] : [inArray(auditEvents.legId, legIds)]),
            ...(flightIds.length === 0 ? [] : [inArray(auditEvents.flightId, flightIds)]),
          );
    const rows = await this.select(dataSource, filter.includeRaw)
      .where(
        and(
          about,
          ...(filter.since === undefined || filter.since === null
            ? []
            : [gte(auditEvents.at, filter.since)]),
          ...(filter.until === undefined || filter.until === null
            ? []
            : [lte(auditEvents.at, filter.until)]),
        ),
      )
      .orderBy(asc(auditEvents.at), asc(auditEvents.id))
      .limit(filter.limit + 1);
    return { rows: rows.slice(0, filter.limit), truncated: rows.length > filter.limit };
  }

  /**
   * The devices' own events (registered, removed, what the phone saw with no
   * flight) between two instants, and each device's last registration
   * before them: what its switches were when the flight began.
   */
  async deviceEvents(dataSource: DataSource, since: Date, until: Date): Promise<AuditRow[]> {
    const during = await this.select(dataSource, false).where(
      and(
        isNull(auditEvents.legId),
        isNotNull(auditEvents.deviceId),
        gte(auditEvents.at, since),
        lte(auditEvents.at, until),
      ),
    );
    const before = await this.select(dataSource, false)
      .where(and(eq(auditEvents.kind, 'device.registered'), lt(auditEvents.at, since)))
      .orderBy(desc(auditEvents.at))
      .limit(50);
    const latest = new Map<string, AuditRow>();
    for (const row of before) {
      if (row.deviceId !== null && !latest.has(row.deviceId)) {
        latest.set(row.deviceId, row);
      }
    }
    return [...latest.values(), ...during];
  }

  private select(dataSource: DataSource, includeRaw: boolean) {
    return sourced(this.database.db, dataSource)
      .select({
        id: auditEvents.id,
        dataSource: auditEvents.dataSource,
        at: auditEvents.at,
        kind: auditEvents.kind,
        legId: auditEvents.legId,
        flightId: auditEvents.flightId,
        deviceId: auditEvents.deviceId,
        correlationId: auditEvents.correlationId,
        traceId: auditEvents.traceId,
        causeId: auditEvents.causeId,
        callId: auditEvents.callId,
        observationId: auditEvents.observationId,
        outboxId: auditEvents.outboxId,
        summary: auditEvents.summary,
        // The provider's answer only when asked: it can be most of the row.
        detail: includeRaw
          ? auditEvents.detail
          : sql<Record<string, unknown>>`${auditEvents.detail} - 'body'`,
        onceKey: auditEvents.onceKey,
      })
      .from(auditEvents)
      .$dynamic();
  }
}
