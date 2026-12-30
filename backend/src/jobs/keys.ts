import type { DataSource } from '../data-source.js';

// The jobs' names, queue and keys (jobs.ts), for jobs.ts and for the gate's
// cross-source reconcile (src/sourced/across/jobs.ts), which writes the same
// jobs for every data source's rows at once.

/** One poll of one saved leg (payload: PollJob), keyed by the leg: re-planning replaces it. */
export const POLL_TASK = 'poll-leg';
/** One outbox row to APNs (payload: PushJob), keyed by the row. */
export const PUSH_TASK = 'send-push';
/** Every minute: the start window (Live Activities due to start). */
export const START_TASK = 'start-window';
/** Every minute: the check-in reminders due (push/checkin.service.ts). */
export const CHECKIN_TASK = 'checkin-reminders';
/** Every minute: the "leave now" alerts due (push/leave.service.ts). */
export const LEAVE_TASK = 'leave-alerts';
/** Every minute: Live Activities on flights in the air redrawn when nothing's gone for 10 minutes. */
export const REDRAW_TASK = 'redraw-activities';
/** Every minute: jobs gone missing or stuck, and the sweeps (cache, outbox, audit trail). */
export const TIDY_TASK = 'tidy';
/** Every hour, on a Preview Server only: the sandboxes unused too long deleted (preview/cleanup.service.ts). */
export const SANDBOX_SWEEP_TASK = 'sweep-sandboxes';
/**
 * Every day, and once when a worker starts: FlightAware's raw data past
 * FLIGHTAWARE_RETENTION_DAYS cleared (retention/). Keyed, so pods starting
 * together queue one.
 */
export const RETENTION_TASK = 'flightaware-retention';

/**
 * A saved leg's one look for the terminals its number usually uses
 * (payload: PollJob; flights/usual-terminal.service.ts), keyed by the leg, in
 * the polls queue so it never races a poll for the provider's rate limit.
 */
export const USUAL_TASK = 'usual-terminal';
/** The look is tried this often, further apart each time; then never again for that leg. */
export const USUAL_MAX_ATTEMPTS = 3;

/** One airport's layout fetched from OpenStreetMap (payload: { icao }), keyed by the airport (airport-layouts/). */
export const LAYOUT_TASK = 'refresh-airport-layout';
/** Every day, and once when a worker starts: a LAYOUT_TASK for each airport whose layout is due: missing, or 30 days old (layout-queue.service.ts). */
export const LAYOUT_CHECK_TASK = 'check-airport-layouts';
/** A layout fetch that fails is tried this often, further apart each time, before the day's check queues it again. */
export const LAYOUT_MAX_ATTEMPTS = 10;
/**
 * The layout fetches run one at a time, whichever pod's worker runs them:
 * Overpass is a shared service run by volunteers.
 */
export const LAYOUT_QUEUE = 'airport-layouts';

/**
 * The polls run one at a time, whichever pod's worker runs them, as the
 * single poller did: the provider's per-minute limit and the inbound plane's
 * fetch never race another poll. Pushes aren't queued behind them.
 */
export const POLL_QUEUE = 'polls';

/** A send that throws (not an APNs answer: the database, say) is tried this often before Graphile gives up on it. */
export const PUSH_MAX_ATTEMPTS = 5;

export const pollKey = (dataSource: DataSource, legId: string): string =>
  `poll:${dataSource}:${legId}`;
export const pushKey = (id: number): string => `push:${String(id)}`;
export const layoutKey = (icao: string): string => `layout:${icao}`;
export const usualKey = (dataSource: DataSource, legId: string): string =>
  `usual:${dataSource}:${legId}`;
