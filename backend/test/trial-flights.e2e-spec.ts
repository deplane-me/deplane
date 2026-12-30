import { Database } from '../src/core/database/index.js';
import { BUDGET, type BudgetConfig } from '../src/providers/usage/budget.js';
import { owned, trialFlights } from '../src/sourced/gate.js';
import { FOLLOW_COST_USD } from '../src/trial/rules.js';
import { startApp, type Gql, type GqlBody, type TestApp } from './support/app.js';
import { asKey, member, type Member, trialMember } from './support/members.js';

// A trial's flights (src/trial/): two different ones, ever, each only while
// the month's budget can follow it to its gate, and its searches' own fixed
// allowance. The fake provider "spends" at AeroAPI's prices.
vi.hoisted(() => {
  process.env.TRIAL = 'on';
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.AEROAPI_MONTHLY_CAP_USD = '10';
  process.env.AEROAPI_RESULT_SETS_PER_MINUTE = '100';
});

const UA60 = 'UAL60-KSFO-2026-11-27';
const UA2012 = 'UAL2012-KEWR-2026-11-27';
const UA2113 = 'UAL2113-KSFO-2026-11-27';

const add = (gql: Gql, id: string) =>
  gql('mutation($id: ID!) { addFlight(id: $id) { id } }', { id });
const remove = (gql: Gql, id: string) =>
  gql('mutation($id: ID!) { removeFlight(id: $id) }', { id });
const search = (gql: Gql, number: string) =>
  gql(`{ flightsByNumber(airline: "UA", number: "${number}", on: "2026-11-27") { id } }`);
const codeOf = (body: GqlBody<unknown>) => body.errors?.[0]?.extensions.code;
/** The codes a few answers were refused with, 'ok' for one that wasn't, sorted. */
const codesOf = (bodies: GqlBody<unknown>[]) =>
  bodies.map((body) => codeOf(body) ?? 'ok').toSorted((a, b) => a.localeCompare(b));
const saved = async (gql: Gql) =>
  (
    await gql<{ myFlights: { flights: { id: string }[] } }>('{ myFlights { flights { id } } }')
  ).data.myFlights.flights.map(({ id }) => id);

describe('a trial’s flights (e2e)', () => {
  let t: TestApp;
  let trial: Member;

  const used = async (gql: Gql = trial.gql) =>
    (
      await gql<{ viewer: { trial: { flightsAllowed: number; flightsUsed: number } | null } }>(
        '{ viewer { trial { flightsAllowed flightsUsed } } }',
      )
    ).data.viewer.trial;

  beforeEach(async () => {
    t = await startApp();
    trial = await trialMember(t);
  });

  afterEach(async () => {
    await t.close();
  });

  it('are two, and the third is refused before it costs anything', async () => {
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 0 });
    expect((await add(trial.gql, UA60)).errors).toBeUndefined();
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 1 });
    expect((await add(trial.gql, UA2012)).errors).toBeUndefined();
    const before = await t.calls();
    const refused = await add(trial.gql, UA2113);
    expect(codeOf(refused)).toBe('FLIGHT_LIMIT');
    expect(refused.errors?.[0]?.message).toBe('You’ve used your 2 flights.');
    expect(await t.calls()).toBe(before);
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 2 });
    expect((await saved(trial.gql)).toSorted()).toEqual([UA2012, UA60]);
  });

  it('are never more than two, however many are added at once', async () => {
    const answers = await Promise.all([UA60, UA2012, UA2113].map((id) => add(trial.gql, id)));
    expect(codesOf(answers)).toEqual(['FLIGHT_LIMIT', 'ok', 'ok']);
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 2 });
    // What's counted is what's saved.
    const counted = await owned(t.app.get(Database).db, 'live', trial.userId)
      .select({ id: trialFlights.flightId })
      .from(trialFlights);
    expect(counted.map(({ id }) => id).toSorted()).toEqual((await saved(trial.gql)).toSorted());
  });

  it('stay counted once taken off, and are free to add again', async () => {
    await add(trial.gql, UA60);
    await add(trial.gql, UA2012);
    expect((await remove(trial.gql, UA60)).errors).toBeUndefined();
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 2 });
    expect(codeOf(await add(trial.gql, UA2113))).toBe('FLIGHT_LIMIT');
    expect((await add(trial.gql, UA60)).errors).toBeUndefined();
    // Twice is as good as once.
    expect((await add(trial.gql, UA60)).errors).toBeUndefined();
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 2 });
    expect((await saved(trial.gql)).toSorted()).toEqual([UA2012, UA60]);
  });

  it('aren’t taken on past what the month can follow, and using none up', async () => {
    const budget = t.app.get<BudgetConfig>(BUDGET);
    // Room for one more, the owner's spoken for included; then not.
    expect((await add(t.gql, UA2113)).errors).toBeUndefined();
    budget.capUsd = 2 * FOLLOW_COST_USD - 0.01;
    const before = await t.calls();
    const refused = await add(trial.gql, UA60);
    expect(codeOf(refused)).toBe('TRIAL_FULL');
    expect(refused.errors?.[0]?.message).toBe(
      'Real flights are full this month. Try again on the 1st.',
    );
    expect(await t.calls()).toBe(before);
    expect(await used()).toEqual({ flightsAllowed: 2, flightsUsed: 0 });
    expect(await saved(trial.gql)).toEqual([]);
    // The owner's own go on, and the trial's once there's room.
    expect((await add(t.gql, UA2012)).errors).toBeUndefined();
    budget.capUsd = 10;
    expect((await add(trial.gql, UA60)).errors).toBeUndefined();
  });

  it('share the month’s last room: two trials adding at once can’t both have it', async () => {
    const other = await trialMember(t);
    t.app.get<BudgetConfig>(BUDGET).capUsd = 2 * FOLLOW_COST_USD - 0.01;
    const answers = await Promise.all([add(trial.gql, UA60), add(other.gql, UA2012)]);
    expect(codesOf(answers)).toEqual(['ok', 'TRIAL_FULL']);
  });

  it('don’t count in the preview, nor for anyone who isn’t a trial', async () => {
    const preview = asKey(t, trial.key, 'preview');
    const seeded = await saved(preview);
    expect(seeded.length).toBeGreaterThan(2);
    for (const id of seeded.slice(0, 3)) {
      expect((await remove(preview, id)).errors).toBeUndefined();
      expect((await add(preview, id)).errors).toBeUndefined();
    }
    expect(await used(preview)).toEqual({ flightsAllowed: 2, flightsUsed: 0 });

    const sam = await member(t, 'Sam');
    const adds = [UA60, UA2012, UA2113].map((id) => add(sam.gql, id));
    expect(codesOf(await Promise.all(adds))).toEqual(['ok', 'ok', 'ok']);
    expect(await used(sam.gql)).toBeNull();
    expect(await used(t.gql)).toBeNull();
  });

  it('end the searches that cost money once they’re used, not the ones that don’t', async () => {
    expect((await search(trial.gql, '60')).errors).toBeUndefined();
    await add(trial.gql, UA60);
    await add(trial.gql, UA2012);
    expect(codeOf(await search(trial.gql, '2113'))).toBe('FLIGHT_LIMIT');
    // Asked for lately: it's stored.
    expect((await search(trial.gql, '60')).errors).toBeUndefined();
  });

  it('come with a fixed allowance of searches, whatever the members’ share is', async () => {
    const budget = t.app.get<BudgetConfig>(BUDGET);
    expect(budget.trial.searchCapUsd).toBe(0.15);
    budget.trial.searchCapUsd = 0.01;
    expect((await search(trial.gql, '60')).errors).toBeUndefined();
    expect((await search(trial.gql, '2012')).errors).toBeUndefined();
    expect(codeOf(await search(trial.gql, '2113'))).toBe('BUDGET_EXHAUSTED');
    const usage = await trial.gql<{ myUsage: unknown }>('{ myUsage { spentUsd capUsd } }');
    expect(usage.data.myUsage).toEqual({ spentUsd: 0.01, capUsd: 0.01 });
    // The share is split among the server's own people: a trial takes none of it.
    const sam = await member(t, 'Sam');
    const sams = await sam.gql<{ myUsage: unknown }>('{ myUsage { spentUsd capUsd } }');
    expect(sams.data.myUsage).toEqual({ spentUsd: 0, capUsd: 4 });
  });
});
