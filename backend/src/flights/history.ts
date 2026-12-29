import type { Times } from '../providers/observation.js';
import type { Phase } from './phase.js';

// A number's record on a route, from what this backend has stored itself:
// AeroAPI's history isn't in the Personal tier, and isn't paid for here.

export interface PastLeg {
  localDepartureDate: string;
  phase: Phase;
  times: Times;
}

export interface History {
  /** Minutes late at the gate per day, oldest first; null was cancelled. */
  delays: (number | null)[];
  usualMinutes: number | null;
  divertedCount: number;
  /** The same count, by iOS 1.0's name (docs/api-versioning.md). */
  diverted: number;
}

export const HISTORY_DAYS = 60;

const minutesBetween = (from: Date, to: Date) =>
  Math.round((to.getTime() - from.getTime()) / 60_000);

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

/** The record over legs that are over, or null when none are. One per day, the last 60. */
export function historyOf(legs: PastLeg[]): History | null {
  const counted = legs
    .filter(
      (leg) =>
        leg.phase === 'cancelled' ||
        leg.phase === 'diverted' ||
        (leg.phase === 'arrived' && leg.times.actualIn !== null),
    )
    .toSorted((a, b) => a.localDepartureDate.localeCompare(b.localDepartureDate))
    .slice(-HISTORY_DAYS);
  if (counted.length === 0) {
    return null;
  }
  const delays: (number | null)[] = [];
  const blocks: number[] = [];
  for (const leg of counted) {
    const { actualIn, actualOut, scheduledIn } = leg.times;
    if (leg.phase === 'cancelled') {
      delays.push(null);
    } else if (leg.phase === 'arrived' && actualIn !== null && scheduledIn !== null) {
      delays.push(minutesBetween(scheduledIn, actualIn));
      if (actualOut !== null) {
        blocks.push(minutesBetween(actualOut, actualIn));
      }
    }
  }
  const divertedCount = counted.filter((leg) => leg.phase === 'diverted').length;
  return {
    delays,
    usualMinutes: median(blocks),
    divertedCount,
    diverted: divertedCount,
  };
}
