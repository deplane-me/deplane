import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { Database } from '../../src/core/database/index.js';
import { LiveActivityRedrawer } from '../../src/push/redraw.service.js';
import { LiveActivityStarter } from '../../src/push/starter.service.js';
import type { StubPush } from './apns-stub.js';
import type { TestApp } from './app.js';

// The push tests' requests, as the app sends them, and what they look at.
// Tokens and device ids are made up.

export const hex = (byte: string): string => byte.repeat(32);
export const ALERTS = hex('a1');
export const STARTS = hex('b1');
export const ACTIVITY = hex('c1');
export const PHONE = '7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d';
export const IPAD = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';

const REGISTER = `mutation($input: RegisterDeviceInput!) {
  registerDevice(input: $input) { id name environment notifications liveActivities hasApnsToken hasStartToken updatedAt }
}`;
const STATUS = `query($id: ID!) { pushStatus(deviceId: $id) { device { id hasApnsToken hasStartToken } } }`;

interface StatusBody {
  pushStatus: {
    device: { id: string; hasApnsToken: boolean; hasStartToken: boolean } | null;
  };
}

/** sendTestNotification's answer: sent, or APNs' (or the relay's) reason. */
export interface TestNotification {
  deviceId: string;
  name: string | null;
  sent: boolean;
  reason: string | null;
}

/** sendTestNotification to PHONE (or `id`), with every field of its answer. */
export const testNotification = (gql: TestApp['gql'], id = PHONE) =>
  gql<{ sendTestNotification: TestNotification }>(
    'mutation($d: ID!) { sendTestNotification(deviceId: $d) { deviceId name sent reason } }',
    { d: id },
  );

/** registerDevice for PHONE with notifications on and a token, Live Activities off, unless `input` says otherwise. */
export const register = (gql: TestApp['gql'], input: Record<string, unknown> = {}) =>
  gql<{ registerDevice: Record<string, unknown> }>(REGISTER, {
    input: {
      deviceId: PHONE,
      name: 'Dale’s iPhone',
      environment: 'DEVELOPMENT',
      apnsToken: ALERTS,
      startToken: null,
      notifications: true,
      liveActivities: false,
      ...input,
    },
  });

export const pushStatus = (gql: TestApp['gql'], id = PHONE) => gql<StatusBody>(STATUS, { id });

export const reportActivity = (
  gql: TestApp['gql'],
  flightId: string,
  token = ACTIVITY,
  deviceId = PHONE,
) =>
  gql<{ registerLiveActivity: boolean }>(
    'mutation($d: ID!, $f: ID!, $t: String!) { registerLiveActivity(deviceId: $d, flightId: $f, token: $t) }',
    { d: deviceId, f: flightId, t: token },
  );

/** This server's id, as serverInfo answers it: what every push carries as `server`. */
export async function serverId(t: TestApp): Promise<string> {
  const { data } = await t.gql<{ serverInfo: { id: string } }>('{ serverInfo { id } }');
  return data.serverInfo.id;
}

/** The outbox's send jobs due now, as the worker would run them. Returns how many were sent. */
export const send = (t: TestApp) => t.send();

/** The start window, as its timer would. */
export const startDue = (t: TestApp) => t.app.get(LiveActivityStarter).startDue();

/** The redraw of Live Activities in the air, as its minute's job would. Returns how many were written. */
export const redrawDue = (t: TestApp) => t.app.get(LiveActivityRedrawer).redrawDue();

/** The outbox, oldest first. */
export async function outbox(t: TestApp, where = 'true') {
  const result = await t.app.get(Database).db.execute<{
    kind: string;
    status: string;
    attempts: number;
    token: string;
  }>(sql.raw(`select kind, status, attempts, token from push_outbox where ${where} order by id`));
  return result.rows;
}

const Loose = z.record(z.string(), z.unknown());

/** A Live Activity push's content state. */
export const stateOf = (push: StubPush | undefined) => Loose.parse(push?.body.aps['content-state']);

/** A push-to-start's flight. */
export const startedFlight = (push: StubPush) =>
  z.object({ flightId: z.string() }).parse(push.body.aps.attributes).flightId;
