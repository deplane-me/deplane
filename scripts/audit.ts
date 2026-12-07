// Reads the backend's audit trail and prints it as text (audit-format.ts):
// what the backend knew, decided and sent about a flight, in order, with the
// reasons, and what its checks found.
//
//   npm run audit -- <flight id or number> [--on 2026-11-27] [--since 3d] [--until <ISO>]
//   npm run audit -- --window [--since 12h] [--until <ISO>]
//     --data-source preview   Preview's (X-Flights-Mode: preview), or mock; live otherwise
//     --raw          with the provider's raw answers (live ones are FlightAware's: keep them here)
//     --json         the API's answer as JSON, not text
//     --limit 2000   at most this many events
//
// The server and key come from the environment, never the repo:
// DEPLANE_URL (the backend's base URL) and DEPLANE_API_KEY (a key with the
// flights scope, the phone's will do).
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { formatTimeline, Timeline } from './audit-format.ts';

const FIELDS = `
  dataSource since until truncated spentUsd
  flights { flightId legId originTimeZone destinationTimeZone }
  events { id at kind flightId legId deviceId correlationId traceId causeId callId observationId outboxId summary detail }
  findings { check severity message eventIds }
  counts { name count }`;

const FLIGHT = `query($flight: String!, $on: LocalDate, $since: DateTime, $until: DateTime, $raw: Boolean!, $limit: Int!) {
  timeline: auditTimeline(flight: $flight, on: $on, since: $since, until: $until, includeRaw: $raw, limit: $limit) { ${FIELDS} }
  checks: auditChecks { name rule }
}`;

const WINDOW = `query($since: DateTime!, $until: DateTime, $raw: Boolean!, $limit: Int!) {
  timeline: auditWindow(since: $since, until: $until, includeRaw: $raw, limit: $limit) { ${FIELDS} }
  checks: auditChecks { name rule }
}`;

const UNITS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000 };

/** An instant from "12h", "3d", "90m" (that long ago) or an ISO time. */
export function instantOf(value: string, now = new Date()): string {
  const relative = /^(\d+)([mhd])$/u.exec(value);
  if (relative !== null) {
    const unit = UNITS[relative[2] ?? 'h'] ?? 0;
    return new Date(now.getTime() - Number(relative[1]) * unit).toISOString();
  }
  if (Number.isNaN(Date.parse(value))) {
    throw new TypeError(`“${value}” isn’t a time: give an ISO time or 90m, 12h, 3d.`);
  }
  return new Date(value).toISOString();
}

const Answer = z.object({
  data: z
    .object({
      timeline: Timeline,
      checks: z.array(z.object({ name: z.string(), rule: z.string() })),
    })
    .nullish(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

async function ask(query: string, variables: Record<string, unknown>, dataSource: string) {
  const url = process.env.DEPLANE_URL;
  const key = process.env.DEPLANE_API_KEY;
  if (url === undefined || key === undefined || url === '' || key === '') {
    throw new Error(
      'Set DEPLANE_URL (the backend) and DEPLANE_API_KEY (a key with the flights scope).',
    );
  }
  const response = await fetch(new URL('/graphql', url), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${key}`,
      ...(dataSource === 'live' ? {} : { 'x-flights-mode': dataSource }),
    },
    body: JSON.stringify({ query, variables }),
  });
  const answer = Answer.parse(await response.json());
  if (answer.data === undefined || answer.data === null) {
    throw new Error(
      answer.errors?.map((error) => error.message).join('; ') ?? `HTTP ${String(response.status)}`,
    );
  }
  return answer.data;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      window: { type: 'boolean', default: false },
      on: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      'data-source': { type: 'string', default: 'live' },
      raw: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      limit: { type: 'string', default: '2000' },
    },
  });
  const common = {
    until: values.until === undefined ? null : instantOf(values.until),
    raw: values.raw,
    limit: Number(values.limit),
  };
  const flight = positionals.join(' ').trim();
  const data =
    values.window || flight === ''
      ? await ask(
          WINDOW,
          { ...common, since: instantOf(values.since ?? '12h') },
          values['data-source'],
        )
      : await ask(
          FLIGHT,
          {
            ...common,
            flight,
            on: values.on ?? null,
            since: values.since === undefined ? null : instantOf(values.since),
          },
          values['data-source'],
        );
  const rules = new Map(data.checks.map((each) => [each.name, each.rule]));
  process.stdout.write(
    `${values.json ? JSON.stringify(data.timeline, null, 2) : formatTimeline(data.timeline, rules)}\n`,
  );
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
