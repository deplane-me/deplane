import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import {
  ACTIVITY,
  ALERTS,
  hex,
  IPAD,
  outbox,
  PHONE,
  register,
  reportActivity,
  send,
  startDue,
  startedFlight,
  STARTS,
  stateOf,
} from './support/push.js';
import { addFlight } from './support/queries.js';

// Live Activities end to end on the fake provider, to the local APNs stub
// (support/apns-stub.ts): push-to-start once per flight per device, updates
// only when what it shows changes, the end at the gate, cancelled or taken
// off, and the two data sources kept apart (PUSH-CONTRACT.md). The tests run the
// start window and send the outbox themselves, as the worker's timers would.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const SHUTTLE = 'UAL2113-KSFO-2026-11-27';
const seconds = (iso: string) => Date.parse(iso) / 1000;

describe('Live Activities (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  /** PHONE taking push-to-start, and the 1 PM shuttle saved at noon: started at once. */
  async function startShuttle(more: Record<string, unknown> = {}) {
    await register(t.gql, { startToken: STARTS, liveActivities: true, ...more });
    await addFlight(t, SHUTTLE);
  }

  describe('starting', () => {
    it('starts one once per flight per device, when its departure is 3 hours off', async () => {
      await register(t.gql, { startToken: STARTS, liveActivities: true });
      await register(t.gql, { deviceId: IPAD, startToken: hex('f1'), liveActivities: true });
      t.clock.set('2026-11-27T18:00:00Z');
      await addFlight(t, 'UAL2012-KEWR-2026-11-27');
      // 4 hours before: not yet. Its hourly look at 19:00 plans the next for 20:00.
      expect(await startDue(t)).toBe(0);
      t.clock.set('2026-11-27T19:00:00Z');
      expect(await t.poll()).toBe(1);
      // Inside 3 hours, between polls: from what's stored, asking nothing.
      const calls = await t.calls();
      t.clock.set('2026-11-27T19:10:00Z');
      expect(await startDue(t)).toBe(2);
      expect(await startDue(t)).toBe(0);
      expect(await t.calls()).toBe(calls);
      await send(t);
      expect(stub.events(STARTS)).toEqual(['start']);
      expect(stub.events(hex('f1'))).toEqual(['start']);
      const [start] = stub.to(STARTS);
      expect(start?.headers).toMatchObject({
        'apns-push-type': 'liveactivity',
        'apns-topic': 'me.deplane.app.push-type.liveactivity',
        'apns-priority': '10',
      });
      expect(start?.body.aps).toMatchObject({
        timestamp: seconds('2026-11-27T19:10:00Z'),
        event: 'start',
        'input-push-token': 1,
        'attributes-type': 'FlightAttributes',
        attributes: {
          flightId: 'UAL2012-KEWR-2026-11-27',
          airline: 'UA',
          airlineIcao: 'UAL',
          number: '2012',
          origin: 'EWR',
          destination: 'SFO',
          cities: 'Newark to San Francisco',
        },
        // The next poll as stored (not one worked out from 19:10) and 15 min.
        'stale-date': seconds('2026-11-27T20:15:00Z'),
        alert: { title: 'UA 2012 · EWR to SFO', body: 'Departs 5:05 PM' },
      });
      expect(stateOf(start)).toMatchObject({
        phase: 'SCHEDULED',
        departs: seconds('2026-11-27T22:05:00Z'),
        departsScheduled: seconds('2026-11-27T22:05:00Z'),
        departed: false,
        airborne: false,
        originTimeZone: 'America/New_York',
        arrivalTimeZone: 'America/Los_Angeles',
        divertedTo: null,
      });
    });

    it('starts one at once for a flight saved inside the window', async () => {
      await startShuttle();
      await send(t);
      expect(stub.events(STARTS)).toEqual(['start']);
      expect(stub.to(STARTS)[0]?.body.aps.alert).toEqual({
        title: 'UA 2113 · SFO to LAX',
        body: 'Departs 1:00 PM from gate E2',
      });
    });

    it('starts none with Live Activities off', async () => {
      await startShuttle({ liveActivities: false });
      expect(await startDue(t)).toBe(0);
      expect(await outbox(t)).toEqual([]);
    });
  });

  describe('updating and ending', () => {
    it('updates it after every poll, at once only when what it shows changed, then ends it at the gate', async () => {
      await startShuttle({ apnsToken: null });
      // The phone reports the started activity's token: it's already current.
      expect((await reportActivity(t.gql, SHUTTLE)).data.registerLiveActivity).toBe(true);
      expect(await outbox(t, "kind = 'update'")).toEqual([]);
      for (let step = 0; step < 40; step += 1) {
        t.clock.advance(minutes(5));
        await t.poll();
        await send(t);
      }
      const pushes = stub.to(ACTIVITY);
      const events = stub.events(ACTIVITY);
      expect(events.at(-1)).toBe('end');
      expect(new Set(events.slice(0, -1))).toEqual(new Set(['update']));
      // Quiet ones between (the next test says when), urgent ones for news.
      expect(new Set(pushes.map((push) => push.headers['apns-priority']))).toEqual(
        new Set(['5', '10']),
      );
      const end = pushes.at(-1);
      expect(end?.body.aps['dismissal-date']).toBe(seconds('2026-11-27T23:25:00Z'));
      expect(stateOf(end)).toMatchObject({
        phase: 'ARRIVED',
        departed: true,
        airborne: false,
        landed: true,
        arrived: true,
      });
      // Taking off is told at once.
      const takeoff = pushes.find((push) => stateOf(push).airborne === true);
      expect(takeoff?.headers['apns-priority']).toBe('10');
      // Nothing more after the end.
      const after = stub.pushes.length;
      t.clock.advance(minutes(30));
      await t.poll();
      await send(t);
      expect(stub.pushes).toHaveLength(after);
    }, 30_000);

    it('keeps it from going stale: a poll that changes nothing sends one quiet update', async () => {
      await startShuttle();
      await reportActivity(t.gql, SHUTTLE);
      // In the air at 1:30 PM; the next poll is 20 minutes before landing.
      t.clock.set('2026-11-27T21:30:00Z');
      await t.poll();
      await send(t);
      const before = stub.to(ACTIVITY).at(-1);
      stub.reset();
      t.clock.set('2026-11-27T21:57:00Z');
      expect(await t.poll()).toBe(1);
      await send(t);
      expect(stub.to(ALERTS)).toEqual([]);
      const pushes = stub.to(ACTIVITY);
      expect(pushes).toHaveLength(1);
      const [update] = pushes;
      expect(update?.headers['apns-priority']).toBe('5');
      expect(update?.body.aps.event).toBe('update');
      const { observedAt, ...shown } = stateOf(update);
      const { observedAt: earlier, ...shownBefore } = stateOf(before);
      expect(shown).toEqual(shownBefore);
      expect(observedAt).toBe(seconds('2026-11-27T21:57:00Z'));
      expect(earlier).toBe(seconds('2026-11-27T21:30:00Z'));
      expect(Number(update?.body.aps['stale-date'])).toBeGreaterThan(
        Number(before?.body.aps['stale-date']),
      );
    });

    it('ends a cancelled flight’s, dismissed 4 hours on, and alerts it', async () => {
      await register(t.gql, { startToken: STARTS, liveActivities: true });
      t.clock.set('2026-11-27T17:00:00Z');
      await addFlight(t, 'AAL100-KJFK-2026-11-27');
      // The app started one itself: it's brought up to date at once.
      await reportActivity(t.gql, 'AAL100-KJFK-2026-11-27');
      await send(t);
      expect(stub.events(ACTIVITY)).toEqual(['update']);
      t.clock.set('2026-11-27T18:30:00Z');
      await t.poll();
      await send(t);
      expect(stub.events(ACTIVITY)).toEqual(['update', 'end']);
      const end = stub.to(ACTIVITY)[1];
      expect(end?.body.aps['dismissal-date']).toBe(seconds('2026-11-27T22:30:00Z'));
      expect(stateOf(end)).toMatchObject({ phase: 'CANCELLED' });
      expect(stub.to(ALERTS)[0]?.body.aps).toMatchObject({
        alert: { body: 'Cancelled' },
        'interruption-level': 'time-sensitive',
      });
    });

    it('ends it at once when the flight is taken off', async () => {
      await startShuttle();
      await reportActivity(t.gql, SHUTTLE);
      await t.gql(`mutation { removeFlight(id: "${SHUTTLE}") }`);
      await send(t);
      expect(stub.events(ACTIVITY)).toEqual(['end']);
      expect(stub.to(ACTIVITY)[0]?.body.aps['dismissal-date']).toBe(
        seconds('2026-11-27T20:00:00Z'),
      );
    });

    it('sends nothing more, and starts none again, once the phone ended it', async () => {
      await startShuttle();
      await reportActivity(t.gql, SHUTTLE);
      const ended = await t.gql<{ endLiveActivity: boolean }>(
        `mutation { endLiveActivity(deviceId: "${PHONE}", flightId: "${SHUTTLE}") }`,
      );
      expect(ended.data.endLiveActivity).toBe(true);
      for (let step = 0; step < 6; step += 1) {
        t.clock.advance(minutes(5));
        await t.poll();
        expect(await startDue(t)).toBe(0);
      }
      await send(t);
      expect(stub.events(ACTIVITY)).toEqual([]);
      expect(stub.events(STARTS)).toEqual(['start']);
    });

    it('drops an activity APNs says is gone', async () => {
      await startShuttle();
      await reportActivity(t.gql, SHUTTLE);
      stub.answer(ACTIVITY, { status: 410, reason: 'ExpiredToken' });
      t.clock.advance(minutes(65));
      await t.poll();
      await send(t);
      expect(stub.events(ACTIVITY)).toEqual(['update']);
      t.clock.advance(minutes(10));
      await t.poll();
      await send(t);
      expect(stub.events(ACTIVITY)).toEqual(['update']);
    });
  });

  describe('the two data sources', () => {
    it('sends a preview device only the preview’s pushes, and a live one only live’s', async () => {
      await register(t.gql, { startToken: STARTS, liveActivities: true });
      // The preview's first request seeds it: UA 2012 leaves Newark in 2 hours.
      await register(t.preview, {
        deviceId: IPAD,
        apnsToken: hex('d1'),
        startToken: hex('e1'),
        liveActivities: true,
      });
      // The same flight saved in both: a leg in each data source.
      await addFlight(t, SHUTTLE);
      await addFlight({ ...t, gql: t.preview }, SHUTTLE);
      await startDue(t);
      await send(t);
      expect(stub.to(STARTS).map((push) => startedFlight(push))).toEqual([SHUTTLE]);
      expect(
        stub
          .to(hex('e1'))
          .map((push) => startedFlight(push))
          .toSorted(),
      ).toEqual(['UAL2012-KEWR-2026-11-27', SHUTTLE, 'UAL60-KSFO-2026-11-26']);
      for (let step = 0; step < 12; step += 1) {
        t.clock.advance(minutes(5));
        await t.poll();
        await send(t);
      }
      expect(stub.to(ALERTS).length).toBeGreaterThan(0);
      expect(stub.to(hex('d1')).length).toBeGreaterThan(0);
      // Every push to a device was about a flight in its own data source.
      const sent = await t.app.get(Database).db.execute<{ device: string; leg: string }>(
        sql`select d.data_source as device, l.data_source as leg from push_outbox o
          join devices d on d.id = o.device_id join flight_legs l on l.id = o.leg_id`,
      );
      expect(sent.rows.length).toBeGreaterThan(4);
      expect(sent.rows.filter((row) => row.device !== row.leg)).toEqual([]);
    });
  });
});
