import type { z } from 'zod';

import { isDownWithoutGate } from '../../flights/phase.js';
import { type PollSchedule, SHIPPED_SCHEDULE } from '../../flights/poll-schedule.js';
import { type ContentState, sameState, stateFrom } from '../../push/activity.js';
import { cardMoments, EVERY_DOORS_SHUT } from '../../push/card-moments.js';
import { minutes } from '../../time.js';
import {
  causedBy,
  type Check,
  finding,
  type Finding,
  IngestDetail,
  ofKind,
  pair,
  parse,
  QueuedDetail,
  seconds,
  SkippedDetail,
  timesOf,
  type TrailEvent,
} from './shared.js';

// Whether each Live Activity was kept right: started once, inside the
// window; brought up to date after every ingest while open; ended for the
// right reason with the right dismissal, and nothing after; redrawn in the
// air only when nothing else went for 10 minutes.

interface Open {
  open: boolean;
  token: boolean;
}

/** Each activity (device and flight) as the events so far leave it. */
function activities() {
  const states = new Map<string, Open>();
  const closeAll = (deviceId: string | null) => {
    for (const [key, state] of states) {
      if (key.startsWith(`${deviceId ?? ''}|`)) {
        state.open = false;
      }
    }
  };
  const apply = (event: TrailEvent) => {
    const key = pair(event);
    const token = states.get(key)?.token ?? false;
    if (event.kind === 'activity.started') {
      states.set(key, { open: true, token });
    } else if (event.kind === 'activity.registered') {
      states.set(key, { open: true, token: true });
    } else if (event.kind === 'activity.ended') {
      states.set(key, { open: false, token });
    } else if (event.kind === 'token.dropped' && event.detail.tokenKind === 'activity') {
      states.set(key, { open: false, token: false });
    } else if (
      event.kind === 'device.removed' ||
      (event.kind === 'device.registered' && typeof event.detail.movedFrom === 'string')
    ) {
      // A device removed, or moved to another data source, has none any more.
      closeAll(event.deviceId);
    }
  };
  return { states, apply };
}

/** What's wrong with what followed an ingest for one open activity, or null if nothing. */
function followUpProblem(
  device: string,
  answers: TrailEvent[],
  over: string | undefined,
): string | null {
  const pushes = answers.flatMap((each) => parse(QueuedDetail, each)?.push ?? []);
  if (answers.length === 0) {
    return `Nothing went to the open Live Activity on ${device.slice(0, 8)} after this ingest`;
  }
  if (over !== undefined && pushes.includes('update') && !pushes.includes('end')) {
    return `The flight is ${over}, but its Live Activity on ${device.slice(0, 8)} was updated, not ended`;
  }
  return null;
}

/** What the flight is, after an ingest, that ends its Live Activities; undefined if nothing. */
function overAfter(detail: z.infer<typeof IngestDetail>, at: Date, schedule: PollSchedule) {
  if (detail.after['arrival.actualIn'] !== null) {
    return 'at the gate';
  }
  if (detail.phase.after === 'cancelled') {
    return 'cancelled';
  }
  const phase = detail.phase.after === 'landed' ? 'landed' : undefined;
  return phase !== undefined && isDownWithoutGate(phase, timesOf(detail.after), at, schedule)
    ? 'down an hour with no gate time'
    : undefined;
}

/** For one ingest, the open activities on its flight that weren't kept current. */
function notCurrent(
  events: TrailEvent[],
  ingest: TrailEvent,
  states: Map<string, Open>,
  schedule: PollSchedule,
) {
  const detail = parse(IngestDetail, ingest);
  const after = causedBy(events, ingest);
  if (detail === undefined || after.some((each) => parse(SkippedDetail, each)?.push === 'any')) {
    return [];
  }
  const over = overAfter(detail, ingest.at, schedule);
  return [...states.entries()]
    .filter(([key, state]) => state.open && state.token && key.endsWith(`|${ingest.legId ?? ''}`))
    .flatMap(([key]) => {
      const device = key.split('|')[0] ?? '';
      const answers = after.filter((each) => each.deviceId === device);
      const problem = followUpProblem(device, answers, over);
      return problem === null ? [] : [{ problem, answers }];
    });
}

export const activityCurrent: Check = {
  name: 'activity-current',
  rule: 'While a Live Activity is open on a device and has its update token, every ingest of its flight is followed by an update or an end to it (an end once the flight is at the gate, down an hour with no gate time, or cancelled), or a push.skipped saying why.',
  run(events, context) {
    const tracked = activities();
    const out: Finding[] = [];
    const schedule = context.schedule ?? SHIPPED_SCHEDULE;
    for (const event of events) {
      tracked.apply(event);
      if (event.kind === 'ingest') {
        for (const { problem, answers } of notCurrent(events, event, tracked.states, schedule)) {
          out.push(finding(this.name, 'certain', problem, [event, ...answers]));
        }
      }
    }
    return out;
  },
};

export const activityStart: Check = {
  name: 'activity-start',
  rule: 'A Live Activity is started by push at most once per flight per device, and only inside the start window: the flight not gone yet, its best departure 3 hours or less away and not more than 30 minutes past, or the flight on its way (off the gate or in the air).',
  run(events) {
    const out: Finding[] = [];
    const seen = new Map<string, TrailEvent>();
    for (const event of ofKind(events, 'push.queued')) {
      const detail = parse(QueuedDetail, event);
      if (detail?.push !== 'start') {
        continue;
      }
      const earlier = seen.get(pair(event));
      if (earlier !== undefined) {
        out.push(
          finding(this.name, 'certain', 'Started twice on the same device', [earlier, event]),
        );
      }
      seen.set(pair(event), event);
      const state = stateFrom(detail.payload.aps['content-state']);
      const departs = state?.departs ?? null;
      const until = departs === null ? null : (departs - seconds(event.at)) / 60;
      const underway = state?.phase === 'DEPARTED' || state?.phase === 'EN_ROUTE';
      const early = until === null || until > 180 || until < -30 || state?.phase !== 'SCHEDULED';
      if (!underway && early) {
        const when =
          until === null
            ? 'with no departure'
            : `${String(Math.round(until))} min before departure`;
        const message = `Started ${when} (${state?.phase ?? 'no state'}): outside the window`;
        out.push(finding(this.name, 'certain', message, [event]));
      }
    }
    return out;
  },
};

// The trail's push.queued for a redraw is written a moment after the minute's
// job started, so two a full 10 minutes apart can read a moment less.
const REDRAW_SLACK_MS = 30_000;

const changedSince = (detail: z.infer<typeof QueuedDetail>, shown: ContentState): string | null =>
  sameState(stateFrom(detail.previous), shown)
    ? null
    : 'A redraw whose state differs from the last sent: that’s an update';

/** What's wrong with a redraw, given the last push queued to its activity before it; null if nothing. */
function redrawProblem(
  detail: z.infer<typeof QueuedDetail>,
  at: Date,
  before: Date | undefined,
): string | null {
  const shown = stateFrom(detail.payload.aps['content-state']);
  const gap = before === undefined ? Infinity : at.getTime() - before.getTime();
  if (shown?.phase === 'SCHEDULED') {
    // The push doesn't say when its airline shuts the doors: any that one does.
    const changed = EVERY_DOORS_SHUT.flatMap((doors) => cardMoments(shown, doors)).some(
      (each) => each * 1000 <= at.getTime() && at.getTime() - each * 1000 <= gap + REDRAW_SLACK_MS,
    );
    if (!changed) {
      return 'A redraw before it leaves, with nothing on its card due to change';
    }
    return changedSince(detail, shown);
  }
  if (shown === null || !['DEPARTED', 'EN_ROUTE'].includes(shown.phase) || shown.landed) {
    return `A redraw for a flight not on its way (${shown?.phase ?? 'no state'})`;
  }
  if (gap < minutes(10) - REDRAW_SLACK_MS) {
    return `A redraw ${String(Math.round(gap / 60_000))} min after the last push to the activity`;
  }
  return changedSince(detail, shown);
}

export const activityRedraw: Check = {
  name: 'activity-redraw',
  rule: 'A Live Activity redraw goes only while its flight is on its way (off the gate or in the air, not down) and nothing (a start, update or redraw) was queued to that activity in the 10 minutes before it, or before it leaves when its card has changed by itself since the last push (boarding, the doors, a new gate no longer news); always with the state last sent, unchanged.',
  run(events) {
    const out: Finding[] = [];
    const last = new Map<string, TrailEvent>();
    for (const event of ofKind(events, 'push.queued')) {
      const detail = parse(QueuedDetail, event);
      if (detail === undefined || !['start', 'update', 'redraw'].includes(detail.push)) {
        continue;
      }
      const before = last.get(pair(event));
      last.set(pair(event), event);
      if (detail.push !== 'redraw') {
        continue;
      }
      const problem = redrawProblem(detail, event.at, before?.at);
      if (problem !== null) {
        out.push(
          finding(this.name, 'certain', problem, before === undefined ? [event] : [before, event]),
        );
      }
    }
    return out;
  },
};

/**
 * The dismissal-date an end should have, for its reason; undefined when its
 * state doesn't show the reason. Arrived with no gate time (down an hour
 * without one): an hour after that hour.
 */
function dismissalFor(
  reason: string | undefined,
  aps: Record<string, unknown>,
  schedule: PollSchedule,
) {
  const state = stateFrom(aps['content-state']);
  const stamp = typeof aps.timestamp === 'number' ? aps.timestamp : undefined;
  if (reason === 'arrived' && state?.arrived === false && state.landed) {
    return state.landing === null
      ? undefined
      : state.landing + schedule.taxiInStopAfter * 60 + 3600;
  }
  if (reason === 'arrived') {
    return state?.arrived === true && state.arrives !== null ? state.arrives + 3600 : undefined;
  }
  if (reason === 'cancelled') {
    return state?.phase === 'CANCELLED' && stamp !== undefined ? stamp + 4 * 3600 : undefined;
  }
  return reason === 'removed' ? stamp : undefined;
}

export const activityEnd: Check = {
  name: 'activity-end',
  rule: 'An end goes when the flight reached the gate (dismissed an hour after it got there), was down an hour with no gate time (dismissed an hour after that hour), was cancelled (dismissed 4 hours on) or was taken off (at once); after it nothing more goes to that activity unless the app reports it again.',
  run(events, context) {
    const out: Finding[] = [];
    const schedule = context.schedule ?? SHIPPED_SCHEDULE;
    const ended = new Map<string, TrailEvent>();
    for (const event of events) {
      if (event.kind === 'activity.registered') {
        ended.delete(pair(event));
      }
      const detail = event.kind === 'push.queued' ? parse(QueuedDetail, event) : undefined;
      if (detail === undefined || !['update', 'redraw', 'end'].includes(detail.push)) {
        continue;
      }
      const before = ended.get(pair(event));
      if (before !== undefined) {
        const message = `A Live Activity ${detail.push} after it was ended`;
        out.push(finding(this.name, 'certain', message, [before, event]));
      }
      if (detail.push === 'end') {
        ended.set(pair(event), event);
        const expected = dismissalFor(detail.reason, detail.payload.aps, schedule);
        const dismissal = detail.payload.aps['dismissal-date'];
        if (expected === undefined || expected !== dismissal) {
          const message = `Ended for “${detail.reason ?? '?'}” with dismissal ${String(dismissal)}; its state says ${String(expected ?? 'no such reason')}`;
          out.push(finding(this.name, 'certain', message, [event]));
        }
      }
    }
    return out;
  },
};
