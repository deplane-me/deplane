import type { Tone } from '@/components/board/tone.ts';

import { type ActivityLine, activityLine } from './activity.ts';
import { type AuditEventLike, detailString } from './events.ts';
import { type FlightLike, flightName } from './flights.ts';
import { retentionLine } from './retention.ts';
import { clockTime, duration } from './text.ts';

// The Activity page's feed: activity.ts's lines (the Overview's LATEST),
// and the server's own doings beside them: cap hits, pairing, Settings'
// changes and key tests, the FlightAware clean-ups. Plus whether the server
// is polling now, and why not when it isn't.

type Named = Pick<FlightLike, 'id' | 'airline' | 'number'>;

/** The kinds the feed has words for: what it asks latestAuditEvents for. */
const KINDS = {
  polls: ['poll.finished', 'provider.refused', 'ingest', 'flight.saved', 'flight.removed'],
  pushes: ['apns.attempt', 'push.test'],
  phones: [
    'client.app_opened',
    'pairing.created',
    'pairing.redeemed',
    'pairing.refused',
    'pairing.revoked',
  ],
  settings: ['settings.changed', 'settings.key_tested'],
  // FlightAware's data at the end of its life: the retention job's runs.
  cleanUps: ['flightaware.retention'],
} as const;

export const FEED_FILTERS = ['All', 'Polls', 'Pushes', 'Phones', 'Settings', 'Clean-ups'] as const;
export type FeedFilter = (typeof FEED_FILTERS)[number];

const FILTERED: Record<FeedFilter, readonly string[]> = {
  All: Object.values(KINDS).flat(),
  Polls: KINDS.polls,
  Pushes: KINDS.pushes,
  Phones: KINDS.phones,
  Settings: KINDS.settings,
  'Clean-ups': KINDS.cleanUps,
};

/** The kinds a filter asks for. */
export const feedKinds = (filter: FeedFilter): string[] => [...FILTERED[filter]];

/** A refused call's cap, from its sentence (the backend's REFUSAL_MESSAGES). */
function capOf(message: string): string {
  if (message.startsWith('This hour’s')) {
    return 'The hourly cap';
  }
  if (message.startsWith('Today’s')) {
    return 'The daily cap';
  }
  if (message.startsWith('Searching is paused')) {
    return 'The search share';
  }
  if (message.startsWith('Too many')) {
    return 'The per-minute limit';
  }
  return 'The monthly cap';
}

const PURPOSES: Record<string, string> = {
  track: 'a poll',
  search: 'a search',
  conditions: 'an airport’s delays',
  reference: 'a lookup',
};

const PAIRING_REFUSALS: Record<string, string> = {
  unknown: 'a wrong code',
  expired: 'an expired code',
  used: 'a used code',
  malformed: 'not a code',
  rate_limited: 'too many tries',
};

const KEY_TESTS: Record<string, [string, Tone]> = {
  accepted: ['FlightAware accepted the key', 'ok'],
  refused: ['FlightAware refused the key', 'broken'],
  unreachable: ['Couldn’t reach FlightAware to test the key', 'late'],
};

/** An event the Overview's lines don't cover, in words; null for none. */
function serverLine(event: AuditEventLike): Omit<FeedLine, 'id' | 'at'> | null {
  switch (event.kind) {
    case 'flightaware.retention':
      return retentionLine(event);
    case 'provider.refused': {
      const code = detailString(event, 'code');
      const what = PURPOSES[detailString(event, 'purpose') ?? ''] ?? 'a call';
      if (code !== 'BUDGET_EXHAUSTED' && code !== 'RATE_LIMITED') {
        return { text: `Flight data call refused: ${what}`, trailing: 'refused', tone: 'broken' };
      }
      const cap = capOf(detailString(event, 'message') ?? '');
      return { text: `${cap} held back ${what}`, trailing: 'cap', tone: 'late' };
    }
    case 'pairing.created':
      return { text: 'Pairing code made', trailing: '', tone: 'neutral' };
    case 'pairing.refused': {
      const why = PAIRING_REFUSALS[detailString(event, 'reason') ?? ''] ?? 'refused';
      return { text: `Pairing refused: ${why}`, trailing: '', tone: 'late' };
    }
    case 'pairing.revoked': {
      const name = (detailString(event, 'name') ?? 'A key').replace(/^phone: /u, '');
      return { text: `${name} revoked`, trailing: '', tone: 'neutral' };
    }
    case 'settings.changed':
      return { text: `Settings: ${event.summary}`, trailing: '', tone: 'neutral' };
    case 'settings.key_tested': {
      const [text, tone] = KEY_TESTS[detailString(event, 'outcome') ?? ''] ?? [
        'FlightAware key tested',
        'neutral',
      ];
      return { text, trailing: 'free', tone };
    }
    case 'push.test':
      return { text: 'Test notification sent', trailing: '', tone: 'neutral' };
    default:
      return null;
  }
}

/**
 * A line of the feed. `quiet` is a run that found nothing to do (a FlightAware
 * clean-up with nothing to clear): it happens daily and at each start, so a
 * day shows only its newest, with how many there were (byDay).
 */
export interface FeedLine extends ActivityLine {
  quiet?: boolean;
}

/** One event in words: the server's own, or activity.ts's; null when it isn't worth a line. */
export function feedLine(event: AuditEventLike, flights: readonly Named[]): FeedLine | null {
  const line = serverLine(event);
  return line === null ? activityLine(event, flights) : { id: event.id, at: event.at, ...line };
}

/** The lines worth telling, newest first, as the events came. */
export const feedLines = (
  events: readonly AuditEventLike[],
  flights: readonly Named[],
): FeedLine[] =>
  events.flatMap((event) => {
    const line = feedLine(event, flights);
    return line === null ? [] : [line];
  });

/** A day's key in the zone: "2026-11-30". */
const dayKey = (at: Date, timeZone?: string) =>
  new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone }).format(at);

/**
 * A day's quiet lines (FeedLine) folded into its newest: "…, 3 runs today".
 * The rest stay as they are.
 */
function folded(lines: readonly FeedLine[]): FeedLine[] {
  const quiet = lines.filter((line) => line.quiet === true).length;
  if (quiet < 2) {
    return [...lines];
  }
  let first = true;
  return lines.flatMap((line) => {
    if (line.quiet !== true) {
      return [line];
    }
    if (!first) {
      return [];
    }
    first = false;
    return [{ ...line, text: `${line.text} (${String(quiet)} runs)` }];
  });
}

/**
 * Lines by local day, newest day first: "Today", "Yesterday", "Fri, Nov 27".
 * A day's runs that found nothing to do show as one line (folded).
 */
export function byDay(
  lines: readonly FeedLine[],
  now: Date,
  timeZone?: string,
): { day: string; lines: FeedLine[] }[] {
  const today = dayKey(now, timeZone);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000), timeZone);
  const label = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  });
  const days: { day: string; key: string; lines: FeedLine[] }[] = [];
  for (const line of lines) {
    const at = new Date(line.at);
    const key = dayKey(at, timeZone);
    let group = days.at(-1);
    if (group?.key !== key) {
      const day = key === today ? 'Today' : key === yesterday ? 'Yesterday' : label.format(at);
      group = { day, key, lines: [] };
      days.push(group);
    }
    group.lines.push(line);
  }
  return days.map(({ day, lines: each }) => ({ day, lines: folded(each) }));
}

interface Tracked extends Named {
  nextPollAt?: string | null;
}

/**
 * Whether the server is polling, in a sentence and a tone: the next poll and
 * its flight; or why not: nothing tracked (polls start when a flight's
 * saved), the month's cap spent, or tracked flights with no poll planned.
 * A long gap between polls is the schedule's (in the air, nothing until 45
 * min before landing), not a stop.
 */
export function pollingStatus(
  flights: readonly Tracked[],
  usage: { exhausted: boolean; monthResetsAt?: string | null } | undefined,
  now: Date,
): { text: string; tone: Tone } {
  if (flights.length === 0) {
    return {
      text: 'Not polling: no flight is being tracked. Polls start when you save one.',
      tone: 'neutral',
    };
  }
  if (usage?.exhausted === true) {
    return {
      text: 'Polls paused: this month’s cap is spent. They pick up again when it resets.',
      tone: 'late',
    };
  }
  const next = flights
    .filter((flight) => flight.nextPollAt !== null && flight.nextPollAt !== undefined)
    .toSorted((a, b) => Date.parse(a.nextPollAt ?? '') - Date.parse(b.nextPollAt ?? ''))[0];
  if (next?.nextPollAt === null || next?.nextPollAt === undefined) {
    return {
      text: 'Not polling: no poll is planned for the tracked flights.',
      tone: 'late',
    };
  }
  const at = new Date(next.nextPollAt);
  const when =
    at.getTime() <= now.getTime()
      ? 'now'
      : at.getTime() - now.getTime() < 3_600_000
        ? `in ${duration(now, at)}`
        : `at ${clockTime(at)}`;
  return { text: `Polling: ${flightName(next)} next, ${when}.`, tone: 'ok' };
}
