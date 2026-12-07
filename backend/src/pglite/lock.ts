import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** The lock file in PGLITE_DIR: the pid of the one process that has the data open. */
export const LOCK_FILE = 'deplane.lock';

/** Another live process has the data directory open. */
export class DataDirInUse extends Error {
  constructor(
    readonly dir: string,
    readonly pid: number,
  ) {
    super(
      `${dir} is in use by process ${String(pid)} (another Deplane server or CLI): stop it first, or let the CLI use its server`,
    );
  }
}

/** The lock files this process holds: its own pid in one it doesn't is a stale one. */
const held = new Set<string>();

export interface Lock {
  /** Removes the lock file, if it's still this process's. */
  release: () => void;
}

/** A system error's code (ENOENT, EPERM, …). */
const codeOf = (error: unknown): unknown =>
  error instanceof Error && 'code' in error ? error.code : undefined;

/** Whether a process with this pid is running (one of another user's counts). */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return codeOf(error) === 'EPERM';
  }
}

/** The pid in the directory's lock file, if there is one and it reads as a pid. */
export function lockPid(dir: string): number | undefined {
  try {
    const pid = Number(readFileSync(join(dir, LOCK_FILE), 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The data directory, for this process alone: an exclusive lock file holding
 * the pid. A lock left by a process that's gone (killed, the power lost) is
 * cleared: its pid isn't running, or it's this process's own but not one it
 * took (pid 1 again, in a container restarted after a kill). A live one's,
 * or one this process holds already, throws DataDirInUse.
 */
export function lockDataDir(dir: string, pid = process.pid, alive = isAlive): Lock {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, LOCK_FILE);
  if (held.has(path)) {
    throw new DataDirInUse(dir, lockPid(dir) ?? pid);
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      const fd = openSync(path, 'wx');
      try {
        writeSync(fd, `${String(pid)}\n`);
      } finally {
        closeSync(fd);
      }
      held.add(path);
      let released = false;
      return {
        release: () => {
          if (released) {
            return;
          }
          released = true;
          held.delete(path);
          if (lockPid(dir) === pid) {
            rmSync(path, { force: true });
          }
        },
      };
    } catch (error) {
      if (codeOf(error) !== 'EEXIST') {
        throw error;
      }
      const holder = lockPid(dir);
      if (attempt > 0 || (holder !== undefined && holder !== pid && alive(holder))) {
        throw new DataDirInUse(dir, holder ?? 0);
      }
      // Stale: its process is gone.
      rmSync(path, { force: true });
    }
  }
}
