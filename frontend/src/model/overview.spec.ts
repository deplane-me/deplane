import { activityLine, activityLines } from './activity.ts';
import type { AuditEventLike } from './events.ts';
import type { FlightLike } from './flights.ts';
import { countdown, pollStrip, serverState } from './overview.ts';
import { projectedMonth, spendHeadline } from './spend.ts';
import { verdict, type VerdictInput } from './verdict.ts';

// The Mac app's cases (DashboardTests.swift): the verdict, the countdown,
// the server's state, the strips, the LATEST lines and the spend's
// projection. Where the Mac asks its process, the web asks its connection.

/** 2026-11-15T12:00:00Z. */
const now = new Date(1_794_744_000_000);
const before = (s: number) => new Date(now.getTime() - s * 1000);
const after = (s: number) => new Date(now.getTime() + s * 1000);

let ids = 0;
function event(kind: string, detail = '{}', changes: Partial<AuditEventLike> = {}): AuditEventLike {
  ids += 1;
  return { id: String(ids), at: now.toISOString(), kind, summary: kind, detail, ...changes };
}

const FLIGHTAWARE = { name: 'FlightAware', madeUp: false };
const MADE_UP = { name: 'Made-up flights', madeUp: true };

function judge(changes: Partial<VerdictInput> = {}) {
  return verdict({
    connection: 'live',
    usage: { flightData: FLIGHTAWARE, exhausted: false, spentUsd: 1.84 },
    phones: 1,
    phoneSeen: now,
    now,
    ...changes,
  });
}

describe('the verdict', () => {
  it('says all is normal: what’s working, and the last poll', () => {
    const poll = event('poll.finished', '{"outcome":"ok"}', { at: before(120).toISOString() });
    expect(judge({ lastPoll: poll, pushed: true })).toEqual({
      tone: 'ok',
      title: 'All normal',
      detail:
        'The server, live flight data, pushes and your iPhone are all working. Last poll 2 min ago.',
    });
  });

  it('on the fake provider, says flights are made up, naming the key as the server does', () => {
    const usage = { flightData: MADE_UP, exhausted: false, spentUsd: 0 };
    expect(judge({ usage: { ...usage, keyProvider: 'FlightAware' } }).detail).toBe(
      'The server and your iPhone are working. Flights are made up (and free) until you add a FlightAware key.',
    );
    expect(judge({ usage }).detail).toBe(
      'The server and your iPhone are working. Flights are made up (and free) until you add a key in Settings.',
    );
  });

  it('says what’s wrong', () => {
    expect(judge({ connection: 'offline' })).toMatchObject({
      tone: 'broken',
      title: 'Server unreachable',
    });
    expect(judge({ connection: 'reconnecting' })).toMatchObject({
      tone: 'late',
      title: 'Reconnecting',
    });
    expect(judge({ connection: 'connecting' }).title).toBe('Checking…');
    expect(judge({ usage: undefined }).title).toBe('Checking…');

    const refused = event('provider.call', '{"httpStatus":401}');
    expect(judge({ lastCall: refused }).title).toBe('FlightAware key refused');
    expect(judge({ lastCall: refused }).detail).toContain('(401)');
    // The provider's name is the server's, whichever it is.
    const skyway = { flightData: { name: 'Skyway', madeUp: false }, exhausted: false, spentUsd: 1 };
    expect(judge({ usage: skyway, lastCall: refused })).toEqual({
      tone: 'broken',
      title: 'Skyway key refused',
      detail:
        'Skyway turned the key down (401). Check it in Settings: until then flights aren’t polled.',
    });
    // A refused key on the fake provider can't be: it has none.
    expect(
      judge({ usage: { flightData: MADE_UP, exhausted: false, spentUsd: 0 }, lastCall: refused })
        .title,
    ).toBe('All normal');

    expect(
      judge({ usage: { flightData: FLIGHTAWARE, exhausted: true, spentUsd: 5 } }),
    ).toMatchObject({
      tone: 'late',
      title: 'Monthly cap reached',
      detail:
        '$5.00 spent: only stored flight data is served until the month starts over. Raise the cap in Settings.',
    });
    expect(judge({ phones: 0 }).title).toBe('No iPhone paired');
    expect(judge({ phoneSeen: before(3.5 * 86_400) }).title).toBe('iPhone not seen for 3 days');
    expect(judge({ phoneSeen: before(2 * 86_400) }).title).toBe('All normal');

    const failed = event(
      'poll.finished',
      '{"outcome":"failed","message":"FlightAware didn’t answer."}',
    );
    expect(judge({ lastPoll: failed })).toEqual({
      tone: 'late',
      title: 'Polls failing',
      detail: 'The last poll failed: FlightAware didn’t answer.',
    });
    expect(judge({ lastPoll: event('poll.finished', '{"outcome":"error"}') }).detail).toBe(
      'The last poll failed.',
    );
    expect(judge({ lastPoll: event('poll.finished', 'not json') }).title).toBe('All normal');
  });

  it('tells a member only that the server’s there: the rest is the admin’s', () => {
    const member = { member: true, usage: undefined, phones: undefined };
    expect(judge(member)).toEqual({
      tone: 'ok',
      title: 'Connected',
      detail: 'Your flights update here as the server tracks them.',
    });
    expect(judge({ ...member, connection: 'offline' }).title).toBe('Server unreachable');
  });
});

describe('the next poll', () => {
  it('counts down', () => {
    expect(countdown(null, now)).toBe('—');
    expect(countdown(before(5), now)).toBe('NOW');
    expect(countdown(after(162), now)).toBe('02:42');
    expect(countdown(after(0.2), now)).toBe('00:01');
    expect(countdown(after(3600), now)).toBe('1:00:00');
    expect(countdown(after(3 * 3600 + 5 * 60 + 12), now)).toBe('3:05:12');
    expect(countdown(after(2 * 86_400 + 4 * 3600), now)).toBe('2D 04H');
  });
});

describe('the server card', () => {
  it('says how the server is', () => {
    const since = before(3 * 86_400 + 4 * 3600);
    expect(serverState('live', since, now)).toEqual({ text: 'Running · up 3 d 4 h', tone: 'ok' });
    expect(serverState('live', undefined, now).text).toBe('Running');
    expect(serverState('connecting', since, now).text).toBe('Connecting…');
    expect(serverState('reconnecting', since, now).tone).toBe('late');
    expect(serverState('offline', since, now)).toEqual({
      text: 'Can’t reach the server',
      tone: 'broken',
    });
  });
});

const day = (date: string, polls: number, pollsRefused: number, pollsFailed: number) => ({
  date,
  polls,
  pollsRefused,
  pollsFailed,
});

describe('the strips', () => {
  it('scales the polls to the busiest day', () => {
    const strip = pollStrip([
      day('a', 0, 0, 0),
      day('b', 10, 0, 0),
      day('c', 5, 1, 0),
      day('d', 4, 0, 1),
    ]);
    expect(strip.map((each) => each.tone)).toEqual(['neutral', 'ok', 'late', 'broken']);
    expect(strip.map((each) => each.level)).toEqual([0.2, 1, 0.5, 0.4]);
  });
});

const flights: FlightLike[] = [
  {
    id: 'UAL2012-KEWR-2026-11-15',
    number: '2012',
    airline: { iata: 'UA', icao: 'UAL' },
    phase: 'SCHEDULED',
  },
];
const line = (kind: string, detail = '{}') => activityLine(event(kind, detail), flights);

describe('the LATEST lines', () => {
  it('tells an event in words', () => {
    const poll = event('poll.finished', '{"outcome":"ok","costUsd":0.005}', {
      flightId: 'UAL2012-KEWR-2026-11-15',
    });
    expect(activityLine(poll, flights)).toMatchObject({
      text: 'UA 2012 polled',
      trailing: '$0.005',
    });
    const push = event('apns.attempt', '{"push":"update","result":"sent","durationMs":120}', {
      flightId: 'UAL60-KSFO-2026-11-15',
    });
    expect(activityLine(push, flights)).toMatchObject({
      text: 'UAL 60: Live Activity updated',
      trailing: '0.1 s',
    });
    const gate = event('ingest', '{}', {
      flightId: 'UAL60-KSFO-2026-11-15',
      summary: '2 field(s) differ (poll), 1 reported: Gate changed from G98 to G94',
    });
    expect(activityLine(gate, flights)?.text).toBe('UAL 60: Gate changed from G98 to G94');
    const quiet = event('ingest', '{}', { summary: 'Unchanged (poll)' });
    expect(activityLine(quiet, flights)).toBeNull();
    expect(activityLines([quiet, poll, push, poll], flights, 2)).toHaveLength(2);
  });

  it('tells every kind it knows, and skips the rest', () => {
    expect(line('poll.finished', '{"outcome":"not found"}')).toMatchObject({
      text: 'A flight polled: not found yet',
      trailing: 'free',
    });
    expect(line('poll.finished', '{"outcome":"refused"}')?.tone).toBe('late');
    expect(line('poll.finished', '{"outcome":"failed"}')?.tone).toBe('broken');
    expect(line('apns.attempt', '{"push":"alert","result":"sent"}')?.text).toBe(
      'A flight: alert sent',
    );
    expect(line('apns.attempt', '{"push":"start","result":"retry"}')?.trailing).toBe('retry');
    expect(line('apns.attempt', '{"push":"end","result":"BadDeviceToken"}')).toMatchObject({
      text: 'A flight: push not delivered',
      trailing: 'BadDeviceToken',
    });
    expect(line('flight.saved')?.text).toBe('A flight saved');
    expect(line('flight.removed')?.text).toBe('A flight taken off');
    expect(line('pairing.redeemed')).toMatchObject({ text: 'An iPhone paired', tone: 'ok' });
    expect(line('client.app_opened')?.text).toBe('Deplane opened on the iPhone');
    expect(line('push.queued')).toBeNull();
  });
});

describe('the spend', () => {
  it('projects the month as the backend does', () => {
    // Half of November (30 days) gone at noon on the 15th: 14.5 days.
    expect(projectedMonth(1.45, now)).toBeCloseTo(3, 4);
    // Under an hour into the month: an hour's data at least.
    const start = new Date(1_793_491_200_000);
    expect(projectedMonth(0.01, new Date(start.getTime() + 60_000))).toBeCloseTo(0.01 * 720, 4);
  });

  it('says where the month is going', () => {
    expect(spendHeadline(1.84, 5, 4.1, now, 'UTC').text).toBe(
      '$1.84 of $5.00 · on track to finish November at $4.10',
    );
    const over = spendHeadline(3, 5, 6.2, now, 'UTC');
    expect(over).toEqual({
      text: '$3.00 of $5.00 · on pace to reach the cap before November ends',
      overCap: true,
    });
    expect(spendHeadline(5, 5, 10, now, 'UTC').text).toBe('$5.00 of $5.00 · the cap is reached');
  });
});
