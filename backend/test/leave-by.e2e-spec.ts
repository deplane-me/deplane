import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { type Gql, startApp, type TestApp } from './support/app.js';
import {
  alertDue,
  alertsDevice,
  LEAVE,
  type LeaveBy,
  leaveByFields,
  PLAN,
  planned,
  planOf,
  setPlan,
  TOMORROW,
} from './support/leave-by.js';
import { member } from './support/members.js';
import { ALERTS, hex, register, send } from './support/push.js';
import { addFlight } from './support/queries.js';

// Setting when to leave for the airport, end to end on the fake provider
// (docs/api.md, "Leave by"): what's taken and refused, and whose it is. The
// alert itself is leave-alerts.e2e-spec.ts's.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const ADD = 'mutation($id: ID!) { addFlight(id: $id) { id } }';

/** The errors a setLeaveBy is refused with, code and message; undefined when it's taken. */
const refusal = async (gql: Gql, input: Record<string, unknown> | null = PLAN, id = TOMORROW) =>
  (await setPlan(gql, input, id)).errors?.map((error) => [error.extensions.code, error.message]);

const forFriend = (t: TestApp, marked: boolean) =>
  t.gql(`mutation { setFlightForFriend(id: "${TOMORROW}", forFriend: ${String(marked)}) { id } }`);

/** How many saved flights hold a plan, whoever's. */
const plansKept = async (t: TestApp) =>
  (
    await t.app
      .get(Database)
      .db.execute(sql`select 1 from saved_flights where leave_minutes_before is not null`)
  ).rows.length;

describe('leave by (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  it('sets the plan, replaces it and clears it, asking no provider', async () => {
    await addFlight(t, TOMORROW);
    const calls = await t.calls();
    expect(await planOf(t.gql)).toBeNull();
    const set = await setPlan(t.gql, PLAN);
    const expected = { ...PLAN, leaveAt: LEAVE, alertsDevice: false };
    expect(set.data.setLeaveBy).toEqual({ id: TOMORROW, leaveBy: expected });
    expect(await planOf(t.gql)).toEqual(expected);
    await setPlan(t.gql, { ...PLAN, minutesBefore: 90, travelMode: 'TRANSIT' });
    expect(await planOf(t.gql)).toMatchObject({
      minutesBefore: 90,
      travelMode: 'TRANSIT',
      leaveAt: '2026-11-28T20:35:00Z',
    });
    expect((await setPlan(t.gql, null)).data.setLeaveBy.leaveBy).toBeNull();
    // Left out is the same as null, and clearing nothing is fine.
    const left = await t.gql<{ setLeaveBy: { leaveBy: LeaveBy | null } }>(
      `mutation { setLeaveBy(flightId: "${TOMORROW}") { leaveBy { leaveAt } } }`,
    );
    expect(left.errors).toBeUndefined();
    expect(left.data.setLeaveBy.leaveBy).toBeNull();
    expect(await t.calls()).toBe(calls);
  });

  it('refuses what’s outside the limits, and takes what’s at them', async () => {
    await addFlight(t, TOMORROW);
    const refused = (more: Record<string, unknown>) => refusal(t.gql, { ...PLAN, ...more });
    const minutesBefore = [['BAD_INPUT', 'minutesBefore must be 1 to 1440.']];
    const travelMinutes = [['BAD_INPUT', 'travelMinutes must be 0 to 1440.']];
    expect(await refused({ minutesBefore: 0, travelMinutes: 0 })).toEqual(minutesBefore);
    expect(await refused({ minutesBefore: 1441 })).toEqual(minutesBefore);
    expect(await refused({ travelMinutes: -1 })).toEqual(travelMinutes);
    expect(await refused({ travelMinutes: 1441 })).toEqual(travelMinutes);
    expect(await refused({ travelMinutes: 121 })).toEqual([
      ['BAD_INPUT', 'minutesBefore can’t be less than travelMinutes.'],
    ]);
    // A phone's clock may be 5 minutes ahead. (The later of the real time and the test's counts.)
    const now = Math.max(Date.now(), Date.parse(PLAN.checkedAt));
    expect(await refused({ checkedAt: new Date(now + 3_600_000).toISOString() })).toEqual([
      ['BAD_INPUT', 'checkedAt can’t be in the future.'],
    ]);
    expect(await planOf(t.gql)).toBeNull();
    expect(await refused({ checkedAt: '2026-11-27T20:04:00Z' })).toBeUndefined();
    expect(await refused({ minutesBefore: 1, travelMinutes: 0 })).toBeUndefined();
    expect(await refused({ minutesBefore: 1440, travelMinutes: 1440 })).toBeUndefined();
  });

  it('is only for a flight the caller saved, of their own', async () => {
    const unsaved = [['BAD_INPUT', 'Save the flight first.']];
    expect(await refusal(t.gql)).toEqual(unsaved);
    expect(await refusal(t.gql, PLAN, 'not an id')).toEqual([
      ['BAD_INPUT', '“not an id” isn’t a flight id.'],
    ]);
    await addFlight(t, TOMORROW);
    const sam = await member(t, 'Sam');
    expect(await refusal(sam.gql)).toEqual(unsaved);
    expect(await refusal(sam.gql, null)).toEqual(unsaved);
    await forFriend(t, true);
    expect(await refusal(t.gql)).toEqual([
      ['BAD_INPUT', 'This is a friend’s flight: there’s no time for you to leave.'],
    ]);
    expect(await refusal(t.gql, null)).toBeUndefined();
  });

  it('is each person’s own: nobody else with the flight sees it, or is alerted for it', async () => {
    const sam = await member(t, 'Sam');
    await planned(t);
    await register(sam.gql, { deviceId: 'sam-phone', apnsToken: hex('a2') });
    // Shared with Sam, then saved by Sam too: the owner's plan shows in neither.
    await t.gql(
      'mutation($id: ID!, $users: [ID!]!) { shareFlightWith(flightId: $id, userIds: $users) { name } }',
      { id: TOMORROW, users: [sam.userId] },
    );
    const friends = await sam.gql<{
      friendsFlights: { flight: { id: string; leaveBy: LeaveBy | null } }[];
    }>(`{ friendsFlights { flight { id ${leaveByFields()} } } }`);
    expect(friends.data.friendsFlights).toEqual([{ flight: { id: TOMORROW, leaveBy: null } }]);
    await sam.gql(ADD, { id: TOMORROW });
    expect(await planOf(sam.gql)).toBeNull();
    // Nor does either's device count for the other.
    expect(await alertsDevice(t.gql)).toBe(true);
    expect(await alertsDevice(t.gql, 'sam-phone')).toBe(false);
    await setPlan(sam.gql, { ...PLAN, minutesBefore: 60 });
    expect(await alertsDevice(sam.gql)).toBe(false);
    expect(await alertsDevice(sam.gql, 'sam-phone')).toBe(true);
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(1);
    await send(t);
    expect(stub.to(ALERTS)).toHaveLength(1);
    // Sam's had the news of the share, and no more.
    expect(JSON.stringify(stub.to(hex('a2')))).not.toContain('Leave now');
  });

  it('is hidden, with no alert, while the flight is tracked for a friend', async () => {
    await planned(t);
    await forFriend(t, true);
    expect(await planOf(t.gql)).toBeNull();
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(0);
    await forFriend(t, false);
    expect(await planOf(t.gql)).toMatchObject({ leaveAt: LEAVE });
  });

  it('goes when the flight is removed, and doesn’t come back with it', async () => {
    await planned(t);
    await t.gql(`mutation { removeFlight(id: "${TOMORROW}") }`);
    expect(await planOf(t.gql)).toBeNull();
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(0);
    await addFlight(t, TOMORROW);
    expect(await planOf(t.gql)).toBeNull();
  });

  it('goes with the account', async () => {
    const sam = await member(t, 'Sam');
    await sam.gql(ADD, { id: TOMORROW });
    await setPlan(sam.gql, PLAN);
    expect(await plansKept(t)).toBe(1);
    await t.gql('mutation($id: ID!) { removeUser(id: $id) }', { id: sam.userId });
    expect(await plansKept(t)).toBe(0);
  });
});
