import { eq } from 'drizzle-orm';
import request from 'supertest';
import { z } from 'zod';

import { Database } from '../../src/core/database/index.js';
import { UserKeys } from '../../src/users/user-keys.js';
import { users } from '../../src/users/users.table.js';
import type { Gql, GqlBody, TestApp } from './app.js';

// A member of the test's server (src/users/), with a key of their own, and
// GraphQL as their phone sends it.

export interface Member {
  userId: string;
  key: string;
  keyId: string;
  /** A GraphQL request with the member's key, in live (or `mode`). */
  gql: Gql;
}

/** A GraphQL request with `key`, in the data source `mode` names (live without). */
export const asKey =
  (t: TestApp, key: string, mode?: string): Gql =>
  async (query, variables) => {
    let call = request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${key}`);
    if (mode !== undefined) {
      call = call.set('X-Flights-Mode', mode);
    }
    const response = await call.send({ query, variables });
    // What the server answered, as the test says it is.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return response.body as GqlBody<never>;
  };

/** POST /api/pair's answer to an invite's code, as the tests read it. */
const Paired = z.object({
  apiKey: z.string(),
  keyId: z.string(),
  user: z.object({ id: z.string(), name: z.string(), role: z.string() }).nullable().optional(),
  follow: z
    .object({ flightId: z.string(), sharedBy: z.object({ id: z.string(), name: z.string() }) })
    .nullable()
    .optional(),
  follows: z
    .array(
      z.object({ flightId: z.string(), sharedBy: z.object({ id: z.string(), name: z.string() }) }),
    )
    .optional(),
});

/** Redeems a code at POST /api/pair as a phone would: the response, and its body read as Paired when it's a 200. */
export async function redeem(t: TestApp, code: string, deviceName = 'Sam’s iPhone') {
  const response = await request(t.app.getHttpServer())
    .post('/api/pair')
    .send({ code, deviceName });
  const body = response.status === 200 ? Paired.parse(response.body) : undefined;
  return { status: response.status, body, raw: response.body as unknown };
}

/** A redeem that worked: its key, user and follow, and GraphQL with the key. */
export async function joined(t: TestApp, code: string, deviceName?: string) {
  const { status, body } = await redeem(t, code, deviceName);
  if (status !== 200 || body === undefined) {
    throw new Error(`The redeem answered ${String(status)}`);
  }
  return { ...body, gql: asKey(t, body.apiKey) };
}

/** A new trial (src/trial/) and its phone's key, as POST /api/trial makes one, whatever TRIAL is. */
export async function trialMember(t: TestApp): Promise<Member> {
  const made = await member(t, 'Trial');
  const { db } = t.app.get(Database);
  await db.update(users).set({ trial: true }).where(eq(users.id, made.userId));
  return made;
}

/** A new member, named `name`, and a key for their phone. */
export async function member(t: TestApp, name: string): Promise<Member> {
  const made = await t.app.get(UserKeys).member(name, `phone: ${name}`);
  return { ...made, gql: asKey(t, made.key) };
}
