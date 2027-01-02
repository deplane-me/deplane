import type { Tone } from '@/components/board/tone.ts';

import { type AuditEventLike, detailCounts, detailNumber, detailString } from './events.ts';

// The Activity page's line for a run of the FlightAware retention job
// (backend/src/retention/, its `flightaware.retention` event): what it
// cleared, in words, and what started it (feed.ts shows it).

/** A run in words; `quiet` when it found nothing to clear (feed.ts folds a day's into one). */
export interface RetentionLine {
  text: string;
  trailing: string;
  tone: Tone;
  quiet?: boolean;
}

/**
 * What a FlightAware clean-up cleared, by the backend's counts
 * (backend/src/retention/clear.ts), as a reader would say each: the word for
 * one, and for more.
 */
const CLEARED: Record<string, [string, string]> = {
  observations: ['answer’s raw data', 'answers’ raw data'],
  flightStatuses: ['flight’s FlightAware status', 'flights’ FlightAware statuses'],
  flightState: ['flight’s gates, belt and aircraft', 'flights’ gates, belts and aircraft'],
  flightChanges: ['gate, belt or aircraft change', 'gate, belt or aircraft changes'],
  codeshares: ['codeshare', 'codeshares'],
  providerRefs: ['FlightAware flight id', 'FlightAware flight ids'],
  aircraft: ['aircraft', 'aircraft'],
  positions: ['position', 'positions'],
  searchCache: ['cached search', 'cached searches'],
  pushOutbox: ['sent notification', 'sent notifications'],
  liveActivities: ['Live Activity’s last state', 'Live Activities’ last states'],
  auditEvents: ['trail event', 'trail events'],
  providerCallErrors: ['failed call’s message', 'failed calls’ messages'],
  airportsBundled: ['airport rewritten from bundled data', 'airports rewritten from bundled data'],
  airportsRefreshed: ['airport fetched again', 'airports fetched again'],
  airportsExpired: ['airport reduced to its codes', 'airports reduced to their codes'],
  airlinesBundled: ['airline rewritten from bundled data', 'airlines rewritten from bundled data'],
  airlinesRefreshed: ['airline fetched again', 'airlines fetched again'],
  airlinesExpired: ['airline reduced to its codes', 'airlines reduced to their codes'],
};

/** "12 answers’ raw data, 1 codeshare": the counts that aren't 0, in the backend's order. */
function clearedText(counts: Record<string, number>): string {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => {
      const [one, more] = CLEARED[name] ?? [name, name];
      return `${String(count)} ${count === 1 ? one : more}`;
    })
    .join(', ');
}

/** What started a clean-up, as the line's trailing word (the backend's RetentionTrigger). */
const STARTED_BY: Record<string, string> = { daily: 'daily', start: 'start-up', cli: 'by hand' };

/**
 * A run of the FlightAware retention job (docs/flightaware-data.md) in words:
 * what it cleared, or that there was nothing past its days to clear, and what
 * started it. A purge (`cli flightaware purge`) says it cleared it all.
 */
export function retentionLine(event: AuditEventLike): RetentionLine {
  const run = detailString(event, 'run') ?? 'sweep';
  const days = detailNumber(event, 'retentionDays');
  const trailing = STARTED_BY[detailString(event, 'by') ?? ''] ?? '';
  const cleared = clearedText(detailCounts(event, 'counts'));
  if (run !== 'sweep') {
    const what =
      run === 'purge-flights'
        ? 'All FlightAware data and every live flight purged'
        : 'All FlightAware data purged';
    return {
      text: `${what}: ${cleared === '' ? 'nothing was stored' : cleared}`,
      trailing,
      tone: 'neutral',
    };
  }
  if (cleared === '') {
    const past = days === undefined ? 'nothing to clear' : `nothing over ${String(days)} days old`;
    return { text: `FlightAware clean-up: ${past}`, trailing, tone: 'neutral', quiet: true };
  }
  return { text: `FlightAware clean-up cleared ${cleared}`, trailing, tone: 'neutral' };
}
