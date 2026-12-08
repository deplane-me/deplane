import { CONDITIONS_ON, startApp, type TestApp } from './support/app.js';

// The spend budget and the provider's rate limit, on the fake provider
// (which "spends" at AeroAPI's prices). A cap of 2 cents: searches may use
// 80% of it (1.6 cents), tracking all of it. The rate limit is 2 result sets
// a minute.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.AEROAPI_MONTHLY_CAP_USD = '0.02';
  process.env.AEROAPI_RESULT_SETS_PER_MINUTE = '2';
});

describe('the budget and rate limit (e2e)', () => {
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
    t.gql<{ usage: { spentUsd: number; calls: number; exhausted: boolean } }>(
      '{ usage { spentUsd calls exhausted } }',
    );

  it('waits out the per-minute limit, or says RATE_LIMITED', async () => {
    expect((await search('60')).errors).toBeUndefined();
    expect((await search('2012')).errors).toBeUndefined();
    // Two result sets this minute already; the window doesn't move with the
    // clock stopped, so the wait would be a minute: too long to wait.
    const third = await search('2111');
    expect(third.errors?.[0]).toMatchObject({
      extensions: { code: 'RATE_LIMITED' },
      message: 'Too many flight lookups this minute. Try again in a few seconds.',
    });
    // A minute on, there's room again.
    t.clock.advance(61_000);
    expect((await search('2111')).errors).toBeUndefined();
  });

  it('stops searches at their share, keeps tracking going, then serves only what’s stored', async () => {
    await t.gql('mutation { addFlight(id: "UAL2113-KSFO-2026-11-27") { id } }');
    for (const number of ['60', '2012']) {
      t.clock.advance(61_000);
      expect((await search(number)).errors).toBeUndefined();
    }
    // 1.5 cents spent: another search would pass 1.6.
    t.clock.advance(61_000);
    const refused = await search('2111');
    expect(refused.errors?.[0]).toMatchObject({
      extensions: { code: 'BUDGET_EXHAUSTED' },
      message:
        'Searching is paused until next month, to keep the rest of the budget for your flights.',
    });
    // Asked again, the same search fails the same way, without a call.
    // The saved flight is still polled, up to the cap.
    t.clock.set('2026-11-27T21:00:00Z');
    expect(await t.poll()).toBe(1);
    expect((await usage()).data.usage).toEqual({ spentUsd: 0.02, calls: 4, exhausted: true });
    // Now nothing more is asked, and the stored flight is still served.
    t.clock.set('2026-11-27T21:30:00Z');
    const stored = await t.gql<{ flight: { id: string; observedAt: string } }>(
      '{ flight(id: "UAL2113-KSFO-2026-11-27") { id observedAt } }',
    );
    expect(stored.errors).toBeUndefined();
    expect(stored.data.flight).toEqual({
      id: 'UAL2113-KSFO-2026-11-27',
      observedAt: '2026-11-27T21:00:00Z',
    });
    expect(await t.poll()).toBe(1);
    expect((await usage()).data.usage.calls).toBe(4);
    // The month's cap puts the flight off 6 hours (the hourly and daily
    // caps say when they'll have room instead: spend-windows.e2e-spec.ts).
    const next = await t.gql<{ flight: { nextPollAt: string } }>(
      '{ flight(id: "UAL2113-KSFO-2026-11-27") { nextPollAt } }',
    );
    expect(next.data.flight.nextPollAt).toBe('2026-11-28T03:30:00Z');
  });

  it('polls a saved flight when the budget refuses its airports’ conditions, and serves none', async () => {
    // The 1 o'clock shuttle, an hour out: its first poll asks for it and its
    // plane (tracking: a cent), then wants both airports' conditions, which
    // spend the search share. Saving it and a search (a cent) and that
    // tracking make 2 cents, past the share's 1.6: the conditions are refused.
    // (They ship switched off, AIRPORT_CONDITIONS_ENABLED: on here.)
    await t.close();
    t = await startApp(undefined, CONDITIONS_ON);
    await t.gql('mutation { addFlight(id: "UAL2113-KSFO-2026-11-27") { id } }');
    t.clock.advance(61_000);
    await search('60');
    t.clock.set('2026-11-27T20:10:00Z');
    expect(await t.poll()).toBe(1);
    const { data } = await t.gql<{
      flight: { observedAt: string; nextPollAt: string; position: null };
      airportConditions: unknown[];
    }>(
      '{ flight(id: "UAL2113-KSFO-2026-11-27") { observedAt nextPollAt position { at } } airportConditions(codes: ["SFO", "LAX"]) { operations } }',
    );
    // The poll itself went through, and planned the next as usual.
    expect(data).toEqual({
      flight: {
        observedAt: '2026-11-27T20:10:00Z',
        nextPollAt: '2026-11-27T20:20:00Z',
        position: null,
      },
      airportConditions: [],
    });
  });

  it('starts again next month', async () => {
    for (const number of ['60', '2012', '1175']) {
      t.clock.advance(61_000);
      await search(number);
    }
    expect((await usage()).data.usage.spentUsd).toBe(0.015);
    t.clock.set('2026-12-01T00:00:00Z');
    expect((await usage()).data.usage).toEqual({ spentUsd: 0, calls: 0, exhausted: false });
  });
});
