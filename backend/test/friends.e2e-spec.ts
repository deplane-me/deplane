import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type Gql, type TestApp } from './support/app.js';
import { joined, member, redeem } from './support/members.js';
import { hex, register, send } from './support/push.js';

// Friends' flights (src/invites/friends.service.ts, docs/api.md "Sharing a
// flight"): a user shares a flight they saved; new phones that redeem the
// share get member accounts that follow it, a user with a key follows it with
// the code; a follow is kept apart from the user's own flights, gets its
// pushes marked as a friend's, and goes when unfollowed or the share is
// revoked. The leg stays one, polled once for everyone.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const UA2012 = 'UAL2012-KEWR-2026-11-27';
const AA100 = 'AAL100-KJFK-2026-11-27';
const ADD = 'mutation($id: ID!) { addFlight(id: $id) { id } }';
const SHARE =
  'mutation($id: ID!) { shareFlight(flightId: $id) { id code link shareUrl expiresAt } }';
const MINE = '{ myFlights { flights { id } past { id } } }';
const FRIENDS = '{ friendsFlights { flight { id saved } sharedBy { id name } followedAt } }';
const FOLLOW =
  'mutation($code: String!) { followSharedFlight(code: $code) { flight { id } sharedBy { name } } }';
const FOLLOWERS = '{ flight(id: "UAL2012-KEWR-2026-11-27") { followers { name } } }';

interface Shared {
  id: string;
  code: string;
  link: string;
  shareUrl: string;
}

/** shareFlight, as a user's phone asks. */
const share = async (gql: Gql, id = UA2012) =>
  (await gql<{ shareFlight: Shared }>(SHARE, { id })).data.shareFlight;

/** The ids of a user's own flights (myFlights). */
const ids = async (gql: Gql) =>
  (await gql<{ myFlights: { flights: { id: string }[] } }>(MINE)).data.myFlights.flights.map(
    (flight) => flight.id,
  );

/** A user's friends' flights, and who shared each. */
const friends = async (gql: Gql) =>
  (
    await gql<{ friendsFlights: { flight: { id: string }; sharedBy: { name: string } }[] }>(FRIENDS)
  ).data.friendsFlights.map((each) => ({
    flight: { id: each.flight.id },
    sharedBy: { name: each.sharedBy.name },
  }));

describe('friends’ flights (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
    t.clock.set('2026-11-27T18:00:00Z');
  });

  afterEach(async () => {
    await t.close();
  });

  const tracked = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<{ n: number }>(sql`select count(*)::int as n from tracking`)
    ).rows[0]?.n;

  it('makes each new phone that redeems a share a member who follows the flight, kept apart from their own', async () => {
    await t.gql(ADD, { id: UA2012 });
    const shared = await share(t.gql);
    expect(shared.link).toMatch(
      /^deplane:\/\/pair\?code=[A-Z0-9-]+&invite=1&flight=UAL2012-KEWR-2026-11-27/u,
    );
    expect(shared.shareUrl).toContain('fn=UA%202012');
    expect(shared.shareUrl).toContain('from=EWR');
    expect(shared.shareUrl).toContain('by=Owner');
    const ana = await joined(t, shared.code, 'Ana’s iPhone');
    const bo = await joined(t, shared.code, 'Bo’s iPhone');
    expect(ana).toMatchObject({
      user: { role: 'MEMBER' },
      follow: { flightId: UA2012, sharedBy: { id: t.ownerId, name: 'Owner' } },
    });
    expect(ana.user?.id).not.toBe(bo.user?.id);
    for (const { gql } of [ana, bo]) {
      // Never in their own flights; in Friends, with who shared it.
      expect(await ids(gql)).toEqual([]);
      expect(await friends(gql)).toEqual([{ flight: { id: UA2012 }, sharedBy: { name: 'Owner' } }]);
    }
    // The owner's own flight stays theirs, not a friend's; the leg is tracked once.
    expect(await ids(t.gql)).toEqual([UA2012]);
    expect(await friends(t.gql)).toEqual([]);
    expect(await tracked()).toBe(1);
    // The sharer sees who follows it; a follower doesn't.
    const owners = await t.gql<{ flight: { followers: { name: string }[] } }>(FOLLOWERS);
    expect(owners.data.flight.followers).toHaveLength(2);
    const anas = await ana.gql<{ flight: { followers: unknown } }>(FOLLOWERS);
    expect(anas.data.flight.followers).toBeNull();
  });

  it('stops at its limit of new phones, at its expiry, and when revoked (its follows go too)', async () => {
    await t.gql('mutation { setFriendSettings(input: { shareMaxUses: 1 }) { shareMaxUses } }');
    await t.gql(ADD, { id: UA2012 });
    const shared = await share(t.gql);
    const ana = await joined(t, shared.code, 'Ana’s iPhone');
    expect((await redeem(t, shared.code, 'Bo’s iPhone')).status).toBe(400);
    const revoke = await t.gql<{ revokeInvite: boolean }>(
      'mutation($id: ID!) { revokeInvite(id: $id) }',
      { id: shared.id },
    );
    expect(revoke.data.revokeInvite).toBe(true);
    expect(await friends(ana.gql)).toEqual([]);
    // Expired: a day after the flight at the latest.
    const later = await share(t.gql);
    t.clock.set('2026-11-30T00:00:00Z');
    expect((await redeem(t, later.code, 'Cy’s iPhone')).status).toBe(400);
  });

  it('lets a user with a key follow with the code, and unfollow', async () => {
    const sam = await member(t, 'Sam Lee');
    await sam.gql(ADD, { id: UA2012 });
    const shared = await share(sam.gql);
    expect(shared.shareUrl).toContain('by=Sam');
    const { data, errors } = await t.gql<{
      followSharedFlight: { flight: { id: string }; sharedBy: { name: string } };
    }>(FOLLOW, { code: shared.code });
    expect(errors).toBeUndefined();
    expect(data.followSharedFlight).toEqual({
      flight: { id: UA2012 },
      sharedBy: { name: 'Sam Lee' },
    });
    expect(await ids(t.gql)).toEqual([]);
    expect(await friends(t.gql)).toHaveLength(1);
    // Your own share: nothing to follow.
    const own = await sam.gql(FOLLOW, { code: shared.code });
    expect(own.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    const unfollowed = await t.gql<{ unfollowFlight: boolean }>(
      'mutation { unfollowFlight(flightId: "UAL2012-KEWR-2026-11-27") }',
    );
    expect(unfollowed.data.unfollowFlight).toBe(true);
    expect(await friends(t.gql)).toEqual([]);
    expect(await tracked()).toBe(1);
  });

  it('refuses a member sharing while the owner has it off, and a flight they haven’t saved', async () => {
    const sam = await member(t, 'Sam');
    await sam.gql(ADD, { id: AA100 });
    expect((await sam.gql(SHARE, { id: UA2012 })).errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    await t.gql(
      'mutation { setFriendSettings(input: { friendsCanShare: false }) { friendsCanShare } }',
    );
    expect((await sam.gql(SHARE, { id: AA100 })).errors?.[0]?.extensions.code).toBe('FORBIDDEN');
    const viewer = await sam.gql<{ viewer: { canShareFlights: boolean } }>(
      '{ viewer { canShareFlights } }',
    );
    expect(viewer.data.viewer.canShareFlights).toBe(false);
    // The owner still may.
    await t.gql(ADD, { id: AA100 });
    expect((await t.gql(SHARE, { id: AA100 })).errors).toBeUndefined();
  });

  it('an owner’s invite shares flights too: the friend follows each once they join', async () => {
    await t.gql(ADD, { id: UA2012 });
    await t.gql(ADD, { id: AA100 });
    const renamed = await t.gql<{ renameUser: { name: string } }>(
      'mutation($id: ID!) { renameUser(id: $id, name: "  Dale Salter ") { name } }',
      { id: t.ownerId },
    );
    expect(renamed.data.renameUser.name).toBe('Dale Salter');
    const made = await t.gql<{ createInvite: Shared }>(
      'mutation($ids: [ID!]) { createInvite(name: "Alex", expiresInDays: 1, flightIds: $ids) { id code link shareUrl expiresAt } }',
      { ids: [UA2012, AA100, UA2012] },
    );
    const invite = made.data.createInvite;
    const hash = new URLSearchParams(invite.shareUrl.split('#')[1]);
    expect(hash.get('by')).toBe('Dale');
    expect(hash.get('fns')).toBe('UA 2012,AA 100');
    expect(hash.get('server')).not.toBeNull();
    // The app's own link stays a plain invite: the flights come with the redeem.
    expect(invite.link).not.toContain('flight=');
    const alex = await joined(t, invite.code, 'Alex’s iPhone');
    expect(alex.follows).toEqual([
      { flightId: UA2012, sharedBy: { id: t.ownerId, name: 'Dale Salter' } },
      { flightId: AA100, sharedBy: { id: t.ownerId, name: 'Dale Salter' } },
    ]);
    expect(alex.follow).toBeNull();
    expect(await friends(alex.gql)).toEqual([
      { flight: { id: UA2012 }, sharedBy: { name: 'Dale Salter' } },
      { flight: { id: AA100 }, sharedBy: { name: 'Dale Salter' } },
    ]);
    // Followed, not their own; the owner's People counts flights, never says which.
    expect(await ids(alex.gql)).toEqual([]);
    const people = await t.gql<{ users: { name: string; flightCount: number }[] }>(
      '{ users { name flightCount } }',
    );
    expect(people.data.users).toEqual([
      { name: 'Dale Salter', flightCount: 2 },
      { name: 'Alex', flightCount: 0 },
    ]);
    expect(await tracked()).toBe(2);
  });

  it('refuses an invite sharing a flight the owner hasn’t saved, and a member renaming', async () => {
    await t.gql(ADD, { id: UA2012 });
    const sam = await member(t, 'Sam');
    await sam.gql(ADD, { id: AA100 });
    const refused = await t.gql(
      'mutation($ids: [ID!]) { createInvite(name: "Alex", flightIds: $ids) { id } }',
      { ids: [UA2012, AA100] },
    );
    expect(refused.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    expect(refused.errors?.[0]?.message).toContain(AA100);
    const gone = await t.gql('mutation($ids: [ID!]) { createInvite(flightIds: $ids) { id } }', {
      ids: ['nonsense'],
    });
    expect(gone.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    expect(
      (
        await sam.gql('mutation($id: ID!) { renameUser(id: $id, name: "Boss") { name } }', {
          id: t.ownerId,
        })
      ).errors?.[0]?.extensions.code,
    ).toBe('FORBIDDEN');
    expect(
      (
        await t.gql('mutation($id: ID!) { renameUser(id: $id, name: "  ") { name } }', {
          id: t.ownerId,
        })
      ).errors?.[0]?.extensions.code,
    ).toBe('BAD_INPUT');
  });

  it('pushes a followed flight to its follower too, marked as a friend’s', async () => {
    await register(t.gql, { deviceId: 'owner-phone', apnsToken: hex('a1') });
    await t.gql(ADD, { id: UA2012 });
    const ana = await joined(t, (await share(t.gql)).code, 'Ana’s iPhone');
    await register(ana.gql, { deviceId: 'ana-phone', apnsToken: hex('a2') });
    await send(t);
    stub.reset();
    t.clock.set('2026-11-27T19:30:00Z');
    await t.poll();
    await send(t);
    const [own] = stub.alerts(hex('a1'));
    const [friend] = stub.alerts(hex('a2'));
    expect(own?.body).not.toHaveProperty('followed');
    expect(friend?.body).toMatchObject({
      followed: true,
      sharedBy: { id: t.ownerId, name: 'Owner' },
    });
    expect(JSON.stringify(friend?.body.aps)).toContain('"title":"Owner’s flight · UA 2012');
  });
});
