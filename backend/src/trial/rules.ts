import { FlightsError } from '../errors.js';
import { keyOf } from '../flights/flight-id.js';
import { addDays } from '../time.js';

// A trial's rules, as plain functions (rules.spec.ts): how many flights, and
// whether the month has the money to follow one more, or for a search.
// allowance.service.ts and the ledger's member check (sourced/across/spend.ts)
// read what they need and apply them.

/**
 * What following one flight from booking to its gate costs, reckoned at
 * AeroAPI's prices: `npm run schedule` prints a flight's polls by the default
 * schedule, and has them at about $0.20. This is that and a quarter more, for
 * a delay's extra polls and its usual terminal's lookup, so a flight taken on
 * can be followed to the end.
 */
export const FOLLOW_COST_USD = 0.25;

/** The days around its departure that nearly all of a flight's polls are in: from two before (the first live look) to the day after. */
const POLLED_DAYS = { before: 2, after: 1 };

/** A flight being followed: the local day it leaves, and what following it has cost. */
interface Followed {
  departs: string;
  spentUsd: number;
}

/** A month's money: which one it is now (2026-11), what's spent in it, and every flight being followed. */
export interface Money {
  month: string;
  spentUsd: number;
  followed: Followed[];
}

/** The local day a flight leaves, by its id. */
export const departsOn = (flightId: string): string => keyOf(flightId).localDepartureDate;

const monthIn = (localDate: string): string => localDate.slice(0, 7);

/**
 * The months a flight leaving on a day costs money in: one, or two around the
 * turn of a month. Never one that's over: a flight still followed past its
 * day costs this month's.
 */
function monthsOf(departs: string, now: string): Set<string> {
  const days = [addDays(departs, -POLLED_DAYS.before), addDays(departs, POLLED_DAYS.after)];
  return new Set(days.map((day) => (monthIn(day) < now ? now : monthIn(day))));
}

/** What the flights being followed may still cost in a month: each FOLLOW_COST_USD, less what it has cost already. */
export const committedUsd = (money: Money, month: string): number =>
  money.followed
    .filter(({ departs }) => monthsOf(departs, money.month).has(month))
    .reduce((total, { spentUsd }) => total + Math.max(0, FOLLOW_COST_USD - spentUsd), 0);

/** Whether a month's cap has room for `costUsd` more, after what's spent and committed. */
const hasRoom = (money: Money, month: string, costUsd: number, capUsd: number): boolean =>
  (month === money.month ? money.spentUsd : 0) + committedUsd(money, month) + costUsd <=
  capUsd + 1e-9;

/** Whether the cap has room to follow one more flight, leaving on `departs`, in every month it costs money in. */
export const roomToFollow = (money: Money, departs: string, capUsd: number): boolean =>
  [...monthsOf(departs, money.month)].every((month) =>
    hasRoom(money, month, FOLLOW_COST_USD, capUsd),
  );

/** Whether a trial's search may cost `costUsd` without touching what the flights being followed still need. */
export const roomToSearch = (money: Money, costUsd: number, capUsd: number): boolean =>
  hasRoom(money, money.month, costUsd, capUsd);

/** FLIGHT_LIMIT: every flight a trial may add is used. */
export const flightLimit = (allowed: number): FlightsError =>
  new FlightsError(
    'FLIGHT_LIMIT',
    `You’ve used your ${String(allowed)} flight${allowed === 1 ? '' : 's'}.`,
  );

/** TRIAL_FULL: the month hasn't the money to follow another flight. */
export const trialFull = (): FlightsError =>
  new FlightsError('TRIAL_FULL', 'Real flights are full this month. Try again on the 1st.');
