import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

// The server as the app keeps it in its list of servers (SERVERS-CONTRACT.md),
// and the process answering (added), for whatever shows its status: the web
// UI's sidebar ("Running · up 3 d 4 h", "Open on your network").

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

  @Field({
    description:
      'The build: the image tag CI baked in (IMAGE), as GET /api/info’s `build`: “0.1.0” from a release, “92-abc1234” from main, `unknown` from a build by hand. For showing, never for comparing.',
  })
  build: string;

  @Field({
    deprecationReason: 'Use build, or release to show people. Kept for iOS 1.0.',
  })
  version: string;

  @Field({
    description:
      'Added: the release people see, where build is the image: “0.1.0” from a release, “0.1.1-dev” from a build of main (docs/releasing.md), backend/package.json’s version from a build by hand; `unknown` if it can’t be read.',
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

  @Field(() => Date, { description: 'Added: when the process answering started.' })
  startedAt: Date;

  @Field({
    description:
      'Added: OPEN_ACCESS=on: a request with no API key is let in, with full access (anyone who can reach the server).',
  })
  openAccess: boolean;
}

@ObjectType({
  description:
    'Added: how far this server is set up, for the web UI’s setup panel, beside serverInfo.previewOnly and flightAwareSettings.keySet. Same in every data source.',
})
export class SetupStatus {
  @Field(() => Int, {
    description:
      'Phones with a key that still works: paired by a pairing code, or keyed by hand with a key named `phone` (docs/development.md). Other keys made by the CLI, scripts or the Mac app don’t count.',
  })
  phonesPaired: number;

  @Field(() => Int, { description: 'Flights saved in the LIVE data source (real flights).' })
  liveFlights: number;
}
