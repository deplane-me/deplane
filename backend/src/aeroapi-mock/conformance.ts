// TEST-PLAN.md, level 6: the invariants (invariants.ts) over FlightAware's
// real answers, the ones the backend kept in flight_observations.
//
//   npm run cli -- conformance [--days 30] [--examples 5] [--json]   (in backend/)
//   kubectl exec -n deplane deploy/deplane -- /nodejs/bin/node dist/cli.js conformance
//
// The invariants are what the mock assumes of FlightAware; a real flight
// that breaks one is an edge case the mock doesn't make, labelled by the
// invariant it breaks. It only reads (the readonly role will do), and what
// it prints is FlightAware's data: it stays out of the repo.
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { type Broken, hasDelays, INVARIANTS, type Step } from './invariants.js';

/** A flight_observations row, as `cli conformance` reads it. */
export interface ObservationRow {
  legId: string;
  observedAt: Date;
  payload: unknown;
}

/** What the report reads of a stored record, beyond the invariants' fields. */
const StoredRecord = z.looseObject({
  fa_flight_id: z.string(),
  ident: z.string().nullish(),
  scheduled_out: z.string().nullish(),
});

/** One flight's answers in time order: a leg's records for one fa_flight_id. */
export interface Trace {
  legId: string;
  faFlightId: string;
  /** The ident and scheduled gate out, to find it again. */
  label: string;
  steps: Step[];
}

/** The rows as traces: by leg and fa_flight_id, in the order observed. Rows that aren't a flight record are skipped. */
export function tracesOf(rows: ObservationRow[]): Trace[] {
  const traces = new Map<string, Trace>();
  const ordered = rows.toSorted((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  for (const row of ordered) {
    const parsed = StoredRecord.safeParse(row.payload);
    if (!parsed.success) {
      continue;
    }
    const record = parsed.data;
    const key = `${row.legId}|${record.fa_flight_id}`;
    const trace = traces.get(key) ?? {
      legId: row.legId,
      faFlightId: record.fa_flight_id,
      label: `${record.ident ?? '?'} ${record.scheduled_out ?? '?'}`,
      steps: [],
    };
    trace.steps.push({ now: row.observedAt.getTime(), answers: [record] });
    traces.set(key, trace);
  }
  return [...traces.values()];
}

/** A trace that broke an invariant: its first break, and how many. */
interface Example {
  label: string;
  faFlightId: string;
  answers: number;
  breaks: number;
  first: Broken;
}

interface InvariantResult {
  id: string;
  says: string;
  /** Traces it could be checked on (I7 needs delays the stored records don't keep). */
  checked: number;
  broken: number;
  examples: Example[];
}

export interface Conformance {
  traces: number;
  answers: number;
  /** Traces that broke none. */
  clean: number;
  invariants: InvariantResult[];
}

/** Each invariant over each trace: how many broke it, and the first few. */
export function conformanceOf(traces: Trace[], examples = 5): Conformance {
  const brokeAny = new Set<Trace>();
  const invariants = INVARIANTS.map(({ id, says, check }) => {
    const applicable = id === 'I7' ? traces.filter((trace) => hasDelays(trace.steps)) : traces;
    const found = applicable.flatMap((trace) => {
      const breaks = check(trace.steps);
      const [first] = breaks;
      if (first === undefined) {
        return [];
      }
      brokeAny.add(trace);
      const { label, faFlightId } = trace;
      return [{ label, faFlightId, answers: trace.steps.length, breaks: breaks.length, first }];
    });
    return {
      id,
      says,
      checked: applicable.length,
      broken: found.length,
      examples: found.slice(0, examples),
    };
  });
  return {
    traces: traces.length,
    answers: traces.reduce((total, trace) => total + trace.steps.length, 0),
    clean: traces.length - brokeAny.size,
    invariants,
  };
}

/** The report as text. */
export function conformanceText(result: Conformance): string {
  const lines = [
    `${result.traces} flights, ${result.answers} answers; ${result.clean} broke no invariant.`,
  ];
  for (const invariant of result.invariants) {
    lines.push('', `${invariant.id} ${invariant.says}`);
    if (invariant.checked === 0) {
      lines.push('  not checked: no answer has what it reads');
      continue;
    }
    lines.push(`  broken by ${invariant.broken} of ${invariant.checked}`);
    for (const { label, faFlightId, answers, breaks, first } of invariant.examples) {
      lines.push(
        `  ${label} (${faFlightId}, ${answers} answers, ${breaks} breaks): at ${new Date(first.now).toISOString()} ${first.detail}`,
      );
    }
  }
  return lines.join('\n');
}

/**
 * The query `cli conformance` asks: the live data source's AeroAPI answers in
 * the last `days`, those still kept (the retention job clears them after
 * FLIGHTAWARE_RETENTION_DAYS: retention/).
 */
const OBSERVATIONS_SQL = `
  select leg_id as "legId", observed_at as "observedAt", payload
  from flight_observations
  where data_source = 'live' and provider = 'aeroapi' and payload is not null
    and observed_at >= now() - make_interval(days => $1::int)
  order by leg_id, observed_at, id`;

/** Something that answers SQL: pg's Client, or PGlite in the spec. */
export interface Queryable {
  query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;
}

const RowSchema = z.object({
  legId: z.string(),
  observedAt: z.coerce.date(),
  payload: z.unknown(),
});

/** `cli conformance`'s report, from a database. */
export async function conformanceReport(db: Queryable, args: string[]): Promise<string> {
  const { values } = parseArgs({
    args,
    options: {
      days: { type: 'string', default: '30' },
      examples: { type: 'string', default: '5' },
      json: { type: 'boolean', default: false },
    },
  });
  const { rows } = await db.query(OBSERVATIONS_SQL, [Number(values.days)]);
  const result = conformanceOf(
    tracesOf(rows.map((row) => RowSchema.parse(row))),
    Number(values.examples),
  );
  return values.json ? JSON.stringify(result) : conformanceText(result);
}
