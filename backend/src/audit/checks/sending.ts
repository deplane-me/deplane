import { z } from 'zod';

import { minutes } from '../../time.js';
import {
  AttemptDetail,
  type Check,
  devicesAt,
  finding,
  type Finding,
  ofKind,
  parse,
  QueuedDetail,
  type TrailEvent,
} from './shared.js';

// Whether what was queued went out, to whom it was allowed to go, and what
// APNs made of it.

export const apns: Check = {
  name: 'apns',
  rule: 'A push APNs refused for good is certain; a token APNs said is gone is worth a look (that phone gets nothing on it until it registers again), and so is a third try or later.',
  run(events) {
    return ofKind(events, 'apns.attempt').flatMap((event): Finding[] => {
      const detail = parse(AttemptDetail, event);
      const said = `${String(detail?.status ?? 'no answer')} ${detail?.reason ?? ''}`.trim();
      if (detail?.result === 'failed') {
        return [finding(this.name, 'certain', `APNs refused the ${detail.push}: ${said}`, [event])];
      }
      if (detail?.result === 'dropped') {
        return [finding(this.name, 'look', `Token dropped: ${said}`, [event])];
      }
      if (detail?.result === 'retry' && detail.attempt >= 3) {
        const message = `Try ${String(detail.attempt)} of the ${detail.push} failed: ${said}`;
        return [finding(this.name, 'look', message, [event])];
      }
      return [];
    });
  },
};

/** What a push to a device breaks of its switches, and how surely. */
function against(
  push: string,
  device: {
    notifications: boolean;
    liveActivities: boolean;
    apnsToken: string | null;
    startToken: string | null;
    notify: boolean;
  },
) {
  if (!device.notify) {
    const article = /^[aeiou]/u.test(push) ? 'an' : 'a';
    return {
      severity: 'certain' as const,
      what: `${article} ${push} to a device this server is silenced on`,
    };
  }
  if (push === 'alert' && (!device.notifications || device.apnsToken === null)) {
    return { severity: 'certain' as const, what: 'an alert with notifications off or no token' };
  }
  if (push === 'checkin' && (!device.notifications || device.apnsToken === null)) {
    return {
      severity: 'certain' as const,
      what: 'a check-in reminder with notifications off or no token',
    };
  }
  if (push === 'leave' && (!device.notifications || device.apnsToken === null)) {
    return {
      severity: 'certain' as const,
      what: 'a leave alert with notifications off or no token',
    };
  }
  if (push === 'refresh' && device.apnsToken === null) {
    return { severity: 'certain' as const, what: 'a refresh to a device with no token' };
  }
  if (push === 'start' && (!device.liveActivities || device.startToken === null)) {
    return {
      severity: 'certain' as const,
      what: 'a start with Live Activities off or no start token',
    };
  }
  if (['update', 'redraw', 'end'].includes(push) && !device.liveActivities) {
    return { severity: 'look' as const, what: `a Live Activity ${push} with Live Activities off` };
  }
  return null;
}

export const switches: Check = {
  name: 'switches',
  rule: 'Nothing goes against a device’s switches as it last registered them: nothing at all to one this server is silenced on (notify off), no alert to one with notifications off or no token, no refresh to one with no token, no Live Activity start to one with Live Activities off or no start token; an update to one with Live Activities off is worth a look.',
  run(events) {
    const at = devicesAt(events);
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const device =
        event.deviceId === null ? undefined : at(event.at, event.id).get(event.deviceId);
      const wrong =
        detail === undefined || device === undefined ? null : against(detail.push, device);
      return wrong === null
        ? []
        : [finding(this.name, wrong.severity, `Sent ${wrong.what}`, [event])];
    });
  },
};

const Ids = z.array(z.number());

/** The outbox rows that were never going to be tried: superseded, cancelled, dropped with their token. */
export function settledElsewhere(events: TrailEvent[]): Set<number> {
  const done = new Set<number>();
  for (const event of events) {
    for (const key of ['supersedes', 'cancelled', 'alsoDropped']) {
      for (const id of Ids.safeParse(event.detail[key]).data ?? []) {
        done.add(id);
      }
    }
  }
  return done;
}

const DueAt = z.object({ dueAt: z.string() });

/** Since when a queued row has been waiting: since it was due (a held refresh's dueAt, else queued), or its retry was due; undefined if it's done. */
function waitingSince(queued: TrailEvent, last: TrailEvent | undefined): Date | undefined {
  if (last === undefined) {
    const held = DueAt.safeParse(queued.detail).data?.dueAt;
    return held === undefined ? queued.at : new Date(held);
  }
  const detail = parse(AttemptDetail, last);
  const next = detail?.result === 'retry' ? detail.nextAttemptAt : undefined;
  return typeof next === 'string' ? new Date(next) : undefined;
}

export const outboxStuck: Check = {
  name: 'outbox-stuck',
  rule: 'Every push written to the outbox is tried within a couple of minutes of being due (when queued, or a held refresh’s dueAt; the worker looks every 5 seconds), and again when its backoff is up, unless it was superseded by a newer one, cancelled (the device moved data source, the phone ended the activity) or dropped with its token: one still waiting 10 minutes on is worth a look, 2 hours on certain.',
  run(events, context) {
    const done = settledElsewhere(events);
    const tries = new Map(
      ofKind(events, 'apns.attempt').flatMap((each) =>
        each.outboxId === null ? [] : [[each.outboxId, each] as const],
      ),
    );
    return ofKind(events, 'push.queued').flatMap((event) => {
      const last = event.outboxId === null ? undefined : tries.get(event.outboxId);
      const since =
        event.outboxId === null || done.has(event.outboxId) ? undefined : waitingSince(event, last);
      const late = since === undefined ? 0 : context.until.getTime() - since.getTime();
      if (late <= minutes(10)) {
        return [];
      }
      const message = `Outbox row ${String(event.outboxId)} not ${last === undefined ? 'tried' : 'retried'} ${String(Math.round(late / 60_000))} min on`;
      return [finding(this.name, late > minutes(120) ? 'certain' : 'look', message, [event, last])];
    });
  },
};
