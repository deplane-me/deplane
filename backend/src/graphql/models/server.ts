import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// The server itself (added), for whatever shows its status: the web UI's
// sidebar ("Running · up 3 d 4 h", "Open on your network").

@ObjectType({ description: 'The server process answering: since when, which build, who may ask.' })
export class ServerProcess {
  @Field(() => Date, { description: 'When this process started answering.' })
  startedAt: Date;

  @Field({ description: 'The build: the image tag CI baked in (IMAGE), or `unknown`.' })
  image: string;

  @Field({
    description:
      'OPEN_ACCESS=on: a request with no API key is let in, with full access (anyone who can reach the server).',
  })
  openAccess: boolean;

  @Field(() => String, {
    nullable: true,
    description: 'Added: the backend’s package version, 0.1.0; null when unknown.',
  })
  version: string | null;

  @Field({
    description:
      'Added: what it runs as, in words: “Kubernetes · pod deplane-7c9d4b-x2k8q”, “macOS · home-mini”.',
  })
  runningAs: string;

  @Field({
    description:
      'Added: the database, in words: “PostgreSQL 17.6 · deplane-db-rw” (never its user or password), “PGlite (PostgreSQL 17.4) in this process”.',
  })
  database: string;
}

// The server as the app keeps it in its list of servers (SERVERS-CONTRACT.md).

export enum DataSourceEnum {
  LIVE = 'LIVE',
  PREVIEW = 'PREVIEW',
  MOCK = 'MOCK',
}
registerEnumType(DataSourceEnum, {
  name: 'DataSource',
  description:
    'Where a request’s flights come from, picked by X-Flights-Mode: LIVE (real flight data: serverInfo.flightData), PREVIEW (made-up flights, free) or MOCK (the AeroAPI mock).',
});

export enum RouteKind {
  URL = 'URL',
  IROH = 'IROH',
}
registerEnumType(RouteKind, {
  name: 'RouteKind',
  description: 'How a route reaches the server: an http(s) URL, or an Iroh ticket.',
});

@ObjectType({ description: 'One way the app can reach this server.' })
export class ServerRoute {
  @Field(() => RouteKind)
  kind: RouteKind;

  @Field({ description: 'An https/http URL, or an Iroh ticket.' })
  address: string;

  @Field({
    description:
      '“Local network”, “Home network”, “Pairing” (the Iroh route: users only ever hear of pairing), or what the environment says.',
  })
  label: string;
}

@ObjectType({
  description: 'This server, as the app saves it: who it is, what it offers, how to reach it.',
})
export class ServerInfo {
  @Field(() => ID, {
    description:
      'Stable for this server’s database: made once and kept there, the same across restarts, upgrades and a new Iroh key.',
  })
  id: string;

  @Field({ description: 'SERVER_NAME, else a name for the platform.' })
  name: string;

  @Field({ description: 'PLATFORM: kubernetes, docker, macos or other.' })
  platform: string;

  @Field({ description: 'The build, as `server { image }` reports it (IMAGE).' })
  version: string;

  @Field(() => Int, {
    description:
      'Added: the API this server speaks, a whole number bumped only by a change that would break an app (docs/api-versioning.md). A server without it is API 0.',
  })
  apiVersion: number;

  @Field(() => Int, {
    description:
      'Added: the oldest app API this server still answers. An app built for an API below it must be updated (APP_TOO_OLD).',
  })
  oldestApiVersion: number;

  @Field({
    description:
      'Added: the release people see, where version is the build: “0.1.0” from a release, “0.1.1-dev” from a build of main (docs/releasing.md), backend/package.json’s version from a build by hand; `unknown` if it can’t be read.',
  })
  release: string;

  @Field(() => [DataSourceEnum], {
    description:
      'The data sources the server offers. LIVE only with real flight data configured (flightData, with its key); PREVIEW always; MOCK while the AeroAPI mock is on. A Preview Server: [PREVIEW].',
  })
  dataSources: DataSourceEnum[];

  @Field(() => [ServerRoute], {
    description:
      'PUBLIC_URL (labelled ROUTE_LABEL, “Local network” by default), each of ROUTE_URLS, and the Iroh ticket with IROH=on, in the order to try them.',
  })
  routes: ServerRoute[];

  @Field({
    description:
      'Added: a Preview Server (PREVIEW_ONLY=on): preview flights only, every request answered in PREVIEW, its settings refused (PREVIEW_ONLY).',
  })
  previewOnly: boolean;
}

@ObjectType({
  description:
    'Added: how far this server is set up, for the web UI’s setup panel and preview strip. Same in every data source.',
})
export class SetupStatus {
  @Field({ description: 'A Preview Server (PREVIEW_ONLY=on): no setup to do, and none possible.' })
  previewOnly: boolean;

  @Field({
    description:
      'A FlightAware key is configured (Settings’ or AEROAPI_KEY); always false on a Preview Server.',
  })
  keySet: boolean;

  @Field(() => Int, {
    description:
      'Phones with a key that still works: paired by a pairing code, or keyed by hand with a key named `phone` (docs/development.md). Other keys made by the CLI, scripts or the Mac app don’t count.',
  })
  phonesPaired: number;

  @Field(() => Int, { description: 'Flights saved in the LIVE data source (real flights).' })
  liveFlights: number;
}
