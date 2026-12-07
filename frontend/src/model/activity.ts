import type { Tone } from '@/components/board/tone.ts';

import { type AuditEventLike, detailNumber, detailString } from './events.ts';
import { type FlightLike, flightNameOf } from './flights.ts';
import { price, seconds } from './text.ts';

// The Overview's LATEST lines and the Activity page's, ported from the Mac
// app's ActivityText (platforms/macos/App/Models/DashboardText.swift), with
// its tests (activity.spec.ts, after DashboardTests.swift).

/** One line: when, what in words, what it cost or took, and its tone. */
export interface ActivityLine {
  id: string;
  at: string;
  text: string;
  trailing: string;
  tone: Tone;
}

type Named = Pick<FlightLike, 'id' | 'airline' | 'number'>;
type Make = (text: string, trailing: string, tone: Tone) => ActivityLine;

function pollLine(event: AuditEventLike, name: string, make: Make): ActivityLine {
  const cost = detailNumber(event, 'costUsd') ?? 0;
  const paid = cost > 0 ? price(cost) : 'free';
  switch (detailString(event, 'outcome') ?? '') {
    case 'ok':
      return make(`${name} polled`, paid, 'neutral');
    case 'not found':
      return make(`${name} polled: not found yet`, paid, 'neutral');
    case 'refused':
      return make(`${name} poll held back by a cap`, 'refused', 'late');
    default:
      return make(`${name} poll failed`, 'failed', 'broken');
  }
}

const PUSHES: Record<string, string> = {
  alert: 'Alert',
  start: 'Live Activity started',
  end: 'Live Activity ended',
};

function pushLine(event: AuditEventLike, name: string, make: Make): ActivityLine {
  const what = PUSHES[detailString(event, 'push') ?? ''] ?? 'Live Activity updated';
  const ms = detailNumber(event, 'durationMs');
  const took = ms === undefined ? '' : seconds(ms / 1000);
  const result = detailString(event, 'result');
  if (result === 'sent') {
    return make(what === 'Alert' ? `${name}: alert sent` : `${name}: ${what}`, took, 'neutral');
  }
  if (result === 'retry') {
    return make(`${name}: push will be retried`, 'retry', 'late');
  }
  return make(`${name}: push not delivered`, result ?? 'failed', 'broken');
}

/** An event in words, or null for one not worth a line (an ingest that told nothing) (ActivityText.line). */
export function activityLine(
  event: AuditEventLike,
  flights: readonly Named[],
): ActivityLine | null {
  const name = flightNameOf(event.flightId, flights);
  const make: Make = (text, trailing, tone) => ({
    id: event.id,
    at: event.at,
    text,
    trailing,
    tone,
  });
  switch (event.kind) {
    case 'poll.finished':
      return pollLine(event, name, make);
    case 'apns.attempt':
      return pushLine(event, name, make);
    case 'ingest': {
      // "2 field(s) differ (poll), 1 reported: Gate changed from G98 to G94"
      const told = event.summary.indexOf('reported: ');
      return told < 0
        ? null
        : make(`${name}: ${event.summary.slice(told + 'reported: '.length)}`, '', 'neutral');
    }
    case 'flight.saved':
      return make(`${name} saved`, '', 'neutral');
    case 'flight.removed':
      return make(`${name} taken off`, '', 'neutral');
    case 'pairing.redeemed':
      return make('An iPhone paired', '', 'ok');
    case 'client.app_opened':
      return make('Deplane opened on the iPhone', '', 'neutral');
    default:
      return null;
  }
}

/** The latest `count` lines worth telling. */
export function activityLines(
  events: readonly AuditEventLike[],
  flights: readonly Named[],
  count: number,
): ActivityLine[] {
  const lines: ActivityLine[] = [];
  for (const event of events) {
    const line = activityLine(event, flights);
    if (line !== null) {
      lines.push(line);
    }
    if (lines.length === count) {
      break;
    }
  }
  return lines;
}
