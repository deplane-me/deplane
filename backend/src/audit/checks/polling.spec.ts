import { SHIPPED_SCHEDULE } from '../../flights/poll-schedule.js';
import { summarize, type TrailEvent } from './index.js';
import { ev, found, gate, ingest, messages, snapshot } from './trail.fixture.js';

// The polling, spend and state checks' edges, and the summary, on made-up
// trails.

const plan = (minute: number, at: string) =>
  ev(minute, 'poll.planned', { detail: { at, rule: 'r' } });
const started = (minute: number, detail: Record<string, unknown>) =>
  ev(minute, 'poll.started', { detail: { rule: 'r', dueAt: null, lateMs: null, ...detail } });
const call = (dataSource: string, detail: Record<string, unknown>) =>
  ev(0, 'provider.call', {
    dataSource,
    detail: { endpoint: '/flights/{ident}', status: 'ok', pages: 1, ...detail },
  });
/** What poll-cadence finds wrong with a plan itself. */
const misplans = (event: TrailEvent) =>
  messages([event], 'poll-cadence').filter((each) => each.startsWith('Planned'));

describe('the polling checks', () => {
  it('find a poll before it was due, one under another plan, two at once, and a gap', () => {
    const events = [
      plan(0, '2026-11-27T20:10:00Z'),
      started(10, { lateMs: -1000, dueAt: '2026-11-27T20:20:00Z' }),
      started(10.5, { lateMs: 0 }),
      plan(11, '2026-11-27T21:00:00Z'),
    ];
    expect(messages(events, 'poll-cadence')).toEqual(
      expect.arrayContaining([
        'Polled before it was due',
        'Due 2026-11-27T20:20:00Z, but the last plan said 2026-11-27T20:10:00Z (a poll that died under its lease?)',
        'Two polls within a minute',
        'A poll was planned for 2026-11-27T21:00:00Z and none ran by 2026-11-28T02:00:00.000Z',
      ]),
    );
    const removed = [plan(0, '2026-11-27T21:00:00Z'), ev(1, 'flight.removed')];
    expect(found(removed, 'poll-cadence')).toEqual([]);
  });

  it('work a plan out again under the table it was made with, and skip one from another table', () => {
    const input = {
      phase: 'scheduled',
      times: { scheduledOut: '2026-11-28T02:00:00Z' },
      now: '2026-11-27T20:00:00Z',
      lastPolledAt: '2026-11-27T20:00:00Z',
    };
    const planned = (detail: Record<string, unknown>) =>
      ev(0, 'poll.planned', { detail: { input, ...detail } });
    const right = planned({
      at: '2026-11-27T21:00:00.000Z',
      rule: '6 h to 2 h before departure: every 1 h',
      schedule: SHIPPED_SCHEDULE.version,
      band: 'hours-before',
    });
    const wrong = planned({
      at: '2026-11-27T20:30:00Z',
      rule: 'every 30 minutes',
      schedule: SHIPPED_SCHEDULE.version,
      band: 'hours-before',
    });
    const older = planned({ at: '2026-11-27T20:30:00Z', rule: 'every 30 minutes', schedule: 'v0' });
    expect(misplans(right)).toEqual([]);
    expect(misplans(wrong)).toEqual([
      `Planned 2026-11-27T20:30:00Z (every 30 minutes); schedule ${SHIPPED_SCHEDULE.version} says 2026-11-27T21:00:00.000Z (6 h to 2 h before departure: every 1 h)`,
    ]);
    expect(misplans(older)).toEqual([]);
  });

  it('find a read that paid: a flight, conditions or position call outside a poll', () => {
    const inPoll = [
      started(0, {}),
      call('live', { purpose: 'conditions', endpoint: '/airports/{id}/delays', costUsd: 0.01 }),
    ];
    expect(found(inPoll, 'read-paid')).toEqual([]);
    const page = ev(5, 'provider.call', {
      legId: null,
      correlationId: 'a-request',
      detail: {
        endpoint: '/airports/{id}/delays',
        purpose: 'conditions',
        status: 'ok',
        pages: 1,
        costUsd: 0.01,
      },
    });
    const refreshed = ev(6, 'provider.call', {
      correlationId: 'another-request',
      detail: {
        endpoint: '/flights/{ident}',
        purpose: 'track',
        status: 'ok',
        pages: 1,
        costUsd: 0.005,
      },
    });
    const search = ev(7, 'provider.call', {
      legId: null,
      correlationId: 'a-search',
      detail: {
        endpoint: '/flights/{ident}',
        purpose: 'search',
        status: 'ok',
        pages: 1,
        costUsd: 0.005,
      },
    });
    expect(found([page, refreshed, search], 'read-paid')).toMatchObject([
      {
        severity: 'certain',
        message: 'A conditions call (/airports/{id}/delays) outside any poll: a read that paid',
      },
      {
        severity: 'certain',
        message: 'A track call (/flights/{ident}) outside any poll: a read that paid',
      },
    ]);
  });

  it('call an error of the app’s own certain', () => {
    const failed = ev(0, 'poll.finished', {
      detail: { outcome: 'error', code: 'ERROR', costUsd: 0, calls: [] },
    });
    expect(found([failed], 'poll-outcome')).toMatchObject([
      { severity: 'certain', message: 'Poll error (ERROR)' },
    ]);
  });

  it('find an endpoint with no price, a live call at the wrong price, a poll that doesn’t add up', () => {
    const events = [
      call('preview', { endpoint: '/history/{id}', costUsd: 0 }),
      call('live', { pages: 2, costUsd: 0.005 }),
      call('live', { status: 'error', pages: 0, costUsd: 0 }),
      ev(1, 'poll.finished', {
        detail: { outcome: 'ok', costUsd: 0.02, calls: [{ id: 1, costUsd: 0.005 }] },
      }),
    ];
    expect(messages(events, 'cost')).toEqual([
      '/history/{id} isn’t in the price list',
      '/flights/{ident} cost $0.0050; the price list says $0.0100',
      'The poll’s cost isn’t its calls’ sum',
    ]);
  });
});

describe('the state checks', () => {
  it('find a phase going back, and actual times moving or out of order', () => {
    const events = [
      ingest(0, { phase: { before: 'landed', after: 'scheduled' } }),
      ingest(1, { phase: { before: 'en_route', after: 'departed' } }),
      ingest(2, {
        before: snapshot({ 'departure.actualOut': '2026-11-27T19:00:00Z' }),
        after: snapshot({
          'departure.actualOut': '2026-11-27T19:05:00Z',
          'departure.actualOff': '2026-11-27T19:01:00Z',
        }),
      }),
    ];
    const said = found(events, 'transitions').map((each) => [each.severity, each.message]);
    expect(said).toEqual(
      expect.arrayContaining([
        ['certain', 'Phase went back: landed → scheduled'],
        ['look', 'Phase went back: en_route → departed'],
        ['look', 'departure.actualOut moved: 2026-11-27T19:00:00.000Z → 2026-11-27T19:05:00.000Z'],
        [
          'certain',
          'departure.actualOut 2026-11-27T19:05:00.000Z is after departure.actualOff 2026-11-27T19:01:00.000Z',
        ],
      ]),
    );
  });
});

describe('the summary', () => {
  it('counts events by kind and outcome, changes, spend and findings', () => {
    const events = [
      ev(0, 'poll.finished', { detail: { outcome: 'ok' } }),
      ingest(1, { reported: [gate] }),
      call('live', { costUsd: 0.005 }),
    ];
    const look = { check: 'x', severity: 'look' as const, message: '', eventIds: [] };
    const { counts, spentUsd } = summarize(events, [look]);
    expect(counts).toMatchObject({
      'poll.finished': 1,
      'poll.finished:ok': 1,
      ingest: 1,
      changes: 1,
      'findings:look': 1,
    });
    expect(spentUsd).toBe(0.005);
  });
});
