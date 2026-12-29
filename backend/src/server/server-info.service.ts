import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { LIVE } from '../data-source.js';
import type { Env } from '../env.js';
import { PairingAddress } from '../pairing/address.service.js';
import { PROVIDERS, type Providers } from '../providers/provider.js';
import { apiVersionInfo } from './api-version.js';
import {
  nameOf,
  type Platform,
  type Route,
  routesOf,
  type DataSourceName,
  dataSourcesOf,
} from './routes.js';
import { ServerId } from './server-id.service.js';

/** What serverInfo answers, and what POST /api/pair's 200 carries as `server`. */
export interface ServerDescription {
  id: string;
  name: string;
  platform: Platform;
  /** The build: the image tag CI baked in (IMAGE), as GET /api/info's `build`. */
  build: string;
  /** The build again, by iOS 1.0's name: it can't read a pairing answer without it (docs/api-versioning.md). */
  version: string;
  /** The API this server speaks, and the oldest app API it answers (api-version.ts). */
  apiVersion: number;
  oldestApiVersion: number;
  /** The release people see (api-version.ts's releaseOf): "0.1.0", or "0.1.1-dev" from main. */
  release: string;
  dataSources: DataSourceName[];
  routes: Route[];
}

/**
 * This server as the app keeps it in its list of servers (SERVERS-CONTRACT.md):
 * its id from the database (server-id.service.ts), its name and platform from the environment, its
 * build (IMAGE, as GET /api/info's `build`), its API version and release
 * (api-version.ts, docs/api-versioning.md), the data sources it offers and
 * the routes it's reached by (routes.ts).
 */
@Injectable()
export class ServerInfoService {
  constructor(
    private readonly serverId: ServerId,
    private readonly config: ConfigService<Env, true>,
    private readonly address: PairingAddress,
    @Inject(PROVIDERS) private readonly providers: Providers,
  ) {}

  /** The id, made once for this database and kept. */
  id(): Promise<string> {
    return this.serverId.id();
  }

  async describe(): Promise<ServerDescription> {
    const get = <K extends keyof Env>(key: K) => this.config.get(key, { infer: true });
    const platform = get('PLATFORM');
    // A Preview Server offers the preview only (preview/preview.ts).
    const full = get('PREVIEW_ONLY') !== 'on';
    const dataSources = dataSourcesOf({
      // Live's provider now: AeroAPI with a key (Settings' or AEROAPI_KEY; FLIGHT_PROVIDER=auto
      // switches as one is saved or removed); never on a Preview Server.
      realFlightData: full && this.providers.for(LIVE).name === 'aeroapi',
      // The AeroAPI mock is always in the app (aeroapi-mock/mock-world.ts), but a Preview Server's.
      mock: full,
    });
    return {
      id: await this.id(),
      name: nameOf(get('SERVER_NAME'), platform),
      platform,
      build: get('IMAGE'),
      version: get('IMAGE'),
      ...apiVersionInfo(),
      dataSources,
      routes: routesOf({
        publicUrl: get('PUBLIC_URL'),
        routeLabel: get('ROUTE_LABEL'),
        routeUrls: get('ROUTE_URLS'),
        ticket: await this.address.ticket(),
      }),
    };
  }
}
