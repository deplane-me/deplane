import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { PGlite } from '@electric-sql/pglite';

import { lockDataDir } from './lock.js';
import { PGDATA } from './server.js';

/**
 * `cli pglite restore <backup>`: PGLITE_DIR's data replaced by a backup's
 * (backups.ts), with the server stopped (the lock refuses while it runs).
 * The backup is opened in a new directory first, so a bad tarball changes
 * nothing; then the old data is moved aside (pgdata.before-restore-<time>,
 * to delete once you're happy) and the restored put in its place.
 */
export async function restore(
  pgliteDir: string,
  backup: string,
  now = new Date(),
): Promise<{ aside: string | undefined }> {
  const dir = resolve(pgliteDir);
  const tarball = readFileSync(backup);
  // A gzipped tarball (backups.ts) or a plain one: else PGlite fails in ways
  // that outlive the call.
  const gzipped = tarball[0] === 0x1f && tarball[1] === 0x8b;
  if (!gzipped && tarball.subarray(257, 262).toString('latin1') !== 'ustar') {
    throw new Error(`${backup} isn't a backup (a .tar.gz of the data): nothing changed`);
  }
  const lock = lockDataDir(dir);
  try {
    const pgdata = join(dir, PGDATA);
    const fresh = join(dir, `${PGDATA}.restoring`);
    rmSync(fresh, { recursive: true, force: true });
    try {
      const db = await PGlite.create({ dataDir: fresh, loadDataDir: new Blob([tarball]) });
      try {
        await db.query('select 1');
      } finally {
        await db.close();
      }
    } catch (error) {
      rmSync(fresh, { recursive: true, force: true });
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(
        `${backup} doesn't open as a backup (${why.slice(0, 200)}): nothing changed`,
        {
          cause: error,
        },
      );
    }
    let aside: string | undefined;
    if (existsSync(pgdata)) {
      aside = `${pgdata}.before-restore-${now.toISOString().replaceAll(':', '-')}`;
      renameSync(pgdata, aside);
    }
    renameSync(fresh, pgdata);
    return { aside };
  } finally {
    lock.release();
  }
}
