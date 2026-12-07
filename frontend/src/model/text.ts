// The board's words for durations, money and times, ported from the Mac app
// (platforms/macos/App/Models/MenuText.swift, App/Design/Tone.swift's
// BoardText, DashboardText.swift's ActivityText) with the same tests
// (text.spec.ts, after MenuTextTests.swift, DesignTests.swift and
// DashboardTests.swift). The page's views read these; none of them reads the
// network.

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;

/** Whole seconds from `from` to `to`, never below 0. */
const secondsBetween = (from: Date, to: Date): number =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / 1000));

/** How long since `since`: "45 s", "12 min", "3 h 5 min", "2 d 4 h" (MenuText.uptime). */
export function duration(since: Date, now: Date): string {
  const seconds = secondsBetween(since, now);
  const minutes = Math.floor(seconds / MINUTE);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) {
    return hours % 24 === 0 ? `${days} d` : `${days} d ${hours % 24} h`;
  }
  if (hours > 0) {
    return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
  }
  if (minutes > 0) {
    return `${minutes} min`;
  }
  return `${seconds} s`;
}

/** "just now" under 5 s, "40 s ago", "2 min ago", "3 h ago", "1 day ago", "2 days ago" (Overview.ago). */
export function ago(date: Date, now: Date): string {
  const seconds = secondsBetween(date, now);
  if (seconds < 5) {
    return 'just now';
  }
  if (seconds < MINUTE) {
    return `${seconds} s ago`;
  }
  if (seconds < HOUR) {
    return `${Math.floor(seconds / MINUTE)} min ago`;
  }
  if (seconds < DAY) {
    return `${Math.floor(seconds / HOUR)} h ago`;
  }
  const days = Math.floor(seconds / DAY);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

const dollars = (places: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
const cents = dollars(2);
const tenthsOfCents = dollars(3);

/** Dollars and cents: "$1.42", "$5.00" (MenuText.money). */
export const money = (value: number): string => cents.format(value);

/** A call's price, with as many places as it has: "$0.005", "$0.12" (ActivityText.money). */
export const price = (value: number): string =>
  (value < 0.01 ? tenthsOfCents : cents).format(value);

/** A cap in the sidebar: "$5" when whole, else "$2.50". */
export const capMoney = (value: number): string =>
  Math.round(value) === value ? `$${value}` : money(value);

/** "0.1 s", "2 s" (ActivityText.seconds). */
export const seconds = (value: number): string =>
  value < 10 ? `${value.toFixed(1)} s` : `${Math.round(value)} s`;

/** "100%", "99.4%" (rounded down, so 100% is only ever all of it), "—" with no data (Overview.percent). */
export function percent(fraction: number | null | undefined): string {
  if (fraction === null || fraction === undefined) {
    return '—';
  }
  if (fraction >= 1) {
    return '100%';
  }
  return `${(Math.floor(fraction * 1000) / 10).toFixed(1)}%`;
}

/** The hour and minute of `date` in `timeZone` (the browser's when not given). */
function clockParts(date: Date, timeZone?: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((each) => each.type === type)?.value ?? 0);
  return { hour: part('hour') % 24, minute: part('minute') };
}

/** "7:51": 12-hour, no AM/PM, for the board's lines, which are today's (BoardText.time). */
export function boardTime(date: Date, timeZone?: string): string {
  const { hour, minute } = clockParts(date, timeZone);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')}`;
}

/** "7:51 AM", "9 PM" (on the hour): 12-hour with AM/PM, for a time in a sentence. */
export function clockTime(date: Date, timeZone?: string): string {
  const { hour, minute } = clockParts(date, timeZone);
  const half = hour < 12 ? 'AM' : 'PM';
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0
    ? `${twelve} ${half}`
    : `${twelve}:${String(minute).padStart(2, '0')} ${half}`;
}

/** A status tag's text: small caps, so "monthly_cap" and "Monthly cap" are both "MONTHLY CAP" (BoardText.tag). */
export const tag = (text: string): string =>
  text.replaceAll('_', ' ').split(/\s+/u).filter(Boolean).join(' ').toUpperCase();

/** A value or the board's dash: "—" for nothing or blank (BoardText.value). */
export const valueOrDash = (text: string | null | undefined): string =>
  text === null || text === undefined || text.trim() === '' ? '—' : text;
