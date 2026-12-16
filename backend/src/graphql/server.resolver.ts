import type { Type } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';

import { Access } from '../access/access.js';
import { Clock } from '../clock.js';
import { ServerInfoService } from '../server/server-info.service.js';
import { DataSourceEnum, RouteKind, ServerInfo } from './models/server.js';
import { ServerHostResolver } from './server-host.resolver.js';

/**
 * The server as the app saves it (serverInfo, SERVERS-CONTRACT.md), with
 * the process answering (added): since when it's up and whether it's open.
 * What it runs on is server-host.resolver.ts's, for whoever manages it.
 */
@Resolver(() => ServerInfo)
class ServerResolver {
  private readonly startedAt: Date;

  constructor(
    clock: Clock,
    private readonly access: Access,
    private readonly info: ServerInfoService,
  ) {
    // Made once, as the app starts.
    this.startedAt = clock.now();
  }

  @Query(() => ServerInfo, {
    description:
      'This server as the app keeps it in its list: its stable id, name, platform, build, data sources and routes; and the process answering.',
  })
  async serverInfo(): Promise<ServerInfo> {
    const described = await this.info.describe();
    return {
      ...described,
      dataSources: described.dataSources.map((name) => DataSourceEnum[name]),
      routes: described.routes.map((route) => ({ ...route, kind: RouteKind[route.kind] })),
      previewOnly: this.access.previewOnly,
      startedAt: this.startedAt,
      openAccess: this.access.open,
    };
  }
}

/** serverInfo's root and its host fields. */
export const SERVER_RESOLVERS: Type[] = [ServerResolver, ServerHostResolver];
