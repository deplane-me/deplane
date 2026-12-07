import { addDays } from '../time.js';

// The trail counted by day (Query.dailyActivity), as a plain function over
// the reader's GROUP BY: how many polls finished and how, how many pushes
// APNs took, and how often the phone said anything. For a status window's
// 30-day strips; nothing here knows which platform asks.

/** One group the reader counted: a day, an event kind and its outcome. */
export interface ActivityCount {
  /** YYYY-MM-DD in the zone asked for. */
  date: string;
  kind: string;
  /** poll.finished's outcome (ok, not found, refused, failed, error) or apns.attempt's result (sent, retry, dropped, failed). */
  outcome: string | null;
  count: number;
}

/** One day's activity. */
export interface ActivityDay {
  date: string;
  /** Polls that finished, however they ended. */
  polls: number;
  /** Refused before a call went out: the budget's caps or the rate limit. */
  pollsRefused: number;
  /** Ended with an error from the provider or the backend. */
  pollsFailed: number;
  /** Pushes APNs accepted. */
  pushesSent: number;
  /** Pushes APNs turned down for good (failed, or the token dropped). */
  pushesFailed: number;
  /** Anything the phone reported it saw (reportClientEvents). */
  clientEvents: number;
  /** The phone's app_opened reports among them. */
  appOpens: number;
}

/** The kinds the reader counts: the rest of the trail doesn't change a day's numbers. */
export const ACTIVITY_KINDS = ['poll.finished', 'apns.attempt'] as const;
/** And every client.* kind. */
export const CLIENT_PREFIX = 'client.';

const empty = (date: string): ActivityDay => ({
  date,
  polls: 0,
  pollsRefused: 0,
  pollsFailed: 0,
  pushesSent: 0,
  pushesFailed: 0,
  clientEvents: 0,
  appOpens: 0,
});

function add(day: ActivityDay, row: ActivityCount): void {
  const { kind, outcome, count } = row;
  if (kind === 'poll.finished') {
    day.polls += count;
    if (outcome === 'refused') day.pollsRefused += count;
    if (outcome === 'failed' || outcome === 'error') day.pollsFailed += count;
  } else if (kind === 'apns.attempt') {
    if (outcome === 'sent') day.pushesSent += count;
    if (outcome === 'failed' || outcome === 'dropped') day.pushesFailed += count;
  } else if (kind.startsWith(CLIENT_PREFIX)) {
    day.clientEvents += count;
    if (kind === 'client.app_opened') day.appOpens += count;
  }
}

/**
 * `days` days from `first` on, oldest first, every one there even with
 * nothing in it; counts for days outside them are left out.
 */
export function activityDays(rows: ActivityCount[], first: string, days: number): ActivityDay[] {
  const result = Array.from({ length: days }, (_, index) => empty(addDays(first, index)));
  const byDate = new Map(result.map((day) => [day.date, day]));
  for (const row of rows) {
    const day = byDate.get(row.date);
    if (day !== undefined) add(day, row);
  }
  return result;
}
