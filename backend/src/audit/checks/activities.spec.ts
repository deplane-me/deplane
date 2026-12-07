import {
  ev,
  found,
  ingest,
  messages,
  PHONE,
  queued,
  seconds,
  snapshot,
  state,
  T0,
} from './trail.fixture.js';

// The Live Activity checks' edges, on made-up trails.

const opened = () => [ev(0, 'activity.registered', { deviceId: PHONE })];
const STAMP = seconds(T0);
const end = (minute: number, reason: string, aps: Record<string, unknown>) =>
  queued(minute, 'end', { reason, payload: { aps: { timestamp: STAMP, ...aps } } });
const departing = (departs: number) => ({
  payload: { aps: { 'content-state': state({ departs }) } },
});
const plan = (at: string | null) => ev(0, 'poll.planned', { detail: { at, rule: 'r' } });
const update = (aps: Record<string, unknown>) => queued(5, 'update', { payload: { aps } });
/** An ingest of the flight down since T0 with no gate time. */
const down = (minute: number) =>
  ingest(minute, {
    after: snapshot({ 'arrival.actualOn': '2026-11-27T20:00:00Z' }),
    phase: { before: 'landed', after: 'landed' },
  });

describe('the Live Activity checks', () => {
  it('find an activity updated, not ended, once the flight is at the gate', () => {
    const atGate = ingest(10, {
      after: snapshot({ 'arrival.actualIn': '2026-11-27T20:09:00Z' }),
      phase: { before: 'landed', after: 'arrived' },
    });
    const events = [...opened(), atGate, queued(10, 'update', {}, { causeId: atGate.id })];
    expect(messages(events, 'activity-current')).toEqual([
      'The flight is at the gate, but its Live Activity on 7b0c3f5e was updated, not ended',
    ]);
  });

  it('find an activity updated, not ended, once the flight is down an hour with no gate time', () => {
    // Wheels on at T0 and never a gate time: still current at 59 minutes, over at 60.
    const early = down(59);
    const late = down(60);
    const events = [
      ...opened(),
      early,
      queued(59, 'update', {}, { causeId: early.id }),
      late,
      queued(60, 'update', {}, { causeId: late.id }),
    ];
    expect(messages(events, 'activity-current')).toEqual([
      'The flight is down an hour with no gate time, but its Live Activity on 7b0c3f5e was updated, not ended',
    ]);
  });

  it('take an end down an hour with no gate time as arrived, dismissed an hour after that hour', () => {
    const landed = state({ phase: 'LANDED', landed: true, landing: STAMP });
    const right = end(60, 'arrived', {
      'content-state': landed,
      'dismissal-date': STAMP + 2 * 3600,
    });
    expect(found([right], 'activity-end')).toEqual([]);
    const wrong = end(60, 'arrived', { 'content-state': landed, 'dismissal-date': STAMP + 3600 });
    expect(found([wrong], 'activity-end')).toHaveLength(1);
  });

  it.each([
    ['removed', ev(1, 'device.removed', { legId: null, deviceId: PHONE })],
    [
      'moved',
      ev(1, 'device.registered', { legId: null, deviceId: PHONE, detail: { movedFrom: 'live' } }),
    ],
    [
      'token dropped',
      ev(1, 'token.dropped', { deviceId: PHONE, detail: { tokenKind: 'activity' } }),
    ],
  ])('expects nothing more of an activity once its device is %s', (_why, gone) => {
    expect(found([...opened(), gone, ingest(10)], 'activity-current')).toEqual([]);
    expect(found([...opened(), ingest(10)], 'activity-current')).toHaveLength(1);
  });

  it('find a start with no state, or outside the window', () => {
    const events = [
      queued(0, 'start', {}),
      queued(1, 'start', departing(STAMP + 5 * 3600), { deviceId: 'other' }),
    ];
    expect(messages(events, 'activity-start')).toEqual([
      'Started with no departure (no state): outside the window',
      'Started 299 min before departure (SCHEDULED): outside the window',
    ]);
  });

  it('find an update after the end, unless the app reported the activity again', () => {
    const cancelled = end(0, 'cancelled', {
      'content-state': state({ phase: 'CANCELLED' }),
      'dismissal-date': STAMP + 4 * 3600,
    });
    expect(messages([cancelled, queued(1, 'update', {})], 'activity-end')).toEqual([
      'A Live Activity update after it was ended',
    ]);
    const again = ev(1, 'activity.registered', { deviceId: PHONE });
    expect(found([cancelled, again, queued(2, 'update', {})], 'activity-end')).toEqual([]);
    expect(found([end(0, 'removed', { 'dismissal-date': STAMP })], 'activity-end')).toEqual([]);
    expect(found([end(0, 'lost', {})], 'activity-end')).toHaveLength(1);
  });

  it('look at a stale-date after polling stopped, or one outside a poll, and miss none', () => {
    expect(found([plan(null), update({ 'stale-date': 1 })], 'stale-date')).toMatchObject([
      { severity: 'look' },
    ]);
    expect(found([plan(null), update({})], 'stale-date')).toEqual([]);
    const later = update({ 'stale-date': STAMP + 3 * 3600 });
    expect(found([plan('2026-11-27T21:00:00Z'), later], 'stale-date')).toMatchObject([
      { severity: 'look' },
    ]);
    expect(found([plan('2026-11-27T21:00:00Z'), update({})], 'stale-date')).toHaveLength(1);
  });
});
