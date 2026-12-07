import { Inject, Injectable } from '@nestjs/common';

import { Clock, worldTime } from '../clock.js';
import type { DataSource } from '../data-source.js';
import { notFound } from '../errors.js';
import { parseFlightId } from '../flights/flight-id.js';
import { POLL_SCHEDULE, type PollSchedule } from '../flights/poll-schedule.js';
import { runChecks, summarize, type TrailEvent } from './checks/index.js';
import { checkBatch, checkClientEvent, type ClientEvent } from './client-events.js';
import { type AuditFlight, AuditReader, type AuditRow, MAX_EVENTS } from './reader.service.js';
import { AuditTrail } from './trail.service.js';

/** What a timeline query asks for. */
export interface TimelineQuery {
  /** A flight's legs; undefined for every flight in the window. */
  flights?: AuditFlight[];
  since: Date | null;
  until: Date | null;
  limit: number;
  includeRaw: boolean;
}

/** The rows, each once, in order. */
const inOrder = (rows: AuditRow[]) =>
  [...new Map(rows.map((row) => [row.id, row])).values()].toSorted(
    (a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id,
  );

/**
 * The audit trail read back as timelines, with the checks run over them
 * (checks/), and what the phone reports it saw recorded into it.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly reader: AuditReader,
    private readonly trail: AuditTrail,
    private readonly clock: Clock,
    @Inject(POLL_SCHEDULE) private readonly schedule: PollSchedule,
  ) {}

  /** The data source's legs of a number, on a date or any (AuditReader.legs). */
  legs(dataSource: DataSource, key: Parameters<AuditReader['legs']>[1]): Promise<AuditFlight[]> {
    return this.reader.legs(dataSource, key);
  }

  /** A flight's (or a window's) events, findings and counts. */
  async timeline(dataSource: DataSource, query: TimelineQuery) {
    const until = query.until ?? this.clock.at(dataSource);
    const limit = Math.min(Math.max(1, query.limit), MAX_EVENTS);
    const { rows, truncated } = await this.reader.events(dataSource, {
      ...(query.flights === undefined
        ? {}
        : {
            legIds: query.flights.map((each) => each.legId),
            flightIds: query.flights.map((each) => each.flightId),
          }),
      since: query.since,
      until,
      limit,
      includeRaw: query.includeRaw,
    });
    // The devices' own events beside them, and each device's switches as the timeline began.
    const from = query.since ?? rows[0]?.at ?? until;
    const all = inOrder([...rows, ...(await this.reader.deviceEvents(dataSource, from, until))]);
    const events: TrailEvent[] = all;
    const findings = runChecks(events, { until, schedule: this.schedule });
    const { counts, spentUsd } = summarize(events, findings);
    const legIds = [...new Set(rows.flatMap((row) => (row.legId === null ? [] : [row.legId])))];
    const flights = query.flights ?? (await this.reader.flightsFor(dataSource, legIds));
    return {
      dataSource,
      since: query.since,
      until,
      flights,
      rows: all,
      findings,
      counts,
      spentUsd,
      truncated,
    };
  }

  /** Records a batch of the phone's events, each once (by its id); what was kept and what wasn't, and why. */
  async report(dataSource: DataSource, deviceId: string, events: ClientEvent[]) {
    checkBatch(events);
    if (!(await this.reader.hasDevice(dataSource, deviceId))) {
      throw notFound('This device isn’t registered here: register it first.');
    }
    // The phone's times are real ones: checked against the real clock, then
    // recorded in the data source's time, as the rest of its trail is.
    const now = this.clock.now();
    const warp = this.clock.warpOf(dataSource);
    const inSource = (at: Date) =>
      warp === undefined ? at : new Date(worldTime(warp, at.getTime()));
    const rejected: { index: number; reason: string }[] = [];
    let accepted = 0;
    for (const [index, input] of events.entries()) {
      const event = checkClientEvent(input, now);
      if (typeof event === 'string') {
        rejected.push({ index, reason: event });
        continue;
      }
      const key = event.flightId === null ? undefined : parseFlightId(event.flightId);
      const [leg] =
        key === undefined
          ? []
          : await this.reader.legs(dataSource, {
              airlineIcaos: [key.airlineIcao],
              flightNumber: key.flightNumber,
              originIcao: key.originIcao,
              localDepartureDate: key.localDepartureDate,
            });
      await this.trail.record({
        kind: `client.${event.kind}`,
        dataSource,
        at: inSource(event.at),
        legId: leg?.legId ?? null,
        flightId: event.flightId,
        deviceId,
        causeId: null,
        onceKey: `client:${deviceId}:${event.key}`,
        summary: `The phone: ${event.kind.replaceAll('_', ' ')}${event.flightId === null ? '' : ` (${event.flightId})`}`,
        detail: event.detail,
      });
      accepted += 1;
    }
    return { accepted, rejected };
  }
}
