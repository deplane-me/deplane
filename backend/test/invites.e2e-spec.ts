import { sql } from 'drizzle-orm';
import request from 'supertest';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { joined, redeem } from './support/members.js';

// Invites and the people on a server (src/invites/, docs/api.md "Invites"):
// the owner invites a friend, whose phone trades the code at POST /api/pair
// for a member account and a key of its own; a code works once, expires and
// can be revoked; a member pairs another device of theirs; and the owner
// removes a member, keys, devices and flights.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const CREATE = `mutation($name: String, $days: Int) {
  createInvite(name: $name, expiresInDays: $days) { id code link shareUrl expiresAt }
}`;
const VIEWER = '{ viewer { userId name role canManageServer canShareFlights } }';
const ADD = 'mutation($id: ID!) { addFlight(id: $id) { id } }';
const REGISTER = 'mutation($input: RegisterDeviceInput!) { registerDevice(input: $input) { id } }';
const UA60 = 'UAL60-KSFO-2026-11-27';

interface Created {
  id: string;
  code: string;
  link: string;
  shareUrl: string;
  expiresAt: string;
}

describe('invites (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const invite = async (name = 'Sam', days?: number) =>
    (await t.gql<{ createInvite: Created }>(CREATE, { name, days })).data.createInvite;
  const count = async (query: string) =>
    (await t.app.get(Database).db.execute<{ n: number }>(sql.raw(query))).rows[0]?.n;

  it('makes a one-time code whose redeem is a new member, with a key of their own', async () => {
    const made = await invite();
    expect(made.link).toMatch(
      /^deplane:\/\/pair\?code=[A-Z0-9-]+&invite=1(&ticket=[^&]+)?(&url=.+)?$/u,
    );
    // The link's query, and what the app and deplane.me/join may say before
    // the redeem: the server's name (and who invites, once the owner has a name).
    expect(made.shareUrl).toBe(
      `https://deplane.me/join#${made.link.slice('deplane://pair?'.length)}&server=Deplane`,
    );
    const first = await redeem(t, made.code);
    expect(first.status).toBe(200);
    expect(first.body?.apiKey.startsWith('sk_')).toBe(true);
    expect(first.raw).toMatchObject({ user: { name: 'Sam', role: 'MEMBER' }, follow: null });
    expect(first.raw).toHaveProperty('server.id');
    const sam = await joined(t, (await invite('Sam')).code);
    expect((await sam.gql<{ viewer: unknown }>(VIEWER)).data.viewer).toEqual({
      userId: sam.user?.id,
      name: 'Sam',
      role: 'MEMBER',
      canManageServer: false,
      canShareFlights: true,
    });
    // Once only.
    expect((await redeem(t, made.code)).status).toBe(400);
    // The owner sees who redeemed each.
    const { data } = await t.gql<{
      invites: { open: boolean; uses: number; redemptions: { user: { name: string } }[] }[];
    }>('{ invites { open uses redemptions { user { name } } } }');
    expect(data.invites).toEqual([
      { open: false, uses: 1, redemptions: [{ user: { name: 'Sam' } }] },
      { open: false, uses: 1, redemptions: [{ user: { name: 'Sam' } }] },
    ]);
  });

  it('refuses an expired or revoked code, and a member making invites', async () => {
    const soon = await invite('Ana', 1);
    const revoked = await invite('Bo');
    const revoke = await t.gql<{ revokeInvite: boolean }>(
      'mutation($id: ID!) { revokeInvite(id: $id) }',
      { id: revoked.id },
    );
    expect(revoke.data.revokeInvite).toBe(true);
    expect((await redeem(t, revoked.code)).status).toBe(400);
    t.clock.advance(25 * 60 * 60_000);
    expect((await redeem(t, soon.code)).status).toBe(400);
    // A member can't invite, nor revoke the owner's.
    const cy = await joined(t, (await invite('Cy')).code);
    expect((await cy.gql(CREATE, { name: 'Dee' })).errors?.[0]?.extensions.code).toBe('FORBIDDEN');
    const other = await invite('Ed');
    expect(
      (await cy.gql('mutation($id: ID!) { revokeInvite(id: $id) }', { id: other.id })).errors?.[0]
        ?.extensions.code,
    ).toBe('FORBIDDEN');
  });

  it('pairs another device of a member’s own: the same user, not a new one', async () => {
    const sam = await joined(t, (await invite()).code);
    const { data } = await sam.gql<{ createPairing: { id: string; code: string; link: string } }>(
      'mutation { createPairing(name: "iPad") { id code link } }',
    );
    expect(data.createPairing.link).not.toContain('invite=1');
    const ipad = await joined(t, data.createPairing.code, 'Sam’s iPad');
    expect(ipad.user?.id).toBe(sam.user?.id);
    expect((await ipad.gql<{ viewer: { userId: string } }>(VIEWER)).data.viewer.userId).toBe(
      sam.user?.id,
    );
    const status = await sam.gql<{ pairing: { redeemedAt: string | null } }>(
      'query($id: ID!) { pairing(id: $id) { redeemedAt } }',
      { id: data.createPairing.id },
    );
    expect(status.data.pairing.redeemedAt).not.toBeNull();
    expect(await count('select count(*)::int as n from users')).toBe(2);
  });

  it('removes a member: keys refused, devices gone, saved flights off', async () => {
    const sam = await joined(t, (await invite()).code);
    await sam.gql(ADD, { id: UA60 });
    await sam.gql(REGISTER, {
      input: {
        deviceId: 'sam-phone',
        environment: 'DEVELOPMENT',
        notifications: true,
        liveActivities: false,
        apnsToken: 'a1'.repeat(32),
      },
    });
    expect(await count('select count(*)::int as n from tracking')).toBe(1);
    const { data } = await t.gql<{ users: { name: string; role: string; deviceCount: number }[] }>(
      '{ users { name role deviceCount } }',
    );
    expect(data.users).toEqual([
      { name: 'Owner', role: 'OWNER', deviceCount: 0 },
      { name: 'Sam', role: 'MEMBER', deviceCount: 1 },
    ]);
    const removed = await t.gql<{ removeUser: boolean }>(
      'mutation($id: ID!) { removeUser(id: $id) }',
      { id: sam.user?.id },
    );
    expect(removed.data.removeUser).toBe(true);
    const refused = await request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${sam.apiKey}`)
      .send({ query: VIEWER });
    expect(refused.status).toBe(401);
    expect(await count('select count(*)::int as n from devices')).toBe(0);
    expect(await count('select count(*)::int as n from saved_flights')).toBe(0);
    expect(await count('select count(*)::int as n from tracking')).toBe(0);
    // The owner can't be removed.
    expect(
      (await t.gql('mutation($id: ID!) { removeUser(id: $id) }', { id: t.ownerId })).errors?.[0]
        ?.extensions.code,
    ).toBe('BAD_INPUT');
  });
});
