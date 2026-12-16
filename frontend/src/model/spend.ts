import type { DayStripDay } from '@/components/board/rules.ts';
import type { Tone } from '@/components/board/tone.ts';
import type { CallStatus } from '@/gql/graphql.ts';

import { type FlightDataLike, keyName } from './flight-data.ts';
import { capMoney, clockTime, money, price } from './text.ts';

// The month's spend, ported from the Mac app's SpendMath
// (platforms/macos/App/Models/DashboardText.swift), with its tests
// (spend.spec.ts, after DashboardTests.swift).

/**
 * The month's spend if it goes on as it has, as the backend works it out
 * (Usage.projectedMonthUsd): spent over the time the (UTC) month has run, at
 * least an hour, times the month's length (SpendMath.projected).
 */
export function projectedMonth(spent: number, now: Date): number {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const elapsed = Math.max(now.getTime() - start, 3_600_000);
  return (spent * (end - start)) / Math.min(elapsed, end - start);
}

/**
 * "$1.84 of $5.00 · on track to finish November at $4.10", or that it would
 * reach the cap first (SpendMath.headline).
 */
export function spendHeadline(
  spent: number,
  cap: number,
  projected: number,
  now: Date,
  timeZone?: string,
): { text: string; overCap: boolean } {
  const month = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone }).format(now);
  const start = `${money(spent)} of ${money(cap)}`;
  if (cap > 0 && spent >= cap) {
    return { text: `${start} · the cap is reached`, overCap: true };
  }
  if (cap > 0 && projected > cap) {
    return { text: `${start} · on pace to reach the cap before ${month} ends`, overCap: true };
  }
  return { text: `${start} · on track to finish ${month} at ${money(projected)}`, overCap: false };
}

// The Overview's spend strip and the Spend page's chart, caps and calls
// (spend.spec.ts).

/** What a day's spend went on (`UsageDay.purposes`). */
interface PurposeLike {
  purpose: string;
  label: string;
  spentUsd: number;
}

/** A day of `usage.byDay`, the parts these read. */
export interface SpendDayLike {
  /** YYYY-MM-DD, in the zone asked for. */
  date: string;
  calls: number;
  spentUsd: number;
  purposes?: readonly PurposeLike[];
}

const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** "Nov 1" for 2026-11-01. */
export const dayName = (date: string): string =>
  dayFormat.format(new Date(`${date.slice(0, 10)}T12:00:00Z`));

/** The Overview's spend line: "$1.42 of the $5 monthly cap", or "$1.42 this month, no cap". */
export const monthCapLine = (spent: number, cap: number): string =>
  cap > 0
    ? `${money(spent)} of the ${capMoney(cap)} monthly cap`
    : `${money(spent)} this month, no cap`;

/** Who pays: the provider, named as the server names it, bills its calls; made-up flights are free. */
export const billingNote = (usage: { flightData: FlightDataLike; keyProvider?: string }): string =>
  usage.flightData.madeUp
    ? `Flights are made up (and free) until you add ${keyName(usage.keyProvider)}`
    : `${usage.flightData.name} bills you directly`;

/** A call's status as a tag, or none when it went through. */
export function callStatus(status: CallStatus): { text: string; tone: Tone } | undefined {
  if (status === 'OK') {
    return undefined;
  }
  return status === 'PENDING'
    ? { text: 'PENDING', tone: 'late' }
    : { text: status, tone: 'broken' };
}

/** "November" for usage's month, 2026-11. */
export const monthName = (month: string): string =>
  new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(
    new Date(`${month.slice(0, 7)}-15T12:00:00Z`),
  );

/** The days of the month so far: those in the last day's (today's) month. */
export function monthSoFar<T extends { date: string }>(days: readonly T[]): T[] {
  const month = days.at(-1)?.date.slice(0, 7);
  return days.filter((day) => day.date.slice(0, 7) === month);
}

/** The days as DayStrip's bars, each with its words, the last one today. */
export function spendStrip(days: readonly SpendDayLike[]): DayStripDay[] {
  return days.map((day, index) => ({
    value: day.spentUsd,
    label: `${dayName(day.date)}: ${day.spentUsd > 0 ? price(day.spentUsd) : 'nothing spent'}`,
    today: index === days.length - 1,
  }));
}

/** The strip's axis: the first day, the middle one, and today with its spend ("TODAY $0.04"). */
export function stripAxis(days: readonly SpendDayLike[]): string[] {
  const last = days.at(-1);
  if (last === undefined) {
    return [];
  }
  const today = `TODAY ${money(last.spentUsd)}`;
  const name = (index: number) => dayName(days[index]?.date ?? '').toUpperCase();
  if (days.length === 1) {
    return [today];
  }
  if (days.length === 2) {
    return [name(0), today];
  }
  return [name(0), name(Math.floor((days.length - 1) / 2)), today];
}

/** One series of the spend chart: a purpose, or the rest of them. */
export interface SpendSeries {
  key: string;
  label: string;
}

/** How many purposes get a series of their own; the rest are Other. */
const SERIES = 3;

/** The chart's series: the days' biggest purposes, most spent first, the rest as one Other. */
export function spendSeries(days: readonly SpendDayLike[]): SpendSeries[] {
  const totals = new Map<string, { label: string; spent: number }>();
  for (const purpose of days.flatMap((day) => day.purposes ?? [])) {
    const total = totals.get(purpose.purpose) ?? { label: purpose.label, spent: 0 };
    totals.set(purpose.purpose, { ...total, spent: total.spent + purpose.spentUsd });
  }
  const ranked = [...totals]
    .filter(([, total]) => total.spent > 0)
    .toSorted(([a, x], [b, y]) => y.spent - x.spent || a.localeCompare(b))
    .map(([key, total]) => ({ key, label: total.label }));
  return ranked.length > SERIES
    ? [...ranked.slice(0, SERIES), { key: 'other', label: 'Other' }]
    : ranked;
}

/** A day of the spend chart: its name, its spend by series, its total. */
export interface StackedDay {
  date: string;
  name: string;
  total: number;
  today: boolean;
  spent: Record<string, number>;
}

/** The days by series, for a stacked bar each (a purpose without a series counts as Other). */
export function stackedDays(
  days: readonly SpendDayLike[],
  series: readonly SpendSeries[],
): StackedDay[] {
  const keys = new Set(series.map((each) => each.key));
  return days.map((day, index) => {
    const spent: Record<string, number> = Object.fromEntries(series.map(({ key }) => [key, 0]));
    for (const purpose of day.purposes ?? []) {
      const key = keys.has(purpose.purpose) ? purpose.purpose : 'other';
      spent[key] = (spent[key] ?? 0) + purpose.spentUsd;
    }
    return {
      date: day.date,
      name: dayName(day.date),
      total: day.spentUsd,
      today: index === days.length - 1,
      spent,
    };
  });
}

/** The caps' parts of `usage`. */
export interface UsageCapsLike {
  spentUsd: number;
  hourSpentUsd: number;
  daySpentUsd: number;
  caps: { monthlyCapUsd: number; dailyCapUsd: number; hourlyCapUsd: number };
  monthResetsAt: string;
  hourFreesAt?: string | null;
  dayFreesAt?: string | null;
}

/** A cap's use: what it's called, spent against it, in words, and when it frees up. */
export interface CapUse {
  label: string;
  used: number;
  cap: number;
  text: string;
  note: string;
}

const sameDay = (a: Date, b: Date, timeZone?: string) => {
  const day = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone });
  return day.format(a) === day.format(b);
};

/** "3:10 PM" today, "Sun 3:10 PM" another day. */
function when(at: Date, now: Date, timeZone?: string): string {
  if (sameDay(at, now, timeZone)) {
    return clockTime(at, timeZone);
  }
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(at);
  return `${weekday} ${clockTime(at, timeZone)}`;
}

function rollingNote(
  cap: number,
  freesAt: string | null | undefined,
  now: Date,
  timeZone?: string,
): string {
  if (cap <= 0) {
    return 'No cap';
  }
  if (freesAt === null || freesAt === undefined) {
    return 'Nothing spent in it';
  }
  return `Frees up from ${when(new Date(freesAt), now, timeZone)}`;
}

/** An amount spent: "$0.005", "$0.12", and nothing as "$0.00". */
export const spent = (value: number): string => (value > 0 ? price(value) : money(0));

/** "$0.02 of $0.10", or "$0.02, no cap". */
const capText = (used: number, cap: number) =>
  cap > 0 ? `${spent(used)} of ${capMoney(cap)}` : `${spent(used)}, no cap`;

/**
 * The three caps (the backend's: any 60 minutes, any 24 hours, the UTC
 * month), each with what's spent against it and when it frees up.
 */
export function capUses(usage: UsageCapsLike, now: Date, timeZone?: string): CapUse[] {
  return [
    {
      label: 'Last hour',
      used: usage.hourSpentUsd,
      cap: usage.caps.hourlyCapUsd,
      text: capText(usage.hourSpentUsd, usage.caps.hourlyCapUsd),
      note: rollingNote(usage.caps.hourlyCapUsd, usage.hourFreesAt, now, timeZone),
    },
    {
      label: 'Last 24 hours',
      used: usage.daySpentUsd,
      cap: usage.caps.dailyCapUsd,
      text: capText(usage.daySpentUsd, usage.caps.dailyCapUsd),
      note: rollingNote(usage.caps.dailyCapUsd, usage.dayFreesAt, now, timeZone),
    },
    {
      label: 'This month',
      used: usage.spentUsd,
      cap: usage.caps.monthlyCapUsd,
      text: capText(usage.spentUsd, usage.caps.monthlyCapUsd),
      note: `Starts over ${dayName(usage.monthResetsAt)}`,
    },
  ];
}

/** A provider call's time: "9:58 AM" today, "Nov 27, 9:40 PM" before. */
export function callTime(at: string, now: Date, timeZone?: string): string {
  const date = new Date(at);
  if (sameDay(date, now, timeZone)) {
    return clockTime(date, timeZone);
  }
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone });
  return `${day.format(date)}, ${clockTime(date, timeZone)}`;
}

/** What a call was for in words: the month's label for its purpose ("Tracking saved flights"), else the purpose. */
export function purposeLabel(
  purpose: string,
  known: readonly { purpose: string; label: string }[],
) {
  const label = known.find((each) => each.purpose === purpose)?.label;
  return label ?? `${purpose.charAt(0).toUpperCase()}${purpose.slice(1)}`;
}
