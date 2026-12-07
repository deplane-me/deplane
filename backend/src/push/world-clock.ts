import { z } from 'zod';

import type { Warp } from '../clock.js';

// A Live Activity's flight in a data source on its own time (Clock's Warp:
// the mock's time-lapse). Its "world time" is that data source's time, as
// against the real time. The content state's flight times are in world
// time; the aps fields iOS acts on (timestamp, stale-date, dismissal-date)
// are real ones, world-time instants put on the real clock by a ToReal
// (Clock.realAt for the data source). For Live and Preview the two are the
// same. The content state also carries the world clock, so the widget can
// count in world time (activity.ts). The payload's names (`clock.world`)
// are the app's and stay.

/**
 * A world clock, for a widget whose flight is on its own time: at `real`
 * (whole seconds since 1970, by the real clock) world time was `world`
 * (whole seconds), and it runs `speed` times as fast (0: paused). Its time at
 * a real instant t is world + (t - real) × speed. Absent for Live and
 * Preview, which are on the real clock.
 */
export const WorldClockSchema = z.object({
  real: z.number().int(),
  world: z.number().int(),
  speed: z.number(),
});
type WorldClock = z.infer<typeof WorldClockSchema>;

/** A data source's warp (Clock.warpOf) as the widget reads it: whole seconds. */
export const worldClockOf = (warp: Warp): WorldClock => ({
  real: Math.floor(warp.anchorReal / 1000),
  world: Math.floor(warp.anchorWorld / 1000),
  speed: warp.speed,
});

/** World-time instants on the real clock (Clock.realAt for the data source): for the aps fields iOS acts on. */
export type ToReal = (at: Date) => Date;

/** On the real clock already: Live's and Preview's. */
export const asIs: ToReal = (at) => at;
