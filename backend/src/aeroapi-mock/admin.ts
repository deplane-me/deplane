import { z } from 'zod';

import { airportOf } from './airports.js';
import { BadRequest } from './flights.js';
import { recordsAt, refusalOf, timelineOf } from './lifecycle.js';
import type { Announcement, AnnouncementKind, Flight } from './model.js';
import { iso, parseInstant } from './time.js';

// The admin API's bodies, parsed (each field as the mock reads it, the
// checks that make a wrong one a BadRequest), and what it shows of a flight.

const KINDS: readonly AnnouncementKind[] = [
  'delay',
  'cancel',
  'divert',
  'gate_origin',
  'gate_destination',
];

const COLORS = ['green', 'yellow', 'red'] as const;

/** A field read as text (String()), or null and undefined as they come. */
const text = z.coerce.string().nullish();
/** A field as it comes, or absent. */
const field = z.unknown().optional();

/** POST /flights/:id/events: what's announced, and when (default: now). */
const AnnouncementBodySchema = z.object({
  kind: text,
  at: z.coerce.string().optional(),
  minutes: field,
  gate: field,
  to: text,
});

/** POST /airports/:code/delays. */
const DelayBodySchema = z.object({
  color: text,
  category: field,
  delayMinutes: field,
  reasons: field,
  reason: text,
  from: text,
  until: text,
});

/** POST /faults. */
const FaultBodySchema = z.object({
  match: text,
  status: field,
  delayMs: field,
  count: field,
});

/** A body by its schema: one that isn't a JSON object has none of the fields. */
function parsed<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  return result.success ? result.data : schema.parse({});
}

/** An announcement the admin API asks for, or why it's too late for it now. */
export function announcementFrom(
  flight: Flight,
  announcements: Announcement[],
  body: unknown,
  now: number,
): Announcement | string {
  const input = parsed(AnnouncementBodySchema, body);
  const kind = KINDS.find((item) => item === input.kind);
  if (kind === undefined) {
    throw new BadRequest(`kind: one of ${KINDS.join(', ')}`);
  }
  const at = input.at === undefined ? now : parseInstant(input.at)?.getTime();
  if (at === undefined) {
    throw new BadRequest('at: an ISO instant (default: now)');
  }
  const announcement: Announcement = { at, kind, source: 'admin' };
  if (kind === 'delay') {
    const minutes = Number(input.minutes);
    if (!Number.isInteger(minutes) || minutes === 0) {
      throw new BadRequest('minutes: a whole number of minutes, not 0');
    }
    announcement.minutes = minutes;
  }
  if (kind === 'gate_origin' || kind === 'gate_destination') {
    if (typeof input.gate !== 'string' || input.gate === '') {
      throw new BadRequest('gate: the new gate');
    }
    announcement.gate = input.gate;
  }
  if (kind === 'divert') {
    const to = airportOf(input.to ?? '');
    if (to === undefined) {
      throw new BadRequest('to: an airport from the catalogue');
    }
    announcement.to = to.icao;
  }
  const refusal = refusalOf(flight, announcements, announcement);
  return refusal === null ? announcement : `Too late for that: ${refusal}`;
}

/** An instant, or null for none (or one that isn't). */
const instantOrNull = (value: string | null | undefined) => parseInstant(value)?.getTime() ?? null;

/** An airport's delays the admin API asks for. */
export function delayFrom(code: string, body: unknown) {
  const airport = airportOf(code);
  const input = parsed(DelayBodySchema, body);
  const color = COLORS.find((item) => item === (input.color ?? 'yellow'));
  if (airport === undefined) {
    throw new BadRequest(`No airport ${code} in the catalogue`);
  }
  if (color === undefined) {
    throw new BadRequest('color: green, yellow or red');
  }
  return {
    airport: airport.icao,
    color,
    category: typeof input.category === 'string' ? input.category : 'weather',
    delaySecs: Number(input.delayMinutes ?? 30) * 60,
    reasons: Array.isArray(input.reasons) ? input.reasons.map(String) : [input.reason ?? 'Delays'],
    starts: instantOrNull(input.from),
    ends: instantOrNull(input.until),
  };
}

/** A fault the admin API asks for: the next `count` calls whose path has `match` in it. */
export function faultFrom(body: unknown) {
  const input = parsed(FaultBodySchema, body);
  return {
    match: input.match ?? '/',
    status: Number(input.status ?? 500),
    delayMs: Number(input.delayMs ?? 0),
    count: Number(input.count ?? 1),
  };
}

/** A flight in a day's list: its route and when it leaves, with its status at `now`. */
export function dayEntry(flight: Flight, announcements: Announcement[], now: number) {
  const [record] = recordsAt(flight, announcements, now);
  return {
    faFlightId: flight.faFlightId,
    ident: flight.ident,
    route: `${flight.origin}-${flight.destination}`,
    scheduledOut: iso(new Date(flight.scheduledOut)),
    scenario: flight.scenario,
    source: flight.source,
    status: record?.status,
  };
}

const instant = (ms: number | null) => (ms === null ? null : iso(new Date(ms)));

/** A flight for the admin API: its plan, announcements and the answer at `now` (the service adds what was served). */
export function viewOf(flight: Flight, announcements: Announcement[], now: number) {
  const timeline = timelineOf(flight, announcements);
  return {
    now: iso(new Date(now)),
    flight: {
      ...flight,
      scheduledOut: instant(flight.scheduledOut),
      scheduledOff: instant(flight.scheduledOff),
      scheduledOn: instant(flight.scheduledOn),
      scheduledIn: instant(flight.scheduledIn),
    },
    timeline: {
      departure: instant(timeline.departure),
      out: instant(timeline.out),
      off: instant(timeline.off),
      on: instant(timeline.on),
      in: instant(timeline.in),
      cancelAt: instant(timeline.cancelAt),
      divert:
        timeline.divert === null
          ? null
          : {
              to: timeline.divert.to,
              at: instant(timeline.divert.at),
              on: instant(timeline.divert.on),
              in: instant(timeline.divert.in),
            },
    },
    announcements: announcements.map((item) => ({ ...item, at: instant(item.at) })),
    records: recordsAt(flight, announcements, now),
  };
}
