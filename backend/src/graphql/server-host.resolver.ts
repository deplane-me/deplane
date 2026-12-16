import { ConfigService } from '@nestjs/config';
import { Context, ResolveField, Resolver } from '@nestjs/graphql';
import { sql } from 'drizzle-orm';

import { Access } from '../access/access.js';
import { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import type { GraphqlContext } from './loaders.js';
import { ServerInfo } from './models/server.js';
import { databaseIn, runningAs } from './runtime.js';

/**
 * serverInfo's host (added): what the server runs as and on which database,
 * in words, for whoever manages it (as viewer.canManageServer: the owner,
 * and nobody on a Preview Server); null for anyone else.
 */
@Resolver(() => ServerInfo)
export class ServerHostResolver {
  private readonly host = runningAs(process.env);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly access: Access,
    private readonly db: Database,
  ) {}

  @ResolveField(() => String, {
    nullable: true,
    description:
      'Added: what it runs as, in words: “Kubernetes · pod deplane-7c9d4b-x2k8q”, “macOS · home-mini”. Null unless the caller may manage the server (viewer.canManageServer).',
  })
  runningAs(@Context() context: GraphqlContext): string | null {
    return this.manages(context) ? this.host : null;
  }

  @ResolveField(() => String, {
    nullable: true,
    description:
      'Added: the database, in words: “PostgreSQL 17.6 · deplane-db-rw” (never its user or password), “PGlite (PostgreSQL 17.4) in this process”. Null unless the caller may manage the server (viewer.canManageServer).',
  })
  async database(@Context() context: GraphqlContext): Promise<string | null> {
    if (!this.manages(context)) {
      return null;
    }
    return databaseIn(await this.databaseVersion(), {
      pglite: this.config.get('DATABASE', { infer: true }) === 'pglite',
      url: this.config.get('DATABASE_URL', { infer: true }),
    });
  }

  private manages(context: GraphqlContext): boolean {
    return context.role === 'owner' && !this.access.previewOnly;
  }

  /** `select version()`: "PostgreSQL 17.6 on x86_64…"; null with no database, or one not answering. */
  private async databaseVersion(): Promise<string | null> {
    if (!this.db.configured) {
      return null;
    }
    try {
      const result = await this.db.db.execute<{ version: string }>(sql`select version()`);
      return result.rows[0]?.version ?? null;
    } catch {
      return null;
    }
  }
}
