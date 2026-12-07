import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { PushSend } from '../src/push/send.service.js';
import { startApp, type TestApp } from './support/app.js';
import { timeline, toTrail } from './support/audit.js';
import { PHONE, register } from './support/push.js';
import { addFlight } from './support/queries.js';

// The audit API's edges: what the phone may post (AUDIT-CONTRACT.md), each
// event once; a flight it can't name; the checks' rules; the outbox's gauges.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const REPORT = `mutation($d: ID!, $e: [ClientEventInput!]!) {
  reportClientEvents(deviceId: $d, events: $e) { accepted rejected { index reason } }
}`;
const UA2113 = 'UAL2113-KSFO-2026-11-27';
const event = (id: string, more: Record<string, unknown> = {}) => ({
  id: `0d9e6c1a-1b2c-4d3e-8f4a-${id.padStart(12, '0')}`,
  kind: 'push_received',
  at: '2026-11-27T19:59:00Z',
  ...more,
});

describe('the audit API (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  const report = (events: unknown[], deviceId = PHONE) =>
    t.gql<{
      reportClientEvents: { accepted: number; rejected: { index: number; reason: string }[] };
    }>(REPORT, { d: deviceId, e: events });

  it('keeps the phone’s events once each, under the flight, and turns away the wrong ones', async () => {
    await register(t.gql);
    await addFlight(t, UA2113);
    const batch = [
      event('1', { flightId: UA2113, token: 'ab'.repeat(32) }),
      event('2', { kind: 'push_teleported' }),
      event('3', { kind: 'app_opened', appVersion: '1.4', build: '212' }),
    ];
    const first = await report(batch);
    expect(first.data.reportClientEvents.accepted).toBe(2);
    expect(first.data.reportClientEvents.rejected.map((each) => each.index)).toEqual([1]);
    expect(first.data.reportClientEvents.rejected[0]?.reason).toContain('kind is one of');
    // Sent again (a retry): kept once.
    expect((await report(batch)).data.reportClientEvents.accepted).toBe(2);
    const rows = await t.app
      .get(Database)
      .db.execute<{ kind: string; leg_id: string | null; detail: { token: string } }>(
        sql`select kind, leg_id, detail from audit_events where kind like 'client.%' order by id`,
      );
    expect(rows.rows.map((row) => row.kind)).toEqual(['client.push_received', 'client.app_opened']);
    expect(rows.rows[0]?.leg_id).not.toBeNull();
    expect(rows.rows[0]?.detail.token).toBe('abababab');
    const trail = toTrail(
      (
        await t.gql<{ auditTimeline: never }>(
          `query { auditTimeline(flight: "${UA2113}") { dataSource until truncated spentUsd flights { flightId originTimeZone } events { id at kind flightId legId deviceId correlationId causeId callId outboxId summary detail } findings { check severity message eventIds } counts { name count } } }`,
        )
      ).data.auditTimeline,
    );
    expect(trail.map((each) => each.kind)).toContain('client.push_received');
  });

  it('answers a batch too big, or from a device it doesn’t know, with why', async () => {
    await register(t.gql);
    const tooMany = await report(Array.from({ length: 101 }, (_, index) => event(String(index))));
    expect(tooMany.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    const stranger = await report([event('1')], '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d');
    expect(stranger.errors?.[0]?.extensions.code).toBe('NOT_FOUND');
    // Registered live, not in the preview.
    const preview = await t.preview(REPORT, { d: PHONE, e: [event('1')] });
    expect(preview.errors?.[0]?.extensions.code).toBe('NOT_FOUND');
  });

  it('says so when it can’t make out a flight, and finds none for one it doesn’t have', async () => {
    const bad = await t.gql('query { auditTimeline(flight: "not a flight") { dataSource } }');
    expect(bad.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    const none = await timeline(t, 'UAL9999-KSFO-2026-11-27');
    expect(none.data.auditTimeline).toMatchObject({
      dataSource: 'preview',
      events: [],
      findings: [],
      flights: [],
    });
  });

  it('lists the checks and their rules', async () => {
    const answer = await t.gql<{ auditChecks: { name: string; rule: string }[] }>(
      'query { auditChecks { name rule } }',
    );
    expect(answer.data.auditChecks.map((each) => each.name)).toContain('alert-warranted');
    expect(answer.data.auditChecks.every((each) => each.rule.length > 40)).toBe(true);
  });

  it('reads the outbox for its gauges: how many wait, and the oldest’s age', async () => {
    await register(t.gql);
    await addFlight(t, UA2113);
    t.clock.advance(65 * 60_000);
    await t.poll();
    const now = await t.app.get(PushSend).outboxNow();
    expect(now.pending).toBeGreaterThan(0);
    t.clock.advance(60_000);
    expect((await t.app.get(PushSend).outboxNow()).oldestAgeS).toBeGreaterThanOrEqual(60);
  });
});
