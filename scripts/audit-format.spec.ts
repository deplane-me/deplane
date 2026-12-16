import { type AuditTimeline, detailLines, formatTimeline, localTime } from './audit-format.ts';
import { instantOf } from './audit.ts';

// The audit script's text, from a made-up preview timeline: one line per event
// with its local time, the detail lines a reader greps for, the findings
// with their rules.

const event = (id: number, kind: string, summary: string, detail: object) => ({
  id: String(id),
  at: `2026-11-27T21:0${String(id)}:00Z`,
  kind,
  flightId: 'UAL2012-KEWR-2026-11-27',
  deviceId: id > 2 ? '7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d' : null,
  correlationId: '5f3a1b2c-0000-4000-8000-000000000001',
  causeId: id === 1 ? null : String(id - 1),
  outboxId: null,
  summary,
  detail: JSON.stringify(detail),
});

const TIMELINE: AuditTimeline = {
  until: '2026-11-28T05:30:00Z',
  truncated: false,
  spentUsd: 0,
  flights: [
    {
      flightId: 'UAL2012-KEWR-2026-11-27',
      originTimeZone: 'America/New_York',
      destinationTimeZone: 'America/Los_Angeles',
    },
  ],
  events: [
    event(1, 'poll.started', 'Poll (scheduled), due 2026-11-27T21:00:00Z, 30 s late: hourly', {}),
    event(2, 'ingest', '1 field(s) differ (poll), 1 reported: Gate changed from C71 to C93', {
      phase: { before: 'scheduled', after: 'scheduled' },
      source: 'poll',
      diff: [{ field: 'departure.gate', old: 'C71', new: 'C93' }],
      reported: [{ field: 'departure.gate', text: 'Gate changed from C71 to C93' }],
      held: ['progressPercent'],
    }),
    event(3, 'push.queued', 'Alert to a1a1a1a1', {
      token: 'a1a1a1a1',
      tokenKind: 'device',
      priority: 10,
      payload: {
        aps: {
          alert: { title: 'UA 2012 · EWR to SFO', body: 'Gate changed from C71 to C93' },
          'interruption-level': 'time-sensitive',
          'content-state': { phase: 'SCHEDULED', departs: 1_795_820_400, departureGate: 'C93' },
          'stale-date': 1_795_821_300,
        },
      },
      news: [{ field: 'departure.gate', old: 'C71', new: 'C93' }],
      reason: 'after a poll',
      changed: ['departureGate'],
    }),
    event(4, 'apns.attempt', 'APNs alert to a1a1a1a1, try 1: 200 → sent', {
      status: 200,
      reason: null,
      apnsId: 'b2b2',
      result: 'sent',
      durationMs: 4,
    }),
    event(5, 'client.push_received', 'The phone: push received', { notificationId: 'x' }),
  ],
  findings: [
    { check: 'alert-wording', severity: 'CERTAIN', message: 'Wrong', eventIds: ['3'] },
    { check: 'poll-cadence', severity: 'LOOK', message: 'Late', eventIds: ['1'] },
  ],
  counts: [{ name: 'poll.started', count: 1 }],
};

describe('the audit script’s text', () => {
  const text = formatTimeline(TIMELINE, new Map([['alert-wording', 'The body is its news.']]), {
    dataSource: 'preview',
    since: null,
  });

  it('heads it with the flight, its data source, counts and zones', () => {
    expect(text.split('\n')[0]).toBe(
      'UAL2012-KEWR-2026-11-27  data source=preview  events=5  spent=$0.0000  since=∅  until=2026-11-28T05:30:00Z',
    );
    expect(text).toContain('zones: UAL2012-KEWR-2026-11-27=America/New_York→America/Los_Angeles');
    expect(text).toContain('counts: poll.started=1');
  });

  it('gives each event its time in UTC and the origin’s, its ids and summary', () => {
    expect(text).toContain(
      '2026-11-27T21:01:00Z (16:01:00 EST) poll.started #1 c:5f3a1b2c  Poll (scheduled)',
    );
    expect(text).toContain('ingest #2 c:5f3a1b2c ←#1');
    expect(text).toContain('apns.attempt #4 c:5f3a1b2c ←#3 dev:7b0c3f5e');
  });

  it('indents what a reader greps for', () => {
    expect(text).toContain('    diff departure.gate: C71 → C93');
    expect(text).toContain('    reported departure.gate: “Gate changed from C71 to C93”');
    expect(text).toContain('    held (not told): progressPercent');
    expect(text).toContain(
      '    alert: “UA 2012 · EWR to SFO” — “Gate changed from C71 to C93” time-sensitive',
    );
    expect(text).toContain('    news departure.gate: C71 → C93');
    expect(text).toContain('    state: phase=SCHEDULED departs=');
    expect(text).toContain('    stale-date: 2026-');
    expect(text).toContain('    why: after a poll; changed departureGate');
    expect(text).toContain('    status=200 reason=∅ apns-id=b2b2 → sent (4 ms, outbox ∅)');
    expect(text).toContain('    notificationId=x');
  });

  it('ends with the findings, each with its rule', () => {
    expect(text).toContain('FINDINGS 2 (1 certain, 1 look)');
    expect(text).toContain('  CERTAIN alert-wording: Wrong  [#3]');
    expect(text).toContain('      rule: The body is its news.');
    expect(text).toContain('      rule: ?');
  });

  it('says what each other kind needs, and nothing for the rest', () => {
    expect(detailLines('push.skipped', { push: 'alert', reason: 'notifications off' })).toEqual([
      'no alert: notifications off',
    ]);
    expect(
      detailLines('poll.planned', { input: { phase: 'scheduled', lastPolledAt: null } }),
    ).toEqual(['from: phase=scheduled lastPolledAt=∅']);
    expect(detailLines('poll.planned', {})).toEqual([]);
    expect(detailLines('flight.saved', {})).toEqual([]);
    expect(localTime('2026-11-27T21:00:00Z', null)).toBe('');
  });
});

describe('the audit script’s times', () => {
  const now = new Date('2026-11-28T12:00:00Z');

  it('takes 90m, 12h, 3d as that long ago, or an ISO time', () => {
    expect(instantOf('90m', now)).toBe('2026-11-28T10:30:00.000Z');
    expect(instantOf('12h', now)).toBe('2026-11-28T00:00:00.000Z');
    expect(instantOf('3d', now)).toBe('2026-11-25T12:00:00.000Z');
    expect(instantOf('2026-11-27T20:00:00Z', now)).toBe('2026-11-27T20:00:00.000Z');
    expect(() => instantOf('yesterday', now)).toThrow('isn’t a time');
  });
});
