import { Args, Context, Int, Query, Resolver } from '@nestjs/graphql';

import { ActivityService, type LatestRow } from '../audit/activity.service.js';
import { badInput } from '../errors.js';
import { isTimeZone } from '../time.js';
import type { GraphqlContext } from './loaders.js';
import { ActivityDay, AuditEvent } from './models/audit.js';

const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;
const DEFAULT_LATEST = 20;
const MAX_LATEST = 200;
const MAX_KINDS = 50;

const id = (value: number | null) => (value === null ? null : String(value));

const asEvent = (row: LatestRow): AuditEvent => ({
  ...row,
  id: String(row.id),
  causeId: id(row.causeId),
  callId: id(row.callId),
  observationId: id(row.observationId),
  outboxId: id(row.outboxId),
  detail: JSON.stringify(row.detail),
});

/**
 * The audit trail summed up for a status page (added): polls, pushes and
 * the phone's reports per day, and the latest events, in the request's
 * data source. Generic: any client may ask (the Mac app's window does).
 */
@Resolver()
export class ActivityResolver {
  constructor(private readonly activity: ActivityService) {}

  @Query(() => [ActivityDay], {
    description:
      'Added: polls, pushes and the phone’s reports per local day, the last `days` days to today, oldest first, every day there even with nothing in it.',
  })
  dailyActivity(
    @Args('days', {
      type: () => Int,
      defaultValue: DEFAULT_DAYS,
      description: `How many days, today among them: 1 to ${String(MAX_DAYS)}.`,
    })
    days: number,
    @Args('timeZone', {
      defaultValue: 'UTC',
      description: 'The IANA zone whose days to count in: America/New_York.',
    })
    timeZone: string,
    @Context() context: GraphqlContext,
  ): Promise<ActivityDay[]> {
    if (days < 1 || days > MAX_DAYS) {
      throw badInput(`days is 1 to ${String(MAX_DAYS)}.`);
    }
    if (!isTimeZone(timeZone)) {
      throw badInput('timeZone isn’t an IANA time zone, as America/New_York is.');
    }
    return this.activity.daily(context.dataSource, days, timeZone);
  }

  @Query(() => [AuditEvent], {
    description:
      'Added: the latest events in the trail, newest first, of the kinds given (every kind when none are): “what just happened”. No raw provider bodies.',
  })
  async latestAuditEvents(
    @Args('limit', {
      type: () => Int,
      defaultValue: DEFAULT_LATEST,
      description: `At most this many, 1 to ${String(MAX_LATEST)}.`,
    })
    limit: number,
    @Args('kinds', {
      type: () => [String],
      defaultValue: [],
      description: 'poll.finished, apns.attempt, client.app_opened …',
    })
    kinds: string[],
    @Args('redraws', {
      type: () => Boolean,
      defaultValue: false,
      description:
        'Added: include Live Activity redraws (every 10 minutes in the air, the state again: their push.queued and sent apns.attempt), left out by default. One that wasn’t sent is always in.',
    })
    redraws: boolean,
    @Context() context: GraphqlContext,
  ): Promise<AuditEvent[]> {
    if (limit < 1 || limit > MAX_LATEST) {
      throw badInput(`limit is 1 to ${String(MAX_LATEST)}.`);
    }
    if (kinds.length > MAX_KINDS) {
      throw badInput(`At most ${String(MAX_KINDS)} kinds.`);
    }
    const rows = await this.activity.latest(context.dataSource, limit, kinds, redraws);
    return rows.map((row) => asEvent(row));
  }
}
