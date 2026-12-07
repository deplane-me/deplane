import { and, lt, notInArray } from 'drizzle-orm';

import type { DataSource } from '../../data-source.js';
import { searchCache } from '../../flights/caches.table.js';
import type { Executor } from '../sourced.js';

/** All but `except`'s, on the real clock: the minute's tidy sweeps every data source's expired answers at once. */
export async function sweepSearchCache(
  db: Executor,
  before: Date,
  except: DataSource[],
): Promise<void> {
  const others = except.length === 0 ? undefined : notInArray(searchCache.dataSource, except);
  await db.delete(searchCache).where(and(lt(searchCache.expiresAt, before), others));
}
