import {
  ev,
  found,
  gate,
  ingest,
  messages,
  queued,
  registered,
  snapshot,
} from './trail.fixture.js';

// The alert checks' edges, on made-up trails.

const OTHER = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';
const aircraft = {
  field: 'aircraft.registration',
  old: null,
  new: 'N1',
  text: 'Aircraft N1 assigned',
};
const expected = {
  field: 'departure.estimatedOut',
  old: null,
  new: '2026-11-27T22:30:00.000Z',
  text: 'Departure now expected at 2:30 PM',
};

describe('the alert checks', () => {
  it('find an alert nothing caused, one with no news, and one whose news isn’t news', () => {
    const cause = ingest(0, {
      reported: [aircraft],
      after: snapshot({ 'aircraft.registration': 'N1' }),
    });
    const events = [
      queued(1, 'alert', { news: [gate] }),
      cause,
      queued(2, 'alert', { news: [] }, { causeId: cause.id }),
      queued(3, 'alert', { news: [aircraft] }, { causeId: cause.id }),
    ];
    expect(messages(events, 'alert-warranted')).toEqual(
      expect.arrayContaining([
        'An alert no ingest caused',
        'An alert with no news in it',
        'Alerted aircraft.registration, which isn’t news',
      ]),
    );
  });

  it('find a title, a thread and words that aren’t the flight’s', () => {
    const cause = ingest(0, {
      reported: [gate, expected],
      after: snapshot({ 'departure.gate': 'C93', 'departure.estimatedOut': expected.new }),
    });
    const news = [{ ...gate, text: 'Gate changed to C93' }, expected];
    const alert = queued(
      1,
      'alert',
      {
        news,
        payload: {
          aps: {
            alert: {
              title: 'UA 99 · EWR to SFO',
              body: 'Gate changed to C93. Departure now expected at 2:30 PM',
            },
            'thread-id': 'other',
          },
        },
      },
      { causeId: cause.id },
    );
    expect(messages([cause, alert], 'alert-wording')).toEqual(
      expect.arrayContaining([
        'The title “UA 99 · EWR to SFO” doesn’t name flight 2012',
        'Its thread-id isn’t the flight’s id',
        '“Gate changed to C93” doesn’t name C71 → C93',
        '“Departure now expected at 2:30 PM” should say 5:30 PM (2026-11-27T22:30:00.000Z in America/New_York)',
      ]),
    );
  });

  it('find a device left out of an alert, but not when nothing could go', () => {
    const news = ingest(5, { reported: [gate], after: snapshot({ 'departure.gate': 'C93' }) });
    const events = [
      registered(0),
      ev(1, 'device.registered', {
        legId: null,
        flightId: null,
        deviceId: OTHER,
        detail: {
          notifications: true,
          liveActivities: false,
          apnsToken: 'c1c1c1c1',
          startToken: null,
        },
      }),
      news,
      queued(5, 'alert', { news: [gate] }, { causeId: news.id, deviceId: OTHER }),
    ];
    expect(messages(events, 'alert-missed')).toEqual([
      'No alert to 7b0c3f5e, whose notifications are on',
    ]);
    const quiet = [
      news,
      ev(5, 'push.skipped', { causeId: news.id, detail: { push: 'any', reason: 'not saved' } }),
    ];
    expect(found(quiet, 'alert-missed')).toEqual([]);
  });

  it('find a change that went back within 30 minutes worth a look', () => {
    const events = [
      ingest(0, { reported: [gate] }),
      ingest(20, { reported: [{ ...gate, old: 'C93', new: 'C71' }] }),
    ];
    expect(found(events, 'flip-flop')).toMatchObject([
      { severity: 'look', message: 'departure.gate went C71 → C93 and back within 30 minutes' },
    ]);
  });
});

// The leave alert check.
const leave = (minute: number, minutesLate: number, deviceId?: string) =>
  queued(minute, 'leave', { minutesLate }, deviceId === undefined ? {} : { deviceId });
// One whose time to leave the estimate moved 40 minutes earlier.
const moved = (minutesLate: number, deviceId: string) =>
  queued(1, 'leave', { minutesLate, minutesEarlier: 40 }, { deviceId });

describe('the leave alert check', () => {
  it('is quiet for one alert per device, up to 15 minutes late', () => {
    const events = [registered(0), leave(1, 0), leave(2, 15, OTHER), queued(3, 'alert', {})];
    expect(messages(events, 'leave-alert')).toEqual([]);
  });

  it('allows for an estimate that moved the time to leave earlier, and no more', () => {
    expect(messages([moved(41, 'one'), moved(55, 'two')], 'leave-alert')).toEqual([]);
    expect(messages([moved(56, 'one')], 'leave-alert')).toEqual(['A leave alert 56 minutes late']);
  });

  it('finds a second one, one early or late, and one with no time to leave', () => {
    const events = [
      leave(0, 0),
      leave(5, 5),
      leave(6, 16, OTHER),
      leave(7, -3, 'early'),
      queued(8, 'leave', {}, { deviceId: 'another' }),
    ];
    expect(messages(events, 'leave-alert')).toEqual([
      'A second leave alert',
      'A leave alert 16 minutes late',
      'A leave alert 3 minutes early',
      'A leave alert with no time to leave',
    ]);
  });

  it('finds one to a device with notifications off', () => {
    const events = [registered(0, { notifications: false }), leave(1, 0)];
    expect(messages(events, 'switches')).toEqual([
      'Sent a leave alert with notifications off or no token',
    ]);
  });
});

// The check-in reminder check.
const reminder = (minute: number, minutesToDeparture: number | null, deviceId?: string) =>
  queued(minute, 'checkin', { minutesToDeparture }, deviceId === undefined ? {} : { deviceId });

describe('the check-in reminder check', () => {
  it('is quiet for one reminder per device inside the window', () => {
    const events = [registered(0), reminder(1, 24 * 60 + 5), reminder(2, 181, OTHER)];
    expect(messages(events, 'checkin-reminder')).toEqual([]);
  });

  it('finds a second reminder for the same flight on the same device', () => {
    const events = [reminder(0, 1400), reminder(5, 1395)];
    expect(messages(events, 'checkin-reminder')).toEqual(['A second check-in reminder']);
  });

  it('finds one sent too early, too late, or with no departure', () => {
    const events = [
      reminder(0, 30 * 60),
      reminder(1, 3 * 60, OTHER),
      queued(2, 'checkin', {}, { deviceId: 'another' }),
    ];
    expect(messages(events, 'checkin-reminder')).toEqual([
      'A check-in reminder 30 hours before departure',
      'A check-in reminder 3 hours before departure',
      'A check-in reminder with no departure',
    ]);
  });

  it('finds a reminder to a device with notifications off', () => {
    const events = [registered(0, { notifications: false }), reminder(1, 1400)];
    expect(messages(events, 'switches')).toEqual([
      'Sent a check-in reminder with notifications off or no token',
    ]);
  });

  it('leaves other pushes alone', () => {
    expect(messages([queued(0, 'alert', {}), queued(1, 'alert', {})], 'checkin-reminder')).toEqual(
      [],
    );
  });
});
