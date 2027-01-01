import { sql } from 'drizzle-orm';

import { AuditTrail } from '../src/audit/trail.service.js';
import { Database } from '../src/core/database/index.js';
import { days } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import { type AuditBody, timeline, toTrail, windowOf } from './support/audit.js';
import { flyUa2012, UA2012 } from './support/journey.js';
import { ACTIVITY, ALERTS, STARTS } from './support/push.js';
import { addFlight } from './support/queries.js';

// The audit trail end to end in the preview data source, on the fake provider, to the
// local APNs stub: UA 2012's day (support/journey.ts), delayed, moved to
// another gate, flown and at the gate, with a phone that takes alerts and
// Live Activities and says what it saw. Then the trail is read back as the
// audit script reads it, and the checks come back clean
// (audit-checks.e2e-spec.ts doctors this trail until each one fires).
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const phaseOf = (detail: Record<string, unknown>) =>
  typeof detail.phase === 'object' && detail.phase !== null && 'after' in detail.phase
    ? detail.phase.after
    : undefined;

describe('the audit trail (e2e, preview data source, APNs stub)', () => {
  let t: TestApp;
  let trail: AuditBody;

  beforeAll(async () => {
    t = await startApp('2026-11-27T17:00:00Z');
    stub.reset();
    await flyUa2012(t, stub);
    trail = (await timeline(t, UA2012)).data.auditTimeline;
  }, 120_000);

  afterAll(async () => {
    await t.close();
  });

  it('took the flight through its day: delayed, a new gate, gone, landed, at the gate', () => {
    const ingests = toTrail(trail).filter((event) => event.kind === 'ingest');
    const phases = ingests.map((event) => phaseOf(event.detail));
    expect([...new Set(phases)]).toEqual([
      'scheduled',
      'departed',
      'en_route',
      'landed',
      'arrived',
    ]);
    const told = ingests.map((event) => event.summary).join('\n');
    expect(told).toContain('Departure now expected at 5:30 PM');
    expect(told).toContain('Gate changed from C71 to C93');
  });

  it('records each poll: when it was due and why, its call, what it cost, the next one planned', () => {
    const events = toTrail(trail);
    const started = events.find((event) => event.kind === 'poll.started');
    expect(started?.detail.lateMs).toBe(30_000);
    expect(typeof started?.detail.rule).toBe('string');
    // A poll's events share its correlation id, each naming what caused it.
    const poll = events.filter((event) => event.correlationId === started?.correlationId);
    expect(poll.map((event) => event.kind)).toEqual(
      expect.arrayContaining([
        'poll.started',
        'provider.call',
        'ingest',
        'poll.planned',
        'poll.finished',
      ]),
    );
    const call = poll.find((event) => event.kind === 'provider.call');
    expect(call?.causeId).toBe(started?.id);
    expect(poll.find((event) => event.kind === 'ingest')?.causeId).toBe(call?.id);
    expect(call?.detail).toMatchObject({ endpoint: '/flights/{ident}', costUsd: 0, free: true });
    // The provider's answer is left out unless asked for.
    expect(call?.detail.body).toBeUndefined();
  });

  it('plans the next poll once per poll', () => {
    const events = toTrail(trail);
    const polls = events.filter((event) => event.kind === 'poll.started');
    const plans = events
      .filter((event) => event.kind === 'poll.planned')
      .map((event) => event.correlationId);
    expect(polls.length).toBeGreaterThan(10);
    expect(polls.map((poll) => plans.filter((id) => id === poll.correlationId).length)).toEqual(
      polls.map(() => 1),
    );
  });

  it('names the flight it saved', () => {
    const saved = toTrail(trail).filter((event) => event.kind === 'flight.saved');
    expect(saved.length).toBeGreaterThan(0);
    expect(saved.map((event) => event.flightId)).toEqual(saved.map(() => UA2012));
  });

  it('keeps the diff of each ingest, and says so when nothing changed', () => {
    const ingests = toTrail(trail).filter((event) => event.kind === 'ingest');
    const gate = ingests.find((event) => event.summary.includes('Gate changed'));
    expect(gate?.detail.diff).toEqual(
      expect.arrayContaining([{ field: 'departure.gate', old: 'C71', new: 'C93' }]),
    );
    expect(gate?.detail.before).toMatchObject({ 'departure.gate': 'C71' });
    expect(gate?.detail.after).toMatchObject({ 'departure.gate': 'C93' });
    expect(ingests.some((event) => event.summary.startsWith('Unchanged'))).toBe(true);
  });

  it('records every push: the alert as sent, the start, updates, redraws and the end, refreshes, and what APNs said', () => {
    const events = toTrail(trail);
    const pushes = events.filter((event) => event.kind === 'push.queued');
    expect(new Set(pushes.map((event) => event.detail.push))).toEqual(
      new Set(['alert', 'refresh', 'start', 'update', 'redraw', 'end']),
    );
    // In the air, between polls: the state again, quietly, so the bar moves on.
    const redraw = pushes.find((event) => event.detail.push === 'redraw');
    expect(redraw?.detail).toMatchObject({
      token: ACTIVITY.slice(0, 8),
      pushType: 'liveactivity',
      priority: 5,
      reason: 'redraw in the air',
      changed: [],
      payload: { aps: { event: 'update' } },
    });
    const refresh = pushes.find((event) => event.detail.push === 'refresh');
    expect(refresh?.detail).toMatchObject({
      token: ALERTS.slice(0, 8),
      pushType: 'background',
      priority: 5,
      payload: { aps: { 'content-available': 1 }, kind: 'refresh', flight: UA2012 },
      reason: 'a saved flight changed',
    });
    const alert = pushes.find((event) => event.summary.includes('Gate changed'));
    expect(alert?.detail).toMatchObject({
      token: ALERTS.slice(0, 8),
      priority: 10,
      collapseId: UA2012,
      payload: { aps: { 'interruption-level': 'time-sensitive' } },
    });
    // Its Live Activity hears the gate it moved from, in the same poll's update.
    const moved = pushes
      .filter((event) => event.detail.push === 'update')
      .find((event) => event.correlationId === alert?.correlationId);
    expect(moved?.detail).toMatchObject({
      payload: { aps: { 'content-state': { departureGate: 'C93', gateWas: 'C71' } } },
    });
    const sent = events
      .filter((event) => event.kind === 'apns.attempt')
      .find((event) => event.causeId === alert?.id);
    expect(sent?.detail).toMatchObject({ status: 200, result: 'sent', attempt: 1 });
    const apnsIds = new Set(stub.to(ALERTS).map((push) => push.headers['apns-id']));
    expect(apnsIds).toContain(sent?.detail.apnsId);
  });

  it('never shows a token whole', () => {
    const text = JSON.stringify(trail);
    for (const token of [ALERTS, STARTS, ACTIVITY]) {
      expect(text).toContain(token.slice(0, 8));
      expect(text).not.toContain(token.slice(0, 9));
    }
  });

  it('shows what the phone saw beside what was sent', () => {
    const kinds = trail.events.map((event) => event.kind);
    expect(kinds).toContain('client.push_received');
    expect(kinds).toContain('client.activity_updated');
  });

  it('finds nothing wrong', () => {
    expect(trail.findings).toEqual([]);
    expect(trail.truncated).toBe(false);
    const count = (name: string) => trail.counts.find((each) => each.name === name)?.count;
    expect(count('push.queued:start')).toBe(1);
    expect(count('push.queued:end')).toBe(1);
    expect(count('findings:certain')).toBeUndefined();
  });

  it('finds the same by number, and the whole night by window, with nothing certain', async () => {
    const ids = trail.events.map((event) => event.id);
    for (const number of ['UA 2012', 'UA2012', 'UAL2012']) {
      const byNumber = (await timeline(t, number, '2026-11-27')).data.auditTimeline;
      expect(byNumber.events.map((event) => event.id)).toEqual(ids);
    }
    const night = (await windowOf(t, '2026-11-27T16:00:00Z')).data.auditWindow;
    expect(night.flights.map((flight) => flight.flightId)).toContain(UA2012);
    expect(night.events.length).toBeGreaterThan(trail.events.length);
    expect(night.findings.filter((each) => each.severity === 'CERTAIN')).toEqual([]);
  });

  it('keeps the provider’s answer when asked for it', async () => {
    const raw = (await timeline(t, UA2012, null, true)).data.auditTimeline;
    const call = toTrail(raw).find((event) => event.kind === 'provider.call');
    expect(Array.isArray(call?.detail.body)).toBe(true);
  });
});

/** How many events the trail holds in a data source. */
async function eventsIn(t: TestApp, dataSource: string): Promise<number> {
  const result = await t.app
    .get(Database)
    .db.execute<{ n: number }>(
      sql`select count(*)::int as n from audit_events where data_source = ${dataSource}`,
    );
  return result.rows[0]?.n ?? 0;
}

describe('the audit trail’s retention', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp('2026-11-27T17:00:00Z');
  });

  afterEach(async () => {
    await t.close();
  });

  it('names the flight saved and taken off', async () => {
    await addFlight({ ...t, gql: t.preview }, UA2012);
    await t.preview(`mutation { removeFlight(id: "${UA2012}") }`);
    const events = (await timeline(t, UA2012)).data.auditTimeline.events;
    const named = events
      .filter((event) => ['flight.saved', 'flight.removed'].includes(event.kind))
      .map((event) => [event.kind, event.flightId]);
    expect(named.at(0)).toEqual(['flight.saved', UA2012]);
    expect(named.at(-1)).toEqual(['flight.removed', UA2012]);
    expect(named.filter(([, flightId]) => flightId !== UA2012)).toEqual([]);
  });

  it('drops a preview data source’s events after 14 days, a live one’s after 90, at most hourly', async () => {
    await addFlight({ ...t, gql: t.preview }, UA2012);
    await addFlight(t, UA2012);
    const prune = () => t.app.get(AuditTrail).pruneIfDue();
    expect(await eventsIn(t, 'preview')).toBeGreaterThan(0);
    t.clock.advance(days(15));
    expect(await prune()).toBeGreaterThan(0);
    expect(await eventsIn(t, 'preview')).toBe(0);
    expect(await eventsIn(t, 'live')).toBeGreaterThan(0);
    // Again at once does nothing.
    expect(await prune()).toBe(0);
    t.clock.advance(days(80));
    await prune();
    expect(await eventsIn(t, 'live')).toBe(0);
  });
});
