import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { hours, minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber, flight } from './support/queries.js';

// Saving and tracking, end to end on the fake provider, moving the clock and
// polling as the poller would. At noon in San Francisco on Fri 27 Nov 2026,
// UA 60 to Melbourne leaves tonight, UA 2012 from Newark is late, AA 100 is
// to be cancelled, AS 330 is leaving Seattle (to be diverted), and the
// hourly UA 21xx shuttles to LA are in every phase.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

describe('saving and tracking (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const count = async (table: string) => {
    const result = await t.app
      .get(Database)
      .db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${table}`));
    return result.rows[0]?.n;
  };

  it('saves a search result without asking the provider again', async () => {
    await byNumber(t, 'UA', '60');
    const { data } = await addFlight(t, 'UAL60-KSFO-2026-11-27');
    expect(data.addFlight).toMatchObject({ id: 'UAL60-KSFO-2026-11-27', saved: true });
    // 11 hours out: the next look is 6 hours before it leaves.
    expect(data.addFlight.nextPollAt).toBe('2026-11-28T00:55:00Z');
    expect(await t.calls()).toBe(1);
    // Again, as the app may after a lost answer: the same, asking nothing, saved once.
    expect((await addFlight(t, 'UAL60-KSFO-2026-11-27')).data.addFlight.saved).toBe(true);
    expect(await t.calls()).toBe(1);
    expect(await count('saved_flights')).toBe(1);
    const mine = await t.gql<{ myFlights: unknown }>(
      '{ myFlights { flights { id saved } past { id } } }',
    );
    expect(mine.data.myFlights).toEqual({
      flights: [{ id: 'UAL60-KSFO-2026-11-27', saved: true }],
      past: [],
    });
  });

  it('saves a flight never searched for, asking for it', async () => {
    expect((await addFlight(t, 'AAL100-KJFK-2026-11-27')).data.addFlight.saved).toBe(true);
    expect(await t.calls()).toBe(1);
  });

  it('says when there is no such flight, or the id is not one', async () => {
    const missing = await addFlight(t, 'UAL61-KSFO-2026-11-27');
    expect(missing.errors?.[0]?.extensions.code).toBe('NOT_FOUND');
    expect((await addFlight(t, 'UA60')).errors?.[0]).toMatchObject({
      message: '“UA60” isn’t a flight id.',
      extensions: { code: 'BAD_INPUT' },
    });
  });

  it('takes a flight off and stops tracking it, keeping the flight', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    const remove = () =>
      t.gql<{ removeFlight: boolean }>('mutation { removeFlight(id: "UAL60-KSFO-2026-11-27") }');
    expect((await remove()).data.removeFlight).toBe(true);
    expect((await remove()).data.removeFlight).toBe(false);
    expect(await count('tracking')).toBe(0);
    // Its record counts for the number's history.
    expect((await flight(t, 'UAL60-KSFO-2026-11-27')).data.flight?.saved).toBe(false);
  });

  it('records a delay and a gate change as the poller sees them', async () => {
    // 4 hours before UA 2012 leaves Newark: on time, no gate yet.
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, 'UAL2012-KEWR-2026-11-27');
    // The delay is known 3 hours before, the gate too.
    t.clock.set('2026-11-27T19:30:00Z');
    expect(await t.poll()).toBe(1);
    // The gate moves an hour before.
    t.clock.set('2026-11-27T21:10:00Z');
    expect(await t.poll()).toBe(1);
    const { data } = await flight(t, 'UAL2012-KEWR-2026-11-27');
    expect(data.flight?.departure).toMatchObject({
      gate: 'C93',
      gateWas: 'C71',
      gateChangedAt: '2026-11-27T21:10:00Z',
      estimatedOut: '2026-11-27T22:30:00Z',
    });
    expect(data.flight?.changes.map((change) => change.text)).toEqual([
      'Gate changed from C71 to C93',
      // One poll's changes, in the order the fields are diffed: arrival
      // times in San Francisco's zone, departure in Newark's.
      'Arrival now expected at 8:50 PM',
      'Landing now expected at 8:42 PM',
      'Takeoff now expected at 5:45 PM',
      'Departure now expected at 5:30 PM',
      'Departure gate C71',
    ]);
    // Of those, what moved a lot: not the gate first given, nor the runway's times.
    const shifts = await t.gql<{ flight: { bigShifts: unknown[] } }>(
      '{ flight(id: "UAL2012-KEWR-2026-11-27") { bigShifts { at field old new minutes fromSchedule } } }',
    );
    expect(shifts.data.flight.bigShifts).toEqual([
      {
        at: '2026-11-27T21:10:00Z',
        field: 'departure.gate',
        old: 'C71',
        new: 'C93',
        minutes: null,
        fromSchedule: false,
      },
      expect.objectContaining({ field: 'departure.estimatedOut', minutes: 25, fromSchedule: true }),
      expect.objectContaining({ field: 'arrival.estimatedIn', minutes: 25, fromSchedule: true }),
    ]);
  });

  it('stops polling a cancelled flight, and says so', async () => {
    t.clock.set('2026-11-27T17:00:00Z');
    await addFlight(t, 'AAL100-KJFK-2026-11-27');
    t.clock.set('2026-11-27T18:30:00Z');
    await t.poll();
    const { data } = await flight(t, 'AAL100-KJFK-2026-11-27');
    expect(data.flight).toMatchObject({ phase: 'CANCELLED', nextPollAt: null });
    expect(data.flight?.changes[0]?.text).toBe('Cancelled');
  });

  it('follows a diversion, keeping where it was going', async () => {
    await addFlight(t, 'ASA330-KSEA-2026-11-27');
    t.clock.set('2026-11-27T21:30:00Z');
    await t.poll();
    const { data } = await flight(t, 'ASA330-KSEA-2026-11-27');
    expect(data.flight).toMatchObject({
      phase: 'DIVERTED',
      destination: { iata: 'SFO' },
      divertedTo: { iata: 'OAK' },
    });
    expect(data.flight?.changes.map((change) => change.text)).toContain(
      'Diverted to Oakland (OAK)',
    );
  });

  it('knows where a flight was going when it’s first seen already diverted', async () => {
    t.clock.set('2026-11-27T21:30:00Z');
    const { data } = await addFlight(t, 'ASA330-KSEA-2026-11-27');
    expect(data.addFlight).toMatchObject({
      phase: 'DIVERTED',
      destination: { iata: 'SFO' },
      divertedTo: { iata: 'OAK' },
    });
  });

  it('fills in an airport the seed lacks, from the provider', async () => {
    await t.app.get(Database).db.execute(sql`delete from airports where icao = 'KOAK'`);
    await addFlight(t, 'ASA330-KSEA-2026-11-27');
    t.clock.set('2026-11-27T21:30:00Z');
    await t.poll();
    const { data } = await flight(t, 'ASA330-KSEA-2026-11-27');
    expect(data.flight?.divertedTo).toEqual({ icao: 'KOAK', iata: 'OAK' });
    const rows = await t.app
      .get(Database)
      .db.execute<{ source: string }>(sql`select source from airports where icao = 'KOAK'`);
    expect(rows.rows).toEqual([{ source: 'fake' }]);
  });

  it('takes a flight through to the gate, then stops', async () => {
    // The 1 PM shuttle, saved at noon, polled as it falls due.
    await addFlight(t, 'UAL2113-KSFO-2026-11-27');
    for (let step = 0; step < 40; step += 1) {
      t.clock.advance(minutes(5));
      await t.poll();
    }
    const { data } = await flight(t, 'UAL2113-KSFO-2026-11-27');
    expect(data.flight).toMatchObject({ phase: 'ARRIVED', nextPollAt: null });
    expect(data.flight?.arrival).toMatchObject({ baggage: '2', actualIn: '2026-11-27T22:25:00Z' });
    expect(data.flight?.changes.map((change) => change.text)).toEqual(
      expect.arrayContaining([
        'Left the gate at 1:00 PM',
        'Took off at 1:15 PM',
        'Landed at 2:17 PM',
        'Arrived at the gate at 2:25 PM',
        'Baggage belt 2',
      ]),
    );
  });

  it('plans no poll at all for a flight saved hours after it reached the gate', async () => {
    // The 6 AM shuttle, at the gate since 7:25: the belt is long over.
    const { data } = await addFlight(t, 'UAL2106-KSFO-2026-11-27');
    expect(data.addFlight).toMatchObject({ phase: 'ARRIVED', nextPollAt: null });
    const calls = await t.calls();
    t.clock.advance(hours(1));
    expect(await t.poll()).toBe(0);
    expect(await t.calls()).toBe(calls);
  });

  it('finds the plane flying in, and its legs before, near departure', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    // Six hours before: the aircraft's day is fetched once.
    t.clock.set('2026-11-28T00:55:00Z');
    await t.poll();
    const { data } = await t.gql<{ flight: unknown }>(
      '{ flight(id: "UAL60-KSFO-2026-11-27") { inbound { id phase } earlierLegs { id } } }',
    );
    expect(data.flight).toEqual({
      inbound: { id: 'UAL1176-KLAX-2026-11-27', phase: 'SCHEDULED' },
      earlierLegs: [{ id: 'UAL1175-KSFO-2026-11-27' }],
    });
    // The next poll refreshes the inbound flight alone.
    const before = await t.calls();
    t.clock.set('2026-11-28T01:55:00Z');
    await t.poll();
    expect(await t.calls()).toBe(before + 2);
  });

  it('answers a saved flight from what’s stored, however old: only its polls ask', async () => {
    await addFlight(t, 'UAL2111-KSFO-2026-11-27');
    const before = await t.calls();
    t.clock.advance(minutes(30));
    const { data } = await flight(t, 'UAL2111-KSFO-2026-11-27');
    await t.gql('{ myFlights { flights { id position { at } } } }');
    expect(await t.calls()).toBe(before);
    expect(data.flight?.observedAt).toBe('2026-11-27T20:00:00Z');
    // Its poll brings it up to date.
    expect(await t.poll()).toBe(1);
    expect((await flight(t, 'UAL2111-KSFO-2026-11-27')).data.flight?.observedAt).toBe(
      '2026-11-27T20:30:00Z',
    );
  });

  it('lets one poller take a due flight, never two', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    await addFlight(t, 'TAP202-KEWR-2026-11-27');
    t.clock.advance(hours(5));
    const claimed = await Promise.all([t.poll(), t.poll()]);
    expect(claimed.reduce((sum, each) => sum + each, 0)).toBe(2);
    expect(await t.poll()).toBe(0);
  });
});
