import { monthStart, REFUSAL_MESSAGES } from './budget.js';

// Where the spend goes, as plain functions (breakdown.spec.ts): the names the
// app shows for each purpose, why a call was refused, the month's projection
// and when a rolling cap frees up. usage.service.ts and spend.service.ts read
// the numbers from provider_calls and audit_events; these say what they mean.

/** What the app calls a purpose, and a sentence on what it pays for. */
interface PurposeLabel {
  label: string;
  description: string;
}

const PURPOSE_LABELS: Record<string, PurposeLabel> = {
  track: {
    label: 'Tracking saved flights',
    description: 'Polling the flights you’ve saved, and the planes flying in to them.',
  },
  search: {
    label: 'Searches',
    description: 'Looking flights up by number or route.',
  },
  position: {
    label: 'Live positions',
    description: 'Where a flight in the air is, for its map.',
  },
  reference: {
    label: 'Airline and airport details',
    description: 'An airline or airport the bundled reference data didn’t have.',
  },
  refresh: {
    label: 'Refreshes',
    description: 'A flight looked up again on request.',
  },
  account: {
    label: 'Key tests',
    description: 'Testing the FlightAware key from Settings (free).',
  },
};

/** A purpose's label; one this list doesn't know is shown as itself. */
export const purposeLabel = (purpose: string): PurposeLabel =>
  PURPOSE_LABELS[purpose] ?? { label: purpose, description: `Calls made for “${purpose}”.` };

/** One purpose's calls and spend, with what the app calls it. */
export interface PurposeSpend extends PurposeLabel {
  purpose: string;
  calls: number;
  spentUsd: number;
}

/** To a hundredth of a cent, so sums of floats read as the prices do. */
export const cents = (usd: number): number => Math.round(usd * 10_000) / 10_000;

export const purposeSpend = (purpose: string, calls: number, spentUsd: number): PurposeSpend => ({
  purpose,
  ...purposeLabel(purpose),
  calls,
  spentUsd: cents(spentUsd),
});

/** Rows' calls and spend added up. */
export const totalOf = (rows: { calls: number; spentUsd: number }[]) => ({
  calls: rows.reduce((total, row) => total + row.calls, 0),
  spentUsd: cents(rows.reduce((total, row) => total + row.spentUsd, 0)),
});

/** Most spent first; the same spend by most calls, then by key, so the order is stable. */
export const bySpend =
  <T extends { spentUsd: number; calls: number }>(key: (row: T) => string) =>
  (a: T, b: T): number =>
    b.spentUsd - a.spentUsd || b.calls - a.calls || key(a).localeCompare(key(b));

/** The row for calls tied to no flight (searches, reference lookups). */
export const NO_FLIGHT_LABEL = 'Not tied to a flight';

/** A flight's row whose leg has since been removed (the ledger keeps its calls). */
export const REMOVED_FLIGHT_LABEL = 'A removed flight';

/** The one row of the breakdown by flight for every flight since removed. */
export const REMOVED_FLIGHTS_LABEL = 'Removed flights';

/** Why the ledger refused a call before it went out (UsageRefusal.reason). */
export type RefusalReason =
  | 'RATE_LIMITED'
  | 'HOUR_CAP'
  | 'DAY_CAP'
  | 'MONTH_CAP'
  | 'SEARCH_SHARE'
  | 'MEMBER_CAP'
  | 'ERROR';

const BUDGET_REASONS = new Map<string, RefusalReason>([
  [REFUSAL_MESSAGES.hour, 'HOUR_CAP'],
  [REFUSAL_MESSAGES.day, 'DAY_CAP'],
  [REFUSAL_MESSAGES.searchShare, 'SEARCH_SHARE'],
  [REFUSAL_MESSAGES.member, 'MEMBER_CAP'],
  [REFUSAL_MESSAGES.trial, 'MEMBER_CAP'],
]);

/**
 * Why a call was refused before it went out, from the code and sentence the
 * audit trail's provider.refused event has: RATE_LIMITED (the provider's
 * result sets a minute), HOUR_CAP, DAY_CAP, SEARCH_SHARE (the month's search
 * share spent; tracking goes on), MEMBER_CAP (a member's own monthly share),
 * MONTH_CAP (any other BUDGET_EXHAUSTED: the cap with no window), or ERROR
 * for anything else, with the error's own code when it had one (`ERROR` is
 * what the trail says for an error with none).
 */
export function refusalReason(
  code: string | null,
  message: string | null,
): { reason: RefusalReason; errorCode: string | null } {
  if (code === 'BUDGET_EXHAUSTED') {
    return { reason: BUDGET_REASONS.get(message ?? '') ?? 'MONTH_CAP', errorCode: null };
  }
  if (code === 'RATE_LIMITED') {
    return { reason: 'RATE_LIMITED', errorCode: null };
  }
  return { reason: 'ERROR', errorCode: code === null || code === 'ERROR' ? null : code };
}

/** When the month after the instant's begins, in UTC: the month's cap starts over. */
export const nextMonthStart = (at: Date): Date =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));

// Less than an hour into the month, the projection waits for an hour's data:
// a cent spent a minute after midnight isn't $446 for the month.
const MIN_ELAPSED_MS = 60 * 60_000;

/**
 * The month's spend if it goes on as it has: what's been spent so far,
 * divided by the time the month has run (at least an hour), times the
 * month's length. Linear, from the month-to-date total only.
 */
export function projectedMonthUsd(spentUsd: number, now: Date): number {
  const start = monthStart(now).getTime();
  const length = nextMonthStart(now).getTime() - start;
  const elapsed = Math.max(now.getTime() - start, MIN_ELAPSED_MS);
  return spentUsd * (length / Math.min(elapsed, length));
}

/**
 * When a rolling window's spend next goes down: the oldest call in it that
 * cost something, plus the window. Undefined when nothing in it cost money.
 */
export function freesAt(
  charges: { at: Date; costUsd: number }[],
  windowMs: number,
  now: Date,
): Date | undefined {
  let oldest: number | undefined;
  for (const charge of charges) {
    const at = charge.at.getTime();
    if (
      charge.costUsd > 0 &&
      now.getTime() - at < windowMs &&
      (oldest === undefined || at < oldest)
    ) {
      oldest = at;
    }
  }
  return oldest === undefined ? undefined : new Date(oldest + windowMs);
}
