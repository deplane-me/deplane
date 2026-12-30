import { sql } from 'drizzle-orm';
import request from 'supertest';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { member } from './support/members.js';
import { outcomes, outside, rootFields, sender } from './support/schema-fields.js';

// A member manages nothing (src/users/member-guard.ts): every Query and
// Mutation field of the schema as served (introspected, so a field added
// later is run too) is called with the least it needs, with a member's key.
// Only the fields below answer; every other one is FORBIDDEN, before it reads
// its arguments, so it can't answer data or tell what exists. A new field a
// member needs goes in both lists, here and MEMBER_FIELDS, on purpose. The
// owner, with the same calls, is refused none of them.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '10000';
});

const DEVICE = '14379373bafb116ad14b757a3cd2bdc9';

/** What a member may use: their own flights and devices, and what the server is. */
const ALLOWED: ReadonlySet<string> = new Set([
  'Query.myFlights',
  'Query.flight',
  'Query.flightsByNumber',
  'Query.flightsByRoute',
  'Query.airportConditions',
  'Query.pushStatus',
  'Query.pushRegistration',
  'Query.viewer',
  'Query.serverInfo',
  'Mutation.addFlight',
  'Mutation.removeFlight',
  'Mutation.registerDevice',
  'Mutation.setDeviceNotify',
  'Mutation.removeDevice',
  'Mutation.registerLiveActivity',
  'Mutation.endLiveActivity',
  'Mutation.testNotification',
  'Mutation.sendTestNotification',
  'Mutation.reportClientEvents',
  'Mutation.createPairing',
  'Query.pairing',
  'Query.friendsFlights',
  'Mutation.shareFlight',
  'Mutation.followSharedFlight',
  'Mutation.unfollowFlight',
  'Mutation.revokeInvite',
  'Query.people',
  'Mutation.shareFlightWith',
  'Mutation.unshareFlightWith',
  'Mutation.setFlightForFriend',
  'Mutation.setLeaveBy',
  'Query.myUsage',
]);

describe('a member answers only for their own (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('refuses a member every field that manages the server', async () => {
    const sam = await member(t, 'Sam');
    const send = sender(t, { Authorization: `Bearer ${sam.key}` });
    const fields = await rootFields(send, DEVICE);
    expect(fields.length).toBeGreaterThan(40);
    const answered = await outcomes(send, fields);
    const refused = outside(answered, ALLOWED);
    expect(refused).toEqual(
      Object.fromEntries(Object.keys(refused).map((name) => [name, 'FORBIDDEN'])),
    );
    const notForbidden = Object.keys(answered)
      .filter((name) => answered[name] !== 'FORBIDDEN')
      .toSorted();
    expect(notForbidden).toEqual([...ALLOWED].toSorted());
    expect(Object.values(answered)).not.toContain('INTERNAL_SERVER_ERROR');
  });

  it('tells a member so: viewer says MEMBER, and canManageServer is false', async () => {
    const sam = await member(t, 'Sam');
    const { data } = await sam.gql<{ viewer: unknown }>(
      '{ viewer { keyId userId name role canManageServer } }',
    );
    expect(data.viewer).toEqual({
      keyId: sam.keyId,
      userId: sam.userId,
      name: 'Sam',
      role: 'MEMBER',
      canManageServer: false,
    });
    const owner = await t.gql<{ viewer: unknown }>(
      '{ viewer { userId name role canManageServer } }',
    );
    expect(owner.data.viewer).toEqual({
      userId: t.ownerId,
      name: 'Owner',
      role: 'OWNER',
      canManageServer: true,
    });
  });

  it('tells a member what the server is, but not what it runs as or on', async () => {
    const SERVER = '{ serverInfo { build openAccess runningAs database } }';
    const sam = await member(t, 'Sam');
    const { data, errors } = await sam.gql<{ serverInfo: Record<string, unknown> }>(SERVER);
    expect(errors).toBeUndefined();
    expect(data.serverInfo).toMatchObject({ openAccess: false, runningAs: null, database: null });
    expect(data.serverInfo['build']).toEqual(expect.any(String));
    // The owner is told both.
    const owner = await t.gql<{ serverInfo: Record<string, unknown> }>(SERVER);
    expect(owner.data.serverInfo['runningAs']).toEqual(expect.any(String));
    expect(owner.data.serverInfo['database']).toEqual(expect.any(String));
  });

  it('refuses a member the AeroAPI mock’s admin routes (a 403)', async () => {
    const sam = await member(t, 'Sam');
    const memberAsks = await request(t.app.getHttpServer())
      .get('/api/aeroapi-mock/flights')
      .set('Authorization', `Bearer ${sam.key}`);
    expect(memberAsks.status).toBe(403);
    const ownerAsks = await request(t.app.getHttpServer())
      .get('/api/aeroapi-mock/flights')
      .set('Authorization', `Bearer ${t.key}`);
    expect(ownerAsks.status).not.toBe(403);
  });

  it('refuses a removed member’s key', async () => {
    const sam = await member(t, 'Sam');
    await t.app
      .get(Database)
      .db.execute(sql`update users set disabled_at = now() where id = ${sam.userId}`);
    const response = await sender(t, { Authorization: `Bearer ${sam.key}` })({
      query: '{ viewer { userId } }',
    });
    expect(response.status).toBe(401);
  });
});
