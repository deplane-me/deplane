// Instants, minutes and local dates, with only Intl: the mock has no
// dependencies, so the backend's time.ts isn't borrowed.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const minutes = (count: number): number => count * MINUTE;

/** An instant as AeroAPI writes one: UTC, whole seconds, `Z`. */
export const iso = (at: Date): string => `${at.toISOString().slice(0, 19)}Z`;

export const isoOrNull = (at: Date | null): string | null => (at === null ? null : iso(at));

/** A calendar date plus some days (YYYY-MM-DD). */
export function addDays(localDate: string, count: number): string {
  const at = new Date(`${localDate}T00:00:00Z`);
  return new Date(at.getTime() + count * DAY).toISOString().slice(0, 10);
}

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

/** How far a zone is ahead of UTC at an instant, in ms. */
function offsetAt(at: Date, timeZone: string): number {
  const p = parts(at, timeZone);
  const local = Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day, p.hour, p.minute, p.second);
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

/** A wall-clock time on a local date in a zone, as an instant. */
export function zonedToUtc(localDate: string, time: string, timeZone: string): Date {
  const guess = new Date(`${localDate}T${time}:00Z`);
  const first = guess.getTime() - offsetAt(guess, timeZone);
  // Again from the first answer, for a time near a DST change.
  return new Date(guess.getTime() - offsetAt(new Date(first), timeZone));
}

const pad = (value: number | undefined) => String(value ?? 0).padStart(2, '0');

/** The local date (YYYY-MM-DD) an instant falls on in a zone. */
export function localDateOf(at: Date, timeZone: string): string {
  const p = parts(at, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** The day of the week of a local date, 0 = Sunday. */
export const weekdayOf = (localDate: string): number =>
  new Date(`${localDate}T00:00:00Z`).getUTCDay();

/** Parses an instant, or returns null for anything that isn't one. */
export function parseInstant(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  // A date alone is midnight UTC, as AeroAPI reads one.
  const text = /^\d{4}-\d{2}-\d{2}$/u.test(value) ? `${value}T00:00:00Z` : value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/u.test(text)) {
    return null;
  }
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? null : at;
}
