import type { DataSource } from '../data-source.js';
import { timesToShow } from '../flights/phase.js';
import type { PollSchedule } from '../flights/poll-schedule.js';
import { type ActivityRow, openActivities, type Tx, usersOfDevices, watchersOf } from './outbox.js';
import { type PushView, viewOf } from './view.js';

// The planner's (planner.service.ts) view of a leg's Live Activities, each as
// its device's user sees the flight; and the view itself, for the planner's
// one import of both. What the redrawer (redraw.service.ts) works out from a
// view, too.
export { contentStateOf } from './activity.js';
export { realMoments } from './stale.js';
export { type PushView, viewOf } from './view.js';

/** The view with its times as they're to be shown at `now` (phase.ts, timesToShow), for the content state. */
export const shownAt = (view: PushView, now: Date, schedule: PollSchedule): PushView => ({
  ...view,
  times: timesToShow(view.phase, view.times, now, schedule),
});

/** A Live Activity's flight as its device's user sees it. */
interface Theirs {
  view: PushView | undefined;
  /** Whether the device's user has the flight, saved or followed: if not, the activity ends. */
  saved: boolean;
}

/**
 * A leg's open activities (one device's, with `deviceId`), each with the
 * flight as its device's user sees it (docs/DESIGN.md, "Users"): whether
 * they have it (saved, or followed: a friend's), and its view with their
 * own onward flights.
 */
export async function activitiesOf(
  tx: Tx,
  dataSource: DataSource,
  legId: string,
  deviceId?: string,
): Promise<[ActivityRow, Theirs][]> {
  const activities = await openActivities(tx, dataSource, legId, deviceId);
  const users = await usersOfDevices(
    tx,
    dataSource,
    activities.map((activity) => activity.deviceId),
  );
  const watchers = new Set((await watchersOf(tx, dataSource, [legId])).map((row) => row.userId));
  const views = new Map<string, PushView | undefined>();
  const result: [ActivityRow, Theirs][] = [];
  for (const activity of activities) {
    const userId = users.get(activity.deviceId) ?? '';
    if (!views.has(userId)) {
      views.set(userId, await viewOf(tx, dataSource, legId, userId));
    }
    result.push([activity, { view: views.get(userId), saved: watchers.has(userId) }]);
  }
  return result;
}
