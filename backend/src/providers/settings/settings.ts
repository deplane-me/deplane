import { z } from 'zod';

import { badInput } from '../../errors.js';

// Settings' rules, as plain functions (settings.spec.ts): what a FlightAware
// key may be, how it's shown, and which caps make sense together. The
// service (settings.service.ts) stores what passes and applies it.

/** The settings a row can hold (settings.table.ts). */
export const SETTING = {
  key: 'aeroapi_key',
  monthly: 'monthly_cap_usd',
  daily: 'daily_cap_usd',
  hourly: 'hourly_cap_usd',
} as const;

/** The caps, as BudgetConfig names them (usage/budget.ts). */
export interface Caps {
  capUsd: number;
  dayCapUsd: number;
  hourCapUsd: number;
}

/** A change to the caps: what's not given stays. */
export interface CapsChange {
  monthlyUsd?: number | null;
  dailyUsd?: number | null;
  hourlyUsd?: number | null;
}

const MAX_KEY_LENGTH = 200;
/** The most a cap may be: a typo's guard ($5 a month is the default). */
const MOST_CAP_USD = 1000;

/**
 * A FlightAware key as typed, trimmed, or BAD_INPUT: one is letters and
 * digits, with no spaces. `empty` is what to say when there's nothing.
 */
export function flightAwareKeyOf(given: string, empty: string): string {
  const key = given.trim();
  if (key === '') {
    throw badInput(empty);
  }
  if (key.length > MAX_KEY_LENGTH || !/^[!-~]+$/u.test(key)) {
    throw badInput('That isn’t a FlightAware key: one is letters and digits, with no spaces.');
  }
  return key;
}

/** The key Test Key tries: the one typed, else the one in use; BAD_INPUT with neither. */
export function keyToTest(given: string | null, inUse?: string): string {
  if (given !== null) {
    return flightAwareKeyOf(given, 'Type a FlightAware key to test.');
  }
  if (inUse === undefined) {
    throw badInput('No FlightAware key is set. Type one in to test it.');
  }
  return inUse;
}

/** A key as Settings shows it: its last 4 characters ("…8Q2c"), never more; "…" for a short one. */
export const keyHint = (key: string): string => (key.length >= 16 ? `…${key.slice(-4)}` : '…');

const dollars = (what: string) =>
  z
    .number({ error: `The ${what} cap must be a number of dollars.` })
    .refine(Number.isFinite, `The ${what} cap must be a number of dollars.`)
    .refine((value) => value >= 0, `The ${what} cap can’t be below $0.`)
    .refine(
      (value) => value <= MOST_CAP_USD,
      `The ${what} cap can’t be over $${String(MOST_CAP_USD)}.`,
    );

const CapsSchema = z
  .object({
    capUsd: dollars('monthly').refine((value) => value > 0, 'The monthly cap must be over $0.'),
    dayCapUsd: dollars('daily'),
    hourCapUsd: dollars('hourly'),
  })
  // 0 turns the hourly and daily caps off; one that's on fits inside the next.
  .refine(
    (caps) => caps.dayCapUsd === 0 || caps.dayCapUsd <= caps.capUsd,
    'The daily cap can’t be more than the monthly cap.',
  )
  .refine(
    (caps) => caps.hourCapUsd === 0 || caps.hourCapUsd <= caps.capUsd,
    'The hourly cap can’t be more than the monthly cap.',
  )
  .refine(
    (caps) => caps.hourCapUsd === 0 || caps.dayCapUsd === 0 || caps.hourCapUsd <= caps.dayCapUsd,
    'The hourly cap can’t be more than the daily cap.',
  );

/** To the tenth of a cent, as prices are. */
const rounded = (value: number) => Math.round(value * 1000) / 1000;

/** The caps after a change, or BAD_INPUT saying the first thing wrong with them. */
export function nextCaps(current: Caps, change: CapsChange): Caps {
  const next = {
    capUsd: change.monthlyUsd ?? current.capUsd,
    dayCapUsd: change.dailyUsd ?? current.dayCapUsd,
    hourCapUsd: change.hourlyUsd ?? current.hourCapUsd,
  };
  const parsed = CapsSchema.safeParse(next);
  if (!parsed.success) {
    throw badInput(parsed.error.issues[0]?.message ?? 'Those caps don’t fit together.');
  }
  return {
    capUsd: rounded(parsed.data.capUsd),
    dayCapUsd: rounded(parsed.data.dayCapUsd),
    hourCapUsd: rounded(parsed.data.hourCapUsd),
  };
}

/** What the stored rows say, skipping any that don't read: a key, and the caps they set. */
export function savedOf(rows: readonly { name: string; value: string }[]): {
  key: string | undefined;
  caps: Partial<Caps>;
} {
  const value = (name: string) => rows.find((row) => row.name === name)?.value;
  const money = (name: string): number | undefined => {
    const text = value(name);
    const number = text === undefined ? Number.NaN : Number(text);
    return Number.isFinite(number) && number >= 0 ? number : undefined;
  };
  const caps: Partial<Caps> = {};
  const monthly = money(SETTING.monthly);
  const daily = money(SETTING.daily);
  const hourly = money(SETTING.hourly);
  if (monthly !== undefined && monthly > 0) {
    caps.capUsd = monthly;
  }
  if (daily !== undefined) {
    caps.dayCapUsd = daily;
  }
  if (hourly !== undefined) {
    caps.hourCapUsd = hourly;
  }
  const key = value(SETTING.key);
  return { key: key === undefined || key === '' ? undefined : key, caps };
}
