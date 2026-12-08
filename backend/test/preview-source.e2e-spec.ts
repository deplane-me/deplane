import { sql } from 'drizzle-orm';
import request from 'supertest';

import { Database } from '../src/core/database/index.js';
import { days, hours, minutes } from '../src/time.js';
import { CONDITIONS_ON, startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber, flight } from './support/queries.js';

// Preview mode, end to end on the fake provider: X-Flights-Mode picks the data source,
// the two never see each other's flights, the preview is seeded once a day,
// polled like live, and free. At noon in San Francisco on Fri 27 Nov 2026
// (startApp's clock).
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const MINE = '{ myFlights { flights { id saved source } past { id } } }';
interface Mine {
  myFlights: { flights: { id: string; saved: boolean; source: string }[]; past: { id: string }[] };
}

/** The seed at noon (providers/fake/preview.spec.ts says why each). */
const SEEDED = [
  'ASA330-KSEA-2026-11-26',
  'UAL60-KSFO-2026-11-26',
  'UAL2012-KEWR-2026-11-27',
  'AAL100-KJFK-2026-11-27',
  'UAL60-KSFO-2026-11-27',
];
const SEEDED_PAST = ['DAL671-KJFK-2026-11-25', 'SWA1234-KMDW-2026-11-25'];

/** The ids in my flights, as a data source has them. */
async function ids(gql: TestApp['gql']) {
  const { data } = await gql<Mine>(MINE);
  return {
    flights: data.myFlights.flights.map((each) => each.id),
    past: data.myFlights.past.map((each) => each.id),
  };
}

describe('preview mode (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp(undefined, CONDITIONS_ON);
  });

  afterEach(async () => {
    await t.close();
  });

  const raw = (headers: Record<string, string>) =>
    request(t.app.getHttpServer())
      .post('/graphql')
      .set(headers)
      .send({ query: '{ usage { provider } }' });

  describe('the header', () => {
    it('answers live without it or with live, the preview with preview, one key for both', async () => {
      const auth = { Authorization: `Bearer ${t.key}` };
      for (const [headers, provider] of [
        [auth, 'fake'],
        [{ ...auth, 'X-Flights-Mode': 'live' }, 'fake'],
        [{ ...auth, 'X-Flights-Mode': 'preview' }, 'fake'],
      ] as const) {
        const response = await raw(headers);
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ data: { usage: { provider } } });
      }
    });

    it('refuses any other value as BAD_INPUT, saying what it can be', async () => {
      const response = await raw({ Authorization: `Bearer ${t.key}`, 'X-Flights-Mode': 'test' });
      expect(response.status).toBe(400);
      const body: unknown = response.body;
      expect(body).toMatchObject({
        errors: [
          {
            message: 'X-Flights-Mode can be “live”, “preview” or “mock”, not “test”.',
            extensions: { code: 'BAD_INPUT' },
          },
        ],
      });
    });

    it('still wants a valid key first: 401 in the preview too', async () => {
      const response = await raw({ Authorization: 'Bearer sk_wrong', 'X-Flights-Mode': 'preview' });
      expect(response.status).toBe(401);
      const body: unknown = response.body;
      expect(body).toMatchObject({ errors: [{ extensions: { code: 'UNAUTHENTICATED' } }] });
      const odd = await raw({ 'X-Flights-Mode': 'nonsense' });
      expect(odd.status).toBe(401);
    });
  });

  describe('two data sources', () => {
    it('keeps flights saved in live out of the preview, and the preview’s out of live', async () => {
      await addFlight(t, 'TAP202-KEWR-2026-11-27');
      expect((await ids(t.preview)).flights).not.toContain('TAP202-KEWR-2026-11-27');
      // Never stored in the preview, so not there at all (a read asks no provider).
      expect(
        (await flight({ ...t, gql: t.preview }, 'TAP202-KEWR-2026-11-27')).data.flight,
      ).toBeNull();
      await addFlight({ ...t, gql: t.preview }, 'UAL2113-KSFO-2026-11-27');
      expect(await ids(t.gql)).toEqual({ flights: ['TAP202-KEWR-2026-11-27'], past: [] });
      expect((await flight(t, 'UAL2113-KSFO-2026-11-27')).data.flight).toBeNull();
    });

    it('has the same flight in both, each with its own data', async () => {
      // UA 2012 saved in both 4 hours before it leaves Newark; only live's is polled on.
      t.clock.set('2026-11-27T18:00:00Z');
      await addFlight(t, 'UAL2012-KEWR-2026-11-27');
      await addFlight({ ...t, gql: t.preview }, 'UAL2012-KEWR-2026-11-27');
      const rows = await t.app
        .get(Database)
        .db.execute<{ data_source: string }>(
          sql`select data_source from flight_legs where flight_number = '2012' order by data_source`,
        );
      expect(rows.rows).toEqual([{ data_source: 'live' }, { data_source: 'preview' }]);
      await t.app
        .get(Database)
        .db.execute(sql`update tracking set next_poll_at = null where data_source = 'preview'`);
      t.clock.set('2026-11-27T21:10:00Z');
      expect(await t.poll()).toBe(1);
      // Live's has its gate (moved an hour before); the preview's, not polled, none yet.
      const gates = await t.app
        .get(Database)
        .db.execute<{ data_source: string; dep_gate: string | null }>(
          sql`select l.data_source, s.dep_gate from flight_state s join flight_legs l on l.id = s.leg_id
            where l.flight_number = '2012' order by l.data_source`,
        );
      expect(gates.rows).toEqual([
        { data_source: 'live', dep_gate: 'C93' },
        { data_source: 'preview', dep_gate: null },
      ]);
    });

    it('caches searches and airports’ conditions per data source', async () => {
      await byNumber(t, 'UA', '60');
      const live = await t.calls('live');
      await byNumber({ ...t, gql: t.preview }, 'UA', '60');
      // The preview asked its own provider: live's cached search wasn't its answer.
      expect(await t.calls('live')).toBe(live);
      expect(await t.calls('preview')).toBeGreaterThan(0);
      // A preview flight's poll (with the seeded ones due) stores the preview's conditions at SFO.
      await addFlight({ ...t, gql: t.preview }, 'UAL2118-KSFO-2026-11-27');
      t.clock.set('2026-11-27T21:00:00Z');
      await Promise.all([t.poll(), t.poll(), t.poll()]);
      const sfo = '{ airportConditions(codes: ["SFO"]) { airport { iata } } }';
      const preview = await t.preview<{ airportConditions: unknown[] }>(sfo);
      expect(preview.data.airportConditions).toEqual([{ airport: { iata: 'SFO' } }]);
      const real = await t.gql<{ airportConditions: unknown[] }>(sfo);
      expect(real.data.airportConditions).toEqual([]);
      expect(await t.calls('live')).toBe(live);
    });
  });

  describe('the seed', () => {
    it('saves the fake’s interesting flights on the preview’s first request, once', async () => {
      expect(await ids(t.preview)).toEqual({ flights: SEEDED, past: SEEDED_PAST });
      // Every one a stored, saved flight, from the fake.
      const { data } = await t.preview<Mine>(MINE);
      expect(
        new Set(data.myFlights.flights.map((each) => [each.saved, each.source].join())),
      ).toEqual(new Set(['true,fake']));
      const calls = await t.calls('preview');
      expect(await ids(t.preview)).toEqual({ flights: SEEDED, past: SEEDED_PAST });
      expect(await t.calls('preview')).toBe(calls);
      // Live is untouched.
      expect(await ids(t.gql)).toEqual({ flights: [], past: [] });
      expect(await t.calls('live')).toBe(0);
    });

    it('shows each case as it is', async () => {
      const { data } = await t.preview<{
        myFlights: {
          flights: { id: string; phase: string; divertedTo: { iata: string } | null }[];
        };
      }>('{ myFlights { flights { id phase divertedTo { iata } } } }');
      expect(data.myFlights.flights.map((each) => [each.id, each.phase, each.divertedTo])).toEqual([
        ['ASA330-KSEA-2026-11-26', 'DIVERTED', { iata: 'OAK' }],
        ['UAL60-KSFO-2026-11-26', 'EN_ROUTE', null],
        ['UAL2012-KEWR-2026-11-27', 'SCHEDULED', null],
        ['AAL100-KJFK-2026-11-27', 'CANCELLED', null],
        ['UAL60-KSFO-2026-11-27', 'SCHEDULED', null],
      ]);
    });

    it('keeps a seeded flight the owner takes off off that day, and their own adds', async () => {
      await ids(t.preview);
      const removed = await t.preview<{ removeFlight: boolean }>(
        'mutation { removeFlight(id: "AAL100-KJFK-2026-11-27") }',
      );
      expect(removed.data.removeFlight).toBe(true);
      await addFlight({ ...t, gql: t.preview }, 'TAP202-KEWR-2026-11-27');
      t.clock.advance(hours(6));
      const later = await ids(t.preview);
      expect(later.flights).not.toContain('AAL100-KJFK-2026-11-27');
      expect(later.flights).toContain('TAP202-KEWR-2026-11-27');
    });

    it('rolls over the next day: new flights, yesterday’s seeded ones off, the owner’s kept', async () => {
      await ids(t.preview);
      await addFlight({ ...t, gql: t.preview }, 'TAP202-KEWR-2026-11-27');
      // Saving a seeded one makes it the owner's.
      await addFlight({ ...t, gql: t.preview }, 'UAL2012-KEWR-2026-11-27');
      t.clock.advance(days(1));
      const next = await ids(t.preview);
      expect(next.flights).toEqual(
        expect.arrayContaining([
          'UAL60-KSFO-2026-11-27',
          'UAL2012-KEWR-2026-11-28',
          'AAL100-KJFK-2026-11-28',
          'UAL60-KSFO-2026-11-28',
          'TAP202-KEWR-2026-11-27',
          'UAL2012-KEWR-2026-11-27',
        ]),
      );
      expect(next.flights).not.toContain('AAL100-KJFK-2026-11-27');
      expect(next.past).toEqual(['DAL671-KJFK-2026-11-26', 'SWA1234-KMDW-2026-11-26']);
      // A week on, still the same handful: that day's seed, and the owner's
      // two (never polled here, so still as they were saved).
      t.clock.advance(days(6));
      const week = await ids(t.preview);
      expect(week.flights.toSorted()).toEqual([
        'AAL100-KJFK-2026-12-04',
        'ASA330-KSEA-2026-12-03',
        'TAP202-KEWR-2026-11-27',
        'UAL2012-KEWR-2026-11-27',
        'UAL2012-KEWR-2026-12-04',
        'UAL60-KSFO-2026-12-03',
        'UAL60-KSFO-2026-12-04',
      ]);
      expect(week.past).toEqual(['DAL671-KJFK-2026-12-02', 'SWA1234-KMDW-2026-12-02']);
    });
  });

  describe('polling and usage', () => {
    // 40 polls against PGlite: over Vitest's default 5 s on a busy machine.
    it('polls the preview’s flights through their phases, and live’s, each in its data source', async () => {
      await ids(t.preview);
      await addFlight(t, 'UAL2113-KSFO-2026-11-27');
      await addFlight({ ...t, gql: t.preview }, 'UAL2113-KSFO-2026-11-27');
      for (let step = 0; step < 40; step += 1) {
        t.clock.advance(minutes(5));
        await t.poll();
      }
      for (const gql of [t.gql, t.preview]) {
        const { data } = await gql<{ flight: { phase: string; nextPollAt: string | null } }>(
          '{ flight(id: "UAL2113-KSFO-2026-11-27") { phase nextPollAt } }',
        );
        expect(data.flight).toEqual({ phase: 'ARRIVED', nextPollAt: null });
      }
      // The seeded UA 60 over the Pacific has landed in Melbourne by now (2:27 PM).
      const { data } = await t.preview<{ flight: { phase: string } }>(
        '{ flight(id: "UAL60-KSFO-2026-11-26") { phase } }',
      );
      expect(data.flight.phase).not.toBe('EN_ROUTE');
      const rows = await t.app
        .get(Database)
        .db.execute<{ data_source: string; provider: string }>(
          sql`select distinct data_source, provider from provider_calls where purpose = 'track' order by data_source`,
        );
      expect(rows.rows).toEqual([
        { data_source: 'live', provider: 'fake' },
        { data_source: 'preview', provider: 'fake' },
      ]);
    }, 30_000);

    it('reports the preview’s own calls, free, and live’s apart', async () => {
      await ids(t.preview);
      await addFlight(t, 'UAL60-KSFO-2026-11-27');
      const usage =
        '{ usage { provider spentUsd calls exhausted hourSpentUsd daySpentUsd recentCalls { costUsd } } }';
      interface UsageBody {
        usage: {
          provider: string;
          spentUsd: number;
          calls: number;
          exhausted: boolean;
          hourSpentUsd: number;
          daySpentUsd: number;
          recentCalls: { costUsd: number }[];
        };
      }
      const preview = (await t.preview<UsageBody>(usage)).data.usage;
      expect(preview).toMatchObject({
        provider: 'fake',
        spentUsd: 0,
        exhausted: false,
        hourSpentUsd: 0,
        daySpentUsd: 0,
      });
      expect(preview.calls).toBe(await t.calls('preview'));
      expect(preview.recentCalls.every((call) => call.costUsd === 0)).toBe(true);
      const live = (await t.gql<UsageBody>(usage)).data.usage;
      expect(live).toMatchObject({ provider: 'fake', spentUsd: 0.005, calls: 1 });
    });
  });
});
