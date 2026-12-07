import { startApp, type TestApp } from './support/app.js';
import { member } from './support/members.js';

// A member's budget (docs/api.md, "A member's budget"): the calls made with a
// member's keys (searches, saves) may cost a month only their share, an
// equal share of the search share by default or what the owner sets; past
// it, BUDGET_EXHAUSTED for them alone. The fake provider "spends" at
// AeroAPI's prices: a search by number is half a cent.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.AEROAPI_MONTHLY_CAP_USD = '10';
  process.env.AEROAPI_RESULT_SETS_PER_MINUTE = '100';
});

const search = (number: string) =>
  `{ flightsByNumber(airline: "UA", number: "${number}", on: "2026-11-27") { id } }`;
const USAGE = '{ myUsage { spentUsd capUsd } }';

describe('a member’s budget (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('is an equal share of the search share by default, and the owner has none of their own', async () => {
    const sam = await member(t, 'Sam');
    // $10 a month, 80% for searches, two users: $4 each.
    expect((await sam.gql<{ myUsage: unknown }>(USAGE)).data.myUsage).toEqual({
      spentUsd: 0,
      capUsd: 4,
    });
    expect((await t.gql<{ myUsage: unknown }>(USAGE)).data.myUsage).toEqual({
      spentUsd: 0,
      capUsd: null,
    });
  });

  it('refuses a member past the owner’s cap, and only them', async () => {
    await t.gql(
      'mutation { setFriendSettings(input: { memberMonthlyCapUsd: 0.01 }) { shareMaxUses } }',
    );
    const sam = await member(t, 'Sam');
    expect((await sam.gql(search('60'))).errors).toBeUndefined();
    expect((await sam.gql(search('2012'))).errors).toBeUndefined();
    const refused = await sam.gql(search('2111'));
    expect(refused.errors?.[0]?.extensions.code).toBe('BUDGET_EXHAUSTED');
    expect(refused.errors?.[0]?.message).toContain(
      'your share of this server’s flight data budget',
    );
    expect((await sam.gql<{ myUsage: unknown }>(USAGE)).data.myUsage).toEqual({
      spentUsd: 0.01,
      capUsd: 0.01,
    });
    // The owner, and another member, go on.
    expect((await t.gql(search('2111'))).errors).toBeUndefined();
    const ana = await member(t, 'Ana');
    expect((await ana.gql(search('2112'))).errors).toBeUndefined();
    // Back to an equal share: Sam has room again.
    await t.gql(
      'mutation { setFriendSettings(input: { memberMonthlyCapUsd: null }) { memberMonthlyCapUsd } }',
    );
    expect((await sam.gql(search('2113'))).errors).toBeUndefined();
  });
});
