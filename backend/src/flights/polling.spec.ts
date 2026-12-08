import { emptyTimes } from '../providers/observation.js';
import { days, hours, minutes } from '../time.js';
import {
  at,
  changing,
  CONDITIONS_ON,
  landingSooner,
  moved,
  neverAtGate,
  neverLands,
  neverLeaves,
  planAt,
  pollsBy,
  scheduled,
} from './flight.fixture.js';
import { lifeOf, onTime } from './poll-life.js';
import { scheduleFrom, SHIPPED_SCHEDULE } from './poll-schedule.js';
import { conditionsDue, followsInbound, isFarOut, nextPoll } from './polling.js';

// When a saved flight is polled (polling.ts over the shipped table,
// poll-schedule.ts); what a whole life costs is poll-life.spec.ts.

/** The plan for an on-time 3 h flight at `now` (from T), polled last at `lastPolledAt`. */
const plan = (now: number, lastPolledAt: number | null = null) =>
  nextPoll({
    ...onTime(scheduled(hours(3)))(at(now)),
    now: at(now),
    lastPolledAt: lastPolledAt === null ? null : at(lastPolledAt),
  });

/**
 * The airports a poll of an on-time 3 h flight at `now` fetches, polled last
 * at `last`, with conditions switched on (or on `schedule`).
 */
const due = (now: number, last: number | null, schedule = CONDITIONS_ON) =>
  conditionsDue(
    {
      ...onTime(scheduled(hours(3)))(at(now)),
      now: at(now),
      lastPolledAt: last === null ? null : at(last),
    },
    schedule,
  );

describe('nextPoll', () => {
  it('waits for live data far out, checking the timetable 30 and 7 days before', () => {
    expect(plan(-days(90)).at).toEqual(at(-days(30)));
    expect(plan(-days(10)).at).toEqual(at(-days(7)));
    expect(plan(-days(5)).at).toEqual(at(-hours(47)));
    expect(plan(-hours(47.5)).at).toEqual(at(-hours(47)));
  });

  it('looks at 47 h, then at 6 h, then tightens, never planning past the next band', () => {
    expect(plan(-hours(47))).toMatchObject({ at: at(-hours(6)), band: 'first-live-look' });
    expect(plan(-hours(30)).at).toEqual(at(-hours(6)));
    expect(plan(-hours(6))).toMatchObject({ at: at(-hours(5)), band: 'hours-before' });
    expect(plan(-hours(2.5)).at).toEqual(at(-hours(2)));
    expect(plan(-hours(2))).toMatchObject({ at: at(-minutes(90)), band: 'two-hours-before' });
    expect(plan(-minutes(75)).at).toEqual(at(-hours(1)));
    expect(plan(-minutes(55))).toMatchObject({ at: at(-minutes(45)), band: 'last-hour' });
  });

  it('says why, in words the audit trail shows', () => {
    expect(plan(-hours(47)).reason).toBe('47 h to 6 h before departure: one look, then 6 h before');
    expect(plan(-hours(6)).reason).toBe('6 h to 2 h before departure: every 1 h');
    expect(plan(-minutes(30)).reason).toBe('the last 1 h before departure: every 10 min');
    expect(plan(hours(1)).reason).toBe('in the air: nothing until 45 min before landing');
  });

  it('polls every 5 minutes taxiing, nothing in cruise, then the approach', () => {
    expect(plan(minutes(5)).at).toEqual(at(minutes(10)));
    // A 3 h flight has no halfway look: nothing until 45 min before landing.
    expect(plan(minutes(20))).toMatchObject({ at: at(hours(3) - minutes(53)), band: 'cruise' });
    expect(plan(hours(2) + minutes(7))).toMatchObject({ at: at(hours(2) + minutes(17)) });
    expect(plan(hours(2) + minutes(30)).at).toEqual(at(hours(2) + minutes(32)));
    expect(plan(hours(2) + minutes(40))).toMatchObject({
      at: at(hours(2) + minutes(45)),
      band: 'landing',
    });
    expect(plan(hours(2) + minutes(55)).at).toEqual(at(hours(3)));
  });

  it('takes one last look after arrival, then stops', () => {
    expect(plan(hours(3) + minutes(2), hours(3) + minutes(2)).at).toEqual(
      at(hours(3) + minutes(15)),
    );
    expect(plan(hours(3) + minutes(15), hours(3) + minutes(15)).at).toBeNull();
  });

  it('takes no look at all for a flight first seen at the gate long after it got in', () => {
    // Saved 3 hours after it reached the gate: the belt is long over.
    expect(plan(hours(6), null)).toMatchObject({ at: null, band: 'finished' });
    // Seen late (the poll before was an hour off), still within 2 hours: the look goes.
    expect(plan(hours(4), null).at).toEqual(at(hours(3) + minutes(15)));
  });

  it('stops for a cancellation, and polls a diversion until it’s in', () => {
    const { times } = onTime(scheduled(hours(3)))(at(-hours(1)));
    expect(nextPoll({ phase: 'cancelled', times, now: at(0), lastPolledAt: null }).at).toBeNull();
    expect(nextPoll({ phase: 'diverted', times, now: at(0), lastPolledAt: null }).at).toEqual(
      at(minutes(10)),
    );
  });

  it('copes with a flight that has no times at all, hourly in the air with no landing estimate', () => {
    expect(
      nextPoll({ phase: 'scheduled', times: emptyTimes(), now: at(0), lastPolledAt: null }).at,
    ).toEqual(at(hours(12)));
    expect(
      nextPoll({
        phase: 'en_route',
        times: { ...emptyTimes(), actualOff: at(0) },
        now: at(0),
        lastPolledAt: null,
      }),
    ).toMatchObject({ at: at(hours(1)), band: 'no-estimate' });
  });

  it('reads whatever table it’s given', () => {
    const tighter = scheduleFrom(JSON.stringify({ version: 'tighter', taxiOut: 2 }));
    const left = onTime(scheduled(hours(3)));
    expect(planAt(left, minutes(5), tighter).at).toEqual(at(minutes(7)));
    expect(planAt(left, minutes(5)).at).toEqual(at(minutes(10)));
  });
});

describe('times that move (planned afresh from the best times at every poll)', () => {
  it('a 3 h delay announced at T-5h moves it back into the sparser band', () => {
    const observe = changing(hours(3), -hours(5), moved(hours(3)));
    // Due out at T+3h now: 8 hours off, so the next look is 6 hours before that.
    expect(planAt(observe, -hours(5))).toMatchObject({
      at: at(-hours(3)),
      band: 'first-live-look',
    });
    const life = lifeOf(scheduled(hours(3)), SHIPPED_SCHEDULE, { observe });
    const between = life.polls
      .map((poll) => poll.at)
      .filter((each) => each > at(-hours(5)))
      .filter((each) => each < at(-hours(3)));
    expect(between).toEqual([]);
  });

  it('a 3 h delay announced at T-20min goes back to hourly', () => {
    const observe = changing(hours(3), -minutes(20), moved(hours(3)));
    // 3 h 20 min off: hourly, then the 2-hour band at T+1h.
    expect(planAt(observe, -minutes(20))).toMatchObject({
      at: at(minutes(40)),
      band: 'hours-before',
    });
    expect(planAt(observe, minutes(40))).toMatchObject({ at: at(hours(1)) });
  });

  it('a departure brought forward 90 minutes tightens on the next poll', () => {
    const observe = changing(hours(3), -hours(3), moved(-minutes(90)));
    // At T-3h it's due in 90 minutes: every 30 minutes now, not hourly.
    expect(planAt(observe, -hours(3))).toMatchObject({
      at: at(-hours(2.5)),
      band: 'two-hours-before',
    });
  });

  it('a landing estimate 40 minutes earlier, seen at the halfway look, brings the approach looks forward', () => {
    // That's what the halfway look is for: planned from take-off, the first
    // approach look would have come 5 minutes before the new landing time.
    const observe = changing(hours(5.5), hours(2), landingSooner(minutes(40)));
    const early = lifeOf(scheduled(hours(5.5)), SHIPPED_SCHEDULE, { observe });
    // Halfway from take-off (T+0:15) to landing (T+5:22), as known then.
    const halfway = hours(2) + minutes(48.5);
    expect(pollsBy(lifeOf(scheduled(hours(5.5))), 'mid-flight')).toEqual([at(halfway)]);
    expect(pollsBy(early, 'mid-flight')).toEqual([at(halfway)]);
    // Landing now at T+4:42: the approach from 45 minutes before it.
    expect(planAt(observe, halfway)).toMatchObject({
      at: at(hours(3) + minutes(57)),
      band: 'cruise',
    });
    expect(pollsBy(early, 'approach')[0]).toEqual(at(hours(4) + minutes(7)));
  });

  it('a flight that never leaves: every 10 minutes, then 30 after 2 hours, hourly after 12, stopping at 24', () => {
    const life = lifeOf(scheduled(hours(3)), SHIPPED_SCHEDULE, { observe: neverLeaves });
    expect(pollsBy(life, 'due-out')).toHaveLength(12);
    expect(pollsBy(life, 'due-out-2h')).toHaveLength(20);
    expect(pollsBy(life, 'due-out-12h')).toHaveLength(12);
    expect(life.polls.at(-1)).toMatchObject({ at: at(hours(24)) });
    expect(planAt(neverLeaves, hours(24))).toEqual({
      at: null,
      reason: 'due out 24 h ago and still nothing: stopped',
      band: 'given-up',
    });
    // A whole day of it costs under 50 cents, where every 10 minutes would be 72.
    expect(life.costUsd).toBeLessThan(0.5);
  });

  it('a flight down with no gate time ever: every 5 minutes for an hour after wheels on, then stops', () => {
    // Wheels on at T+2:52, never an actual in (French Bee 720 into Newark, 2026-12-03).
    const on = hours(2) + minutes(52);
    expect(planAt(neverAtGate, on + minutes(2))).toMatchObject({
      at: at(on + minutes(7)),
      band: 'taxi-in',
    });
    // The last taxi-in poll is planned for the hour, not past it.
    expect(planAt(neverAtGate, on + minutes(57))).toMatchObject({
      at: at(on + hours(1)),
      band: 'taxi-in',
    });
    expect(planAt(neverAtGate, on + hours(1))).toEqual({
      at: null,
      reason: 'down 1 h and no gate time: stopped',
      band: 'landed-no-gate',
    });
    // A poll late past the hour (a backoff, say) stops it too.
    expect(planAt(neverAtGate, on + hours(3)).band).toBe('landed-no-gate');
    const life = lifeOf(scheduled(hours(3)), SHIPPED_SCHEDULE, { observe: neverAtGate });
    expect(life.polls.at(-1)).toMatchObject({ at: at(on + hours(1)), band: 'taxi-in' });
    // At most 13 taxi-in polls: the last at the hour.
    expect(pollsBy(life, 'taxi-in').length).toBeLessThanOrEqual(13);
    // With a table's own stop: 20 minutes.
    const sooner = scheduleFrom(JSON.stringify({ version: 'sooner', taxiInStopAfter: 20 }));
    expect(planAt(neverAtGate, on + minutes(20), sooner)).toMatchObject({
      at: null,
      reason: 'down 20 min and no gate time: stopped',
    });
  });

  it('a flight in the air past its landing estimate with no landing: 10 minutes, then 30, then stops', () => {
    expect(planAt(neverLands, hours(3))).toMatchObject({
      at: at(hours(3) + minutes(10)),
      band: 'due-in',
    });
    expect(planAt(neverLands, hours(5))).toMatchObject({
      at: at(hours(5) + minutes(30)),
      band: 'due-in-2h',
    });
    // Due to land at T+2:52: a day after that, it stops.
    expect(planAt(neverLands, hours(26) + minutes(51)).band).toBe('due-in-2h');
    expect(planAt(neverLands, hours(26) + minutes(52))).toEqual({
      at: null,
      reason: 'due to land 24 h ago and still nothing: stopped',
      band: 'given-up',
    });
  });
});

describe('conditionsDue', () => {
  it('both airports at the 6 h look, the origin at 2 h and 1 h, the destination 45 min before landing', () => {
    expect(due(-hours(6), -hours(47))).toEqual(['origin', 'destination']);
    expect(due(-hours(5), -hours(6))).toEqual([]);
    expect(due(-hours(2), -hours(3))).toEqual(['origin']);
    expect(due(-hours(1), -minutes(90))).toEqual(['origin']);
    expect(due(-minutes(50), -hours(1))).toEqual([]);
    expect(due(hours(2) + minutes(7), minutes(15))).toEqual(['destination']);
    expect(due(hours(2) + minutes(17), hours(2) + minutes(7))).toEqual([]);
  });

  it('every band passed since the last poll, for a flight saved late', () => {
    expect(due(-hours(2), null)).toEqual(['origin', 'destination']);
    expect(due(-days(3), null)).toEqual([]);
  });

  it('none at all as shipped: conditions are switched off', () => {
    expect(SHIPPED_SCHEDULE.conditions.enabled).toBe(false);
    expect(due(-hours(6), -hours(47), SHIPPED_SCHEDULE)).toEqual([]);
    expect(due(-hours(2), null, SHIPPED_SCHEDULE)).toEqual([]);
    expect(due(hours(2) + minutes(7), minutes(15), SHIPPED_SCHEDULE)).toEqual([]);
  });
});

describe('the poll’s helpers', () => {
  it('asks for the timetable only more than 48 hours out, and follows the plane from 6', () => {
    const left = onTime(scheduled(hours(3)));
    expect(isFarOut(left(at(-hours(50))).times, at(-hours(50)))).toBe(true);
    expect(isFarOut(left(at(-hours(47))).times, at(-hours(47)))).toBe(false);
    const six = left(at(-hours(6)));
    expect(followsInbound(six.phase, six.times, at(-hours(6)))).toBe(true);
    expect(followsInbound(six.phase, six.times, at(-hours(7)))).toBe(false);
  });
});
