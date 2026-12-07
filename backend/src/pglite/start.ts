import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

import { Logger } from '@nestjs/common';
import { z } from 'zod';

import { EnvSchema } from '../env.js';
import { runningServer } from './announce.js';
import { backupDir, type BackupSchedule, scheduleBackups } from './backups.js';
import { serve } from './served.js';
import { serveDataDir, socketUrl } from './server.js';

// DATABASE=pglite: Postgres in this process (PGlite, compiled to
// WebAssembly), its files in PGLITE_DIR, served on a local socket whose
// address becomes DATABASE_URL. Done before the app module is imported, as
// ConfigModule reads the environment when it is (main.ts, cli.ts), so
// everything after (drizzle, core/database's migrations, Graphile Worker) runs
// as it does on a Postgres server. The app closes it last when it stops
// (shutdown.ts: closeServed).

/**
 * The environment as ConfigModule will see it: .env in the working directory
 * (if there is one) under the process's own variables.
 */
export function environment(cwd = process.cwd()): Record<string, string | undefined> {
  const file = join(cwd, '.env');
  const dotenv = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  return { ...dotenv, ...process.env };
}

const NOTHING = async (): Promise<void> => {};

type PgliteEnv = Pick<z.infer<typeof EnvSchema>, 'PGLITE_DIR' | 'PGLITE_BACKUP_DIR'>;

/** The environment, checked, if it says DATABASE=pglite. Throws what's wrong with it. */
export function pgliteEnv(raw = environment()): PgliteEnv | undefined {
  if (raw.DATABASE !== 'pglite') {
    return undefined;
  }
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Config validation error: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

/**
 * The server's (main.ts): with DATABASE=pglite, opens PGLITE_DIR for this
 * process alone and serves it, announced in server.json for the CLI. What it
 * returns starts the daily backups (once the app's logger is up).
 */
export async function startServerDatabase(
  raw = environment(),
  { port = 0 } = {},
): Promise<{ startBackups: () => BackupSchedule } | undefined> {
  const env = pgliteEnv(raw);
  if (env === undefined) {
    return undefined;
  }
  const dir = resolve(env.PGLITE_DIR);
  const served = await serveDataDir(dir, { announce: true, port });
  let stopBackups = NOTHING;
  process.env.DATABASE_URL = served.url;
  serve(served.url, async () => {
    await stopBackups();
    await served.close();
  });
  const logger = new Logger('PGlite');
  return {
    startBackups: () => {
      logger.log(`The database is PGlite, in ${dir}`);
      const schedule = scheduleBackups({ db: served.db, dir: backupDir(env), log: logger });
      stopBackups = schedule.stop;
      return schedule;
    },
  };
}

/**
 * The CLI's (cli.ts): with DATABASE=pglite, the running server's database if
 * there is one (server.json, its process alive and its port answering), or
 * else PGLITE_DIR opened here, for this command alone (which the lock
 * refuses while a server has it).
 */
export async function startCliDatabase(raw = environment()): Promise<void> {
  const env = pgliteEnv(raw);
  if (env === undefined) {
    return;
  }
  const dir = resolve(env.PGLITE_DIR);
  const port = await runningServer(dir);
  if (port !== undefined) {
    const url = socketUrl(port);
    process.env.DATABASE_URL = url;
    // The server's to close, not this command's.
    serve(url, NOTHING);
    return;
  }
  const served = await serveDataDir(dir);
  process.env.DATABASE_URL = served.url;
  serve(served.url, served.close);
}
