import { addDays, localDateOf, minutes, zonedToUtc } from '../time.js';

// The server's own uptime (docs/server.md, "Uptime"), as plain data and
// functions (uptime.spec.ts); uptime.service.ts reads and writes the table.
//
// Every minute it runs, the server notes it: a heartbeat. Minutes in a row
// make a run (uptime_runs: when it started, its last minute), so the table
// grows by one row per outage, not per minute. A minute with no heartbeat,
// from any process, is a minute down: the gap between two runs. A restart
// that's back within the minute (a rolling deploy, a quick crash and start)
// misses no minute and isn't down; one that takes the server away for a
// whole minute or more counts every minute it missed. Nothing is down but
// what's between two runs: a server answering is beating now.

const MINUTE = minutes(1);

/** How many days the summary covers, today among them. */
const UPTIME_DAYS = 30;

/** How long runs are kept after they end: the 30 days the summary covers, and more. */
export const UPTIME_RETENTION_DAYS = 40;

/** A run of minutes the server was up, every one with a heartbeat. */
export interface Run {
  /** Its first minute. */
  startedAt: Date;
  /** Its last minute with a heartbeat (the start of that minute). */
  lastBeat: Date;
}

/** An outage: the minutes from `from` up to `to` had no heartbeat. */
export interface Downtime {
  from: Date;
  to: Date;
  minutes: number;
}

/** The start of the minute `at` is in. */
export const minuteOf = (at: Date): Date => new Date(Math.floor(at.getTime() / MINUTE) * MINUTE);

/** What a heartbeat in `minute` does to the latest run. */
export type Beat =
  /** This minute is noted already (another process beat in it), or the clock went back. */
  | { kind: 'noted' }
  /** The run goes on to this minute. */
  | { kind: 'extend' }
  /** A new run starts: the first, or after `downtime` with no heartbeat. */
  | { kind: 'start'; downtime: Downtime | null };

/** What a heartbeat in `minute` does, given the latest run (none: the first heartbeat ever). */
export function beatIn(latest: Run | undefined, minute: Date): Beat {
  if (latest === undefined) {
    return { kind: 'start', downtime: null };
  }
  const since = minute.getTime() - latest.lastBeat.getTime();
  if (since <= 0) {
    return { kind: 'noted' };
  }
  if (since === MINUTE) {
    return { kind: 'extend' };
  }
  const from = new Date(latest.lastBeat.getTime() + MINUTE);
  return {
    kind: 'start',
    downtime: { from, to: minute, minutes: (minute.getTime() - from.getTime()) / MINUTE },
  };
}

/** The runs' gaps, oldest first: the downtimes. */
export function gapsOf(runs: readonly Run[]): Downtime[] {
  const sorted = runs.toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const gaps: Downtime[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1];
    const next = sorted[i];
    if (previous === undefined || next === undefined) {
      continue;
    }
    const from = new Date(previous.lastBeat.getTime() + MINUTE);
    if (next.startedAt.getTime() > from.getTime()) {
      gaps.push({
        from,
        to: next.startedAt,
        minutes: (next.startedAt.getTime() - from.getTime()) / MINUTE,
      });
    }
  }
  return gaps;
}

/** A day of the summary, in its zone. */
interface UptimeDay {
  /** YYYY-MM-DD, in the summary's zone. */
  date: string;
  upMinutes: number;
  downMinutes: number;
}

/** The last UPTIME_DAYS days, as serverInfo.uptime answers them. */
export interface UptimeSummary {
  timeZone: string;
  /** When the server came up this time: the current run's start. */
  since: Date;
  /** The first minute it has a record of (a new server's first start). */
  recordingSince: Date;
  /** Up minutes over up and down ones in the days, 0 to 100; null with nothing recorded. */
  percent: number | null;
  upMinutes: number;
  downMinutes: number;
  /** Oldest first, today last; a day before recordingSince is 0 and 0. */
  days: UptimeDay[];
  /** The outages that touch the days, newest first, each whole (from and to may fall outside them). */
  downtimes: Downtime[];
}

/** Whole minutes of [start, end) inside [from, to). */
function overlap(start: number, end: number, from: number, to: number): number {
  return Math.max(0, Math.min(end, to) - Math.max(start, from)) / MINUTE;
}

/**
 * The summary at `now`, over the last `count` days in `timeZone` (today
 * among them, so far). Up minutes are the runs' (the current minute counts
 * once it has its heartbeat), down minutes the gaps between them.
 */
export function summarize(
  runs: readonly Run[],
  now: Date,
  timeZone: string,
  count = UPTIME_DAYS,
): UptimeSummary | null {
  const sorted = runs.toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const first = sorted[0];
  const latest = sorted.at(-1);
  if (first === undefined || latest === undefined) {
    return null;
  }
  // Up to the end of this minute: a minute counts once it has its heartbeat.
  const end = minuteOf(now).getTime() + MINUTE;
  const up = sorted.map((run) => ({
    start: run.startedAt.getTime(),
    end: Math.min(run.lastBeat.getTime() + MINUTE, end),
  }));
  const gaps = gapsOf(sorted);
  const down = gaps.map((gap) => ({ start: gap.from.getTime(), end: gap.to.getTime() }));

  const today = localDateOf(now, timeZone);
  const firstDate = addDays(today, -(count - 1));
  const days: UptimeDay[] = [];
  for (let i = 0; i < count; i += 1) {
    const date = addDays(firstDate, i);
    const from = zonedToUtc(date, '00:00', timeZone).getTime();
    const to = Math.min(zonedToUtc(addDays(date, 1), '00:00', timeZone).getTime(), end);
    const sum = (spans: { start: number; end: number }[]) =>
      spans.reduce((total, span) => total + overlap(span.start, span.end, from, to), 0);
    days.push({ date, upMinutes: sum(up), downMinutes: sum(down) });
  }
  const upMinutes = days.reduce((total, day) => total + day.upMinutes, 0);
  const downMinutes = days.reduce((total, day) => total + day.downMinutes, 0);
  const windowStart = zonedToUtc(firstDate, '00:00', timeZone).getTime();
  return {
    timeZone,
    since: latest.startedAt,
    recordingSince: first.startedAt,
    percent: upMinutes + downMinutes === 0 ? null : (upMinutes / (upMinutes + downMinutes)) * 100,
    upMinutes,
    downMinutes,
    days,
    downtimes: gaps.filter((gap) => gap.to.getTime() > windowStart).toReversed(),
  };
}

/**
 * The runs retention deletes: those that ended before `cutoff`, but for the
 * latest of them, kept so the gap after it (an outage that started before the
 * cutoff and runs into the days shown) still shows. Returns the instant runs
 * ending before it go; null when none go.
 */
export function deleteBefore(runs: readonly Run[], cutoff: Date): Date | null {
  const ended = runs
    .filter((run) => run.lastBeat.getTime() < cutoff.getTime())
    .map((run) => run.lastBeat.getTime());
  if (ended.length < 2) {
    return null;
  }
  return new Date(Math.max(...ended));
}
