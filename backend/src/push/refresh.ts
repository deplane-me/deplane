import { minutes } from '../time.js';

// Silent refreshes, as plain functions (refresh.spec.ts): a background push
// that wakes the app to fetch myFlights again and keep its saved copy
// current (the app's offline copy), after an ingest records a change for a
// saved flight. One waits per device at most, and one goes per device every
// 10 minutes at most: iOS budgets background pushes, and one fetch catches
// every change since.

/** The least time between two refreshes to one device. */
export const REFRESH_EVERY_MS = minutes(10);

export interface RefreshPayload {
  aps: { 'content-available': 1 };
  kind: 'refresh';
  /** The flight whose change it's for; the app fetches all of myFlights. */
  flight: string;
}

/** The refresh for a flight's change. (`server` is added as it's sent, as on every push.) */
export const refreshPayload = (flightId: string): RefreshPayload => ({
  aps: { 'content-available': 1 },
  kind: 'refresh',
  flight: flightId,
});

/** When a refresh may go: now, or 10 minutes after the last one sent to the device. */
export function refreshDue(now: Date, lastSentAt: Date | null): Date {
  if (lastSentAt === null) {
    return now;
  }
  const next = lastSentAt.getTime() + REFRESH_EVERY_MS;
  return next > now.getTime() ? new Date(next) : now;
}
