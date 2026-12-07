import { attempt, ev, found, messages, PHONE, queued, registered, state } from './trail.fixture.js';

// The delivery checks' edges, on made-up trails.

const removed = ev(0, 'device.removed', { legId: null, deviceId: PHONE });
const notify = (minute: number, on: boolean) =>
  ev(minute, 'device.notify', { legId: null, deviceId: PHONE, detail: { notify: on } });

describe('the sending checks', () => {
  it('look at a dropped token and a third try', () => {
    const events = [
      attempt(0, { result: 'dropped', status: 410, reason: 'Unregistered' }),
      attempt(1, { result: 'retry', attempt: 3, status: 503, reason: 'ServiceUnavailable' }),
    ];
    expect(messages(events, 'apns')).toEqual([
      'Token dropped: 410 Unregistered',
      'Try 3 of the alert failed: 503 ServiceUnavailable',
    ]);
  });

  it('find a start past the switch, and look at an update past it', () => {
    const events = [
      registered(0, { liveActivities: false }),
      queued(1, 'start', {}),
      queued(2, 'update', {}),
    ];
    expect(found(events, 'switches').map((each) => each.severity)).toEqual(['certain', 'look']);
    expect(found([removed, queued(1, 'start', {})], 'switches')).toEqual([]);
  });

  it('find anything sent to a device this server is silenced on, by registering or setDeviceNotify', () => {
    expect(
      messages([registered(0, { notify: false }), queued(1, 'alert', {})], 'switches'),
    ).toEqual(['Sent an alert to a device this server is silenced on']);
    const events = [
      registered(0, {}),
      notify(1, false),
      queued(2, 'update', {}),
      notify(3, true),
      queued(4, 'alert', {}),
    ];
    expect(found(events, 'switches').map((each) => each.eventIds)).toEqual([[events[2]?.id]]);
  });

  it('find a row left waiting past its retry, but not one superseded', () => {
    const waiting = queued(0, 'update', {}, { outboxId: 7 });
    const retry = attempt(
      1,
      { result: 'retry', outboxId: 7, nextAttemptAt: '2026-11-27T20:02:00Z' },
      { outboxId: 7 },
    );
    expect(found([waiting, retry], 'outbox-stuck')).toMatchObject([
      { severity: 'certain', message: 'Outbox row 7 not retried 358 min on' },
    ]);
    const superseded = queued(2, 'update', { supersedes: [7] }, { outboxId: 8 });
    const sent = attempt(3, { outboxId: 8 }, { outboxId: 8 });
    expect(found([waiting, superseded, sent], 'outbox-stuck')).toEqual([]);
  });

  it('match what the phone saw by apns-id or observedAt, and look at one it never sent', () => {
    const update = queued(0, 'update', {
      payload: { aps: { 'content-state': state({ observedAt: 42 }) } },
    });
    const events = [
      update,
      attempt(0, { push: 'update', apnsId: 'u1' }, { causeId: update.id }),
      attempt(1, { apnsId: 'a1' }),
      ev(2, 'client.activity_updated', { deviceId: PHONE, detail: { observedAt: 42 } }),
      ev(2, 'client.push_received', { deviceId: PHONE, detail: { notificationId: 'a1' } }),
      ev(3, 'client.push_received', { deviceId: PHONE, detail: {} }),
    ];
    expect(messages(events, 'phone-saw')).toEqual([
      'The phone saw a push the trail has no record of sending',
    ]);
    expect(found(events.slice(0, 3), 'phone-saw')).toEqual([]);
  });
});
