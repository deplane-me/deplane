import { isApple, parseKey } from '@deplane/apns';
import { z } from 'zod';

import { CoreEnvSchema } from './core/env.js';
import { scheduleFrom } from './flights/poll-schedule.js';
import { servedUrl } from './pglite/served.js';
import { PREVIEW_ENV, providerIssues } from './preview/env.js';
import { underTest } from './providers/aeroapi/guard.js';
import { pushIssues } from './push/mode.js';
import { SERVER_ENV } from './server/env.js';
import { routeUrlsProblem } from './server/routes.js';

// Every environment variable the app reads, checked once at startup by
// ConfigModule (app.module.ts, as EnvSchema). A missing or malformed one stops
// the process with the variable's name, so a bad Deployment fails its rollout
// instead of a request failing later. platforms/kubernetes/deployment.yaml
// sets these in the cluster; .env.example (generated from this, by test/env-example.spec.ts)
// lists them for a local run.
//
// CoreEnvSchema (core/env.ts) has the ones every app reads: NODE_ENV,
// PORT, IMAGE, NODE_NAME, OTEL_SERVICE_NAME, LOG_LEVEL, DATABASE_URL
// (optional: without it, what needs the database answers 503), WEB_ROOT and
// RATE_LIMIT_PER_MINUTE. The app's own are below, each with a .describe()
// for .env.example.
const on = z.enum(['on', 'off']);

export const EnvSchema = CoreEnvSchema.extend({
  // 3375, "DEPL" on a phone's keypad, rather than CoreEnvSchema's 3000, which
  // so many other tools take on the same machine.
  PORT: z.coerce.number().int().min(1).max(65_535).default(3375).describe('Port to listen on'),
  HOST: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The address to listen on, e.g. 127.0.0.1 for this machine only (the Mac app). Unset: every interface',
    ),
  WEB_UI: on
    .default('on')
    .describe(
      'Whether the status page (frontend/dist, or WEB_ROOT) is served at /. Off: / is a 404, and /graphql, /api and /health answer as before, for a platform with its own UI (the Mac app)',
    ),
  OPEN_ACCESS: on
    .default('off')
    .describe(
      'Whether a request with no API key is let in, with full access. Off: every request needs a flights key, and the web UI asks you to sign in with a pairing code (the first start prints one) or an API key. On: the web UI needs no sign-in, so anyone who can reach the server can read and change everything the API offers, pairing phones and revoking keys among them, and the AeroAPI key and caps in Settings: only on a network you trust. A request that sends a key is still checked, and one over Iroh always needs a key',
    ),
  DATABASE: z
    .enum(['postgres', 'pglite'])
    .default('postgres')
    .describe(
      'Where the data lives: postgres (a server, at DATABASE_URL) or pglite (Postgres in this process, in PGLITE_DIR; DATABASE_URL unset)',
    ),
  PGLITE_DIR: z
    .string()
    .min(1)
    .default('./data/pglite')
    .describe(
      "With DATABASE=pglite: the directory the data is kept in, owned by one process at a time (relative to the backend's directory)",
    ),
  PGLITE_BACKUP_DIR: z
    .string()
    .min(1)
    .optional()
    .describe(
      'With DATABASE=pglite: where the daily backups go, the newest 7 kept. Unset: backups/ beside PGLITE_DIR',
    ),
  // PREVIEW_ONLY (preview/env.ts).
  ...PREVIEW_ENV,
  FLIGHT_PROVIDER: z
    .enum(['auto', 'fake', 'aeroapi'])
    .default('auto')
    .describe(
      'Where live flight data comes from: auto (FlightAware while there is a key, saved in Settings or AEROAPI_KEY, made-up flights while there is none, switching as a key is saved or removed), or always fake (made up) or aeroapi (FlightAware)',
    ),
  AEROAPI_KEY: z
    .string()
    .min(1)
    .optional()
    .describe(
      'FlightAware AeroAPI key, sent as x-apikey. Optional: a key saved in Settings (the web UI) is used over it',
    ),
  AEROAPI_BASE_URL: z
    .url()
    .default('https://aeroapi.flightaware.com/aeroapi')
    .describe("AeroAPI's base URL (the tests point it at a stub)"),
  AEROAPI_MONTHLY_CAP_USD: z.coerce
    .number()
    .positive()
    .default(5)
    .describe('The most the provider may cost in a (UTC) month; past it, only stored data'),
  AEROAPI_SEARCH_SHARE: z.coerce
    .number()
    .min(0)
    .max(1)
    .default(0.8)
    .describe(
      "The share of the cap searches and airports' conditions may use; the rest is kept for tracking saved flights",
    ),
  AEROAPI_HOURLY_CAP_USD: z.coerce
    .number()
    .min(0)
    .default(0.5)
    .describe(
      'The most the provider may cost in any 60 minutes, tracking included, so a runaway loop cannot spend the month; 0 turns it off',
    ),
  AEROAPI_DAILY_CAP_USD: z.coerce
    .number()
    .min(0)
    .default(2)
    .describe('The most the provider may cost in any 24 hours, tracking included; 0 turns it off'),
  AEROAPI_ALLOW_LOCAL: z
    .enum(['0', '1'])
    .optional()
    .describe(
      'Set to 1 to use FlightAware outside production: a local database forgets what has been spent, so the caps mean little there',
    ),
  AEROAPI_RESULT_SETS_PER_MINUTE: z.coerce
    .number()
    .int()
    .positive()
    .default(10)
    .describe("The provider's rate limit, in result sets a minute (Personal tier: 10)"),
  // FlightAware's AeroAPI licenses allow raw data to be stored 30 days from
  // receipt (docs/flightaware-data.md); the daily job clears it sooner.
  FLIGHTAWARE_RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(30, 'FLIGHTAWARE_RETENTION_DAYS can be at most 30: FlightAware’s licenses allow 30')
    .default(25)
    .describe(
      "Days FlightAware's raw data is kept from when it came, before the daily job clears it (docs/flightaware-data.md). At most 30",
    ),
  POLLER: on
    .default('on')
    .describe(
      "Whether this pod runs a job worker (Graphile Worker): polling the saved flights, sending pushes, starting Live Activities. Pods that don't still write the jobs",
    ),
  IROH: on
    .default('off')
    .describe(
      "Whether the app also answers over Iroh (IROH-CONTRACT.md): the phone reaches it by a pairing ticket, with no open port, through n0's relays and DNS. Off: nothing binds",
    ),
  PUBLIC_URL: z
    .url()
    .optional()
    .describe(
      'The https address the backend is reached at, put in pairing links (the phone redeems there when the link has no Iroh ticket). Unset: links carry only the code and the ticket',
    ),
  // ROUTE_LABEL, ROUTE_URLS, SERVER_NAME, PLATFORM, UPDATE_CHECK: what serverInfo says.
  ...SERVER_ENV,
  // The airports' layouts from OpenStreetMap (airport-layouts/, docs/airport-layouts.md).
  AIRPORT_LAYOUTS: on
    .default('on')
    .describe(
      "Whether the server fetches airports' terminal and gate layouts from OpenStreetMap (Overpass) and serves them (docs/airport-layouts.md). Off: no fetch, and every layout and gate place answers null",
    ),
  OVERPASS_URL: z
    .url()
    .default('https://overpass-api.de/api/interpreter')
    .describe("The Overpass API the layouts are fetched from (OpenStreetMap's data)"),
  PAIRING_BOOTSTRAP: on
    .optional()
    .describe(
      'Whether the first start prints a pairing code in the logs, while there is no flights key and no phone has ever paired. On unless under tests or CI',
    ),
  POLL_EVERY_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(5)
    .describe(
      "How often the job worker looks for jobs that have come due (a saved flight's poll, a push's retry); new pushes go at once",
    ),
  POLL_SCHEDULE_JSON: z
    .string()
    .optional()
    .describe(
      'A partial poll schedule (JSON) merged over the shipped one (flights/poll-schedule.ts): when saved flights are polled. Unset: the shipped table',
    ),
  PUSH: z
    .enum(['apns', 'relay', 'off'])
    .optional()
    .describe(
      'Where pushes go: apns (straight to Apple with APNS_KEY, for an app signed by the key’s team), relay (through a push relay, which holds the key: PUSH_RELAY_URL, else Deplane’s own, the one the App Store app needs), or off. Unset: apns with APNS_KEY, else relay (off on a Preview Server with no PUSH_RELAY_URL)',
    ),
  PUSH_RELAY_URL: z
    .url()
    .optional()
    .describe(
      'With PUSH=relay: the push relay’s address (relay/README.md); pushes are POSTed to its /v1/push. Unset: Deplane’s own, https://relay.deplane.me, which forwards to Apple and keeps nothing, for the App Store app only',
    ),
  PUSH_RELAY_PUBLIC_URL: z
    .url()
    .optional()
    .describe(
      'The same relay’s address as phones reach it, where the app asks it for handles (docs/PUSH-CONTRACT.md), when PUSH_RELAY_URL is one only this server reaches (http://relay:8080). Unset: PUSH_RELAY_URL',
    ),
  APNS_KEY: z
    .string()
    .min(1)
    .optional()
    .describe("The APNs auth key's text (the .p8, PEM), for PUSH=apns. Never in git"),
  APNS_KEY_ID: z.string().min(1).optional().describe("The APNs key's id, from Apple's portal"),
  APNS_TEAM_ID: z.string().min(1).optional().describe('The Apple developer team the key is from'),
  APNS_TOPIC: z
    .string()
    .min(1)
    .default('me.deplane.app')
    .describe("The app's bundle id, the topic alerts go to"),
  APNS_TOPICS: z
    .string()
    .optional()
    .describe(
      'More bundle ids of the same Apple team’s apps to push to besides APNS_TOPIC, comma-separated (me.deplane.app.dev): each phone registers the one its tokens are for. Through Deplane’s own relay only the App Store app gets pushes. Unset: only APNS_TOPIC',
    ),
  APNS_HOST: z
    .url()
    .optional()
    .describe(
      "Instead of Apple's push hosts, for both environments (the tests point it at a stub)",
    ),
}).superRefine((env, context) => {
  // PGlite's own server (pglite/start.ts) sets DATABASE_URL to itself once it
  // has started; any other is someone asking for both.
  if (
    env.DATABASE === 'pglite' &&
    env.DATABASE_URL !== undefined &&
    env.DATABASE_URL !== servedUrl()
  ) {
    context.addIssue({
      code: 'custom',
      path: ['DATABASE_URL'],
      message: 'DATABASE_URL must be unset with DATABASE=pglite (the data is in PGLITE_DIR)',
    });
  }
  // WEB_ROOT names a page to serve; WEB_UI=off says serve none.
  if (env.WEB_UI === 'off' && env.WEB_ROOT !== undefined) {
    context.addIssue({
      code: 'custom',
      path: ['WEB_ROOT'],
      message: 'WEB_ROOT must be unset with WEB_UI=off (no page is served)',
    });
  }
  [...apnsIssues(env), ...pushIssues(env), ...providerIssues(env)].forEach(([path, message]) => {
    context.addIssue({ code: 'custom', path: [path], message });
  });
  const routes = env.ROUTE_URLS === undefined ? undefined : routeUrlsProblem(env.ROUTE_URLS);
  if (routes !== undefined) {
    context.addIssue({ code: 'custom', path: ['ROUTE_URLS'], message: routes });
  }
  // A bad schedule stops the app starting, not a poll later.
  try {
    scheduleFrom(env.POLL_SCHEDULE_JSON);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    context.addIssue({ code: 'custom', path: ['POLL_SCHEDULE_JSON'], message });
  }
});

export type Env = z.infer<typeof EnvSchema>;

/**
 * What's wrong with the APNs settings: all three of key, key id and team, or
 * none; a key that's an EC private key; and never Apple's hosts under tests
 * or CI. The messages never quote the key.
 */
function apnsIssues(env: {
  APNS_KEY?: string | undefined;
  APNS_KEY_ID?: string | undefined;
  APNS_TEAM_ID?: string | undefined;
  APNS_HOST?: string | undefined;
}): [string, string][] {
  const given = [env.APNS_KEY, env.APNS_KEY_ID, env.APNS_TEAM_ID].filter(
    (value) => value !== undefined,
  ).length;
  if (given === 0) {
    return [];
  }
  const issues: [string, string][] = [];
  for (const name of ['APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID'] as const) {
    if (env[name] === undefined) {
      issues.push([name, `${name} is needed with the other APNS_ settings (all three, or none)`]);
    }
  }
  if (env.APNS_KEY !== undefined) {
    try {
      if (parseKey(env.APNS_KEY).asymmetricKeyType !== 'ec') {
        issues.push(['APNS_KEY', 'APNS_KEY is not an EC (ES256) private key']);
      }
    } catch {
      issues.push(['APNS_KEY', 'APNS_KEY is not a private key in PEM (the .p8 file’s text)']);
    }
  }
  if (underTest() && (env.APNS_HOST === undefined || isApple(env.APNS_HOST))) {
    issues.push(['APNS_HOST', 'APNs is refused under tests and CI: point APNS_HOST at a stub']);
  }
  return issues;
}
