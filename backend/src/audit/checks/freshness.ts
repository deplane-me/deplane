import { priorityOf, stateFrom } from '../../push/activity.js';
import { verdictOf } from '../../push/connection.js';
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
  rule: 'A Live Activity update is priority 10 when what it shows changed from the state last sent in phase, a gate, terminal, belt or diversion, or a time by 5 minutes or more, or its connection came, went, or changed flight, gate, terminal, verdict or a time by 5 minutes or more; priority 5 otherwise.',
  run(events) {
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const next = stateFrom(detail?.payload.aps['content-state']);
      if (detail?.push !== 'update' || next === null || detail.previous === undefined) {
        return [];
      }
      const expected = priorityOf(stateFrom(detail.previous), next);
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

export const staleDate: Check = {
  name: 'stale-date',
  rule: 'A Live Activity start or update’s stale-date is the flight’s next poll plus 15 minutes, within 2 minutes: the poll.planned of the same poll, else the latest before it. More than 5 minutes off in a poll is certain; outside a poll (a start between polls, a token reported) it’s worth a look.',
  run(events) {
    const planned = ofKind(events, 'poll.planned');
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const plan = planFor(planned, event);
      const at = parse(PlannedDetail, plan)?.at;
      if (detail === undefined || !['start', 'update'].includes(detail.push) || at === undefined) {
        return [];
      }
      const stale = detail.payload.aps['stale-date'];
      if (at === null) {
        const message = 'A stale-date, but polling had stopped';
        return stale === undefined ? [] : [finding(this.name, 'look', message, [event, plan])];
      }
      const expected = seconds(new Date(at)) + 15 * 60;
      const off = typeof stale === 'number' ? Math.abs(stale - expected) : Infinity;
      if (off <= STALE_SLACK_S) {
        return [];
      }
      const inPoll = plan?.correlationId === event.correlationId;
      const shown = typeof stale === 'number' ? new Date(stale * 1000).toISOString() : 'missing';
      const message = `stale-date ${shown}; the next poll ${at} + 15 min is ${new Date(expected * 1000).toISOString()}${inPoll ? '' : ' (outside a poll)'}`;
      const severity = inPoll && off > STALE_WRONG_S ? 'certain' : 'look';
      return [finding(this.name, severity, message, [event, plan])];
    });
  },
};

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
  const expected = verdictOf(Math.round(gap / 60));
  return expected === connection.verdict
    ? null
    : `${connection.name} ${String(Math.round(gap / 60))} min on is ${connection.verdict}, should be ${expected}`;
}

export const activityConnection: Check = {
  name: 'activity-connection',
  rule: 'A Live Activity push’s connection, when it has one, leaves after the flight’s best arrival and less than 24 hours after, the flight not cancelled; its verdict is SAFE with 45 minutes or more from that arrival to its scheduled departure, TIGHT with 15, AT_RISK below.',
  run(events) {
    return ofKind(events, 'push.queued').flatMap((event) => {
      const detail = parse(QueuedDetail, event);
      const problem = problemOf(stateFrom(detail?.payload.aps['content-state']));
      return problem === null ? [] : [finding(this.name, 'certain', problem, [event])];
    });
  },
};
