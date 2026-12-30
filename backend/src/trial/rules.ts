import { FlightsError } from '../errors.js';

// A trial's rules, as plain functions (rules.spec.ts): how many flights, and
// whether the month has the money to follow one more. allowance.service.ts
// reads what they need and applies them.

/**
 * What following one flight from booking to its gate costs, reckoned at
 * AeroAPI's prices: `npm run schedule` prints a flight's polls by the default
 * schedule, and has them at about $0.20. This is that and a quarter more, for
 * a delay's extra polls and its usual terminal's lookup, so a flight taken on
 * can be followed to the end.
 */
export const FOLLOW_COST_USD = 0.25;

/** What the flights being followed may still cost: each FOLLOW_COST_USD, less what it has cost already. */
export const committedUsd = (followedUsd: number[]): number =>
  followedUsd.reduce((total, spent) => total + Math.max(0, FOLLOW_COST_USD - spent), 0);

/** Whether the month's cap has room to follow one more flight, after what's spent and committed. */
export const roomToFollow = (
  month: { spentUsd: number; followedUsd: number[] },
  capUsd: number,
): boolean => month.spentUsd + committedUsd(month.followedUsd) + FOLLOW_COST_USD <= capUsd + 1e-9;

/** FLIGHT_LIMIT: every flight a trial may add is used. */
export const flightLimit = (allowed: number): FlightsError =>
  new FlightsError(
    'FLIGHT_LIMIT',
    `You’ve used your ${String(allowed)} flight${allowed === 1 ? '' : 's'}.`,
  );

/** TRIAL_FULL: the month hasn't the money to follow another flight. */
export const trialFull = (): FlightsError =>
  new FlightsError('TRIAL_FULL', 'Real flights are full this month. Try again on the 1st.');
