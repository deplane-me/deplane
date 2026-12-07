import { eq, sql } from 'drizzle-orm';

import type { Db } from '../../src/core/database/index.js';
import { flightLegs } from '../../src/flights/flights.table.js';
import { owned, savedFlights, sourced, tracking } from '../../src/sourced/gate.js';

// What test/sourced-boundary.spec.ts must catch, beside what it must let be:
// each breach is named in the spec by its line here.

// Fine: through the gate (a whole table selected too), a column, a type.
export const gated = (db: Db) =>
  sourced(db, 'live').select({ row: tracking }).from(tracking).where(eq(tracking.reason, 'x'));
export type Row = typeof tracking.$inferSelect;

// Breaches: the import above (line 4), then a query on the pool, a table
// handed on, raw SQL naming a table, and a name the check can't read.
export const direct = (db: Db) => db.select().from(flightLegs);
export const leaked = { tracking };
export const raw = sql`select * from saved_flights`;
export const computed = (name: string) => sql.identifier(name);
// A user's own table through the gate, but with no user (`sourced`, not `owned`).
export const unowned = (db: Db) => sourced(db, 'live').select().from(savedFlights);
// Fine: with its user.
export const mine = (db: Db) => owned(db, 'live', 'user-1').select().from(savedFlights);
