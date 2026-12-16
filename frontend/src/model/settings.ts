import { z } from 'zod/mini';

import type { KeyTestOutcome } from '@/gql/graphql.ts';

import { price } from './text.ts';

// Settings' spend caps as typed, checked before they're sent (the backend
// checks them again: providers/settings/settings.ts), and the FlightAware
// key test's result in a sentence.

export type CapName = 'monthly' | 'daily' | 'hourly';
export type CapsText = Record<CapName, string>;
export type Caps = Record<CapName, number>;

/** The most a cap may be, as the backend has it. */
const MOST_USD = 1000;

const LABEL: Record<CapName, string> = { monthly: 'monthly', daily: 'daily', hourly: 'hourly' };

/** A cap as typed: dollars, to the tenth of a cent, "$" allowed, never over $1000. */
const dollars = (name: CapName, least: number) =>
  z.pipe(
    z.pipe(
      z.string().check(
        z.overwrite((text) => text.trim().replace(/^\$/u, '')),
        z.regex(
          /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/u,
          `Type the ${LABEL[name]} cap in dollars, like 0.50.`,
        ),
      ),
      z.transform(Number),
    ),
    z
      .number()
      .check(
        least > 0
          ? z.positive(`The ${LABEL[name]} cap must be over $0.`)
          : z.minimum(0, `The ${LABEL[name]} cap can’t be below $0.`),
        z.maximum(MOST_USD, `The ${LABEL[name]} cap can’t be over $${String(MOST_USD)}.`),
      ),
  );

const CapsSchema = z.object({
  monthly: dollars('monthly', 1),
  daily: dollars('daily', 0),
  hourly: dollars('hourly', 0),
});

/** 0 turns the daily and hourly off; one that's on fits inside the next. */
function fitProblems({ monthly, daily, hourly }: Caps): Partial<Record<CapName, string>> {
  const problems: Partial<Record<CapName, string>> = {};
  if (daily > 0 && daily > monthly) {
    problems.daily = 'The daily cap can’t be more than the monthly cap.';
  }
  if (hourly > 0 && daily > 0 && hourly > daily) {
    problems.hourly = 'The hourly cap can’t be more than the daily cap.';
  } else if (hourly > 0 && hourly > monthly) {
    problems.hourly = 'The hourly cap can’t be more than the monthly cap.';
  }
  return problems;
}

/** The caps as typed, as numbers, or what's wrong with each field that's wrong. */
export function checkCaps(
  text: CapsText,
): { ok: true; caps: Caps } | { ok: false; errors: Partial<Record<CapName, string>> } {
  const parsed = CapsSchema.safeParse(text);
  if (parsed.success) {
    const problems = fitProblems(parsed.data);
    return Object.keys(problems).length === 0
      ? { ok: true, caps: parsed.data }
      : { ok: false, errors: problems };
  }
  const errors: Partial<Record<CapName, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if ((field === 'monthly' || field === 'daily' || field === 'hourly') && !(field in errors)) {
      errors[field] = issue.message;
    }
  }
  return { ok: false, errors };
}

/** A cap in its field: "5.00", "0.50", "0.005" (as many places as it has, at least 2). */
export const capText = (value: number): string =>
  Math.round(value * 100) === value * 100 ? value.toFixed(2) : String(value);

/** The caps from what the server says, as their fields show them. */
export const capsText = (settings: {
  monthlyCapUsd: number;
  dailyCapUsd: number;
  hourlyCapUsd: number;
}): CapsText => ({
  monthly: capText(settings.monthlyCapUsd),
  daily: capText(settings.dailyCapUsd),
  hourly: capText(settings.hourlyCapUsd),
});

/** What the caps changed, as setSpendCaps takes them: only those that differ. */
export function capsChange(
  before: Caps,
  after: Caps,
): { monthlyCapUsd?: number; dailyCapUsd?: number; hourlyCapUsd?: number } {
  return {
    ...(before.monthly === after.monthly ? {} : { monthlyCapUsd: after.monthly }),
    ...(before.daily === after.daily ? {} : { dailyCapUsd: after.daily }),
    ...(before.hourly === after.hourly ? {} : { hourlyCapUsd: after.hourly }),
  };
}

/** The key test, in a sentence: "The key works. FlightAware says $1.42 used this month." */
export function keyTestText(result: {
  outcome: KeyTestOutcome;
  message: string;
  monthCostUsd?: number | null;
}): string {
  if (result.outcome !== 'ACCEPTED') {
    return result.message;
  }
  return result.monthCostUsd === null || result.monthCostUsd === undefined
    ? 'The key works.'
    : `The key works. FlightAware says ${price(result.monthCostUsd)} used this month.`;
}

/**
 * Remove Key's question: what follows. With AEROAPI_KEY in the server's
 * environment, it goes back to that key; without, real flights stop and
 * the server falls back to made-up Preview flights until there's a key.
 */
export function removeKeyText(environmentKeySet: boolean): string {
  return environmentKeySet
    ? 'The server goes back to the key in its environment (AEROAPI_KEY), and your flights carry on with that one.'
    : 'Your real flights stop updating, and the server falls back to made-up Preview flights until you add a key again.';
}

/** How Settings shows a key it never sees whole: "•••• 8Q2c", or none. */
export const maskedKey = (hint: string | null | undefined): string =>
  hint === null || hint === undefined
    ? 'No key set'
    : `••••••••${hint === '…' ? '' : ` ${hint.slice(1)}`}`;
