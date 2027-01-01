import { priorityOf, stateFrom } from '../../push/activity.js';
import { cardMoments, EVERY_DOORS_SHUT } from '../../push/card-moments.js';
import { verdictOf } from '../../push/connection.js';
import { EVERY_MINIMUM } from '../../push/usual-minimum.js';
import {
  type Check,
  finding,
  ofKind,
  parse,
  PlannedDetail,
  QueuedDetail,
  seconds,
  type TrailEvent,
} from './shared.js';

// Whether each Live Activity push was as urgent, stayed fresh as long, and
// judged its connection (push/connection.ts) as PUSH-CONTRACT.md says.

const STALE_SLACK_S = 2 * 60;
const STALE_WRONG_S = 5 * 60;

export const activityPriority: Check = {
  name: 'activity-priority',
  rule: 'A Live Activity update is priority 10 when what it shows changed from the state last sent in phase, a gate, terminal, belt or diversion, or a time by 5 minutes or more, or its connection came, went, or changed flight, gate, terminal, verdict or a time by 5 minutes or more; priority 5 otherwise. A redraw is always priority 5.',
  run(events) {
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const next = stateFrom(detail?.payload.aps['content-state']);
      const redraw = detail?.push === 'redraw';
      if (detail === undefined || (!redraw && detail.push !== 'update') || next === null) {
        return [];
      }
      if (!redraw && detail.previous === undefined) {
        return [];
      }
      const expected = redraw ? 5 : priorityOf(stateFrom(detail.previous), next);
      const message = `Priority ${String(detail.priority)}, should be ${String(expected)}`;
      return expected === detail.priority ? [] : [finding(this.name, 'certain', message, [event])];
    });
  },
};

/**
 * The plan a push's stale-date should follow: the same poll's last, else the
 * latest made before it (at the same instant, recorded before it: another
 * flight's poll, a connection's, can come just ahead of this one's own).
 */
function planFor(planned: TrailEvent[], push: TrailEvent): TrailEvent | undefined {
  const forLeg = planned.filter((each) => each.legId === push.legId);
  const before = (each: TrailEvent) =>
    each.at < push.at || (each.at.getTime() === push.at.getTime() && each.id < push.id);
  return (
    forLeg.findLast((each) => each.correlationId === push.correlationId) ??
    forLeg.findLast((each) => before(each))
  );
}

const STALE_AFTER_S = 15 * 60;

/** The push's own time (its aps timestamp, real seconds) when its flight is on its way: off the gate or in the air, not down. */
function onItsWayAt(aps: Record<string, unknown>): number | undefined {
  const state = stateFrom(aps['content-state']);
  if (state === null || !['DEPARTED', 'EN_ROUTE'].includes(state.phase) || state.landed) {
    return undefined;
  }
  return typeof aps.timestamp === 'number' ? aps.timestamp : undefined;
}

/** What a push's stale-date should be (seconds), and in words; undefined for none. */
function expectedStale(at: string | null, sentAt: number | undefined) {
  const fromPoll = at === null ? undefined : seconds(new Date(at)) + STALE_AFTER_S;
  const fromPush = sentAt === undefined ? undefined : sentAt + STALE_AFTER_S;
  if (fromPush !== undefined && (fromPoll === undefined || fromPush < fromPoll)) {
    return { expected: fromPush, said: 'the push + 15 min (on its way)' };
  }
  return fromPoll === undefined
    ? undefined
    : { expected: fromPoll, said: `the next poll ${String(at)} + 15 min` };
}

export const staleDate: Check = {
  name: 'stale-date',
  rule: 'A Live Activity start, update or redraw’s stale-date is the flight’s next poll plus 15 minutes, within 2 minutes: the poll.planned of the same poll, else the latest before it; while the flight is on its way (off the gate or in the air, not down), no later than 15 minutes after the push, so it’s drawn again even if a redraw is lost; or sooner, as its card next changes by itself (boarding, the doors, a new gate no longer news, takeoff, landing). More than 5 minutes off in a poll is certain; outside a poll (a start between polls, a token reported, a redraw) it’s worth a look.',
  run(events) {
    const planned = ofKind(events, 'poll.planned');
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const plan = planFor(planned, event);
      const at = parse(PlannedDetail, plan)?.at;
      const pushes = ['start', 'update', 'redraw'];
      if (detail === undefined || !pushes.includes(detail.push) || at === undefined) {
        return [];
      }
      const stale = detail.payload.aps['stale-date'];
      const want = expectedStale(at, onItsWayAt(detail.payload.aps));
      if (want === undefined) {
        if (atCardChange(event, detail.payload.aps, Infinity)) {
          return [];
        }
        const message = 'A stale-date, but polling had stopped';
        return stale === undefined ? [] : [finding(this.name, 'look', message, [event, plan])];
      }
      const { expected } = want;
      if (atCardChange(event, detail.payload.aps, expected)) {
        return [];
      }
      const off = typeof stale === 'number' ? Math.abs(stale - expected) : Infinity;
      if (off <= STALE_SLACK_S) {
        return [];
      }
      const inPoll = plan?.correlationId === event.correlationId;
      const shown = typeof stale === 'number' ? new Date(stale * 1000).toISOString() : 'missing';
      const message = `stale-date ${shown}; ${want.said} is ${new Date(expected * 1000).toISOString()}${inPoll ? '' : ' (outside a poll)'}`;
      const severity = inPoll && off > STALE_WRONG_S ? 'certain' : 'look';
      return [finding(this.name, severity, message, [event, plan])];
    });
  },
};

/** Whether a push goes stale as its card next changes by itself (push/card-moments.ts), sooner than it would otherwise. */
function atCardChange(push: TrailEvent, aps: Record<string, unknown>, expected: number): boolean {
  const state = stateFrom(aps['content-state']);
  const stale = aps['stale-date'];
  // It doesn't say when its airline shuts the doors: any that one does.
  return (
    state !== null &&
    typeof stale === 'number' &&
    stale < expected &&
    stale > seconds(push.at) &&
    EVERY_DOORS_SHUT.some((doors) => cardMoments(state, doors).includes(stale))
  );
}

const DAY_S = 24 * 60 * 60;

/** What's wrong with a state's connection, or null if nothing (or it has none). */
function problemOf(state: ReturnType<typeof stateFrom>): string | null {
  const connection = state?.connection;
  if (connection === null || connection === undefined || state === null) {
    return null;
  }
  if (state.phase === 'CANCELLED') {
    return `A cancelled flight connects to ${connection.name}`;
  }
  if (state.arrives === null) {
    return `A connection to ${connection.name}, but no arrival to time it from`;
  }
  const gap = connection.departsScheduled - state.arrives;
  if (gap <= 0 || gap >= DAY_S) {
    return `${connection.name} leaves ${String(Math.round(gap / 60))} min after it arrives: not a connection`;
  }
  // The same flight stopping has nothing to catch, so no time verdict.
  if (connection.verdict === 'STOP') {
    return null;
  }
  // The push doesn't say which usual minimum it went by: wrong is a verdict none of them gives.
  const spare = Math.round(gap / 60);
  const possible = [...new Set(EVERY_MINIMUM.map((least) => verdictOf(spare, least)))];
  return possible.includes(connection.verdict)
    ? null
    : `${connection.name} ${String(spare)} min on is ${connection.verdict}, should be ${possible.join(' or ')}`;
}

export const activityConnection: Check = {
  name: 'activity-connection',
  rule: 'A Live Activity push’s connection, when it has one, leaves after the flight’s best arrival and less than 24 hours after, the flight not cancelled; its verdict is AT_RISK with less than the usual minimum (docs/connections.md) from that arrival to its scheduled departure, TIGHT up to 30 minutes over it, SAFE from there, or STOP when it is the same flight going on. The push doesn’t say which minimum it went by, so only a verdict that none of them gives is found.',
  run(events) {
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const problem = problemOf(stateFrom(detail?.payload.aps['content-state']));
      return problem === null ? [] : [finding(this.name, 'certain', problem, [event])];
    });
  },
};
