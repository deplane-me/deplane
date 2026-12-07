import { and, eq, getTableColumns, is, SQL, type SQLWrapper } from 'drizzle-orm';
import { type PgColumn, PgTable } from 'drizzle-orm/pg-core';

import type { DataSource } from '../data-source.js';

// What makes a table sourced, and the conditions the gate adds for one
// (sourced.ts). A table is sourced if it has a `data_source` column: the
// tables of flight data and the owner's state (docs/DESIGN.md, "Data
// sources"). An alias of one is too, with the alias's column. A sourced table
// with a `user_id` column is also owned: each row is one user's, and the gate
// adds `user_id = $userId` too, from a builder that has a user (`owned`).

/** A sourced table's `data_source` column; undefined for anything else (a shared table, a subquery, SQL). */
export function sourceColumn(table: unknown): PgColumn | undefined {
  if (!is(table, PgTable)) {
    return undefined;
  }
  // `dataSource`: the database's snake_case makes it `data_source`.
  return getTableColumns(table)['dataSource'];
}

/** Whether a table has a `data_source` column: everything the gate scopes. */
export const isSourced = (table: unknown): boolean => sourceColumn(table) !== undefined;

/**
 * An owned table's `user_id` column: a sourced table that is also each
 * user's own (saved_flights, preview_seeds: docs/DESIGN.md, "Users");
 * undefined for anything else.
 */
export function userColumn(table: unknown): PgColumn | undefined {
  if (!is(table, PgTable) || sourceColumn(table) === undefined) {
    return undefined;
  }
  return getTableColumns(table)['userId'];
}

/** Whether a table is a user's own: the gate reads or writes it only for a user (`owned`). */
export const isOwned = (table: unknown): boolean => userColumn(table) !== undefined;

/**
 * `table.data_source = $dataSource` (and, for an owned table,
 * `table.user_id = $userId`), or undefined for a table that isn't sourced. An
 * owned table with no user (a builder from `sourced`, not `owned`) throws:
 * one user's rows are never read without saying whose.
 */
export function scopeOf(table: unknown, dataSource: DataSource, userId?: string): SQL | undefined {
  const column = sourceColumn(table);
  if (column === undefined) {
    return undefined;
  }
  const user = userColumn(table);
  if (user === undefined) {
    return eq(column, dataSource);
  }
  if (userId === undefined) {
    throw new TypeError("The data-source gate reads a user's own table only for a user (owned).");
  }
  return and(eq(column, dataSource), eq(user, userId));
}

const isCondition = (value: unknown): value is SQLWrapper =>
  is(value, SQL) ||
  (typeof value === 'object' &&
    value !== null &&
    'getSQL' in value &&
    typeof value.getSQL === 'function');

/**
 * The gate's conditions and the caller's together. The caller's is a
 * condition, nothing, or Drizzle's callback form (`(fields) => condition`),
 * which stays a callback.
 */
export function withScope(scope: readonly (SQL | undefined)[], theirs: unknown): unknown {
  if (typeof theirs === 'function') {
    return (fields: unknown) => withScope(scope, Reflect.apply(theirs, undefined, [fields]));
  }
  if (theirs !== undefined && !isCondition(theirs)) {
    throw new TypeError('The data-source gate expected a condition.');
  }
  return and(...scope, theirs);
}
