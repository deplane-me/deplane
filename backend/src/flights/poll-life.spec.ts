import { days, hours } from '../time.js';
import { at, CONDITIONS_ON, lines, scheduled } from './flight.fixture.js';
import { lifeOf } from './poll-life.js';
import { scheduleFrom, SHIPPED_SCHEDULE } from './poll-schedule.js';

// What a tracked flight costs, poll by poll (docs/server.md's worked examples).
// Saved 10 days out, on time, its plane in an hour before it leaves. $0.005
// a /flights page, $0.02 the timetable, $0.010 an airport's conditions
// (its delays, switched off as shipped: AIRPORT_CONDITIONS_ENABLED). Each
// line: when, the rule that made it due, what it cost. Nothing else costs
// anything: a read asks no provider.

describe('a flight’s whole life, as shipped (no airports’ conditions)', () => {
  it('a 5.5 h flight: 30 polls, $0.20', () => {
    const life = lifeOf(scheduled(hours(5.5)));
    // The same polls as with conditions on, each without its delays calls.
    expect(life.polls.map((poll) => poll.band)).toEqual(
      lifeOf(scheduled(hours(5.5)), CONDITIONS_ON).polls.map((poll) => poll.band),
    );
    expect(lines(life).slice(0, 3)).toEqual([
      'T-168:00 far-out $0.020',
      'T-47:00 far-out $0.005',
      // 6 hours out: the flight and the plane's day, no airport's delays.
      'T-6:00 first-live-look $0.010',
    ]);
    expect(life.polls.flatMap((poll) => poll.calls).map((call) => call.what)).not.toContainEqual(
      expect.stringMatching(/delays/u),
    );
    expect(life).toMatchObject({ calls: 37, costUsd: 0.2 });
  });

  it('a typical 3 h flight: $0.195 saved 10 days out, $0.215 two months out, $0.13 saved 3 hours before', () => {
    const typical = scheduled(hours(3));
    expect(lifeOf(typical).costUsd).toBe(0.195);
    expect(lifeOf(typical, SHIPPED_SCHEDULE, { savedAt: at(-days(60)) }).costUsd).toBe(0.215);
    expect(lifeOf(typical, SHIPPED_SCHEDULE, { savedAt: at(-hours(3)) }).costUsd).toBe(0.13);
  });

  it('stays under $0.25 however far out it was saved', () => {
    for (const before of [hours(1), hours(30), days(3), days(20), days(90), days(300)]) {
      expect(
        lifeOf(scheduled(hours(3)), SHIPPED_SCHEDULE, { savedAt: at(-before) }).costUsd,
      ).toBeLessThan(0.25);
    }
  });
});

describe('a flight’s whole life, with airports’ conditions switched on', () => {
  it('a 5.5 h flight: 30 polls, $0.25', () => {
    const life = lifeOf(scheduled(hours(5.5)), CONDITIONS_ON);
    expect(lines(life)).toEqual([
      // The timetable, 7 days out; the first live look, 47 hours out.
      'T-168:00 far-out $0.020',
      'T-47:00 far-out $0.005',
      // 6 hours out: the plane's day and both airports' conditions too.
      'T-6:00 first-live-look $0.030',
      // Hourly, with the inbound flight, until 2 hours out.
      'T-5:00 hours-before $0.010',
      'T-4:00 hours-before $0.010',
      'T-3:00 hours-before $0.010',
      // The origin's conditions again at 2 hours and at 1.
      'T-2:00 hours-before $0.020',
      'T-1:30 two-hours-before $0.010',
      'T-1:00 two-hours-before $0.020',
      // The plane is in; every 10 minutes the last hour.
      'T-0:50 last-hour $0.005',
      'T-0:40 last-hour $0.005',
      'T-0:30 last-hour $0.005',
      'T-0:20 last-hour $0.005',
      'T-0:10 last-hour $0.005',
      // Out of the gate, taxiing, in the air at T+0:15.
      'T+0:00 last-hour $0.005',
      'T+0:05 taxi-out $0.005',
      'T+0:10 taxi-out $0.005',
      'T+0:15 taxi-out $0.005',
      // Halfway, for the landing estimate.
      'T+2:49 mid-flight $0.005',
      // 45 minutes before landing, with the destination's conditions.
      'T+4:37 cruise $0.015',
      'T+4:47 approach $0.005',
      'T+4:57 approach $0.005',
      'T+5:02 approach $0.005',
      'T+5:07 landing $0.005',
      'T+5:12 landing $0.005',
      'T+5:17 landing $0.005',
      // On the ground, at the gate, one last look for the belt.
      'T+5:22 landing $0.005',
      'T+5:27 taxi-in $0.005',
      'T+5:32 taxi-in $0.005',
      'T+5:45 belt $0.005',
    ]);
    expect(life).toMatchObject({ calls: 42, costUsd: 0.25 });
  });

  it('a 1.5 h flight: no halfway look, 29 polls, $0.245', () => {
    const life = lifeOf(scheduled(hours(1.5)), CONDITIONS_ON);
    // Up to take-off it's the 5.5 h flight's.
    expect(lines(life).slice(0, 17)).toEqual(
      lines(lifeOf(scheduled(hours(5.5)), CONDITIONS_ON)).slice(0, 17),
    );
    expect(lines(life).slice(17)).toEqual([
      'T+0:15 taxi-out $0.005',
      // 45 minutes before landing, with the destination's conditions.
      'T+0:37 cruise $0.015',
      'T+0:47 approach $0.005',
      'T+0:57 approach $0.005',
      'T+1:02 approach $0.005',
      'T+1:07 landing $0.005',
      'T+1:12 landing $0.005',
      'T+1:17 landing $0.005',
      'T+1:22 landing $0.005',
      'T+1:27 taxi-in $0.005',
      'T+1:32 taxi-in $0.005',
      'T+1:45 belt $0.005',
    ]);
    expect(life).toMatchObject({ calls: 41, costUsd: 0.245 });
  });

  it('a typical 3 h flight: $0.245 saved 10 days out, $0.265 two months or a year out, $0.17 saved 3 hours before', () => {
    const typical = scheduled(hours(3));
    expect(lifeOf(typical, CONDITIONS_ON).costUsd).toBe(0.245);
    expect(lifeOf(typical, CONDITIONS_ON, { savedAt: at(-days(60)) }).costUsd).toBe(0.265);
    expect(lifeOf(typical, CONDITIONS_ON, { savedAt: at(-days(300)) }).costUsd).toBe(0.265);
    expect(lifeOf(typical, CONDITIONS_ON, { savedAt: at(-hours(3)) }).costUsd).toBe(0.17);
  });

  it('a 12 h flight: one halfway look, $0.25', () => {
    const life = lifeOf(scheduled(hours(12)), CONDITIONS_ON);
    expect(life.polls.filter((poll) => poll.band === 'mid-flight')).toHaveLength(1);
    expect(life).toMatchObject({ calls: 42, costUsd: 0.25 });
  });

  it('stays under $0.30 however far out it was saved', () => {
    for (const before of [hours(1), hours(30), days(3), days(20), days(90), days(300)]) {
      expect(
        lifeOf(scheduled(hours(3)), CONDITIONS_ON, { savedAt: at(-before) }).costUsd,
      ).toBeLessThan(0.3);
    }
  });

  it('costs a proposed table before it ships', () => {
    const sparser = scheduleFrom(
      JSON.stringify({
        version: 'test',
        conditions: { enabled: true },
        departure: {
          bands: [
            { name: 'first-live-look', from: 47 * 60, until: 6 * 60 },
            { name: 'hours-before', from: 6 * 60, until: 60, every: 120, conditions: ['origin'] },
            { name: 'last-hour', from: 60, until: 0, every: 20, conditions: ['origin'] },
          ],
        },
      }),
    );
    expect(lifeOf(scheduled(hours(3)), sparser).costUsd).toBeLessThan(
      lifeOf(scheduled(hours(3)), CONDITIONS_ON).costUsd,
    );
  });
});
