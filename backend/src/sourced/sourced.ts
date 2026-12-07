import type { SQL } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgInsertBase, PgInsertValue, PgTable } from 'drizzle-orm/pg-core';

import type { Db } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { callMethod, chain, type Hook, objectOf } from './chain.js';
import { scopeOf, sourceColumn, userColumn, withScope } from './scope.js';

// The data-source gate: the one way the app reads or writes a table that has
// a `data_source` column (docs/DESIGN.md, "Data sources"). `sourced(db,
// dataSource)` is Drizzle's query builder, the pool's or a transaction's,
// with the data source built in: every select, update and delete gets
// `data_source = $dataSource` for each sourced table it reads (a joined one
// in its join's condition), whatever conditions the caller adds, and every
// insert gets the data source as its rows' `data_source`. A caller can't
// leave it out, so one data source never sees another's rows. What works
// across data sources is the few named functions in across/, each saying
// why; the app imports all of it, and the sourced tables, from gate.ts.
// test/sourced-boundary.spec.ts fails if anything else queries those
// tables.
//
// The tables that are each user's own (a `user_id` column as well:
// saved_flights, preview_seeds; docs/DESIGN.md, "Users") are the same, one
// level down: only `owned(db, dataSource, userId)` reads or writes them, and
// adds `user_id = $userId` as it adds the data source. `sourced`'s builder
// throws if it's given one, and the boundary check fails on a query of one
// begun anywhere but `owned`.

/** The pool or a transaction (`tx`): what the gate builds its queries on. */
export type Executor = Pick<
  Db,
  'select' | 'selectDistinct' | 'selectDistinctOn' | 'insert' | 'update' | 'delete'
>;

/**
 * A row to insert into a sourced table, without its data source (nor, owned,
 * its user): the gate sets those.
 *
 * @public
 */
export type Unsourced<T extends PgTable> = Omit<PgInsertValue<T>, 'dataSource' | 'userId'>;

/**
 * An insert through the gate: Drizzle's, once it has its rows.
 *
 * @public
 */
export interface ScopedInsert<T extends PgTable> {
  values(value: Unsourced<T> | Unsourced<T>[]): PgInsertBase<T, NodePgQueryResultHKT>;
}

/**
 * Drizzle's query builder, in one data source. (test/support/sourced-breaches.ts
 * knows a query begun on the gate by this type.)
 *
 * @public
 */
export interface Scoped {
  readonly dataSource: DataSource;
  readonly select: Db['select'];
  readonly selectDistinct: Db['selectDistinct'];
  readonly selectDistinctOn: Db['selectDistinctOn'];
  readonly update: Db['update'];
  readonly delete: Db['delete'];
  insert<T extends PgTable>(table: T): ScopedInsert<T>;
}

/**
 * Drizzle's query builder, in one data source, for one user: the only one
 * that reads or writes an owned table. (test/support/sourced-breaches.ts knows
 * a query begun on it by this type.)
 *
 * @public
 */
export interface Owned extends Scoped {
  readonly userId: string;
}

/** What the gate scopes to: a data source, and a user for an owned table. */
interface Scope {
  dataSource: DataSource;
  userId: string | undefined;
}

const JOINS = ['innerJoin', 'leftJoin', 'rightJoin', 'fullJoin'] as const;
const CROSS_JOINS = ['crossJoin', 'crossJoinLateral'] as const;

/** Throws for a row naming another data source (or user) than the gate's. */
function own(row: object, scope: Scope): void {
  if ('dataSource' in row && row.dataSource !== scope.dataSource) {
    throw new TypeError('The data-source gate refuses a row of another data source.');
  }
  if ('userId' in row && row.userId !== scope.userId) {
    throw new TypeError("The data-source gate refuses a row of another user's.");
  }
}

/** Joins: a sourced table joined is scoped in its join's condition; a cross join can't be. */
function joinHooks(hooks: Record<string, Hook>, scope: Scope): void {
  for (const name of JOINS) {
    hooks[name] = ([table, on], call) => {
      const condition = scopeOf(table, scope.dataSource, scope.userId);
      return call(condition === undefined ? [table, on] : [table, withScope([condition], on)]);
    };
  }
  for (const name of CROSS_JOINS) {
    hooks[name] = (args, call) => {
      if (sourceColumn(args[0]) !== undefined) {
        throw new TypeError("The data-source gate can't scope a cross join of a sourced table.");
      }
      return call(args);
    };
  }
}

/**
 * A select, update or delete with the gate's conditions set now, and the
 * caller's `where` folded into them. An update's `from` table joins the
 * conditions.
 */
function scopedQuery(query: object, table: unknown, scope: Scope): object {
  const conditions: (SQL | undefined)[] = [scopeOf(table, scope.dataSource, scope.userId)];
  let theirs: unknown;
  const setWhere = (): unknown => callMethod(query, 'where', [withScope(conditions, theirs)]);
  const hooks: Record<string, Hook> = {
    where: (args) => {
      [theirs] = args;
      setWhere();
      return scoped;
    },
    from: (args, call) => {
      conditions.push(scopeOf(args[0], scope.dataSource, scope.userId));
      const result = call(args);
      setWhere();
      return result;
    },
  };
  joinHooks(hooks, scope);
  const scoped = chain(query, hooks);
  setWhere();
  return scoped;
}

/** The rows to insert, each with the gate's data source if the table is sourced (and user, if owned). */
function rowsFor<T extends PgTable>(
  table: T,
  value: Unsourced<T> | Unsourced<T>[],
  scope: Scope,
): PgInsertValue<T>[] {
  const rows: Unsourced<T>[] = Array.isArray(value) ? value : [value];
  const hasSource = sourceColumn(table) !== undefined;
  const isOwned = userColumn(table) !== undefined;
  if (isOwned && scope.userId === undefined) {
    throw new TypeError("The data-source gate writes a user's own table only for a user (owned).");
  }
  return rows.map((row) => {
    own(row, scope);
    const scoped = hasSource ? { ...row, dataSource: scope.dataSource } : row;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the row and its data source (and user) are the table's insert row; TypeScript can't see through Omit on a generic table.
    return (isOwned ? { ...scoped, userId: scope.userId } : scoped) as PgInsertValue<T>;
  });
}

/** The builder, for a scope. */
function build(db: Executor, scope: Scope): Scoped {
  const selecting = <F extends Db['select'] | Db['selectDistinct'] | Db['selectDistinctOn']>(
    start: F,
  ): F =>
    new Proxy(start, {
      apply: (method, _this, args: unknown[]) =>
        chain(objectOf(Reflect.apply(method, db, args)), {
          from: ([source], call) => scopedQuery(objectOf(call([source])), source, scope),
        }),
    });
  return {
    dataSource: scope.dataSource,
    select: selecting(db.select),
    selectDistinct: selecting(db.selectDistinct),
    selectDistinctOn: selecting(db.selectDistinctOn),
    update: new Proxy(db.update, {
      apply: (method, _this, [table]: unknown[]) =>
        chain(objectOf(Reflect.apply(method, db, [table])), {
          set: ([values], call) => {
            own(objectOf(values), scope);
            return scopedQuery(objectOf(call([values])), table, scope);
          },
        }),
    }),
    delete: new Proxy(db.delete, {
      apply: (method, _this, [table]: unknown[]) =>
        scopedQuery(objectOf(Reflect.apply(method, db, [table])), table, scope),
    }),
    insert: (table) => ({
      values: (value) => db.insert(table).values(rowsFor(table, value, scope)),
    }),
  };
}

/** Drizzle's query builder on `db` (the pool or a transaction), in `dataSource`. An owned table throws. */
export function sourced(db: Executor, dataSource: DataSource): Scoped {
  return build(db, { dataSource, userId: undefined });
}

/** Drizzle's query builder on `db`, in `dataSource`, for `userId`: owned tables are that user's rows only. */
export function owned(db: Executor, dataSource: DataSource, userId: string): Owned {
  return { ...build(db, { dataSource, userId }), userId };
}
