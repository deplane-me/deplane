import { startApp, type TestApp } from './support/app.js';
import { member } from './support/members.js';
import { hex, register, send, startDue } from './support/push.js';

// Friends' flights without a link (src/invites/friends.service.ts, docs/api.md
// "Sharing a flight straight with someone"): a user shares a saved flight
// with people already on the server, who follow it at once and are told; the
// sharer can stop; `people` names who's here. And flights a user tracks for
// a friend (saved_flights.for_friend): theirs alone, a friend's flight's
// pushes. Nobody sees another user's flights unless they were shared.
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
const ADD_FOR_FRIEND = `mutation($id: ID!, $name: String) {
  setFlightForFriend(id: $id, forFriend: true, friendName: $name) { id saved forFriend friendName }
}`;
const MARK = `mutation($id: ID!, $forFriend: Boolean!, $name: String) {
  setFlightForFriend(id: $id, forFriend: $forFriend, friendName: $name) { id forFriend friendName }
}`;
const SHARE_WITH =
  'mutation($id: ID!, $users: [ID!]!) { shareFlightWith(flightId: $id, userIds: $users) { name } }';
const UNSHARE_WITH =
  'mutation($id: ID!, $users: [ID!]!) { unshareFlightWith(flightId: $id, userIds: $users) { name } }';
const FRIENDS = '{ friendsFlights { flight { id } sharedBy { name } } }';
const MINE = '{ myFlights { flights { id forFriend friendName } } }';

interface Friends {
  friendsFlights: { flight: { id: string }; sharedBy: { name: string } }[];
}

describe('friends’ flights shared straight, and tracked for a friend (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
    t.clock.set('2026-11-27T18:00:00Z');
  });

  afterEach(async () => {
    await t.close();
  });

  it('shares a flight with someone on the server: no link, nothing to accept, and they’re told', async () => {
    const sam = await member(t, 'Sam');
    const ana = await member(t, 'Ana');
    await register(sam.gql, { deviceId: 'sam-phone', apnsToken: hex('a2') });
    // Who's here, names only: the owner first, the caller left out.
    const people = await sam.gql<{ people: { id: string; name: string }[] }>(
      '{ people { id name } }',
    );
    expect(people.data.people).toEqual([
      { id: t.ownerId, name: 'Owner' },
      { id: ana.userId, name: 'Ana' },
    ]);
    await t.gql(ADD, { id: UA2012 });
    const shared = await t.gql<{ shareFlightWith: { name: string }[] }>(SHARE_WITH, {
      id: UA2012,
      users: [sam.userId],
    });
    expect(shared.data.shareFlightWith).toEqual([{ name: 'Sam' }]);
    expect((await sam.gql<Friends>(FRIENDS)).data.friendsFlights).toEqual([
      { flight: { id: UA2012 }, sharedBy: { name: 'Owner' } },
    ]);
    expect((await ana.gql<Friends>(FRIENDS)).data.friendsFlights).toEqual([]);
    await send(t);
    const [told] = stub.alerts(hex('a2'));
    expect(told?.body).toMatchObject({
      aps: { alert: { title: 'Owner shared UA 2012 with you' } },
      flightId: UA2012,
      followed: true,
      sharedBy: { id: t.ownerId, name: 'Owner' },
    });
    // Again: no second alert.
    stub.reset();
    await t.gql(SHARE_WITH, { id: UA2012, users: [sam.userId] });
    await send(t);
    expect(stub.alerts(hex('a2'))).toEqual([]);
    // Stopped: gone from their Friends.
    const unshared = await t.gql<{ unshareFlightWith: unknown[] }>(UNSHARE_WITH, {
      id: UA2012,
      users: [sam.userId],
    });
    expect(unshared.data.unshareFlightWith).toEqual([]);
    expect((await sam.gql<Friends>(FRIENDS)).data.friendsFlights).toEqual([]);
  });

  it('refuses a flight the sharer hasn’t saved, someone not on the server, and the sharer', async () => {
    const sam = await member(t, 'Sam');
    const ana = await member(t, 'Ana');
    await t.gql(ADD, { id: UA2012 });
    // A member can't share someone else's flight: it isn't theirs to share.
    expect(
      (await sam.gql(SHARE_WITH, { id: UA2012, users: [ana.userId] })).errors?.[0]?.extensions.code,
    ).toBe('BAD_INPUT');
    const refuse = async (users: string[]) =>
      (await t.gql(SHARE_WITH, { id: UA2012, users })).errors?.[0]?.extensions.code;
    expect(await refuse(['8d3c2b1a-0000-4000-8000-000000000000'])).toBe('BAD_INPUT');
    expect(await refuse(['nonsense'])).toBe('BAD_INPUT');
    expect(await refuse([t.ownerId])).toBe('BAD_INPUT');
    await t.gql('mutation($id: ID!) { removeUser(id: $id) }', { id: ana.userId });
    expect(await refuse([ana.userId])).toBe('BAD_INPUT');
    // A member's share of their own flight works; un-sharing someone else's share does nothing.
    await sam.gql(ADD, { id: AA100 });
    await sam.gql(SHARE_WITH, { id: AA100, users: [t.ownerId] });
    const third = await member(t, 'Cy');
    await third.gql(ADD, { id: AA100 });
    await third.gql(UNSHARE_WITH, { id: AA100, users: [t.ownerId] });
    expect((await t.gql<Friends>(FRIENDS)).data.friendsFlights).toEqual([
      { flight: { id: AA100 }, sharedBy: { name: 'Sam' } },
    ]);
  });

  it('never shows anyone a flight that wasn’t shared with them: own saves and friends’ ones stay theirs', async () => {
    const sam = await member(t, 'Sam');
    const ana = await member(t, 'Ana');
    await sam.gql(ADD, { id: UA2012 });
    await sam.gql(ADD, { id: AA100 });
    await sam.gql(ADD_FOR_FRIEND, { id: AA100, name: 'Mum' });
    for (const gql of [t.gql, ana.gql]) {
      expect((await gql<Friends>(FRIENDS)).data.friendsFlights).toEqual([]);
      expect(
        (await gql<{ myFlights: { flights: unknown[] } }>(MINE)).data.myFlights.flights,
      ).toEqual([]);
    }
  });

  it('tracks a flight for a friend: marked, named, and no Live Activity of its own', async () => {
    await register(t.gql, { startToken: hex('b1'), liveActivities: true });
    await t.gql(ADD, { id: UA2012 });
    const added = await t.gql<{ setFlightForFriend: Record<string, unknown> }>(ADD_FOR_FRIEND, {
      id: UA2012,
      name: ' Mum ',
    });
    expect(added.data.setFlightForFriend).toEqual({
      id: UA2012,
      saved: true,
      forFriend: true,
      friendName: 'Mum',
    });
    expect((await t.gql<{ myFlights: unknown }>(MINE)).data.myFlights).toEqual({
      flights: [{ id: UA2012, forFriend: true, friendName: 'Mum' }],
    });
    // Inside its start window: a friend's flight starts nothing.
    t.clock.set('2026-11-27T19:10:00Z');
    expect(await startDue(t)).toBe(0);
    // One's own again: it starts.
    const own = await t.gql<{ setFlightForFriend: Record<string, unknown> }>(MARK, {
      id: UA2012,
      forFriend: false,
    });
    expect(own.data.setFlightForFriend).toEqual({ id: UA2012, forFriend: false, friendName: null });
    await send(t);
    expect(stub.events(hex('b1'))).toEqual(['start']);
    // Not saved: refused.
    expect((await t.gql(MARK, { id: AA100, forFriend: true })).errors?.[0]?.extensions.code).toBe(
      'BAD_INPUT',
    );
  });
});
