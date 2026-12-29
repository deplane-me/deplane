import { Args, Context, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';

import { AuditService } from '../audit/audit.service.js';
import { CHECKS, type Finding } from '../audit/checks/index.js';
import { badInput } from '../errors.js';
import { normalizeFlightNumber, parseFlightId } from '../flights/flight-id.js';
import { ReferenceService } from '../reference/reference.service.js';
import type { GraphqlContext } from './loaders.js';
import {
  AuditCheck,
  type AuditEvent,
  AuditSeverity,
  AuditTimeline,
  ClientEventInput,
  ClientEventsResult,
} from './models/audit.js';
import { LocalDate } from './scalars.js';

type Timeline = Awaited<ReturnType<AuditService['timeline']>>;

const DEFAULT_LIMIT = 2000;
const id = (value: number | null) => (value === null ? null : String(value));

function asTimeline(timeline: Timeline): AuditTimeline {
  // An event recorded with its leg only (a poll's) is told by its flight's id.
  const flightOfLeg = new Map(timeline.flights.map((each) => [each.legId, each.flightId]));
  const events: AuditEvent[] = timeline.rows.map((row) => ({
    id: String(row.id),
    at: row.at,
    kind: row.kind,
    flightId: row.flightId ?? (row.legId === null ? null : (flightOfLeg.get(row.legId) ?? null)),
    legId: row.legId,
    deviceId: row.deviceId,
    correlationId: row.correlationId,
    causeId: id(row.causeId),
    callId: id(row.callId),
    outboxId: id(row.outboxId),
    summary: row.summary,
    detail: JSON.stringify(row.detail),
  }));
  return {
    until: timeline.until,
    flights: timeline.flights,
    spentUsd: timeline.spentUsd,
    truncated: timeline.truncated,
    events,
    findings: timeline.findings.map((each: Finding) => ({
      ...each,
      severity: each.severity === 'certain' ? AuditSeverity.CERTAIN : AuditSeverity.LOOK,
      eventIds: each.eventIds.map(String),
    })),
    counts: Object.entries(timeline.counts).map(([name, count]) => ({ name, count })),
  };
}

// An airline's code (two or three letters, or a letter and a digit: B6, 9W)
// and a number: UA2012, UAL 2012, B6 123.
const IDENT = /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])\s*(\d{1,4}[A-Z]?)$/iu;

/**
 * The audit trail, read back (added; scripts/audit.ts is its reader): a
 * flight's timeline or a window's across every flight, in the request's
 * data source, each with what the checks found; the checks' rules; and the
 * phone's own events, posted in batches (AUDIT-CONTRACT.md). Behind the
 * same API key as the rest.
 */
@Resolver()
export class AuditResolver {
  constructor(
    private readonly audit: AuditService,
    private readonly reference: ReferenceService,
  ) {}

  @Query(() => AuditTimeline, {
    description:
      'Added: everything the trail has about a flight, in order, and what the checks found. `flight` is its id (UAL60-KSFO-2026-11-27) or its number (UA60, UAL 60), on a date when `on` is given.',
  })
  async auditTimeline(
    @Args('flight') flight: string,
    @Args('on', { type: () => LocalDate, nullable: true }) on: string | null,
    @Args('since', { type: () => Date, nullable: true }) since: Date | null,
    @Args('until', { type: () => Date, nullable: true }) until: Date | null,
    @Args('includeRaw', { defaultValue: false }) includeRaw: boolean,
    @Args('limit', { type: () => Int, defaultValue: DEFAULT_LIMIT }) limit: number,
    @Context() context: GraphqlContext,
  ): Promise<AuditTimeline> {
    const flights = await this.flightsOf(context, flight, on);
    const query = { flights, since, until, includeRaw, limit };
    return asTimeline(await this.audit.timeline(context.dataSource, query));
  }

  @Query(() => AuditTimeline, {
    description:
      'Added: everything the trail has between two instants, every flight’s and device’s, and what the checks found: “what happened overnight”.',
  })
  async auditWindow(
    @Args('since', { type: () => Date }) since: Date,
    @Args('until', { type: () => Date, nullable: true }) until: Date | null,
    @Args('includeRaw', { defaultValue: false }) includeRaw: boolean,
    @Args('limit', { type: () => Int, defaultValue: DEFAULT_LIMIT }) limit: number,
    @Context() context: GraphqlContext,
  ): Promise<AuditTimeline> {
    const query = { since, until, includeRaw, limit };
    return asTimeline(await this.audit.timeline(context.dataSource, query));
  }

  @Query(() => [AuditCheck], {
    description: 'Added: the checks run over a timeline, and each rule.',
  })
  auditChecks(): AuditCheck[] {
    return CHECKS.map(({ name, rule }) => ({ name, rule }));
  }

  @Mutation(() => ClientEventsResult, {
    description:
      'Added: what the phone saw (pushes received, Live Activities as it shows them, its tokens and permissions), at most 100 at a time, into the audit trail under its device (AUDIT-CONTRACT.md).',
  })
  reportClientEvents(
    @Args('deviceId', { type: () => ID }) deviceId: string,
    @Args('events', { type: () => [ClientEventInput] }) events: ClientEventInput[],
    @Context() context: GraphqlContext,
  ): Promise<ClientEventsResult> {
    return this.audit.report(context.dataSource, deviceId, events);
  }

  /** The legs a flight id or number names, in the request's data source. */
  private async flightsOf(context: GraphqlContext, flight: string, on: string | null) {
    const key = parseFlightId(flight.trim());
    if (key !== undefined) {
      const { airlineIcao, ...rest } = key;
      return this.audit.legs(context.dataSource, { airlineIcaos: [airlineIcao], ...rest });
    }
    const match = IDENT.exec(flight.trim());
    const number = normalizeFlightNumber(match?.[2] ?? '');
    if (match === null || number === undefined) {
      throw badInput(
        `“${flight.slice(0, 40)}” isn’t a flight id or number (UAL60-KSFO-2026-11-27, UA60).`,
      );
    }
    const airlineIcaos = await this.reference.airlinesFor(match[1] ?? '');
    return this.audit.legs(context.dataSource, {
      airlineIcaos,
      flightNumber: number,
      ...(on === null ? {} : { localDepartureDate: on }),
    });
  }
}
