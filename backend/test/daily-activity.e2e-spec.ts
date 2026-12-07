import { auditEvents } from '../src/audit/audit.table.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight } from './support/queries.js';

// The trail counted by day (Query.dailyActivity) and its latest events
// (Query.latestAuditEvents), for a status page: a real poll on the fake
// provider, and made-up rows written into the trail for the rest.

interface Day {
  date: string;
  polls: number;
  pollsRefused: number;
  pollsFailed: number;
  pushesSent: number;
  pushesFailed: number;
  clientEvents: number;
  appOpens: number;
}

const DAYS = `query($days: Int!, $timeZone: String!) {
  dailyActivity(days: $days, timeZone: $timeZone) {
    date polls pollsRefused pollsFailed pushesSent pushesFailed clientEvents appOpens
  }
}`;

/** Rows in the trail, as the recorders would write them (only what's counted). */
async function write(
  t: TestApp,
  rows: { at: string; kind: string; detail?: Record<string, unknown>; dataSource?: string }[],
) {
  await t.app
    .get(Database)
    .db.insert(auditEvents)
    .values(
      rows.map((row, index) => ({
        dataSource: row.dataSource ?? 'live',
        at: new Date(row.at),
        kind: row.kind,
        correlationId: `test-${String(index)}`,
        summary: row.kind,
        detail: row.detail ?? {},
      })),
    );
}

describe('the daily activity (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    // 15:00 in New York on the 27th.
    t = await startApp('2026-11-27T20:00:00Z');
  });

  afterEach(async () => {
    await t.close();
  });

  it('counts each local day’s polls, pushes and the phone’s reports, oldest first', async () => {
    await write(t, [
      // The 26th in New York (late evening there, the 27th in UTC).
      { at: '2026-11-27T03:00:00Z', kind: 'poll.finished', detail: { outcome: 'ok' } },
      { at: '2026-11-27T03:05:00Z', kind: 'poll.finished', detail: { outcome: 'refused' } },
      { at: '2026-11-27T03:06:00Z', kind: 'apns.attempt', detail: { result: 'sent' } },
      // The 27th.
      { at: '2026-11-27T14:00:00Z', kind: 'poll.finished', detail: { outcome: 'failed' } },
      { at: '2026-11-27T14:01:00Z', kind: 'apns.attempt', detail: { result: 'retry' } },
      { at: '2026-11-27T14:02:00Z', kind: 'apns.attempt', detail: { result: 'dropped' } },
      { at: '2026-11-27T14:03:00Z', kind: 'client.app_opened' },
      { at: '2026-11-27T14:04:00Z', kind: 'client.push_received' },
      // Not counted: before the first day, another data source, another kind.
      { at: '2026-11-20T12:00:00Z', kind: 'poll.finished', detail: { outcome: 'ok' } },
      {
        at: '2026-11-27T14:00:00Z',
        kind: 'poll.finished',
        detail: { outcome: 'ok' },
        dataSource: 'preview',
      },
      { at: '2026-11-27T14:00:00Z', kind: 'ingest' },
    ]);

    const { data, errors } = await t.gql<{ dailyActivity: Day[] }>(DAYS, {
      days: 3,
      timeZone: 'America/New_York',
    });
    expect(errors).toBeUndefined();
    const none = {
      polls: 0,
      pollsRefused: 0,
      pollsFailed: 0,
      pushesSent: 0,
      pushesFailed: 0,
      clientEvents: 0,
      appOpens: 0,
    };
    expect(data.dailyActivity).toEqual([
      { ...none, date: '2026-11-25' },
      { ...none, date: '2026-11-26', polls: 2, pollsRefused: 1, pushesSent: 1 },
      {
        ...none,
        date: '2026-11-27',
        polls: 1,
        pollsFailed: 1,
        pushesFailed: 1,
        clientEvents: 2,
        appOpens: 1,
      },
    ]);

    // In UTC the evening's three are on the 27th.
    const utc = await t.gql<{ dailyActivity: Day[] }>(DAYS, { days: 1, timeZone: 'UTC' });
    expect(utc.data.dailyActivity).toEqual([
      expect.objectContaining({ date: '2026-11-27', polls: 3, pushesSent: 1 }),
    ]);
  });

  it('counts a real poll', async () => {
    const id = 'UAL2113-KSFO-2026-11-27';
    expect((await addFlight(t, id)).errors).toBeUndefined();
    const due = await t.gql<{ flight: { nextPollAt: string } }>(
      `{ flight(id: "${id}") { nextPollAt } }`,
    );
    t.clock.set(new Date(due.data.flight.nextPollAt));
    expect(await t.poll()).toBe(1);

    const { data } = await t.gql<{ dailyActivity: Day[] }>(DAYS, { days: 1, timeZone: 'UTC' });
    expect(data.dailyActivity[0]?.polls).toBe(1);
  });

  it('turns down days and zones it can’t count', async () => {
    const days = await t.gql(DAYS, { days: 0, timeZone: 'UTC' });
    expect(days.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    const zone = await t.gql(DAYS, { days: 3, timeZone: 'Mars/Olympus' });
    expect(zone.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
  });
});

describe('the latest audit events (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp('2026-11-27T20:00:00Z');
  });

  afterEach(async () => {
    await t.close();
  });

  const LATEST = `query($limit: Int!, $kinds: [String!]!) {
    latestAuditEvents(limit: $limit, kinds: $kinds) { at kind summary detail }
  }`;

  it('gives the newest first, of the kinds asked for, in the request’s data source', async () => {
    await write(t, [
      { at: '2026-11-27T19:00:00Z', kind: 'poll.finished', detail: { costUsd: 0.005 } },
      { at: '2026-11-27T19:10:00Z', kind: 'ingest' },
      { at: '2026-11-27T19:20:00Z', kind: 'apns.attempt' },
      { at: '2026-11-27T19:30:00Z', kind: 'poll.finished' },
      { at: '2026-11-27T19:40:00Z', kind: 'poll.finished', dataSource: 'preview' },
    ]);
    const { data, errors } = await t.gql<{
      latestAuditEvents: { at: string; kind: string; detail: string }[];
    }>(LATEST, { limit: 2, kinds: ['poll.finished', 'apns.attempt'] });
    expect(errors).toBeUndefined();
    expect(data.latestAuditEvents.map((event) => [event.at, event.kind])).toEqual([
      ['2026-11-27T19:30:00Z', 'poll.finished'],
      ['2026-11-27T19:20:00Z', 'apns.attempt'],
    ]);

    const every = await t.gql<{ latestAuditEvents: { kind: string; detail: string }[] }>(LATEST, {
      limit: 10,
      kinds: [],
    });
    expect(every.data.latestAuditEvents.map((event) => event.kind)).toEqual([
      'poll.finished',
      'apns.attempt',
      'ingest',
      'poll.finished',
    ]);
    expect(every.data.latestAuditEvents.map((event) => event.detail)).toContain(
      JSON.stringify({ costUsd: 0.005 }),
    );
  });

  it('leaves out the Live Activity redraws sent, unless asked for them', async () => {
    const redraw = { push: 'redraw' };
    await write(t, [
      { at: '2026-11-27T19:00:00Z', kind: 'poll.finished' },
      { at: '2026-11-27T19:10:00Z', kind: 'push.queued', detail: redraw },
      { at: '2026-11-27T19:10:01Z', kind: 'apns.attempt', detail: { ...redraw, result: 'sent' } },
      { at: '2026-11-27T19:20:00Z', kind: 'push.queued', detail: redraw },
      { at: '2026-11-27T19:20:01Z', kind: 'apns.attempt', detail: { ...redraw, result: 'retry' } },
      {
        at: '2026-11-27T19:30:00Z',
        kind: 'apns.attempt',
        detail: { push: 'update', result: 'sent' },
      },
    ]);
    const latest = (variables: Record<string, unknown>) =>
      t.gql<{ latestAuditEvents: { at: string; kind: string }[] }>(
        `query($limit: Int!, $kinds: [String!]!, $redraws: Boolean) {
          latestAuditEvents(limit: $limit, kinds: $kinds, redraws: $redraws) { at kind }
        }`,
        { limit: 10, kinds: [], ...variables },
      );
    const quiet = (await latest({})).data.latestAuditEvents.map((event) => event.at);
    // Only the one that didn't go.
    expect(quiet).toEqual(['2026-11-27T19:30:00Z', '2026-11-27T19:20:01Z', '2026-11-27T19:00:00Z']);
    const all = (await latest({ redraws: true })).data.latestAuditEvents;
    expect(all).toHaveLength(6);
  });

  it('turns down a limit out of range', async () => {
    const answer = await t.gql(LATEST, { limit: 0, kinds: [] });
    expect(answer.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
  });
});
