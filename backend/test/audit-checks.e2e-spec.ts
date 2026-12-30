import { CHECKS, runChecks, type TrailEvent } from '../src/audit/checks/index.js';
import { startApp, type TestApp } from './support/app.js';
import { timeline, toTrail } from './support/audit.js';
import { flyUa2012, UA2012 } from './support/journey.js';

// The audit checks against UA 2012's real trail (support/journey.ts):
// clean as it is, and each one firing on a copy doctored to break its rule:
// a wrong alert, a missed one, a repeat, a flip-flop, a check-in reminder too late, a leave alert too late, a Live Activity left
// stale, started twice or redrawn too soon, a bad stale-date, priority or connection, a late poll, a wrong
// cost, a read that paid, a usual-terminal look decided twice, a phase going back, an APNs failure, a push past a switch, a stuck
// outbox row, refreshes too close together, a push the phone never saw.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

type Doctor = (events: TrailEvent[]) => TrailEvent[];

const pushOf = (event: TrailEvent) => event.detail.push;
const is = (kind: string, push?: string) => (event: TrailEvent) =>
  event.kind === kind && (push === undefined || pushOf(event) === push);
const first = (events: TrailEvent[], test: (event: TrailEvent) => boolean) => {
  const found = events.find((event) => test(event));
  if (found === undefined) {
    throw new Error('The trail has no such event');
  }
  return found;
};
const later = (event: TrailEvent, ms: number, id: number): TrailEvent => ({
  ...structuredClone(event),
  id,
  at: new Date(event.at.getTime() + ms),
});
const gateAlert = (event: TrailEvent) =>
  is('push.queued', 'alert')(event) && event.summary.includes('Gate changed');
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
/** A part of an event's detail, to change in place. */
const part = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) {
    throw new Error('Not an object');
  }
  return value;
};
const aps = (event: TrailEvent) => part(part(event.detail.payload).aps);

/** For each check, a doctoring of the trail that breaks its rule. */
const DOCTORS: Record<string, Doctor> = {
  'alert-warranted': (events) => {
    const alert = first(events, gateAlert);
    alert.detail.news = [
      { field: 'departure.gate', old: 'C71', new: 'Z1', text: 'Gate changed from C71 to Z1' },
    ];
    return events;
  },
  'alert-wording': (events) => {
    part(aps(first(events, gateAlert)).alert).body = 'Gate changed from C71 to D1';
    return events;
  },
  'alert-missed': (events) => events.filter((event) => !gateAlert(event)),
  'alert-repeated': (events) => [...events, later(first(events, gateAlert), 60_000, 9_000_001)],
  'flip-flop': (events) => {
    const ingest = first(
      events,
      (event) => event.kind === 'ingest' && event.summary.includes('Gate changed'),
    );
    const back = later(ingest, 60_000, 9_000_002);
    back.detail.reported = [
      { field: 'departure.gate', old: 'C93', new: 'C71', text: 'Gate changed from C93 to C71' },
    ];
    return [...events, back];
  },
  // UA 2012 was saved five hours out, too late for one: a check-in reminder an hour before it left.
  'checkin-reminder': (events) => {
    const reminder = later(first(events, gateAlert), 0, 9_000_006);
    Object.assign(reminder.detail, { push: 'checkin', news: undefined, minutesToDeparture: 60 });
    return [...events, reminder];
  },
  // Nobody set a time to leave for it: an alert an hour after one.
  'leave-alert': (events) => {
    const alert = later(first(events, gateAlert), 0, 9_000_008);
    Object.assign(alert.detail, { push: 'leave', news: undefined, minutesLate: 60 });
    return [...events, alert];
  },
  'activity-current': (events) => {
    const ingests = new Set(
      events.filter((event) => event.kind === 'ingest').map((event) => event.id),
    );
    const update = first(
      events,
      (event) => is('push.queued', 'update')(event) && ingests.has(event.causeId ?? 0),
    );
    return events.filter((event) => event.causeId !== update.causeId || event.deviceId === null);
  },
  'activity-start': (events) => [
    ...events,
    later(first(events, is('push.queued', 'start')), 60_000, 9_000_003),
  ],
  'activity-end': (events) => {
    aps(first(events, is('push.queued', 'end')))['dismissal-date'] = 1;
    return events;
  },
  // A second redraw a minute after the first.
  'activity-redraw': (events) => [
    ...events,
    later(first(events, is('push.queued', 'redraw')), 60_000, 9_000_006),
  ],
  'activity-priority': (events) => {
    const update = first(
      events,
      (event) => is('push.queued', 'update')(event) && event.detail.priority === 5,
    );
    update.detail.priority = 10;
    return events;
  },
  // A connection 10 minutes after it lands, called safe.
  'activity-connection': (events) => {
    const state = part(aps(first(events, is('push.queued', 'update')))['content-state']);
    const leaves = Number(state.arrives) + 600;
    state.connection = {
      name: 'UA 60',
      destination: 'MEL',
      gate: null,
      terminal: null,
      departs: leaves,
      departsScheduled: leaves,
      verdict: 'SAFE',
    };
    return events;
  },
  'stale-date': (events) => {
    const update = first(events, is('push.queued', 'update'));
    aps(update)['stale-date'] = Number(aps(update)['stale-date']) + 3600;
    return events;
  },
  'poll-cadence': (events) => {
    first(events, is('poll.planned')).detail.rule = 'whenever';
    return events;
  },
  'poll-outcome': (events) => {
    Object.assign(first(events, is('poll.finished')).detail, {
      outcome: 'refused',
      code: 'BUDGET_EXHAUSTED',
    });
    return events;
  },
  // A poll's call made as if a page load had made it, outside any poll.
  'read-paid': (events) => {
    first(
      events,
      (event) => is('provider.call')(event) && event.detail.purpose === 'track',
    ).correlationId = 'a-page-load';
    return events;
  },
  // UA 2012 was saved five hours out: decided not to look. Decided again, as a second save racing it might.
  'usual-once': (events) => [
    ...events,
    later(first(events, is('usual.decided')), 60_000, 9_000_007),
  ],
  cost: (events) => {
    first(events, is('provider.call')).detail.costUsd = 0.005;
    return events;
  },
  transitions: (events) => {
    const ingest = first(
      events,
      (event) => event.kind === 'ingest' && event.detail.unchanged === true,
    );
    part(ingest.detail.after)['departure.actualOut'] = '2030-01-01T00:00:00Z';
    return events;
  },
  apns: (events) => {
    Object.assign(first(events, is('apns.attempt')).detail, {
      result: 'failed',
      status: 400,
      reason: 'BadTopic',
    });
    return events;
  },
  switches: (events) => {
    const registered = first(events, is('device.registered'));
    const off = later(registered, 1000, 9_000_004);
    off.detail.notifications = false;
    return [...events, off];
  },
  'outbox-stuck': (events) => {
    const queued = first(events, gateAlert);
    return events.filter(
      (event) => !(event.kind === 'apns.attempt' && event.outboxId === queued.outboxId),
    );
  },
  // A second refresh to the phone a minute after one went.
  'refresh-rate': (events) => {
    const sent = first(
      events,
      (event) => is('apns.attempt', 'refresh')(event) && event.detail.result === 'sent',
    );
    return [...events, later(sent, 60_000, 9_000_005)];
  },
  'phone-saw': (events) => {
    const seen = first(events, is('client.push_received'));
    return events.filter((event) => event.id !== seen.id);
  },
};

describe('the audit checks, on a real trail (e2e, preview data source, APNs stub)', () => {
  let t: TestApp;
  let events: TrailEvent[];
  let until: Date;

  beforeAll(async () => {
    t = await startApp('2026-11-27T17:00:00Z');
    stub.reset();
    await flyUa2012(t, stub);
    const body = (await timeline(t, UA2012)).data.auditTimeline;
    events = toTrail(body);
    until = new Date(body.until);
  }, 120_000);

  afterAll(async () => {
    await t.close();
  });

  it('find nothing on the trail as it is', () => {
    expect(runChecks(events, { until })).toEqual([]);
  });

  it('have a doctoring for every check', () => {
    expect(Object.keys(DOCTORS).toSorted()).toEqual(CHECKS.map((each) => each.name).toSorted());
  });

  it.each(Object.entries(DOCTORS))('%s fires on a trail doctored to break it', (name, doctor) => {
    const findings = runChecks(doctor(structuredClone(events)), { until });
    expect(findings.map((each) => each.check)).toContain(name);
    const found = findings.find((each) => each.check === name);
    expect(found?.eventIds.length).toBeGreaterThan(0);
  });
});
