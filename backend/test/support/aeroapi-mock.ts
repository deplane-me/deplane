import request from 'supertest';
import { z } from 'zod';

import { minutes } from '../../src/time.js';
import type { TestApp } from './app.js';

// The AeroAPI mock's e2e tests' helpers (src/aeroapi-mock/, TEST-PLAN.md
// levels 3 and 4): its HTTP surface at /api/aeroapi-mock, with X-Mock-Now,
// and the mock data source (X-Flights-Mode: mock) over GraphQL, its answers parsed
// into what the tests read. Each takes the test app as a function, since a
// test file starts a new one for each test.

/** Noon in San Francisco on Fri 27 Nov 2026: startApp's clock. */
export const NOW = '2026-11-27T20:00:00Z';
export const DATE = '2026-11-27';

type App = () => TestApp;

const RecordsSchema = z.array(z.record(z.string(), z.unknown()));

/** An answer of AeroAPI's: an object, its lists named. */
const AnswerSchema = z.looseObject({
  flights: RecordsSchema.optional(),
  scheduled: RecordsSchema.optional(),
});

/** An answer of the admin API's: an object. */
const AdminSchema = z.record(z.string(), z.unknown());

const RequestsSchema = z.array(
  z.object({ now: z.string(), path: z.string(), status: z.number(), resultSets: z.number() }),
);

/** A flight as the admin API shows it: what the tests read of it. */
const MadeSchema = z.object({
  flight: z.object({ faFlightId: z.string(), scheduledOut: z.string() }),
});

const ViewSchema = MadeSchema.extend({
  served: z.array(z.unknown()),
  transitions: z.array(
    z.object({ from: z.string(), to: z.string(), rewound: z.boolean(), allowed: z.boolean() }),
  ),
});

const DaySchema = z.array(z.looseObject({ ident: z.string(), status: z.string().optional() }));

const GqlSchema = z.object({ data: z.unknown(), errors: z.unknown().optional() });

/** What the tests read of a flight in the mock data source. */
interface Seen {
  id: string;
  phase: string;
  nextPollAt: string | null;
  departure: Record<string, string | null>;
  arrival: Record<string, string | null>;
  destination: { iata: string };
  divertedTo: { iata: string } | null;
  changes: { field: string; text: string }[];
}

const FIELDS = `id phase progress nextPollAt
  departure { gate scheduledOut estimatedOut actualOut actualOff timeZone }
  arrival { gate baggage estimatedOn actualOn estimatedIn actualIn timeZone }
  destination { iata } divertedTo { iata }
  changes { field text }`;

/** The minutes from an event to when it was first seen; NaN for never. */
export const lag = (event: string, seen: string | undefined) =>
  seen === undefined ? Number.NaN : (Date.parse(seen) - Date.parse(event)) / 60_000;

/** The polls after a phase was first seen (all of them if it never was). */
export const pollsAfter = (
  followed: { firstSeen: Map<string, string>; polledAt: string[] },
  phase: string,
) => followed.polledAt.filter((at) => at > (followed.firstSeen.get(phase) ?? ''));

/** What AeroAPI charges a result set of a path (prices.ts's, by endpoint). */
export const priceOf = (path: string) => {
  if (path.startsWith('/schedules/')) {
    return 0.02;
  }
  if (path.endsWith('/delays')) {
    return 0.01;
  }
  return path.startsWith('/flights/') ? 0.005 : 0.015;
};

/** With the key, and X-Mock-Now; null for none (the backend's clock). */
function authed(app: App, call: request.Test, now: string | null) {
  const withKey = call.set('Authorization', `Bearer ${app().key}`);
  return now === null ? withKey : withKey.set('X-Mock-Now', now);
}

/** The mock's HTTP surface: AeroAPI under /aeroapi, and the admin API, its answers parsed. */
export function mockApi(app: App) {
  const raw = (path: string, now: string | null) =>
    authed(app, request(app().app.getHttpServer()).get(`/api/aeroapi-mock${path}`), now);
  /** An admin API answer at NOW, which must be a 200; its body, to parse. */
  const ok = async (path: string): Promise<unknown> => {
    const response = await raw(path, NOW);
    expect(response.status).toBe(200);
    return response.body;
  };
  return {
    /** AeroAPI as the mock answers it: GET /aeroapi/…. */
    get: async (path: `/aeroapi${string}`, now: string | null = NOW) => {
      const response = await raw(path, now);
      return { status: response.status, body: AnswerSchema.parse(response.body) };
    },
    /** The admin API: a GET. */
    admin: async (path: string, now: string | null = NOW) => {
      const response = await raw(path, now);
      return { status: response.status, body: AdminSchema.parse(response.body) };
    },
    post: async (path: string, body: object = {}, now: string | null = NOW) => {
      const call = request(app().app.getHttpServer()).post(`/api/aeroapi-mock${path}`);
      const response = await authed(app, call.send(body), now);
      return { status: response.status, body: AdminSchema.parse(response.body) };
    },
    /** The flight POST /flights made: its id and when it leaves. */
    made: (answer: { body: unknown }) => MadeSchema.parse(answer.body).flight,
    view: async (id: string) => ViewSchema.parse(await ok(`/flights/${id}`)),
    requests: async (query = '') => RequestsSchema.parse(await ok(`/requests${query}`)),
    day: async (on: string) => DaySchema.parse(await ok(`/flights?on=${on}`)),
    transitions: async (query = '') => z.array(z.unknown()).parse(await ok(`/transitions${query}`)),
  };
}

/** GraphQL in the mock data source; no errors. */
const mockGql =
  (app: App) =>
  async <T>(query: string, variables?: Record<string, unknown>): Promise<T> => {
    const response = await request(app().app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${app().key}`)
      .set('X-Flights-Mode', 'mock')
      .send({ query, variables });
    const { data, errors } = GqlSchema.parse(response.body);
    expect(errors).toBeUndefined();
    // The caller names the shape of the data its query asks for.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return data as T;
  };

const read = async (app: App, id: string) =>
  (
    await mockGql(app)<{ flight: Seen }>(`query($id: ID!) { flight(id: $id) { ${FIELDS} } }`, {
      id,
    })
  ).flight;

/** Finds a UA number in the mock data source on DATE and saves it; its id. */
async function save(app: App, number: string) {
  const gql = mockGql(app);
  const found = await gql<{ flightsByNumber: { id: string }[] }>(
    `{ flightsByNumber(airline: "UA", number: "${number}", on: "${DATE}") { id } }`,
  );
  const id = found.flightsByNumber[0]?.id ?? '';
  expect(id).toBe(`UAL${number}-KSFO-${DATE}`);
  await gql(`mutation { addFlight(id: "${id}") { id } }`);
  return id;
}

/** Polls every minute until `until`: each phase as first seen, when it polled, and the flight at the end. */
async function follow(app: App, id: string, until: string) {
  const t = app();
  const firstSeen = new Map<string, string>();
  const polledAt: string[] = [];
  let last = await read(app, id);
  firstSeen.set(last.phase, t.clock.now().toISOString());
  while (t.clock.now() < new Date(until)) {
    t.clock.advance(minutes(1));
    if ((await t.poll()) > 0) {
      polledAt.push(t.clock.now().toISOString());
      last = await read(app, id);
      if (!firstSeen.has(last.phase)) {
        firstSeen.set(last.phase, t.clock.now().toISOString());
      }
    }
  }
  return { firstSeen, polledAt, last };
}

/** The mock data source over GraphQL: its flights found, saved and followed poll by poll. */
export function mockWorld(app: App) {
  return {
    gql: mockGql(app),
    save: (number: string) => save(app, number),
    follow: (id: string, until: string) => follow(app, id, until),
    /** Finds the number in the mock data source, saves it, and follows it until `until`. */
    track: async (number: string, until: string) => {
      const id = await save(app, number);
      return { id, ...(await follow(app, id, until)) };
    },
  };
}
