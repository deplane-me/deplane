// TEST-PLAN.md, level 5: the mock beside what FlightAware really answered.
//
//   npm run cli -- mock-compare <captures dir>     (in backend/)
//
// The captures dir holds one directory per flight with the backend's
// audit_events.jsonl (export_captures.py's layout), each provider.call event
// with the raw /flights/{ident} body. They're FlightAware's data: they stay
// outside the repo, and so does what this prints.
//
// For each flight, the mock is given the same schedule and the times it
// really went (gate out, off, on, in), then asked at each instant the
// backend asked FlightAware. Where the two differ in what was known when is
// what this flags (F1–F4).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import { type Made, newFlight } from './flights.js';
import { recordsAt } from './lifecycle.js';

type Rec = Record<string, unknown>;

/** A record as FlightAware answered it: only what this reads is named. */
const CapturedRecordSchema = z.looseObject({
  origin: z.looseObject({ code_icao: z.unknown() }),
  destination: z.looseObject({ code_icao: z.unknown() }),
});

/** An audit event, with the body of a provider call's answer. */
const EventSchema = z.looseObject({
  kind: z.unknown(),
  at: z.unknown(),
  detail: z
    .looseObject({
      body: z.looseObject({ flights: z.array(z.record(z.string(), z.unknown())).optional() }),
    })
    .optional(),
});

const ms = (value: unknown) => (typeof value === 'string' ? Date.parse(value) : Number.NaN);
const minutesBetween = (a: unknown, b: unknown) => Math.round((ms(b) - ms(a)) / 60_000);
const FIELDS = [
  'gate_origin',
  'gate_destination',
  'baggage_claim',
  'actual_out',
  'actual_off',
  'actual_on',
  'actual_in',
];

function captured(file: string): { at: string; record: Rec }[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      const event = EventSchema.safeParse(JSON.parse(line));
      return event.success && event.data.kind === 'provider.call' ? [event.data] : [];
    })
    .flatMap((event) => {
      const [record] = event.detail?.body.flights ?? [];
      return record === undefined ? [] : [{ at: String(event.at), record }];
    });
}

/** What the report says, and how many flags. */
class Report {
  readonly lines: string[] = [];
  flags = 0;

  line(text: string): void {
    this.lines.push(text);
  }

  flag(code: string, text: string): void {
    this.flags += 1;
    this.lines.push(`  ${code} ${text}`);
  }
}

/** The flight as the mock makes it from FlightAware's last answer, with the times it really went. */
function asFlown(final: Rec): Made {
  const { origin, destination } = CapturedRecordSchema.parse(final);
  const made = newFlight(
    'compare',
    {
      airline: String(final.operator_icao),
      number: String(final.flight_number),
      origin: String(origin.code_icao),
      destination: String(destination.code_icao),
      departure: String(final.scheduled_out),
      taxiOutMinutes: minutesBetween(final.scheduled_out, final.scheduled_off),
      airMinutes: minutesBetween(final.scheduled_off, final.scheduled_on),
      taxiInMinutes: minutesBetween(final.scheduled_on, final.scheduled_in),
      scenario: 'on-time',
      jitter: false,
    },
    0,
  );
  // The times it really went, as the mock's plan.
  const { physical } = made.flight;
  const gateOut = final.actual_out ?? final.estimated_out;
  physical.pushback = minutesBetween(final.scheduled_out, gateOut);
  physical.taxiOut = minutesBetween(gateOut, final.actual_off);
  physical.air = minutesBetween(final.actual_off, final.actual_on);
  physical.taxiIn = (ms(final.actual_in ?? final.estimated_in) - ms(final.actual_on)) / 60_000;
  // Typical of what was seen: gate in reported a minute or two after it happened.
  physical.inSeenAfter = 90;
  physical.baggage = final.baggage_claim !== null;
  return made;
}

/** Notes, for each field a record is the first to set, the status it was set at. */
function noteFirstSet(firstSet: Map<string, string>, record: Rec, status: string): void {
  for (const field of FIELDS) {
    if (record[field] !== null && record[field] !== undefined && !firstSet.has(field)) {
      firstSet.set(field, status);
    }
  }
}

/** Each answer beside the mock's at the same instant (F1, F3), then when each field was first set (F2). */
function sideBySide(own: { at: string; record: Rec }[], made: Made, report: Report): void {
  const { flight, announcements } = made;
  report.line(
    `  ${'asked at'.padEnd(10)} ${'FlightAware'.padEnd(26)} ${'mock'.padEnd(26)} progress fa/mock`,
  );
  const firstSet = { fa: new Map<string, string>(), mock: new Map<string, string>() };
  for (const { at, record: fa } of own) {
    const [mock] = recordsAt(flight, announcements, Date.parse(at));
    if (mock === undefined) {
      continue;
    }
    const time = at.slice(11, 19);
    report.line(
      `  ${time}   ${String(fa.status).padEnd(26)} ${mock.status.padEnd(26)} ${String(fa.progress_percent).padStart(3)}/${String(mock.progress_percent).padEnd(3)}`,
    );
    if (fa.status !== mock.status) {
      report.flag(
        'F1',
        `${time} FlightAware said "${String(fa.status)}", the mock "${mock.status}"`,
      );
    }
    noteFirstSet(firstSet.fa, fa, String(fa.status));
    noteFirstSet(firstSet.mock, mock, mock.status);
    const faProgress = Number(fa.progress_percent);
    if (fa.status === 'En Route / On Time' && Math.abs(faProgress - mock.progress_percent) > 10) {
      report.flag(
        'F3',
        `${time} progress ${faProgress} on FlightAware, ${mock.progress_percent} on the mock`,
      );
    }
  }
  for (const field of FIELDS) {
    const [fa, mock] = [firstSet.fa.get(field), firstSet.mock.get(field)];
    if (fa !== mock) {
      report.flag(
        'F2',
        `${field} first set at "${fa ?? 'never'}" on FlightAware, "${mock ?? 'never'}" on the mock`,
      );
    }
  }
}

/** One flight's part of the report: its answers beside the mock's, and its flags. */
function compareFlight(name: string, answers: { at: string; record: Rec }[], report: Report) {
  const id = answers.at(-1)?.record.fa_flight_id;
  const own = answers.filter((item) => item.record.fa_flight_id === id);
  const final = own.at(-1)?.record;
  if (final === undefined) {
    return;
  }
  report.line(`\n${name}: ${own.length} answers`);
  let made: Made;
  try {
    made = asFlown(final);
  } catch (error) {
    report.line(`  skipped: ${String(error)}`);
    return;
  }
  sideBySide(own, made, report);
  const actualIn = String(final.actual_in);
  if (final.actual_in !== null && final.estimated_in !== final.actual_in) {
    report.line(
      `  (FlightAware kept estimated_in ${String(final.estimated_in)} after actual_in ${actualIn}: the mock does too)`,
    );
  }
  const delay = Number(own[0]?.record.departure_delay ?? 0);
  if (Math.abs(delay - Number(final.departure_delay)) > 900) {
    report.flag(
      'F4',
      `departure_delay went ${delay} → ${String(final.departure_delay)} s: a delay the mock knew nothing of`,
    );
  }
}

/** The side-by-side report for a captures dir, and its flags. */
export function compareCaptures(dir: string): string {
  const report = new Report();
  for (const name of readdirSync(dir).toSorted()) {
    const file = join(dir, name, 'audit_events.jsonl');
    if (existsSync(file)) {
      compareFlight(name, captured(file), report);
    }
  }
  report.line(`\n${report.flags} flag(s)`);
  return report.lines.join('\n');
}
