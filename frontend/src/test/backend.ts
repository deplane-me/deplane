// The backend, as the app's tests stub it (app.spec.tsx): what it would
// answer to POST /graphql (by the operation's name) and GET /api/events (a
// stream the test writes to).

import { guideResponse, isGuide } from './guide.ts';

export interface Asked {
  query: string;
  variables?: Record<string, unknown>;
  mode: string | undefined;
}

const bodyOf = (init: RequestInit | undefined): string =>
  typeof init?.body === 'string' ? init.body : '{"query":""}';

export const operation = (query: string) => /(?:query|mutation)\s+(\w+)/u.exec(query)?.[1] ?? '';

/** 2026-11-28T07:30:00Z: the tracked flight is in the air; its next poll in 4 min. */
export const NOW = Date.parse('2026-11-28T07:30:00Z');

/**
 * What a member may ask, by operation (backend/src/users/member-guard.ts's
 * fields, as the page's documents use them): anything else answers a member
 * FORBIDDEN, as the backend does.
 */
const MEMBER_OPERATIONS = new Set([
  'Viewer',
  'KeyCheck',
  'TrackedFlights',
  'FlightList',
  'FlightDetail',
  'FlightCalls',
  'OverviewFlights',
  'AddFlight',
  'RemoveFlight',
  'CreatePairing',
  'PairingStatus',
]);

/** The backend's FORBIDDEN for a member (docs/api.md, "Who's asking"). */
export const ONLY_ADMIN = 'Only this server’s admin can do this.';

/** The backend, as the page asks it. */
export function backend() {
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const encoder = new TextEncoder();
  const self = {
    asked: [] as Asked[],
    events: [] as { url: string; send: (text: string) => void }[],
    eventsRefused: false,
    /** The website's key guide can't be reached (offline). */
    guideOffline: false,
    redeemed: false,
    full: false,
    /** viewer.canManageServer: false as on a Preview Server, which refuses the admin fields. */
    canManageServer: true,
    /** viewer.role: MEMBER is a friend the owner invited, refused all but MEMBER_OPERATIONS. */
    role: 'OWNER' as 'OWNER' | 'MEMBER',
    devices: [
      {
        keyId: 'k1',
        name: 'phone: Dale’s iPhone',
        createdAt: '',
        lastUsedAt: null,
        current: false,
      },
      { keyId: 'k2', name: 'phone: old', createdAt: '', lastUsedAt: null, current: false },
    ],
    flights: [
      {
        id: 'UAL60-KSFO-2026-11-27',
        number: '60',
        airline: { iata: 'UA', icao: 'UAL' },
        phase: 'EN_ROUTE',
        nextPollAt: new Date(NOW + 4 * 60_000 + 5000).toISOString(),
        progress: 0.4,
        origin: { iata: 'SFO', icao: 'KSFO' },
        destination: { iata: 'MEL', icao: 'YMML' },
        departure: {
          scheduledOut: '2026-11-28T06:55:00Z',
          estimatedOut: null,
          timeZone: 'America/Los_Angeles',
        },
      },
    ],
    answer(asked: Asked): unknown {
      self.asked.push(asked);
      const answers: Record<string, () => unknown> = {
        Server: () => ({
          server: {
            startedAt: new Date(NOW - (3 * 86_400 + 4 * 3600) * 1000).toISOString(),
            image: '42-abc1234',
            openAccess: self.keys === null,
          },
          serverInfo: {
            platform: 'docker',
            release: '0.1.0',
            updates: { status: 'UP_TO_DATE', latest: null, problem: null },
          },
        }),
        Viewer: () => ({
          viewer: {
            id: null,
            userId: self.role === 'OWNER' ? 'u-owner' : 'u-sam',
            name: self.role === 'OWNER' ? 'Owner' : 'Sam',
            role: self.role,
            canManageServer: self.canManageServer && self.role === 'OWNER',
          },
        }),
        KeyCheck: () => ({ viewer: { userId: 'u-owner' } }),
        ServerDetails: () => ({
          server: {
            image: '42-abc1234',
            version: '0.1.0',
            runningAs: 'Docker',
            database: 'PostgreSQL 17.6',
            openAccess: self.keys === null,
          },
          serverInfo: {
            platform: 'docker',
            release: '0.1.0',
            uptime: { percent: 99.9648, recordingSince: '2026-10-01T00:00:00Z' },
            updates: { status: 'UP_TO_DATE', latest: null, problem: null },
          },
        }),
        UsageSummary: () => ({
          usage: {
            month: '2026-11',
            spentUsd: 1.42,
            capUsd: 5,
            exhausted: false,
            provider: 'aeroapi',
            flightData: { id: 'aeroapi', name: 'FlightAware', madeUp: false },
          },
          serverInfo: { realFlightData: { name: 'FlightAware' } },
        }),
        TrackedFlights: () => ({ myFlights: { flights: self.flights } }),
        PairedDevices: () => ({ pairedDevices: self.devices }),
        PushSettings: () => ({
          pushSettings: {
            mode: 'OFF',
            topic: 'me.deplane.app',
            relayUrl: null,
            ours: false,
            relay: null,
          },
        }),
        Telemetry: () => ({
          telemetry: { enabled: false, traces: null, logs: null, metrics: null },
        }),
        PairingStatus: () => ({
          pairing: {
            id: 'pairing-1',
            expiresAt,
            redeemedAt: self.redeemed ? new Date().toISOString() : null,
            deviceName: self.redeemed ? 'Dale’s iPhone' : null,
          },
        }),
        RevokePairedDevice: () => {
          self.devices = self.devices.filter((each) => each.keyId !== asked.variables?.['keyId']);
          return { revokePairedDevice: true };
        },
      };
      if (self.role === 'MEMBER' && !MEMBER_OPERATIONS.has(operation(asked.query))) {
        return { data: null, errors: [{ message: ONLY_ADMIN, extensions: { code: 'FORBIDDEN' } }] };
      }
      if (operation(asked.query) === 'CreatePairing') {
        return self.full
          ? { errors: [{ message: 'This key already has 5 pairing codes waiting.' }] }
          : {
              data: {
                createPairing: {
                  id: 'pairing-1',
                  code: 'K7QM-3XPD-9T4B',
                  link: 'deplane://pair?code=K7QM-3XPD-9T4B',
                  expiresAt,
                },
              },
            };
      }
      return { data: answers[operation(asked.query)]?.() ?? null };
    },
    /** With OPEN_ACCESS off: the keys the server takes; null for open access (no key needed). */
    keys: null as string[] | null,
    /** POST /api/pair: the codes that work, each for the key it trades for; then used. */
    codes: {} as Record<string, string>,
    /** POST /api/pair refuses everything with RATE_LIMITED. */
    pairLimited: false,
    /** What POST /api/pair was sent. */
    paired: [] as unknown[],
    pair(init: RequestInit | undefined): Response {
      // What api/sign-in.ts sends.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const body = JSON.parse(bodyOf(init)) as { code: string };
      self.paired.push(body);
      if (self.pairLimited) {
        return Response.json({ error: 'RATE_LIMITED' }, { status: 429 });
      }
      const apiKey = self.codes[body.code];
      if (apiKey === undefined) {
        return Response.json({ error: 'INVALID_CODE' }, { status: 400 });
      }
      delete self.codes[body.code];
      self.keys?.push(apiKey);
      return Response.json({ apiKey, keyId: 'k-browser', ticket: null, url: null, server: {} });
    },
    /** Whether the server lets a request with these headers in. */
    allows(headers: Record<string, string>): boolean {
      const sent = headers['Authorization']?.replace(/^Bearer /u, '');
      return sent === undefined ? self.keys === null : (self.keys ?? []).includes(sent);
    },
    fetch: (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
      // The website's key guide (components/setup/guide.ts), not the backend.
      if (isGuide(url)) {
        return self.guideOffline
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(guideResponse());
      }
      if (url.endsWith('/api/pair')) {
        return Promise.resolve(self.pair(init));
      }
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const sentHeaders = (init?.headers ?? {}) as Record<string, string>;
      if (!self.allows(sentHeaders)) {
        // As the backend refuses: GraphQL's UNAUTHENTICATED, REST's 401.
        return Promise.resolve(
          Response.json(
            { errors: [{ message: 'A valid API key is required (Authorization: Bearer <key>).' }] },
            { status: 401 },
          ),
        );
      }
      if (url.includes('/api/events')) {
        if (self.eventsRefused) {
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        const body = new ReadableStream<Uint8Array>({
          start: (controller) => {
            controller.enqueue(encoder.encode(': connected\n\n'));
            self.events.push({
              url,
              send: (text) => {
                controller.enqueue(encoder.encode(text));
              },
            });
            init?.signal?.addEventListener('abort', () => {
              controller.error(new DOMException('Aborted', 'AbortError'));
            });
          },
        });
        return Promise.resolve(new Response(body));
      }
      // What api/graphql.ts sends.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const body = JSON.parse(bodyOf(init)) as Omit<Asked, 'mode'>;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const headers = (init?.headers ?? {}) as Record<string, string>;
      return Promise.resolve(
        Response.json(self.answer({ ...body, mode: headers['X-Flights-Mode'] })),
      );
    },
  };
  return self;
}
