import { and, eq, inArray, max } from 'drizzle-orm';

import type { DataSource } from '../data-source.js';
import { type Executor, pushOutbox, sourced } from '../sourced/gate.js';
import { minutes } from '../time.js';
import type { PushView } from './view.js';

// A Live Activity while its flight is on its way, as plain functions
// (in-the-air.spec.ts). The widget works its progress bar out from the clock
// only when iOS draws the activity: a push, or going stale. In cruise the
// polls can be hours apart, so an activity is redrawn (redraw.service.ts)
// every 10 minutes nothing else goes to it, and each push to it goes stale
// 15 minutes on at the most, so a redraw lost still gets it drawn once.

/** The phases a flight on its way is in: off the gate or in the air, not down yet. */
export const UNDERWAY = ['departed', 'en_route'] as const;

export const underway = (phase: string) => UNDERWAY.some((each) => each === phase);

type Flight = Pick<PushView, 'phase' | 'times'>;

/** Off the gate or in the air, and not down. */
export const onItsWay = (view: Flight): boolean =>
  underway(view.phase) && view.times.actualOn === null;

const REDRAW_EVERY_MS = minutes(10);
const STALE_AFTER_MS = minutes(15);

/**
 * Whether an open activity is due a redraw: its flight on its way, and
 * nothing queued to it (a start, update or redraw) for 10 minutes; or not
 * gone yet, and its card has changed by itself since (`moments`:
 * card-moments.ts). All on the real clock (iOS draws by it); `lastQueued`
 * null for none.
 */
export function redrawDue(
  view: Flight,
  lastQueued: Date | null,
  now: Date,
  moments: readonly Date[] = [],
): boolean {
  if (view.phase === 'scheduled') {
    return moments.some((each) => each <= now && (lastQueued === null || each > lastQueued));
  }
  if (!onItsWay(view) || view.times.actualIn !== null) {
    return false;
  }
  return lastQueued === null || now.getTime() - lastQueued.getTime() >= REDRAW_EVERY_MS;
}

/** On its way, the latest a push sent at `now` (real) goes stale, in whole seconds; null on the ground. */
export const inTheAirStaleAt = (view: Flight, now: Date): number | null =>
  onItsWay(view) ? Math.floor((now.getTime() + STALE_AFTER_MS) / 1000) : null;

/**
 * When the last push to an activity was queued (its start, an update, a
 * redraw or its end, in the data source's time), whatever became of it; null
 * if none is kept (done rows go after a week).
 */
export async function lastQueuedTo(
  db: Executor,
  activity: { dataSource: DataSource; deviceId: string; legId: string },
): Promise<Date | null> {
  const [last] = await sourced(db, activity.dataSource)
    .select({ at: max(pushOutbox.createdAt) })
    .from(pushOutbox)
    .where(
      and(
        eq(pushOutbox.deviceId, activity.deviceId),
        eq(pushOutbox.legId, activity.legId),
        inArray(pushOutbox.kind, ['start', 'update', 'redraw', 'end']),
      ),
    );
  return last?.at ?? null;
}
