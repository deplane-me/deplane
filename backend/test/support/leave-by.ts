import { LeaveAlerts } from '../../src/push/leave.service.js';
import type { Gql, TestApp } from './app.js';
import { PHONE, register } from './push.js';
import { addFlight } from './queries.js';

// "Leave by" as the app sends it and reads it, for its two test files
// (leave-by.e2e-spec.ts, leave-alerts.e2e-spec.ts).

// Tomorrow's UA 2012, Newark to San Francisco: booked out at 5:05 PM in Newark
// (22:05 UTC), so two hours before is 20:05.
export const TOMORROW = 'UAL2012-KEWR-2026-11-28';
export const LEAVE = '2026-11-28T20:05:00Z';
export const PLAN = {
  minutesBefore: 120,
  travelMinutes: 45,
  travelMode: 'DRIVING',
  checkedAt: '2026-11-27T20:00:00Z',
};

export interface LeaveBy {
  minutesBefore: number;
  travelMinutes: number;
  travelMode: string;
  checkedAt: string;
  leaveAt: string;
  alertsDevice: boolean;
}

/** `leaveBy` with every field, and whether the server alerts `device`. */
export const leaveByFields = (device = PHONE) =>
  `leaveBy { minutesBefore travelMinutes travelMode checkedAt leaveAt alertsDevice(deviceId: "${device}") }`;

export const setPlan = (gql: Gql, input: Record<string, unknown> | null, id = TOMORROW) =>
  gql<{ setLeaveBy: { id: string; leaveBy: LeaveBy | null } }>(
    `mutation($id: ID!, $input: LeaveByInput) { setLeaveBy(flightId: $id, input: $input) { id ${leaveByFields()} } }`,
    { id, input },
  );

/** The caller's plan for TOMORROW: null with none, undefined with no such flight stored. */
export const planOf = async (gql: Gql, device = PHONE): Promise<LeaveBy | null | undefined> =>
  (
    await gql<{ flight: { leaveBy: LeaveBy | null } | null }>(
      `query($id: ID!) { flight(id: $id) { ${leaveByFields(device)} } }`,
      { id: TOMORROW },
    )
  ).data.flight?.leaveBy;

export const alertsDevice = async (gql: Gql, device = PHONE) =>
  (await planOf(gql, device))?.alertsDevice;

/** The minute's job. Returns how many alerts were written. */
export const alertDue = (t: TestApp, dataSource?: 'live' | 'preview') =>
  t.app.get(LeaveAlerts).alertDue(dataSource === undefined ? {} : { dataSource });

/** PHONE registered, TOMORROW saved and PLAN set. */
export async function planned(t: TestApp): Promise<void> {
  await register(t.gql);
  await addFlight(t, TOMORROW);
  await setPlan(t.gql, PLAN);
}
