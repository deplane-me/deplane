import { resolve } from 'node:path';

import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

import type { CoreEnv } from '../env.js';
import { retry } from './retry.js';

export type Db = NodePgDatabase;

/**
 * The app's migrations: drizzle/ in the directory the backend runs from
 * (backend/, whose scripts npm and turbo run there, and /app/backend, the
 * image's WORKDIR, where the Dockerfile copies it), the API keys' 0000
 * migration included.
 */
export const migrationsFolder = (): string => resolve('drizzle');

// Any number: it only has to be the same in every pod of the app.
const MIGRATION_LOCK = 7_401_928;

/**
 * The database, as a Drizzle query builder over a node-postgres pool:
 * `this.database.db.select().from(table)`. Inject it in a module that
 * imports DatabaseModule.
 *
 * When the app starts, it applies drizzle/'s new migrations, so a deploy
 * migrates first and serves after. Migrations run while the previous
 * version is still serving (the rollout starts the new pod first), so a
 * migration must suit both: add a column, ship the code that uses it, and
 * drop the old one in a later deploy.
 *
 * With no DATABASE_URL the app still starts, and anything that uses the
 * database answers 503.
 */
@Injectable()
export class Database implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(Database.name);
  private readonly pool: Pool | undefined;
  private readonly drizzle: Db | undefined;
  // A connection that failed or dropped: logged, and retried or replaced.
  // (A refused connection is an AggregateError: one error per address tried.)
  private readonly warn = (problem: unknown): void => {
    this.logger.warn(
      problem instanceof AggregateError ? problem.errors.map(String).join('; ') : String(problem),
    );
  };

  constructor(config: ConfigService<CoreEnv, true>) {
    const url = config.get('DATABASE_URL', { infer: true });
    if (url !== undefined) {
      this.pool = new Pool({ connectionString: url });
      // A dropped idle connection (a database restart, say) shouldn't take the
      // process down: the pool replaces it.
      this.pool.on('error', this.warn);
      this.drizzle = drizzle({ client: this.pool, casing: 'snake_case' });
    }
  }

  /** The query builder. Throws a 503 when there's no database configured. */
  get db(): Db {
    if (this.drizzle === undefined) {
      throw new ServiceUnavailableException('No database is configured (DATABASE_URL)');
    }
    return this.drizzle;
  }

  /** Whether there's a database at all: false without DATABASE_URL. */
  get configured(): boolean {
    return this.drizzle !== undefined;
  }

  async onModuleInit(): Promise<void> {
    if (this.pool === undefined) {
      this.warn('No DATABASE_URL: running without a database');
      return;
    }
    const pool = this.pool;
    const client = await retry(() => pool.connect(), {
      attempts: 30,
      delayMs: 1000,
      onRetry: this.warn,
    });
    try {
      // One pod migrates at a time (two starting together would both try).
      // A session lock, so DATABASE_URL must be a direct connection, not
      // through a transaction-mode pooler (a CloudNativePG Pooler or
      // PgBouncer): the database server itself.
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
      await migrate(drizzle({ client, casing: 'snake_case' }), {
        migrationsFolder: migrationsFolder(),
      });
      this.logger.log('The database is migrated');
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => {});
      client.release();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool?.end();
  }
}
