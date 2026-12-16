import { startApp, type TestApp } from './support/app.js';

// The hourly and daily caps, on the fake provider (which "spends" at
// AeroAPI's prices: a flight lookup is half a cent). The hour may cost a
// cent, the day two; the month's cap is the default $5, far off.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.AEROAPI_HOURLY_CAP_USD = '0.01';
  process.env.AEROAPI_DAILY_CAP_USD = '0.02';
});

const MINUTE = 60_000;

describe('the hourly and daily caps (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const search = (number: string) =>
    t.gql<{ flightsByNumber: { id: string }[] }>(
      `{ flightsByNumber(airline: "UA", number: "${number}", on: "2026-11-27") { id } }`,
    );
  const usage = () =>
    t.gql<{
      usage: {
        exhausted: boolean;
        hourSpentUsd: number;
        daySpentUsd: number;
        caps: { hourlyCapUsd: number; dailyCapUsd: number };
      };
    }>('{ usage { exhausted hourSpentUsd daySpentUsd caps { hourlyCapUsd dailyCapUsd } } }');
  const nextPollAt = async (id: string) =>
    (await t.gql<{ flight: { nextPollAt: string } }>(`{ flight(id: "${id}") { nextPollAt } }`)).data
      .flight.nextPollAt;

  it('stops calls at the hour’s cap, then the day’s, saying which', async () => {
    expect((await search('60')).errors).toBeUndefined();
    expect((await search('2012')).errors).toBeUndefined();
    const calls = await t.calls();
    expect((await search('2111')).errors?.[0]).toMatchObject({
      message: 'This hour’s flight data budget is used up. Showing what’s stored for now.',
      extensions: { code: 'BUDGET_EXHAUSTED' },
    });
    expect(await t.calls()).toBe(calls);
    // The month isn't spent, so `exhausted` stays false.
    expect((await usage()).data.usage).toEqual({
      exhausted: false,
      hourSpentUsd: 0.01,
      daySpentUsd: 0.01,
      caps: { hourlyCapUsd: 0.01, dailyCapUsd: 0.02 },
    });

    // An hour on, the hour has room; two more calls fill the day.
    t.clock.advance(61 * MINUTE);
    expect((await search('2111')).errors).toBeUndefined();
    expect((await search('1175')).errors).toBeUndefined();
    expect((await search('2106')).errors?.[0]).toMatchObject({
      message: 'Today’s flight data budget is used up. Showing what’s stored for now.',
      extensions: { code: 'BUDGET_EXHAUSTED' },
    });
    expect((await usage()).data.usage).toMatchObject({ hourSpentUsd: 0.01, daySpentUsd: 0.02 });

    // Each refusal is counted by its window, from the audit trail.
    const refusals = await t.gql<{ usage: { refusals: { reason: string; count: number }[] } }>(
      '{ usage { refusals { reason count } } }',
    );
    expect(refusals.data.usage.refusals).toEqual([
      { reason: 'DAY_CAP', count: 1 },
      { reason: 'HOUR_CAP', count: 1 },
    ]);

    // A day after the first, it has room again.
    t.clock.set('2026-11-28T20:00:00Z');
    expect((await search('2106')).errors).toBeUndefined();
  });

  it('puts a tracked flight off until the hour has room, then polls it', async () => {
    const id = 'UAL2113-KSFO-2026-11-27';
    // Saving it is a call at 20:00, a search another a minute on: the hour is spent.
    await t.gql(`mutation { addFlight(id: "${id}") { id } }`);
    t.clock.advance(MINUTE);
    expect((await search('60')).errors).toBeUndefined();

    const due = new Date(await nextPollAt(id));
    expect(due.getTime()).toBeLessThan(Date.parse('2026-11-27T21:00:00Z'));
    t.clock.set(due);
    const calls = await t.calls();
    expect(await t.poll()).toBe(1);
    expect(await t.calls()).toBe(calls);
    // Still tracked, put off until the 20:00 call is an hour old (at least
    // 5 minutes on), not 6 hours as for the month's cap, and not hot-looped.
    const retry = Math.max(due.getTime() + 5 * MINUTE, Date.parse('2026-11-27T21:00:00Z'));
    expect(Date.parse(await nextPollAt(id))).toBe(retry);
    expect(await t.poll()).toBe(0);

    t.clock.set(new Date(retry));
    expect(await t.poll()).toBe(1);
    expect(await t.calls()).toBe(calls + 1);
  });

  it('puts a flight off at least 5 minutes, however soon the hour has room', async () => {
    const id = 'UAL2113-KSFO-2026-11-27';
    await t.gql(`mutation { addFlight(id: "${id}") { id } }`);
    // The search that fills the hour comes 58 minutes later: the save's call
    // leaves the hour 2 minutes after it.
    t.clock.set('2026-11-27T20:58:00Z');
    expect((await search('60')).errors).toBeUndefined();
    expect(await t.poll()).toBe(1);
    expect(await nextPollAt(id)).toBe('2026-11-27T21:03:00Z');
  });

  it('lets only one of two calls through when there’s room for one', async () => {
    expect((await search('60')).errors).toBeUndefined();
    // Half a cent of the hour left, asked for twice at once: the check and
    // the record are one locked transaction, so the second sees the first.
    const answers = await Promise.all([search('2012'), search('2111')]);
    // One answered (no errors), one refused; which is which is the race's.
    const errors = answers.map((answer) => answer.errors?.map((error) => error.extensions.code));
    expect(errors).toHaveLength(2);
    expect(errors).toContainEqual(['BUDGET_EXHAUSTED']);
    expect(errors).toContainEqual(undefined);
    expect((await usage()).data.usage.hourSpentUsd).toBe(0.01);
  });
});
