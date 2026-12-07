// Times: every instant is UTC (a Date); a local date or clock time is only
// ever worked out in a named IANA zone, the airport's.

const MINUTE = 60_000;
export const minutes = (count: number): number => count * MINUTE;
export const hours = (count: number): number => count * 60 * MINUTE;
export const days = (count: number): number => count * 24 * 60 * MINUTE;

const parts = (at: Date, timeZone: string): Record<string, number> => {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return Object.fromEntries(
    format
      .formatToParts(at)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
};

/** How far ahead of UTC the zone's clocks are at that instant, in ms. */
function offsetAt(at: Date, timeZone: string): number {
  const p = parts(at, timeZone);
  const local = Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day, p.hour, p.minute, p.second);
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant a local date and clock time ("2026-11-27", "22:55") is, in a zone. */
export function zonedToUtc(localDate: string, clock: string, timeZone: string): Date {
  const [year = 0, month = 1, day = 1] = localDate.split('-').map(Number);
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  const first = offsetAt(new Date(asUtc), timeZone);
  const second = offsetAt(new Date(asUtc - first), timeZone);
  return new Date(asUtc - second);
}

const pad = (value: number | undefined, width = 2) => String(value ?? 0).padStart(width, '0');

/** Whether a string is an IANA zone this runtime knows ("America/Los_Angeles"). */
export function isTimeZone(value: string | null | undefined): value is string {
  if (value === null || value === undefined || value === '') {
    return false;
  }
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone !== '';
  } catch {
    return false;
  }
}

/** The local date (YYYY-MM-DD) at an instant, in a zone. */
export function localDateOf(at: Date, timeZone: string): string {
  const p = parts(at, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** "5:20 PM", in the zone. */
export function clockOf(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  })
    .format(at)
    .replaceAll(' ', ' ');
}

/** A YYYY-MM-DD date plus whole days. */
export function addDays(localDate: string, count: number): string {
  const date = new Date(`${localDate}T00:00:00Z`);
  return new Date(date.getTime() + days(count)).toISOString().slice(0, 10);
}

/** Days from one YYYY-MM-DD date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / days(1),
  );
}

/**
 * The UTC instants that can be on a local date somewhere: from 14 hours
 * before its UTC midnight (UTC+14) to 12 hours after the next (UTC−12).
 * What to ask a provider, which queries by UTC, for a local date.
 */
export function utcWindowOf(localDate: string): { start: Date; end: Date } {
  const midnight = new Date(`${localDate}T00:00:00Z`).getTime();
  return { start: new Date(midnight - hours(14)), end: new Date(midnight + days(1) + hours(12)) };
}

/**
 * Whether a local date can be anywhere within [now − back, now + ahead]: its
 * UTC window (utcWindowOf) overlaps that span. By instants, not by comparing
 * the date with today's UTC date, which is a day out at either end of the
 * zones.
 */
export function windowOverlaps(localDate: string, now: Date, back: number, ahead: number): boolean {
  const { start, end } = utcWindowOf(localDate);
  return end.getTime() > now.getTime() - back && start.getTime() < now.getTime() + ahead;
}

const LOCAL_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u;

/** Whether a string is a real YYYY-MM-DD date (not 2026-02-30). */
export function isLocalDate(value: string): boolean {
  return LOCAL_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

/** An ISO instant without milliseconds: 2026-11-28T03:10:00Z. */
export function isoSeconds(at: Date): string {
  return `${at.toISOString().slice(0, 19)}Z`;
}
