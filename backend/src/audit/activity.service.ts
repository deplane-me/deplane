import { Injectable } from '@nestjs/common';
import { and, count, desc, gte, inArray, like, or, sql } from 'drizzle-orm';

import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { auditEvents, sourced } from '../sourced/gate.js';
import { addDays, localDateOf, zonedToUtc } from '../time.js';
import { ACTIVITY_KINDS, type ActivityDay, activityDays, CLIENT_PREFIX } from './activity.js';

export type LatestRow = Omit<typeof auditEvents.$inferSelect, 'apiKeyId'>;

/**
 * The trail summed up for a status page (Query.dailyActivity,
 * latestAuditEvents): polls, pushes and the phone's reports per local day,
 * and the latest events. One data source at a time; reads only.
 */
@Injectable()
export class ActivityService {
  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
  ) {}

  /** The last `days` local days in a zone to the one now is in, oldest first (activity.ts). */
  async daily(dataSource: DataSource, days: number, timeZone: string): Promise<ActivityDay[]> {
    const first = addDays(localDateOf(this.clock.at(dataSource), timeZone), -(days - 1));
    const day = sql<string>`to_char(${auditEvents.at} at time zone ${timeZone}, 'YYYY-MM-DD')`;
    // poll.finished's outcome, apns.attempt's result.
    const outcome = sql<
      string | null
    >`coalesce(${auditEvents.detail} ->> 'outcome', ${auditEvents.detail} ->> 'result')`;
    const rows = await sourced(this.database.db, dataSource)
      .select({ date: day, kind: auditEvents.kind, outcome, count: count() })
      .from(auditEvents)
      .where(
        and(
          gte(auditEvents.at, zonedToUtc(first, '00:00', timeZone)),
          or(
            inArray(auditEvents.kind, [...ACTIVITY_KINDS]),
            like(auditEvents.kind, `${CLIENT_PREFIX}%`),
          ),
        ),
      )
      // By position: the zone is a parameter, so the expression itself wouldn't match.
      .groupBy(sql`1`, sql`2`, sql`3`);
    return activityDays(rows, first, days);
  }

  /**
   * The data source's latest events, newest first, of these kinds (any when
   * empty), without raw bodies. Live Activity redraws (every 10 minutes in
   * the air: their push.queued, and their apns.attempt once sent) are left
   * out unless `redraws`: they'd fill the window on a long flight, and say
   * nothing new. One that didn't go stays.
   */
  latest(
    dataSource: DataSource,
    limit: number,
    kinds: string[],
    redraws = false,
  ): Promise<LatestRow[]> {
    const redraw = sql`${auditEvents.detail}->>'push' = 'redraw' and (${auditEvents.kind} = 'push.queued' or ${auditEvents.detail}->>'result' = 'sent')`;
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
        onceKey: auditEvents.onceKey,
        // The provider's answer stays out: it can be most of the row.
        detail: sql<Record<string, unknown>>`${auditEvents.detail} - 'body'`,
      })
      .from(auditEvents)
      .where(
        and(
          kinds.length === 0 ? undefined : inArray(auditEvents.kind, kinds),
          redraws ? undefined : sql`not coalesce(${redraw}, false)`,
        ),
      )
      .orderBy(desc(auditEvents.at), desc(auditEvents.id))
      .limit(limit);
  }
}
