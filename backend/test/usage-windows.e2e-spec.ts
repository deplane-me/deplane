import { REFUSAL_MESSAGES } from '../src/providers/usage/budget.js';
import { startApp, type TestApp } from './support/app.js';
import { record, refused } from './support/usage.js';

// The usage breakdown over time: spend per local day in a zone, the calls
// the caps and the rate limit refused, the month's projection and when each
// cap frees up. The clock is Fri 27 Nov 2026, 20:00 UTC.

interface Day {
  date: string;
  calls: number;
  spentUsd: number;
  purposes: { purpose: string; spentUsd: number }[];
}

/** A BUDGET_EXHAUSTED refusal with the ledger's sentence. */
const budget = (message: string) => ({ code: 'BUDGET_EXHAUSTED', message });

const DAY_FIELDS = '{ date calls spentUsd purposes { purpose spentUsd } }';

const errorCodes = async (t: TestApp, args: string) =>
  (await t.gql(`{ usage { byDay(${args}) { date } } }`)).errors?.map(
    (error) => error.extensions.code,
  );

describe('the usage breakdown over time (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const byDay = async (args: string) =>
    (await t.gql<{ usage: { byDay: Day[] } }>(`{ usage { byDay(${args}) ${DAY_FIELDS} } }`)).data
      .usage.byDay;

  it('buckets days in the zone asked for, every day there', async () => {
    // 03:00 UTC on the 27th is still the 26th in San Francisco (19:00 PST).
    await record(t, [
      { at: '2026-11-25T12:00:00Z', purpose: 'track', costUsd: 0.1 },
      { at: '2026-11-27T03:00:00Z', purpose: 'track', costUsd: 0.2 },
      { at: '2026-11-27T03:00:00Z', purpose: 'search', costUsd: 0.05 },
      { at: '2026-11-27T19:00:00Z', purpose: 'conditions', costUsd: 0.01 },
    ]);
    const the25th = {
      date: '2026-11-25',
      calls: 1,
      spentUsd: 0.1,
      purposes: [{ purpose: 'track', spentUsd: 0.1 }],
    };
    expect(await byDay('days: 3')).toEqual([
      the25th,
      { date: '2026-11-26', calls: 0, spentUsd: 0, purposes: [] },
      {
        date: '2026-11-27',
        calls: 3,
        spentUsd: 0.26,
        purposes: [
          { purpose: 'track', spentUsd: 0.2 },
          { purpose: 'search', spentUsd: 0.05 },
          { purpose: 'conditions', spentUsd: 0.01 },
        ],
      },
    ]);
    expect(await byDay('days: 3, timeZone: "America/Los_Angeles"')).toEqual([
      the25th,
      {
        date: '2026-11-26',
        calls: 2,
        spentUsd: 0.25,
        purposes: [
          { purpose: 'track', spentUsd: 0.2 },
          { purpose: 'search', spentUsd: 0.05 },
        ],
      },
      {
        date: '2026-11-27',
        calls: 1,
        spentUsd: 0.01,
        purposes: [{ purpose: 'conditions', spentUsd: 0.01 }],
      },
    ]);
  });

  it('counts 31 days to today by default, and refuses a zone or count it can’t', async () => {
    const month = (await t.gql<{ usage: { byDay: Day[] } }>(`{ usage { byDay ${DAY_FIELDS} } }`))
      .data.usage.byDay;
    expect(month).toHaveLength(31);
    expect(month.at(-1)?.date).toBe('2026-11-27');
    expect(month[0]?.date).toBe('2026-10-28');
    expect(await errorCodes(t, 'timeZone: "Mars/Olympus_Mons"')).toEqual(['BAD_INPUT']);
    expect(await errorCodes(t, 'days: 0')).toEqual(['BAD_INPUT']);
    expect(await errorCodes(t, 'days: 367')).toEqual(['BAD_INPUT']);
  });

  it('counts the refusals by why, from the audit trail', async () => {
    const { rateLimited, hour, day, month, searchShare } = REFUSAL_MESSAGES;
    const limited = { code: 'RATE_LIMITED', message: rateLimited };
    await refused(t, '2026-11-27T10:00:00Z', limited);
    await refused(t, '2026-11-27T11:00:00Z', limited);
    await refused(t, '2026-11-27T12:00:00Z', budget(hour));
    await refused(t, '2026-11-27T13:00:00Z', budget(day));
    await refused(t, '2026-11-27T14:00:00Z', budget(month));
    await refused(t, '2026-11-27T15:00:00Z', budget(searchShare));
    // Last month's, the preview's and another provider's aren't this month's live ones.
    await refused(t, '2026-10-31T12:00:00Z', limited);
    await refused(t, '2026-11-27T12:00:00Z', { ...limited, dataSource: 'preview' });
    await refused(t, '2026-11-27T12:00:00Z', { ...limited, provider: 'aeroapi' });

    const { data } = await t.gql<{
      usage: {
        refusals: { reason: string; count: number; lastAt: string }[];
        later: { reason: string; count: number }[];
      };
    }>(`{ usage {
      refusals { reason count lastAt }
      later: refusals(since: "2026-11-27T12:30:00Z") { reason count }
    } }`);
    expect(data.usage.refusals).toEqual([
      { reason: 'RATE_LIMITED', count: 2, lastAt: '2026-11-27T11:00:00Z' },
      { reason: 'DAY_CAP', count: 1, lastAt: '2026-11-27T13:00:00Z' },
      { reason: 'HOUR_CAP', count: 1, lastAt: '2026-11-27T12:00:00Z' },
      { reason: 'MONTH_CAP', count: 1, lastAt: '2026-11-27T14:00:00Z' },
      { reason: 'SEARCH_SHARE', count: 1, lastAt: '2026-11-27T15:00:00Z' },
    ]);
    expect(data.usage.later).toEqual([
      { reason: 'DAY_CAP', count: 1 },
      { reason: 'MONTH_CAP', count: 1 },
      { reason: 'SEARCH_SHARE', count: 1 },
    ]);
  });

  it('projects the month and says when each cap frees up', async () => {
    // At 20:00 on the 27th, 26 days and 20 hours of November's 30 have gone.
    await record(t, [
      { at: '2026-11-03T00:00:00Z', purpose: 'track', costUsd: 1.61 },
      { at: '2026-11-27T08:00:00Z', purpose: 'track', costUsd: 0 },
      { at: '2026-11-27T09:00:00Z', purpose: 'track', costUsd: 0.1 },
      { at: '2026-11-27T19:15:00Z', purpose: 'search', costUsd: 0.01 },
    ]);
    const query = '{ usage { spentUsd projectedMonthUsd monthResetsAt dayFreesAt hourFreesAt } }';
    const { data } = await t.gql<{ usage: Record<string, unknown> }>(query);
    expect(data.usage).toEqual({
      spentUsd: 1.72,
      projectedMonthUsd: Math.round(((1.72 * 30) / (26 + 20 / 24)) * 10_000) / 10_000,
      monthResetsAt: '2026-12-01T00:00:00Z',
      dayFreesAt: '2026-11-28T09:00:00Z',
      hourFreesAt: '2026-11-27T20:15:00Z',
    });
    // An hour on, the hour has nothing in it.
    t.clock.set('2026-11-27T21:00:00Z');
    const later = await t.gql<{ usage: Record<string, unknown> }>(query);
    expect(later.data.usage).toMatchObject({
      hourFreesAt: null,
      dayFreesAt: '2026-11-28T09:00:00Z',
    });
  });
});
