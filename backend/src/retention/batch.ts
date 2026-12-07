import { sql } from 'drizzle-orm';

import type { Executor } from '../sourced/gate.js';

// How the retention job's steps (flight-steps.ts, other-steps.ts,
// reference.ts) work through rows: a batch at a time, picking rows by when
// they were received and leaving them so the next pick doesn't find them
// again. Run twice, the second clears nothing.

/** The pool or a transaction under way (a dry run's, rolled back). */
export type Writer = Executor;

/** How many rows each step cleared (or deleted), by name: docs/flightaware-data.md's table. */
export type Counts = Record<string, number>;

/** Rows picked per statement. */
const BATCH = 500;

/**
 * Picks up to BATCH keys, acts on them, and goes again until a pick comes
 * back short. How many were picked, in all.
 */
export async function inBatches<K>(
  pick: (limit: number) => Promise<K[]>,
  act: (keys: K[]) => Promise<unknown>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const keys = await pick(BATCH);
    if (keys.length > 0) {
      await act(keys);
    }
    total += keys.length;
    if (keys.length < BATCH) {
      return total;
    }
  }
}

/** A text[] of these values, as SQL parameters. */
export const textArray = (values: readonly string[]) =>
  sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;
