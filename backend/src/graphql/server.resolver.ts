import { ConfigService } from '@nestjs/config';
import { Query, Resolver } from '@nestjs/graphql';
import { sql } from 'drizzle-orm';

import { Access } from '../access/access.js';
import { Clock } from '../clock.js';
import { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import { ServerInfoService } from '../server/server-info.service.js';
import { DataSourceEnum, RouteKind, ServerInfo, ServerProcess } from './models/server.js';
import { databaseIn, packageVersion, runningAs } from './runtime.js';

/**
 * The server (added): the process (since when it's up, its build, whether
 * it's open, what it runs on), and the server as the app saves it
 * (serverInfo, SERVERS-CONTRACT.md).
 */
@Resolver()
export class ServerResolver {
  private readonly startedAt: Date;
  private readonly version = packageVersion();
  private readonly runningAs = runningAs(process.env);

  constructor(
    clock: Clock,
    private readonly config: ConfigService<Env, true>,
    private readonly access: Access,
    private readonly info: ServerInfoService,
    private readonly database: Database,
  ) {
    // Made once, as the app starts.
    this.startedAt = clock.now();
  }

  @Query(() => ServerProcess, {
    description:
      'Added: the server process: when it started, its build, open access, and what it runs on.',
  })
  async server(): Promise<ServerProcess> {
    return {
      startedAt: this.startedAt,
      image: this.config.get('IMAGE', { infer: true }),
      openAccess: this.access.open,
      version: this.version,
      runningAs: this.runningAs,
      database: databaseIn(await this.databaseVersion(), {
        pglite: this.config.get('DATABASE', { infer: true }) === 'pglite',
        url: this.config.get('DATABASE_URL', { infer: true }),
      }),
    };
  }

  @Query(() => ServerInfo, {
    description:
      'This server as the app keeps it in its list: its stable id, name, platform, build, data sources and routes.',
  })
  async serverInfo(): Promise<ServerInfo> {
    const described = await this.info.describe();
    return {
      ...described,
      dataSources: described.dataSources.map((name) => DataSourceEnum[name]),
      routes: described.routes.map((route) => ({ ...route, kind: RouteKind[route.kind] })),
      previewOnly: this.access.previewOnly,
    };
  }

  /** `select version()`: "PostgreSQL 17.6 on x86_64…"; null with no database, or one not answering. */
  private async databaseVersion(): Promise<string | null> {
    if (!this.database.configured) {
      return null;
    }
    try {
      const result = await this.database.db.execute<{ version: string }>(sql`select version()`);
      return result.rows[0]?.version ?? null;
    } catch {
      return null;
    }
  }
}
