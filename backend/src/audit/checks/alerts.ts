import { z } from 'zod';

import { newsOf } from '../../push/alerts.js';
import { CHECKIN_BEFORE_MS, CHECKIN_LATEST_MS } from '../../push/checkin.js';
import { LEAVE_LATEST_MS } from '../../push/leave.js';
import { clockOf } from '../../time.js';
import {
  byId,
  type Check,
  finding,
  type Finding,
  IngestDetail,
  ofKind,
  pair,
  parse,
  QueuedDetail,
  timesOf,
  type TrailEvent,
} from './shared.js';

// Whether each alert was right: warranted by its ingest's changes, and worded
// as alerts.ts and changes.ts word them; and each check-in reminder sent when
// push/checkin.ts says, and once; and each leave alert when push/leave.ts
// says, and once.

type Ingest = z.infer<typeof IngestDetail>;
type Queued = z.infer<typeof QueuedDetail>;
type News = NonNullable<Queued['news']>[number];

/** The alerts queued, each with the ingest that caused it. */
function alertsIn(events: TrailEvent[]) {
  const index = byId(events);
  return ofKind(events, 'push.queued').flatMap((event) => {
    const detail = parse(QueuedDetail, event);
    if (detail?.push !== 'alert') {
      return [];
    }
    const cause = event.causeId === null ? undefined : index.get(event.causeId);
    const ingest = cause?.kind === 'ingest' ? parse(IngestDetail, cause) : undefined;
    return [{ event, detail, cause, ingest }];
  });
}

/** What's wrong with one piece of an alert's news, against the ingest it came from. */
function newsProblems(item: News, ingest: Ingest, told: readonly unknown[]): string[] {
  const problems: string[] = [];
  const reported = ingest.reported.some(
    (change) => change.field === item.field && change.new === item.new,
  );
  if (!reported) {
    problems.push(`Alerted ${item.field} → ${String(item.new)}, which its ingest didn’t report`);
  }
  if (!told.includes(item)) {
    problems.push(`Alerted ${item.field}, which isn’t news`);
  }
  const now = ingest.after[item.field];
  if (now !== undefined && now !== item.new) {
    problems.push(`Alerted ${item.field} → ${String(item.new)}, but the flight has ${String(now)}`);
  }
  return problems;
}

export const alertWarranted: Check = {
  name: 'alert-warranted',
  rule: 'Every alert comes from an ingest whose reported changes include each piece of news it tells, every one news by alerts.ts (not the aircraft, not a small estimate move), with the value the flight has after that ingest.',
  run(events) {
    return alertsIn(events).flatMap(({ event, detail, cause, ingest }) => {
      if (ingest === undefined) {
        return [finding(this.name, 'certain', 'An alert no ingest caused', [event, cause])];
      }
      const news = detail.news ?? [];
      const told = newsOf(news, timesOf(ingest.after));
      const problems = news.flatMap((item) => newsProblems(item, ingest, told));
      if (news.length === 0) {
        problems.push('An alert with no news in it');
      }
      return problems.map((problem) => finding(this.name, 'certain', problem, [event, cause]));
    });
  },
};

/** Whether a piece of news is worded for its new value: the time in the right zone, the gate named. */
function wordingProblem(item: News, ingest: Ingest | undefined): string | undefined {
  if (item.new === null) {
    return undefined;
  }
  if (/^(departure|arrival)\.(scheduled|estimated|actual)/u.test(item.field)) {
    const zones = ingest?.zones;
    const zone = item.field.startsWith('departure') ? zones?.origin : zones?.destination;
    if (zone === undefined) {
      return undefined;
    }
    const clock = clockOf(new Date(item.new), zone);
    return item.text.endsWith(clock)
      ? undefined
      : `“${item.text}” should say ${clock} (${item.new} in ${zone})`;
  }
  if (/gate|terminal|baggage/u.test(item.field)) {
    const names =
      item.text.includes(item.new) && (item.old === null || item.text.includes(item.old));
    return names ? undefined : `“${item.text}” doesn’t name ${item.old ?? ''} → ${item.new}`;
  }
  return undefined;
}

/** What's wrong with an alert's payload as a whole: body, title, thread. */
function payloadProblems(event: TrailEvent, detail: Queued): string[] {
  const alert = z
    .object({ title: z.string(), body: z.string() })
    .safeParse(detail.payload.aps.alert).data;
  const body = (detail.news ?? []).map((item) => item.text).join('. ');
  const problems: string[] = [];
  if (alert?.body !== body) {
    problems.push(`The body “${alert?.body ?? ''}” isn’t its news (“${body}”)`);
  }
  const number = event.flightId?.split('-')[0]?.replace(/^[A-Z]{3}/u, '') ?? '';
  if (alert !== undefined && number !== '' && !alert.title.includes(` ${number} `)) {
    problems.push(`The title “${alert.title}” doesn’t name flight ${number}`);
  }
  if (event.flightId !== null && detail.payload.aps['thread-id'] !== event.flightId) {
    problems.push('Its thread-id isn’t the flight’s id');
  }
  return problems;
}

export const alertWording: Check = {
  name: 'alert-wording',
  rule: 'An alert’s body is its news’ sentences, in order, joined by “. ”; a time in it is the new time in the flight’s own zone (departure times in the origin’s, arrival times in the destination’s, the diversion airport’s once diverted); a gate, terminal or belt sentence names the new one (and the old, if there was one); the title has the flight’s number and its thread is the flight.',
  run(events) {
    return alertsIn(events).flatMap(({ event, detail, cause, ingest }): Finding[] => [
      ...payloadProblems(event, detail).map((problem) =>
        finding(this.name, 'certain', problem, [event]),
      ),
      ...(detail.news ?? []).flatMap((item) => {
        const problem = wordingProblem(item, ingest);
        return problem === undefined
          ? []
          : [finding(this.name, 'certain', problem, [event, cause])];
      }),
    ]);
  },
};

const Timing = z.looseObject({ minutesToDeparture: z.number().nullable() });

const EARLIEST = CHECKIN_BEFORE_MS / 60_000;
const LATEST = CHECKIN_LATEST_MS / 60_000;

export const checkinReminder: Check = {
  name: 'checkin-reminder',
  rule: 'A check-in reminder goes once per flight per device, from 5 minutes before check-in opens (24 hours 5 minutes before the scheduled departure) until 3 hours before it.',
  run(events) {
    const seen = new Set<string>();
    return ofKind(events, 'push.queued').flatMap((event): Finding[] => {
      if (parse(QueuedDetail, event)?.push !== 'checkin') {
        return [];
      }
      const found: Finding[] = [];
      const key = pair(event);
      if (seen.has(key)) {
        found.push(finding(this.name, 'certain', 'A second check-in reminder', [event]));
      }
      seen.add(key);
      const minutes = parse(Timing, event)?.minutesToDeparture ?? null;
      if (minutes === null) {
        found.push(finding(this.name, 'certain', 'A check-in reminder with no departure', [event]));
      } else if (minutes > EARLIEST || minutes <= LATEST) {
        const hours = Math.round(minutes / 6) / 10;
        const message = `A check-in reminder ${String(hours)} hours before departure`;
        found.push(finding(this.name, 'certain', message, [event]));
      }
      return found;
    });
  },
};

const Lateness = z.looseObject({
  minutesLate: z.number(),
  minutesEarlier: z.number().default(0),
});

const LEAVE_LATEST = LEAVE_LATEST_MS / 60_000;

export const leaveAlerts: Check = {
  name: 'leave-alert',
  rule: 'A leave alert goes once per flight per device, at the time to leave (the saver’s minutes before the earlier of the scheduled and estimated gate departure) and no more than 15 minutes after it, or after the time to leave by the schedule alone when that’s later.',
  run(events) {
    const seen = new Set<string>();
    return ofKind(events, 'push.queued').flatMap((event): Finding[] => {
      if (parse(QueuedDetail, event)?.push !== 'leave') {
        return [];
      }
      const found: Finding[] = [];
      const key = pair(event);
      if (seen.has(key)) {
        found.push(finding(this.name, 'certain', 'A second leave alert', [event]));
      }
      seen.add(key);
      const timing = parse(Lateness, event);
      const late = timing?.minutesLate ?? 0;
      if (timing === undefined) {
        found.push(finding(this.name, 'certain', 'A leave alert with no time to leave', [event]));
      } else if (late < 0 || late > LEAVE_LATEST + timing.minutesEarlier) {
        const message = `A leave alert ${String(Math.abs(late))} minutes ${late < 0 ? 'early' : 'late'}`;
        found.push(finding(this.name, 'certain', message, [event]));
      }
      return found;
    });
  },
};
