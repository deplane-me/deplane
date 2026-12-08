import { z } from 'zod';

import { AIRPORT_CONDITIONS_ENABLED } from './airport-conditions.js';

// When a saved flight is polled, and what else a poll fetches, as one table:
// the only place the intervals live, so they can be tuned from what the
// audit trail shows without touching the code that reads them (polling.ts
// interprets it, poll-life.ts costs it). Every duration is in minutes.
//
// Reads never call the provider (docs/server.md, "What it costs"): what a page shows
// is only ever what these polls stored.
//
// POLL_SCHEDULE_JSON (env.ts) can override any part of it without a code
// change: a partial object, merged over this one (objects key by key, arrays
// whole), then checked like it. Change `version` with it, so the audit
// trail's poll.planned events say which table planned them.

const Minutes = z.number().positive();
const AirportSchema = z.enum(['origin', 'destination']);
export type Airport = z.infer<typeof AirportSchema>;

/**
 * A stretch of time before a mark (departure, or landing): from `from`
 * minutes before it until `until`. Polled every `every` minutes, or, without
 * it, once at its start only. Its first poll also fetches the conditions at
 * `conditions`' airports.
 */
const BandSchema = z.object({
  name: z.string().min(1),
  from: z.number().nonnegative(),
  until: z.number().nonnegative(),
  every: Minutes.optional(),
  conditions: z.array(AirportSchema).default([]),
});
export type Band = z.infer<typeof BandSchema>;

/** Past a mark with nothing happening: from `after` minutes past it, every `every`. */
const OverdueSchema = z.object({
  name: z.string().min(1),
  after: z.number().nonnegative(),
  every: Minutes,
});
export type Overdue = z.infer<typeof OverdueSchema>;

/** Bands in order, each starting where the one before ends, down to the mark. */
function contiguous(bands: Band[], context: z.RefinementCtx, path: string) {
  bands.forEach((band, index) => {
    if (band.from <= band.until) {
      context.addIssue({
        code: 'custom',
        path: [path, index],
        message: 'from must be after until',
      });
    }
    const next = bands[index + 1];
    if (next !== undefined && next.from !== band.until) {
      context.addIssue({
        code: 'custom',
        path: [path, index + 1],
        message: `starts at ${String(next.from)}, but the band before ends at ${String(band.until)}`,
      });
    }
  });
  if (bands.at(-1)?.until !== 0) {
    context.addIssue({ code: 'custom', path: [path], message: 'the last band must end at 0' });
  }
}

/** Overdue steps from 0, later each, all before the stop. */
function ascending(steps: Overdue[], stopAfter: number, context: z.RefinementCtx, path: string) {
  if (steps[0]?.after !== 0) {
    context.addIssue({ code: 'custom', path: [path, 0], message: 'the first step starts at 0' });
  }
  steps.forEach((step, index) => {
    const before = steps[index - 1];
    if (before !== undefined && step.after <= before.after) {
      context.addIssue({ code: 'custom', path: [path, index], message: 'steps must go later' });
    }
    if (step.after >= stopAfter) {
      context.addIssue({ code: 'custom', path: [path, index], message: 'starts after the stop' });
    }
  });
}

const Departure = z
  .object({
    /** Far out, only the timetable is asked about, this long before departure. */
    timetableBefore: z.array(Minutes),
    /** Live data (/flights) exists from about this long before departure. */
    liveFrom: Minutes,
    /** No departure time known at all: this often. */
    noTimes: Minutes,
    /** From the first live look down to departure. */
    bands: z.array(BandSchema).min(1),
    /** Due out and not gone. */
    overdue: z.array(OverdueSchema).min(1),
    /** Never gone this long after it was due: stop. */
    stopAfter: Minutes,
  })
  .superRefine((value, context) => {
    contiguous(value.bands, context, 'bands');
    ascending(value.overdue, value.stopAfter, context, 'overdue');
    const first = value.bands[0]?.from ?? 0;
    if (first > value.liveFrom) {
      context.addIssue({
        code: 'custom',
        path: ['bands', 0],
        message: 'the first live look must be inside liveFrom',
      });
    }
    value.timetableBefore.forEach((before, index) => {
      const later = value.timetableBefore[index + 1];
      if (before <= first || (later !== undefined && later >= before)) {
        context.addIssue({
          code: 'custom',
          path: ['timetableBefore', index],
          message: 'timetable checks go nearer each time, all before the first live look',
        });
      }
    });
  });

const EnRoute = z
  .object({
    /** On a flight this long in the air or more, one look at `at` of the way, for the landing estimate. */
    midFlight: z.object({ minFlight: Minutes, at: z.number().gt(0).lt(1) }),
    /** Down to the landing estimate. */
    bands: z.array(BandSchema).min(1),
    /** Past the landing estimate with no landing. */
    overdue: z.array(OverdueSchema).min(1),
    stopAfter: Minutes,
    /** No landing estimate at all: the safety net. */
    noEstimate: Minutes,
  })
  .superRefine((value, context) => {
    contiguous(value.bands, context, 'bands');
    ascending(value.overdue, value.stopAfter, context, 'overdue');
  });

const PollScheduleSchema = z
  .object({
    version: z.string().min(1),
    departure: Departure,
    /** Left the gate, not yet in the air. */
    taxiOut: Minutes,
    enRoute: EnRoute,
    /** Landed, not yet at the gate. */
    taxiIn: Minutes,
    /**
     * Down this long with still no gate-arrival time: stop, it's over (some
     * flights never get one; phase.ts, isDownWithoutGate). At least `taxiIn`.
     */
    taxiInStopAfter: Minutes,
    /**
     * At the gate: one last look this long after, for the belt (at most
     * `within` from when it's planned); none once it's been at the gate
     * `until` (saved after it got in, say): the bags are out by then.
     */
    belt: z.object({ after: Minutes, within: Minutes, until: Minutes }),
    diverted: Minutes,
    conditions: z.object({
      /** Whether polls fetch them at all: off as shipped (airport-conditions.ts). */
      enabled: z.boolean(),
      /** An airport fetched this recently (for another saved flight) isn't fetched again. */
      reuseWithin: Minutes,
      /** Older than this, stored conditions aren't "now": airportConditions leaves them out. */
      maxAge: Minutes,
      /** A delay notice is news this long. */
      noticesFor: Minutes,
    }),
    /** An identical search within this long is answered from what the first stored. */
    searchCacheFor: Minutes,
  })
  .superRefine((value, context) => {
    if (value.taxiInStopAfter < value.taxiIn) {
      context.addIssue({
        code: 'custom',
        path: ['taxiInStopAfter'],
        message: 'must be at least taxiIn',
      });
    }
  });

export type PollSchedule = z.infer<typeof PollScheduleSchema>;

const H = 60;

const SHIPPED = {
  version: '2026-12-07.1',
  departure: {
    timetableBefore: [30 * 24 * H, 7 * 24 * H],
    liveFrom: 48 * H,
    noTimes: 12 * H,
    bands: [
      { name: 'first-live-look', from: 47 * H, until: 6 * H },
      // Hourly from 6 hours out: an early notice of a delay is what the app is for.
      {
        name: 'hours-before',
        from: 6 * H,
        until: 2 * H,
        every: 60,
        conditions: ['origin', 'destination'],
      },
      { name: 'two-hours-before', from: 2 * H, until: 1 * H, every: 30, conditions: ['origin'] },
      { name: 'last-hour', from: 1 * H, until: 0, every: 10, conditions: ['origin'] },
    ],
    overdue: [
      { name: 'due-out', after: 0, every: 10 },
      { name: 'due-out-2h', after: 2 * H, every: 30 },
      { name: 'due-out-12h', after: 12 * H, every: 60 },
    ],
    stopAfter: 24 * H,
  },
  taxiOut: 5,
  enRoute: {
    midFlight: { minFlight: 3 * H, at: 0.5 },
    bands: [
      { name: 'approach', from: 45, until: 20, every: 10, conditions: ['destination'] },
      { name: 'landing', from: 20, until: 0, every: 5 },
    ],
    overdue: [
      { name: 'due-in', after: 0, every: 10 },
      { name: 'due-in-2h', after: 2 * H, every: 30 },
    ],
    stopAfter: 24 * H,
    noEstimate: 1 * H,
  },
  taxiIn: 5,
  // FlightAware has no gate feed for some flights: wheels on, and never a gate time.
  taxiInStopAfter: 1 * H,
  belt: { after: 15, within: 1 * H, until: 2 * H },
  diverted: 10,
  conditions: {
    enabled: AIRPORT_CONDITIONS_ENABLED,
    reuseWithin: 30,
    maxAge: 3 * H,
    noticesFor: 2 * H,
  },
  searchCacheFor: 6 * H,
} satisfies z.input<typeof PollScheduleSchema>;

/** The table as shipped, checked when this module loads: a bad one stops the app starting. */
export const SHIPPED_SCHEDULE: PollSchedule = PollScheduleSchema.parse(SHIPPED);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `over` merged onto `base`: objects key by key, anything else (arrays too) replaced. */
export function deepMerge(base: unknown, over: unknown): unknown {
  if (!isObject(base) || !isObject(over)) {
    return over === undefined ? base : over;
  }
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    merged[key] = deepMerge(base[key], value);
  }
  return merged;
}

/**
 * The table to run on: the shipped one, with POLL_SCHEDULE_JSON's partial
 * object merged over it. Throws, saying what's wrong, on JSON that doesn't
 * parse or a table that doesn't check.
 */
export function scheduleFrom(json: string | undefined): PollSchedule {
  if (json === undefined || json.trim() === '') {
    return SHIPPED_SCHEDULE;
  }
  let over: unknown;
  try {
    over = JSON.parse(json);
  } catch (error) {
    throw new Error(`POLL_SCHEDULE_JSON isn’t JSON: ${String(error)}`, { cause: error });
  }
  const parsed = PollScheduleSchema.safeParse(deepMerge(SHIPPED, over));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`POLL_SCHEDULE_JSON makes a bad schedule (${issues})`);
  }
  return parsed.data;
}

/** The running app's table (poll-schedule.module.ts provides it). */
export const POLL_SCHEDULE = Symbol('POLL_SCHEDULE');
