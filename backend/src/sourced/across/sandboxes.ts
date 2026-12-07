import { sql } from 'drizzle-orm';

import { mockClock } from '../../aeroapi-mock/aeroapi-mock.table.js';
import type { Db } from '../../core/database/index.js';
import { previewSeeds } from '../../flights/preview-seeds.table.js';
import { previewSandboxes } from '../../preview/sandboxes.table.js';

// A Preview Server's sandboxes (`preview:<device>`) as the server sees them
// all: their clocks, and which have gone quiet.

type Reader = Pick<Db, 'select'>;

/** A process's Clock holds every data source's own time (the mock's, and each sandbox's): the clocks are the server's. */
export function ownClocks(db: Reader) {
  return db.select().from(mockClock);
}

/**
 * The idle sandboxes' cleanup (preview/cleanup.service.ts) is the server's:
 * every sandbox (`preview:` and a device, never live, the mock or the shared
 * preview) last used before `before`, by its last request
 * (preview_sandboxes) or, for one from before those were kept, its last seed.
 */
export async function idleSandboxes(db: Reader, before: Date): Promise<string[]> {
  const used = db
    .select({ dataSource: previewSandboxes.dataSource, at: previewSandboxes.lastSeenAt })
    .from(previewSandboxes)
    .unionAll(
      db
        .select({ dataSource: previewSeeds.dataSource, at: previewSeeds.seededAt })
        .from(previewSeeds),
    )
    .as('used');
  const rows = await db
    .select({ dataSource: used.dataSource })
    .from(used)
    .where(sql`${used.dataSource} like 'preview:%'`)
    .groupBy(used.dataSource)
    .having(sql`max(${used.at}) < ${before.toISOString()}`)
    .orderBy(used.dataSource);
  return rows.map((row) => row.dataSource);
}
