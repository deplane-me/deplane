import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { open, rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

/** How many backups are kept: a week of them. */
export const KEEP = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How often the server looks whether a backup is due (a laptop asleep misses timers). */
const LOOK_EVERY_MS = 60 * 60 * 1000;
// `flights-` is the name backups had before the rename to Deplane: still
// counted, so the week kept and the next one due see them, and rotated out.
const NAME = /^(?:deplane|flights)-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z)\.tar\.gz$/u;

/** PGLITE_BACKUP_DIR, or backups/ beside PGLITE_DIR. */
export function backupDir(env: {
  PGLITE_DIR: string;
  PGLITE_BACKUP_DIR?: string | undefined;
}): string {
  return resolve(env.PGLITE_BACKUP_DIR ?? join(dirname(resolve(env.PGLITE_DIR)), 'backups'));
}

/** A backup's file name, from when it was made: deplane-2026-11-29T08-00-00Z.tar.gz. */
export function backupName(at: Date): string {
  const stamp = at
    .toISOString()
    .replace(/\.\d{3}Z$/u, 'Z')
    .replaceAll(':', '-');
  return `deplane-${stamp}.tar.gz`;
}

/** The backups in a directory, oldest first, with when each was made. */
export function backups(dir: string): { path: string; at: Date }[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .flatMap((name) => {
      const stamp = NAME.exec(name)?.[1];
      if (stamp === undefined) {
        return [];
      }
      const [day, time] = stamp.split('T');
      const at = new Date(`${day ?? ''}T${(time ?? '').replaceAll('-', ':')}`);
      return [{ path: join(dir, name), at }];
    })
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
}

/** Whether the newest backup is a day old, or there's none. */
export function backupDue(dir: string, now: Date): boolean {
  const newest = backups(dir).at(-1);
  return newest === undefined || now.getTime() - newest.at.getTime() >= DAY_MS;
}

/** Deletes all but the newest `keep` backups, and returns what it deleted. */
export function rotate(dir: string, keep = KEEP): string[] {
  const old = backups(dir)
    .slice(0, -keep)
    .map(({ path }) => path);
  old.forEach((path) => {
    rmSync(path, { force: true });
  });
  return old;
}

/**
 * The whole data directory as a gzipped tarball (PGlite's dumpDataDir), in
 * the backup directory, then the oldest past KEEP deleted. Taken while no
 * query runs (runExclusive, the lock the socket server's queries take), so
 * it's the files as they are between two statements; a restore (restore.ts)
 * replays the WAL from there, as after a crash. Written beside, flushed and
 * then renamed, so a backup that's there is whole.
 */
export async function backUp(
  db: PGlite,
  dir: string,
  now = new Date(),
): Promise<{ path: string; bytes: number }> {
  mkdirSync(dir, { recursive: true });
  const dump = await db.runExclusive(() => db.dumpDataDir('gzip'));
  const bytes = new Uint8Array(await dump.arrayBuffer());
  const path = join(dir, backupName(now));
  const partial = `${path}.partial`;
  const file = await open(partial, 'w');
  try {
    await file.write(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(partial, path);
  rotate(dir);
  return { path, bytes: bytes.length };
}

export interface BackupSchedule {
  /** Waits for a backup being written, if one is. */
  settled: () => Promise<void>;
  /** Stops looking; waits for a backup being written. */
  stop: () => Promise<void>;
}

/**
 * A backup now if the newest is a day old (or there's none), then the same
 * look every hour: so one a day, while the process runs. Each is logged in
 * one line (the path and size); a failed one too, and tried at the next look.
 */
export function scheduleBackups({
  db,
  dir,
  log,
  now = () => new Date(),
}: {
  db: PGlite;
  dir: string;
  log: { log: (line: string) => void; error: (line: string) => void };
  now?: () => Date;
}): BackupSchedule {
  let running: Promise<void> | undefined;
  const look = (): void => {
    if (running !== undefined || !backupDue(dir, now())) {
      return;
    }
    running = backUp(db, dir, now())
      .then(({ path, bytes }) => {
        log.log(`Backed up the database to ${path} (${(bytes / 1e6).toFixed(1)} MB)`);
      })
      .catch((error: unknown) => {
        log.error(`The database's backup failed: ${String(error)}`);
      })
      .finally(() => {
        running = undefined;
      });
  };
  look();
  const timer = setInterval(look, LOOK_EVERY_MS);
  timer.unref();
  return {
    settled: async () => {
      await running;
    },
    stop: async () => {
      clearInterval(timer);
      await running;
    },
  };
}
