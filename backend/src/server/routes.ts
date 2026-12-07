// What serverInfo says about this server (SERVERS-CONTRACT.md, "Backend"):
// the data sources it offers and the routes the app may reach it by, worked out
// from the environment as plain functions (server-info.service.ts asks the
// database and Iroh for the rest).

export type DataSourceName = 'LIVE' | 'PREVIEW' | 'MOCK';
export type Platform = 'kubernetes' | 'docker' | 'macos' | 'other';

export interface Route {
  kind: 'URL' | 'IROH';
  /** An http(s) URL without a trailing slash, or an Iroh ticket. */
  address: string;
  label: string;
}

/** One entry of ROUTE_URLS: `label=url`. */
interface Entry {
  label: string;
  url: string;
}

const trimSlash = (url: string) => url.replace(/\/+$/u, '');

function parseEntry(raw: string): Entry | string {
  const at = raw.indexOf('=');
  if (at < 0) {
    return `ROUTE_URLS: “${raw.slice(0, 60)}” is not label=url`;
  }
  const label = raw.slice(0, at).trim();
  const url = raw.slice(at + 1).trim();
  if (label === '' || label.length > 60) {
    return `ROUTE_URLS: “${raw.slice(0, 60)}” needs a label of 1 to 60 characters before the =`;
  }
  if (!URL.canParse(url) || !/^https?:$/u.test(new URL(url).protocol)) {
    return `ROUTE_URLS: “${label}”'s address is not an http or https URL`;
  }
  return { label, url: trimSlash(url) };
}

/** ROUTE_URLS's entries, in order; empty entries (a trailing comma) are skipped. */
function entriesOf(value: string): (Entry | string)[] {
  return value
    .split(',')
    .map((each) => each.trim())
    .filter((each) => each !== '')
    .map((each) => parseEntry(each));
}

/** What's wrong with ROUTE_URLS, as a sentence, or undefined when it parses (env.ts). */
export function routeUrlsProblem(value: string): string | undefined {
  return entriesOf(value).find((each) => typeof each === 'string');
}

/** ROUTE_URLS as routes; an entry that doesn't parse is left out (env.ts refuses them at startup). */
export function parseRouteUrls(value: string | undefined): Route[] {
  return entriesOf(value ?? '')
    .filter((each): each is Entry => typeof each !== 'string')
    .map(({ label, url }) => ({ kind: 'URL', address: url, label }));
}

/**
 * The routes, in the order the app should try them: PUBLIC_URL (labelled
 * ROUTE_LABEL), then ROUTE_URLS', then the Iroh ticket when there is one. An
 * address given twice is listed once, first.
 */
export function routesOf(env: {
  publicUrl: string | undefined;
  routeLabel: string;
  routeUrls: string | undefined;
  ticket: string | null;
}): Route[] {
  const routes: Route[] = [
    ...(env.publicUrl === undefined
      ? []
      : [{ kind: 'URL' as const, address: trimSlash(env.publicUrl), label: env.routeLabel }]),
    ...parseRouteUrls(env.routeUrls),
    ...(env.ticket === null
      ? []
      : [{ kind: 'IROH' as const, address: env.ticket, label: 'Pairing' }]),
  ];
  return routes.filter(
    (route, index) => routes.findIndex((each) => each.address === route.address) === index,
  );
}

/**
 * The data sources the server offers: LIVE only with real flight data (a provider
 * and its key; without them, live would be the fake provider's flights,
 * which PREVIEW already is), PREVIEW always, MOCK while the AeroAPI mock is in the
 * app (it always is today: aeroapi-mock/mock-world.ts).
 */
export function dataSourcesOf(config: {
  realFlightData: boolean;
  mock: boolean;
}): DataSourceName[] {
  return [
    ...(config.realFlightData ? ['LIVE' as const] : []),
    'PREVIEW',
    ...(config.mock ? ['MOCK' as const] : []),
  ];
}

const PLATFORM_NAMES: Record<Platform, string> = {
  kubernetes: 'Kubernetes',
  docker: 'Docker',
  macos: 'Mac',
  other: 'Deplane',
};

/** SERVER_NAME, else the platform's own name. */
export function nameOf(serverName: string | undefined, platform: Platform): string {
  const given = serverName?.trim() ?? '';
  return given === '' ? PLATFORM_NAMES[platform] : given;
}
