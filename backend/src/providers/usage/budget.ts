import type { Purpose } from '../provider.js';

// The spending rules, as plain functions (budget.spec.ts): the ledger
// (ledger.ts) applies them to what provider_calls says was spent.

export interface BudgetConfig {
  /** The month's cap in USD (AEROAPI_MONTHLY_CAP_USD). */
  capUsd: number;
  /** The share of it anything but tracking may spend (AEROAPI_SEARCH_SHARE). */
  searchShare: number;
  /** The provider's limit, in result sets a minute (AEROAPI_RESULT_SETS_PER_MINUTE). */
  perMinute: number;
  /** The most the trailing 60 minutes may cost, every purpose (AEROAPI_HOURLY_CAP_USD); 0 is no cap. */
  hourCapUsd: number;
  /** The most the trailing 24 hours may cost, every purpose (AEROAPI_DAILY_CAP_USD); 0 is no cap. */
  dayCapUsd: number;
  /**
   * What each member's own calls (their searches and saves; docs/api.md,
   * "A member's budget") may cost a month, set by the owner
   * (invites/friend-settings.ts); null or absent: an equal share of the
   * search share among the server's users.
   */
  memberCapUsd?: number | null;
  /**
   * What each trial may have (src/trial/): how many flights, ever
   * (TRIAL_FLIGHTS), and what its searches may cost a month
   * (TRIAL_SEARCH_CAP_USD), a fixed amount however many trials there are.
   */
  trial: { flights: number; searchCapUsd: number };
}

/** A member's monthly cap: the owner's, else the search share split evenly among the server's users. */
export function memberCapOf(config: BudgetConfig, users: number): number {
  if (config.memberCapUsd !== null && config.memberCapUsd !== undefined) {
    return config.memberCapUsd;
  }
  return (config.capUsd * config.searchShare) / Math.max(1, users);
}

export const HOUR_MS = 60 * 60_000;
export const DAY_MS = 24 * HOUR_MS;

/** A short window's cap: so a bug or a runaway loop can't spend the month in minutes. */
export type SpendWindow = 'day' | 'hour';

/** A recorded call's cost (a pending one's at the most it could cost). */
export interface Charge {
  at: Date;
  costUsd: number;
}

/** What the calls in the `windowMs` before `now` cost. */
export function spentWithin(charges: Charge[], windowMs: number, now: Date): number {
  return charges
    .filter((charge) => now.getTime() - charge.at.getTime() < windowMs)
    .reduce((sum, charge) => sum + charge.costUsd, 0);
}

/**
 * How long until a call that may cost `estimateUsd` fits a window's cap,
 * given the calls recorded in it: 0 when it fits now (or the cap is 0, off).
 * When it never could (it costs more than the cap alone), the whole window.
 */
export function roomIn(
  charges: Charge[],
  estimateUsd: number,
  capUsd: number,
  windowMs: number,
  now: Date,
): number {
  if (capUsd <= 0) {
    return 0;
  }
  const inWindow = charges
    .filter((charge) => now.getTime() - charge.at.getTime() < windowMs)
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
  let used = inWindow.reduce((sum, charge) => sum + charge.costUsd, 0);
  const fits = () => used + estimateUsd <= capUsd + 1e-9;
  if (fits()) {
    return 0;
  }
  // Wait for the oldest calls to leave the window until it fits.
  for (const charge of inWindow) {
    used -= charge.costUsd;
    if (fits()) {
      return charge.at.getTime() + windowMs - now.getTime();
    }
  }
  return windowMs;
}

export interface ShortRefusal {
  window: SpendWindow;
  /** When the call would fit again. */
  retryInMs: number;
}

/**
 * Whether the hourly or daily cap refuses a call that may cost
 * `estimateUsd`, given the last 24 hours' calls: the day's first (the longer
 * wait), else the hour's; undefined when both let it through. Every purpose
 * alike: tracking has no share of these.
 */
export function shortWindowRefusal(
  charges: Charge[],
  estimateUsd: number,
  config: BudgetConfig,
  now: Date,
): ShortRefusal | undefined {
  const windows: [SpendWindow, number, number][] = [
    ['day', config.dayCapUsd, DAY_MS],
    ['hour', config.hourCapUsd, HOUR_MS],
  ];
  for (const [window, capUsd, windowMs] of windows) {
    const retryInMs = roomIn(charges, estimateUsd, capUsd, windowMs, now);
    if (retryInMs > 0) {
      return { window, retryInMs };
    }
  }
  return undefined;
}

/**
 * The sentences the ledger refuses a call with (ledger.ts), so a refusal in
 * the audit trail (provider.refused: its code and message) can be told apart
 * by window afterwards (breakdown.ts, refusalReason).
 */
export const REFUSAL_MESSAGES = {
  rateLimited: 'Too many flight lookups this minute. Try again in a few seconds.',
  month: 'This month’s flight data budget is used up. Showing what’s stored until next month.',
  searchShare:
    'Searching is paused until next month, to keep the rest of the budget for your flights.',
  hour: 'This hour’s flight data budget is used up. Showing what’s stored for now.',
  day: 'Today’s flight data budget is used up. Showing what’s stored for now.',
  member:
    'You’ve used your share of this server’s flight data budget for this month. Your saved flights still update; searching starts again on the 1st, or ask the server’s owner for more.',
  trial:
    'You’ve used your searches for this month. Your flights still update; searching starts again on the 1st.',
} as const;

/** The budget, from the environment (providers.module.ts provides it). */
export const BUDGET = Symbol('BUDGET');

/** What a call with this purpose may bring the month's spend up to. */
export function limitFor(purpose: Purpose, config: BudgetConfig): number {
  return purpose === 'track' ? config.capUsd : config.capUsd * config.searchShare;
}

/** Whether a call that may cost `estimateUsd` fits, after `spentUsd` this month. */
export function allows(
  spentUsd: number,
  estimateUsd: number,
  purpose: Purpose,
  config: BudgetConfig,
): boolean {
  return spentUsd + estimateUsd <= limitFor(purpose, config) + 1e-9;
}

/** The billing month an instant is in, in UTC: 2026-11. */
export const monthOf = (at: Date): string => at.toISOString().slice(0, 7);

/** When that month began. */
export const monthStart = (at: Date): Date =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));

export interface Spent {
  at: Date;
  pages: number;
}

/**
 * How long until `pages` more result sets fit the per-minute limit, given
 * those sent in the last minute (a sliding window over provider_calls, so
 * every pod sees the same count). 0 when they fit now; Infinity when they
 * never could (more than the limit at once).
 */
export function waitFor(
  recent: Spent[],
  pages: number,
  perMinute: number,
  now: Date,
  windowMs = 60_000,
): number {
  if (pages > perMinute) {
    return Number.POSITIVE_INFINITY;
  }
  const inWindow = recent
    .filter((call) => now.getTime() - call.at.getTime() < windowMs)
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
  let used = inWindow.reduce((sum, call) => sum + call.pages, 0);
  if (used + pages <= perMinute) {
    return 0;
  }
  // Wait for the oldest calls to leave the window until there's room.
  for (const call of inWindow) {
    used -= call.pages;
    if (used + pages <= perMinute) {
      return call.at.getTime() + windowMs - now.getTime();
    }
  }
  return windowMs;
}
